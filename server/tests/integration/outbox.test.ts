import { StatusCodes } from 'http-status-codes';
import request from 'supertest';

import { createApp } from '@/app';
import { pool } from '@/db/pool';
import type { QueueMessage } from '@/domain/events';
import type { QueuePublisher } from '@/queue';
import { MAX_ATTEMPTS, relayOutboxBatch } from '@/workers/outboxRelay';

import { InMemoryQueue } from '../helpers/inMemoryQueue';
import { closeDb, createAmbulance, createBookingRow, prepareTestDb, resetDb } from '../helpers/testDb';

const app = createApp();

beforeAll(prepareTestDb);
beforeEach(resetDb);
afterAll(closeDb);

async function outboxRows() {
  const { rows } = await pool.query(
    'SELECT event_type, payload, status, attempts, last_error, published_at FROM outbox_events ORDER BY created_at, id',
  );
  return rows;
}

/** Creates a requested booking and an ambulance, then assigns through the API. */
async function assignedBooking() {
  await createAmbulance({ vehicleNumber: 'TS09EA4242', type: 'BLS' });
  const bookingId = await createBookingRow({ patientName: 'Kiran Rao' });
  const res = await request(app).post(`/api/bookings/${bookingId}/assign`);
  expect(res.status).toBe(StatusCodes.OK);
  return bookingId;
}

describe('events are written to the outbox with the booking change', () => {
  it('assign writes one pending booking.assigned event with everything the SMS needs', async () => {
    const bookingId = await assignedBooking();

    const rows = await outboxRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ event_type: 'booking.assigned', status: 'pending', attempts: 0 });
    expect(rows[0].payload).toEqual({
      bookingId,
      patientName: 'Kiran Rao',
      phone: '9876543210',
      destinationHospital: 'Test Hospital',
      vehicleNumber: 'TS09EA4242',
      ambulanceType: 'BLS',
      etaMinutes: expect.any(Number),
    });
  });

  it('completing writes booking.completed; the intermediate moves write nothing', async () => {
    const bookingId = await assignedBooking();
    for (const status of ['en_route', 'at_pickup', 'to_hospital', 'completed']) {
      expect((await request(app).patch(`/api/bookings/${bookingId}/status`).send({ status })).status).toBe(
        StatusCodes.OK,
      );
    }

    expect((await outboxRows()).map((r) => r.event_type)).toEqual(['booking.assigned', 'booking.completed']);
  });

  it('cancelling writes no event', async () => {
    const bookingId = await assignedBooking();
    await request(app).patch(`/api/bookings/${bookingId}/status`).send({ status: 'cancelled' });

    expect((await outboxRows()).map((r) => r.event_type)).toEqual(['booking.assigned']);
  });

  it('a failed assignment writes no event (it rolls back with the transaction)', async () => {
    const bookingId = await createBookingRow(); // no ambulances exist
    expect((await request(app).post(`/api/bookings/${bookingId}/assign`)).status).toBe(StatusCodes.CONFLICT);

    expect(await outboxRows()).toEqual([]);
  });
});

describe('relayOutboxBatch', () => {
  it('publishes pending events in order, marks them published, and does not republish', async () => {
    const first = await assignedBooking();
    await request(app).patch(`/api/bookings/${first}/status`).send({ status: 'cancelled' });
    const second = await createBookingRow();
    await request(app).post(`/api/bookings/${second}/assign`);
    const queue = new InMemoryQueue();

    expect(await relayOutboxBatch(queue)).toEqual({ published: 2, failed: 0 });
    expect(await relayOutboxBatch(queue)).toEqual({ published: 0, failed: 0 });

    expect(queue.published.map((m) => m.payload.bookingId)).toEqual([first, second]);
    const message = queue.published[0]!;
    expect(message).toMatchObject({
      type: 'booking.assigned',
      eventId: expect.any(String),
      occurredAt: expect.any(String),
    });
    const rows = await outboxRows();
    expect(rows.every((r) => r.status === 'published' && r.published_at !== null)).toBe(true);
  });

  it('keeps a failed publish pending with the error, and retries it on the next run', async () => {
    await assignedBooking();
    const failing: QueuePublisher = { publish: async () => Promise.reject(new Error('SQS unreachable')) };

    expect(await relayOutboxBatch(failing)).toEqual({ published: 0, failed: 1 });
    expect((await outboxRows())[0]).toMatchObject({ status: 'pending', attempts: 1, last_error: 'SQS unreachable' });

    const queue = new InMemoryQueue();
    expect(await relayOutboxBatch(queue)).toEqual({ published: 1, failed: 0 });
    expect((await outboxRows())[0]).toMatchObject({ status: 'published', last_error: null });
  });

  it(`gives up after ${MAX_ATTEMPTS} attempts and marks the event failed`, async () => {
    await assignedBooking();
    const failing: QueuePublisher = { publish: async () => Promise.reject(new Error('boom')) };

    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await relayOutboxBatch(failing);
    }

    expect((await outboxRows())[0]).toMatchObject({ status: 'failed', attempts: MAX_ATTEMPTS });
    // A failed event is no longer picked up.
    expect(await relayOutboxBatch(new InMemoryQueue())).toEqual({ published: 0, failed: 0 });
  });

  it('two relays running at the same time never publish the same event twice', async () => {
    for (let i = 0; i < 6; i++) {
      await createAmbulance();
      const bookingId = await createBookingRow();
      await request(app).post(`/api/bookings/${bookingId}/assign`);
    }
    const published: QueueMessage[] = [];
    const slowPublisher: QueuePublisher = {
      publish: async (message) => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        published.push(message);
      },
    };

    // Small batches so both relays have work; SKIP LOCKED makes them claim different rows.
    const results = await Promise.all([relayOutboxBatch(slowPublisher, 3), relayOutboxBatch(slowPublisher, 3)]);

    expect(results.map((r) => r.published)).toEqual([3, 3]);
    expect(new Set(published.map((m) => m.eventId)).size).toBe(6);
  });
});
