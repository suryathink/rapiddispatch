import { StatusCodes } from 'http-status-codes';
import request from 'supertest';

import { createApp } from '@/app';
import { pool } from '@/db/pool';
import type { QueueMessage } from '@/domain/events';
import type { QueuePublisher } from '@/queue';
import { processMessage } from '@/workers/notificationConsumer';
import { type RelayResult, relayOutboxBatch } from '@/workers/outboxRelay';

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

const SQS_DOWN: QueuePublisher = { publish: async () => Promise.reject(new Error('SQS unreachable')) };

/** A relay result with zeros except the given counts. */
function result(counts: Partial<RelayResult>): RelayResult {
  return { claimed: 0, published: 0, sentDirectly: 0, retried: 0, failed: 0, ...counts };
}

/** Simulates time passing: makes every pending event due now, and `ageSeconds` old. */
async function ageEvents(ageSeconds: number) {
  await pool.query(`UPDATE outbox_events SET next_attempt_at = now(), created_at = now() - make_interval(secs => $1)`, [
    ageSeconds,
  ]);
}

describe('relayOutboxBatch', () => {
  it('publishes pending events in order, marks them published, and does not republish', async () => {
    const first = await assignedBooking();
    await request(app).patch(`/api/bookings/${first}/status`).send({ status: 'cancelled' });
    const second = await createBookingRow();
    await request(app).post(`/api/bookings/${second}/assign`);
    const queue = new InMemoryQueue();

    expect(await relayOutboxBatch(queue)).toEqual(result({ claimed: 2, published: 2 }));
    expect(await relayOutboxBatch(queue)).toEqual(result({}));

    expect(queue.published.map((m) => m.payload.bookingId)).toEqual([first, second]);
    expect(queue.published[0]).toMatchObject({
      type: 'booking.assigned',
      eventId: expect.any(String),
      occurredAt: expect.any(String),
    });
    const rows = await outboxRows();
    expect(rows.every((r) => r.status === 'published' && r.published_at !== null)).toBe(true);
  });

  it('after a failed publish, waits before retrying, then publishes once SQS is back', async () => {
    await assignedBooking();

    expect(await relayOutboxBatch(SQS_DOWN)).toEqual(result({ claimed: 1, retried: 1 }));
    expect((await outboxRows())[0]).toMatchObject({ status: 'pending', attempts: 1, last_error: 'SQS unreachable' });

    // Not due yet: the next run skips it instead of hammering SQS.
    const queue = new InMemoryQueue();
    expect(await relayOutboxBatch(queue)).toEqual(result({}));

    // Once the wait is over and SQS is back, it is published.
    await ageEvents(5);
    expect(await relayOutboxBatch(queue)).toEqual(result({ claimed: 1, published: 1 }));
    expect((await outboxRows())[0]).toMatchObject({ status: 'published', last_error: null });
  });

  it('schedules each retry further away (1s, 2s, 4s …)', async () => {
    await assignedBooking();
    const gaps: number[] = [];

    for (let i = 0; i < 4; i++) {
      await pool.query('UPDATE outbox_events SET next_attempt_at = now()'); // due now, but still young
      await relayOutboxBatch(SQS_DOWN);
      const { rows } = await pool.query(
        'SELECT round(extract(epoch FROM next_attempt_at - now()))::int AS gap FROM outbox_events',
      );
      gaps.push(rows[0].gap);
    }

    expect(gaps).toEqual([1, 2, 4, 8]);
  });

  it('if SQS is still down after 30s, the worker sends the SMS directly, exactly once', async () => {
    const bookingId = await assignedBooking();
    await relayOutboxBatch(SQS_DOWN);
    await ageEvents(31);

    expect(await relayOutboxBatch(SQS_DOWN)).toEqual(result({ claimed: 1, sentDirectly: 1 }));

    expect((await outboxRows())[0]).toMatchObject({ status: 'sent_directly', last_error: 'SQS unreachable' });
    const sms = await pool.query('SELECT booking_id FROM notifications');
    expect(sms.rows).toEqual([{ booking_id: bookingId }]);
    // Done: it is not retried or published later.
    await ageEvents(31);
    expect(await relayOutboxBatch(new InMemoryQueue())).toEqual(result({}));
  });

  it('if SQS delivers the event after it was sent directly, the patient still gets one SMS', async () => {
    await assignedBooking();
    // The publish actually reached SQS but the reply was lost, so the relay counts it as a failure.
    const queue = new InMemoryQueue();
    const flaky: QueuePublisher = {
      publish: async (message) => {
        await queue.publish(message);
        throw new Error('timeout waiting for SQS response');
      },
    };
    await ageEvents(31);
    await relayOutboxBatch(flaky); // sends directly

    const [received] = await queue.receive();
    expect(await processMessage(queue, received!)).toBe('duplicate');
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM notifications');
    expect(rows[0].n).toBe(1);
  });

  it('gives up after 24 hours (by then the direct send has failed for a day too) and marks it failed', async () => {
    await assignedBooking();
    await ageEvents(24 * 60 * 60);

    expect(await relayOutboxBatch(SQS_DOWN)).toEqual(result({ claimed: 1, failed: 1 }));

    expect((await outboxRows())[0]).toMatchObject({ status: 'failed', last_error: 'SQS unreachable' });
    // A failed event is no longer picked up.
    await ageEvents(24 * 60 * 60);
    expect(await relayOutboxBatch(new InMemoryQueue())).toEqual(result({}));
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
