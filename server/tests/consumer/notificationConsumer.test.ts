import request from 'supertest';

import { createApp } from '@/app';
import { pool } from '@/db/pool';
import type { QueueMessage } from '@/domain/events';
import { buildSmsText, maskPhone } from '@/services/notifications.service';
import { logger } from '@/utils/logger';
import { processMessage } from '@/workers/notificationConsumer';
import { relayOutboxBatch } from '@/workers/outboxRelay';

import { InMemoryQueue } from '../helpers/inMemoryQueue';
import { closeDb, createAmbulance, createBookingRow, prepareTestDb, resetDb } from '../helpers/testDb';

beforeAll(prepareTestDb);
beforeEach(resetDb);
afterAll(closeDb);
afterEach(() => jest.restoreAllMocks());

// Each test event gets new ids, like a new outbox row and booking would.
let nextId = 1;

function assignedEvent(overrides: Partial<QueueMessage> = {}): QueueMessage {
  return {
    eventId: nextId++,
    type: 'booking.assigned',
    occurredAt: new Date().toISOString(),
    payload: {
      bookingId: nextId++,
      patientName: 'Meena',
      phone: '9876543210',
      destinationHospital: 'NIMS Hospital',
      vehicleNumber: 'TS09EA1003',
      ambulanceType: 'ALS',
      etaMinutes: 7,
    },
    ...overrides,
  };
}

async function notificationCount(): Promise<number> {
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM notifications');
  return rows[0].n;
}

/** Receives everything currently on the queue and processes it. */
async function drain(queue: InMemoryQueue) {
  const outcomes = [];
  for (const received of await queue.receive()) {
    outcomes.push(await processMessage(queue, received));
  }
  return outcomes;
}

describe('SMS text', () => {
  it('assigned: names the vehicle, type and ETA', () => {
    expect(buildSmsText(assignedEvent())).toBe(
      'Hi Meena, ambulance TS09EA1003 (ALS) is on the way. ETA ~7 min. RapidDispatch',
    );
  });

  it('completed: names the hospital', () => {
    expect(buildSmsText(assignedEvent({ type: 'booking.completed' }))).toBe(
      'Hi Meena, your trip to NIMS Hospital is complete. Take care. RapidDispatch',
    );
  });

  it('masks phone numbers for logs', () => {
    expect(maskPhone('9876543210')).toBe('98XXXXXX10');
  });
});

describe('processMessage', () => {
  it('sends once: records the notification, logs the SMS with a masked phone, deletes the message', async () => {
    const queue = new InMemoryQueue();
    const event = assignedEvent();
    await queue.publish(event);
    const info = jest.spyOn(logger, 'info');

    expect(await drain(queue)).toEqual(['sent']);

    const { rows } = await pool.query('SELECT event_id, booking_id, message, delivered_via FROM notifications');
    expect(rows).toEqual([
      {
        event_id: event.eventId,
        booking_id: event.payload.bookingId,
        message: buildSmsText(event),
        delivered_via: 'sqs',
      },
    ]);
    const smsLog = info.mock.calls.find(([msg]) => msg === 'SMS sent');
    expect(smsLog?.[1]).toMatchObject({ to: '98XXXXXX10' });
    expect(JSON.stringify(info.mock.calls)).not.toContain('9876543210');
    expect(queue.inFlightCount).toBe(0);
  });

  it('the same event delivered twice sends exactly one SMS', async () => {
    const queue = new InMemoryQueue();
    const event = assignedEvent();
    await queue.publish(event);
    await queue.publish(event); // e.g. the outbox relay republished after a crash

    expect(await drain(queue)).toEqual(['sent', 'duplicate']);
    expect(await notificationCount()).toBe(1);
    expect(queue.inFlightCount).toBe(0); // the duplicate is acknowledged too
  });

  it('two copies processed at the same moment still send one SMS', async () => {
    const queue = new InMemoryQueue();
    const event = assignedEvent();
    await queue.publish(event);
    await queue.publish(event);
    const [a, b] = await queue.receive();

    const outcomes = await Promise.all([processMessage(queue, a!), processMessage(queue, b!)]);

    expect(outcomes.sort()).toEqual(['duplicate', 'sent']);
    expect(await notificationCount()).toBe(1);
  });

  it('if the delete fails after sending, the redelivery is recognised as a duplicate', async () => {
    const queue = new InMemoryQueue();
    await queue.publish(assignedEvent());
    jest.spyOn(queue, 'delete').mockRejectedValueOnce(new Error('network error'));

    const [received] = await queue.receive();
    await expect(processMessage(queue, received!)).rejects.toThrow('network error');
    queue.redeliverInFlight(); // SQS: visibility timeout ends, message comes back

    expect(await drain(queue)).toEqual(['duplicate']);
    expect(await notificationCount()).toBe(1);
  });

  it('if the database fails, nothing is recorded or deleted, so the retry sends the SMS', async () => {
    const queue = new InMemoryQueue();
    await queue.publish(assignedEvent());
    const [received] = await queue.receive();
    const connect = jest.spyOn(pool, 'connect').mockRejectedValueOnce(new Error('db down') as never);

    await expect(processMessage(queue, received!)).rejects.toThrow('db down');
    connect.mockRestore();
    expect(queue.inFlightCount).toBe(1);

    queue.redeliverInFlight();
    expect(await drain(queue)).toEqual(['sent']);
  });

  it.each([
    ['not JSON', 'hello'],
    ['wrong shape', JSON.stringify({ eventId: 'not-a-number', type: 'booking.assigned' })],
    ['unknown event type', JSON.stringify({ ...assignedEvent(), type: 'booking.exploded' })],
  ])('leaves an invalid message (%s) undeleted for retry and the DLQ', async (_label, body) => {
    const queue = new InMemoryQueue();
    queue.pushRaw(body);
    jest.spyOn(logger, 'error').mockImplementation(() => undefined);

    expect(await drain(queue)).toEqual(['invalid']);
    expect(queue.inFlightCount).toBe(1);
    expect(await notificationCount()).toBe(0);
  });
});

describe('end to end: assign → outbox → relay → queue → consumer', () => {
  it('assigning a booking results in exactly one SMS to the patient', async () => {
    const app = createApp();
    await createAmbulance({ vehicleNumber: 'TS09EA7777', type: 'BLS' });
    const bookingId = await createBookingRow({ patientName: 'Arjun' });
    await request(app).post(`/api/bookings/${bookingId}/assign`);
    const queue = new InMemoryQueue();

    await relayOutboxBatch(queue);
    await drain(queue);

    const { rows } = await pool.query('SELECT booking_id, message FROM notifications');
    expect(rows).toHaveLength(1);
    expect(rows[0].booking_id).toBe(bookingId);
    expect(rows[0].message).toMatch(
      /^Hi Arjun, ambulance TS09EA7777 \(BLS\) is on the way\. ETA ~\d+ min\. RapidDispatch$/,
    );
  });
});
