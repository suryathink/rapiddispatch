import { StatusCodes } from 'http-status-codes';
import request from 'supertest';

import { createApp } from '@/app';
import { pool } from '@/db/pool';
import type { QueuePublisher } from '@/queue';
import { processMessage } from '@/workers/notificationConsumer';
import { relayOutboxBatch } from '@/workers/outboxRelay';

import { InMemoryQueue } from '../helpers/inMemoryQueue';
import { closeDb, createAmbulance, createBookingRow, prepareTestDb, resetDb } from '../helpers/testDb';

const app = createApp();

beforeAll(prepareTestDb);
beforeEach(resetDb);
afterAll(closeDb);

const SQS_DOWN: QueuePublisher = { publish: async () => Promise.reject(new Error('SQS unreachable')) };

async function assignedBooking(patientName = 'Kiran Rao') {
  await createAmbulance({ vehicleNumber: 'TS09EA4242', type: 'BLS' });
  const bookingId = await createBookingRow({ patientName });
  expect((await request(app).post(`/api/bookings/${bookingId}/assign`)).status).toBe(StatusCodes.OK);
  return bookingId;
}

async function feed(query = '') {
  const res = await request(app).get(`/api/notifications${query}`);
  expect(res.status).toBe(StatusCodes.OK);
  return res.body.data;
}

/** Receives everything on the queue and lets the consumer process it. */
async function consume(queue: InMemoryQueue) {
  for (const received of await queue.receive()) {
    await processMessage(queue, received);
  }
}

describe('GET /api/notifications', () => {
  it('follows an SMS from the outbox, onto the queue, to sent', async () => {
    const bookingId = await assignedBooking();
    const queue = new InMemoryQueue();

    // Written with the assignment; the relay has not run yet.
    const [waiting] = await feed();
    expect(waiting).toMatchObject({
      bookingId,
      type: 'booking.assigned',
      patientName: 'Kiran Rao',
      to: '98XXXXXX10',
      state: 'in_outbox',
      via: null,
      sentAt: null,
      deliverySeconds: null,
    });
    // The text it will send is shown already.
    expect(waiting.message).toMatch(/^Hi Kiran Rao, ambulance TS09EA4242 \(BLS\) is on the way\./);

    await relayOutboxBatch(queue);
    expect((await feed())[0]).toMatchObject({ state: 'on_queue', sentAt: null });

    await consume(queue);
    const [sent] = await feed();
    expect(sent).toMatchObject({ state: 'sent', via: 'sqs', message: waiting.message });
    expect(new Date(sent.sentAt).getTime()).toBeGreaterThanOrEqual(new Date(sent.createdAt).getTime());
    expect(sent.deliverySeconds).toBeGreaterThanOrEqual(0);
  });

  it('never returns the full phone number', async () => {
    await assignedBooking();
    const res = await request(app).get('/api/notifications');
    expect(JSON.stringify(res.body)).not.toContain('9876543210');
  });

  it('shows retries while SQS is down, then "direct" when the worker sent it itself', async () => {
    await assignedBooking();

    await relayOutboxBatch(SQS_DOWN);
    expect((await feed())[0]).toMatchObject({ state: 'in_outbox', attempts: 1 });

    // 30s later SQS is still down: the relay sends the SMS directly.
    await pool.query(`UPDATE outbox_events SET next_attempt_at = now(), created_at = now() - interval '31 seconds'`);
    await relayOutboxBatch(SQS_DOWN);
    expect((await feed())[0]).toMatchObject({ state: 'sent', via: 'direct' });
  });

  it('shows an event the relay gave up on as failed', async () => {
    await assignedBooking();
    await pool.query(`UPDATE outbox_events SET status = 'failed'`);
    expect((await feed())[0]).toMatchObject({ state: 'failed', sentAt: null });
  });

  it('lists the newest first and respects the limit', async () => {
    const bookingId = await assignedBooking();
    for (const status of ['en_route', 'at_pickup', 'to_hospital', 'completed']) {
      await request(app).patch(`/api/bookings/${bookingId}/status`).send({ status });
    }

    const all = await feed();
    expect(all.map((item: { type: string }) => item.type)).toEqual(['booking.completed', 'booking.assigned']);
    expect(all[0].message).toBe('Hi Kiran Rao, your trip to Test Hospital is complete. Take care. RapidDispatch');
    expect(await feed('?limit=1')).toHaveLength(1);
  });

  it('rejects an invalid limit', async () => {
    const res = await request(app).get('/api/notifications?limit=500');
    expect(res.status).toBe(StatusCodes.BAD_REQUEST);
    expect(res.body.error.details[0].field).toBe('limit');
  });
});
