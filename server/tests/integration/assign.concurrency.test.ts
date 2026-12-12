import { StatusCodes } from 'http-status-codes';
import request from 'supertest';

import { createApp } from '@/app';
import { pool } from '@/db/pool';

import { closeDb, createAmbulance, createBookingRow, prepareTestDb, resetDb } from '../helpers/testDb';

// These tests fire real HTTP requests in parallel, so their transactions genuinely overlap
// in Postgres. They check the guarantee the brief asks for: one ambulance is never on two bookings.

const app = createApp();

beforeAll(prepareTestDb);
beforeEach(resetDb);
afterAll(closeDb);

function assign(bookingId: string) {
  return request(app).post(`/api/bookings/${bookingId}/assign`);
}

async function activeBookingsFor(ambulanceId: string): Promise<number> {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n FROM bookings
     WHERE ambulance_id = $1 AND status IN ('assigned', 'en_route', 'at_pickup', 'to_hospital')`,
    [ambulanceId],
  );
  return rows[0].n;
}

describe('concurrent assignment', () => {
  it('1 free ambulance, 5 bookings assigned at once: exactly one wins', async () => {
    const amb = await createAmbulance();
    const bookingIds = await Promise.all(Array.from({ length: 5 }, () => createBookingRow()));

    const responses = await Promise.all(bookingIds.map(assign));

    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([
      StatusCodes.OK,
      StatusCodes.CONFLICT,
      StatusCodes.CONFLICT,
      StatusCodes.CONFLICT,
      StatusCodes.CONFLICT,
    ]);
    for (const r of responses.filter((r) => r.status === StatusCodes.CONFLICT)) {
      expect(r.body.error.code).toBe('NO_AMBULANCE_AVAILABLE');
    }

    expect(await activeBookingsFor(amb.id)).toBe(1);
    const ambulance = await pool.query('SELECT status FROM ambulances WHERE id = $1', [amb.id]);
    expect(ambulance.rows[0].status).toBe('busy');
  });

  it('the same booking assigned twice at once: one 200, one 409, only one ambulance used', async () => {
    await createAmbulance();
    await createAmbulance();
    const bookingId = await createBookingRow();

    const [a, b] = await Promise.all([assign(bookingId), assign(bookingId)]);

    expect([a.status, b.status].sort()).toEqual([StatusCodes.OK, StatusCodes.CONFLICT]);
    expect([a, b].find((r) => r.status === StatusCodes.CONFLICT)!.body.error.code).toBe('BOOKING_NOT_ASSIGNABLE');

    const busy = await pool.query(`SELECT count(*)::int AS n FROM ambulances WHERE status = 'busy'`);
    expect(busy.rows[0].n).toBe(1);
    const history = await pool.query(
      `SELECT count(*)::int AS n FROM booking_status_history WHERE booking_id = $1 AND to_status = 'assigned'`,
      [bookingId],
    );
    expect(history.rows[0].n).toBe(1);
  });

  it('3 ambulances, 3 bookings at once: all succeed with 3 different ambulances', async () => {
    // All three bookings would pick the same "nearest" ambulance. SKIP LOCKED makes the
    // others move on to the next one instead of failing or waiting.
    await createAmbulance({ lat: 17.44, lng: 78.38 });
    await createAmbulance({ lat: 17.45, lng: 78.39 });
    await createAmbulance({ lat: 17.46, lng: 78.4 });
    const bookingIds = await Promise.all(Array.from({ length: 3 }, () => createBookingRow()));

    const responses = await Promise.all(bookingIds.map(assign));

    expect(responses.map((r) => r.status)).toEqual([StatusCodes.OK, StatusCodes.OK, StatusCodes.OK]);
    const ambulanceIds = new Set(responses.map((r) => r.body.ambulance.id));
    expect(ambulanceIds.size).toBe(3);
  });
});
