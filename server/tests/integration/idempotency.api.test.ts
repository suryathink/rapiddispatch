import { setTimeout as sleep } from 'node:timers/promises';

import { StatusCodes } from 'http-status-codes';
import request from 'supertest';

import { createApp } from '@/app';
import { pool } from '@/db/pool';
import { bookingRequestHash } from '@/services/bookings.service';
import type { CreateBookingInput } from '@/validation/bookings.schema';

import { postBooking } from '../helpers/api';
import { InMemoryQueue } from '../helpers/inMemoryQueue';
import { closeDb, prepareTestDb, resetDb } from '../helpers/testDb';

const app = createApp(new InMemoryQueue());

const booking = {
  patientName: 'Ravi Kumar',
  phone: '9876543210',
  pickup: { lat: 17.4435, lng: 78.3772 },
  destinationHospital: 'Care Hospitals, Banjara Hills',
  priority: 'critical',
};

const KEY = '6f1c2a9e-1b7d-4c3e-9a51-2d8f0e4b7c61';

beforeAll(prepareTestDb);
beforeEach(resetDb);
afterAll(closeDb);

function create(body: object, key: string) {
  return postBooking(app, body, key);
}

async function bookingCount(): Promise<number> {
  const { rows } = await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM bookings');
  return rows[0]!.n;
}

describe('POST /api/bookings with an Idempotency-Key', () => {
  it('a retry with the same key returns the same booking (200, replayed) and creates nothing new', async () => {
    const first = await create(booking, KEY);
    const retry = await create(booking, KEY);

    expect(first.status).toBe(StatusCodes.CREATED);
    expect(first.headers['idempotent-replayed']).toBeUndefined();
    expect(retry.status).toBe(StatusCodes.OK);
    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.body.id).toBe(first.body.id);
    expect(await bookingCount()).toBe(1);

    // Only one history row too: the retry wrote nothing.
    const { rows } = await pool.query('SELECT 1 FROM booking_status_history WHERE booking_id = $1', [first.body.id]);
    expect(rows).toHaveLength(1);
  });

  it('copies of the same request arriving at the same moment create exactly one booking', async () => {
    const responses = await Promise.all(Array.from({ length: 5 }, () => create(booking, KEY)));

    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([StatusCodes.OK, StatusCodes.OK, StatusCodes.OK, StatusCodes.OK, StatusCodes.CREATED]);
    expect(new Set(responses.map((r) => r.body.id)).size).toBe(1);
    expect(await bookingCount()).toBe(1);
  });

  it('a request racing an identical in-flight one waits for it, then returns its booking', async () => {
    // Another request with the same key has inserted its booking but not committed yet.
    const other = await pool.connect();
    try {
      await other.query('BEGIN');
      const { rows } = await other.query<{ id: number }>(
        `INSERT INTO bookings
           (patient_name, phone, pickup_lat, pickup_lng, destination_hospital, priority, idempotency_key, request_hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [
          booking.patientName,
          booking.phone,
          booking.pickup.lat,
          booking.pickup.lng,
          booking.destinationHospital,
          booking.priority,
          KEY,
          bookingRequestHash(booking as CreateBookingInput),
        ],
      );

      // Our request does not see the uncommitted row, so it tries to insert and blocks on the UNIQUE key.
      const pending = create(booking, KEY).then((res) => res);
      await sleep(500);
      await other.query('COMMIT');

      // Its insert then fails with 23505, and it must answer with the other request's booking.
      const res = await pending;
      expect(res.status).toBe(StatusCodes.OK);
      expect(res.headers['idempotent-replayed']).toBe('true');
      expect(res.body.id).toBe(rows[0]!.id);
      expect(await bookingCount()).toBe(1);
    } finally {
      other.release();
    }
  });

  it('rejects the same key with a different booking (422) and keeps the original untouched', async () => {
    const first = await create(booking, KEY);
    const other = await create({ ...booking, patientName: 'Someone Else' }, KEY);

    expect(other.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
    expect(other.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await bookingCount()).toBe(1);

    const stored = await request(app).get(`/api/bookings/${first.body.id}`);
    expect(stored.body.patientName).toBe('Ravi Kumar');
  });

  it('treats differently formatted but identical input as the same request (hash uses validated values)', async () => {
    const first = await create(booking, KEY);
    const retry = await create({ ...booking, patientName: '  Ravi Kumar  ' }, KEY);

    expect(retry.status).toBe(StatusCodes.OK);
    expect(retry.body.id).toBe(first.body.id);
  });

  it('different keys create different bookings, even with identical details', async () => {
    const a = await create(booking, KEY);
    const b = await create(booking, 'another-key-1234');

    expect(a.status).toBe(StatusCodes.CREATED);
    expect(b.status).toBe(StatusCodes.CREATED);
    expect(b.body.id).not.toBe(a.body.id);
  });

  it('rejects a request without a key (400) and creates nothing', async () => {
    const res = await request(app).post('/api/bookings').send(booking);

    expect(res.status).toBe(StatusCodes.BAD_REQUEST);
    expect(res.body.error.details).toEqual([
      { field: 'Idempotency-Key', issue: 'is required (one per booking attempt, e.g. a UUID)' },
    ]);
    expect(await bookingCount()).toBe(0);
  });

  it.each([
    ['too short', 'abc'],
    ['bad characters', 'key with spaces!!'],
    ['too long', 'k'.repeat(101)],
  ])('rejects a malformed key (%s) with 400 before creating anything', async (_label, key) => {
    const res = await create(booking, key);

    expect(res.status).toBe(StatusCodes.BAD_REQUEST);
    expect(res.body.error.details[0].field).toBe('Idempotency-Key');
    expect(await bookingCount()).toBe(0);
  });

  it('lets the browser read Idempotent-Replayed across origins (CORS exposes it)', async () => {
    const res = await create(booking, KEY).set('Origin', 'http://localhost:5173');
    expect(res.headers['access-control-expose-headers']).toContain('Idempotent-Replayed');
  });
});
