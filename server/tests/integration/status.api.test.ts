import { StatusCodes } from 'http-status-codes';
import request from 'supertest';

import { createApp } from '@/app';
import { pool } from '@/db/pool';
import type { BookingStatus } from '@/domain/types';

import { postBooking } from '../helpers/api';
import { closeDb, createAmbulance, createBookingRow, prepareTestDb, resetDb } from '../helpers/testDb';

const app = createApp();

beforeAll(prepareTestDb);
beforeEach(resetDb);
afterAll(closeDb);

function moveTo(bookingId: string, status: string) {
  return request(app).patch(`/api/bookings/${bookingId}/status`).send({ status });
}

async function ambulanceStatus(id: string): Promise<string> {
  const { rows } = await pool.query('SELECT status FROM ambulances WHERE id = $1', [id]);
  return rows[0].status;
}

/** A booking already in `status`, holding a busy ambulance (as the assign flow would leave it). */
async function bookingIn(status: BookingStatus) {
  const ambulance = await createAmbulance({ status: 'busy' });
  const bookingId = await createBookingRow({ status, ambulanceId: ambulance.id });
  return { bookingId, ambulanceId: ambulance.id };
}

describe('PATCH /api/bookings/:id/status: full lifecycle', () => {
  it('requested → completed through the API frees the ambulance and records every step', async () => {
    const ambulance = await createAmbulance();
    const created = await postBooking(app, {
      patientName: 'Lakshmi Devi',
      phone: '9123456780',
      pickup: { lat: 17.385, lng: 78.4867 },
      destinationHospital: 'Osmania General Hospital',
      priority: 'urgent',
    });
    const id: string = created.body.id;

    expect((await request(app).post(`/api/bookings/${id}/assign`)).status).toBe(StatusCodes.OK);
    expect(await ambulanceStatus(ambulance.id)).toBe('busy');

    for (const next of ['en_route', 'at_pickup', 'to_hospital'] as const) {
      const res = await moveTo(id, next);
      expect(res.status).toBe(StatusCodes.OK);
      expect(res.body.status).toBe(next);
      expect(await ambulanceStatus(ambulance.id)).toBe('busy');
    }

    const done = await moveTo(id, 'completed');
    expect(done.status).toBe(StatusCodes.OK);
    expect(done.body).toMatchObject({ status: 'completed', allowedTransitions: [] });
    expect(await ambulanceStatus(ambulance.id)).toBe('available');

    const detail = await request(app).get(`/api/bookings/${id}`);
    expect(
      detail.body.history.map((h: { fromStatus: string | null; toStatus: string }) => [h.fromStatus, h.toStatus]),
    ).toEqual([
      [null, 'requested'],
      ['requested', 'assigned'],
      ['assigned', 'en_route'],
      ['en_route', 'at_pickup'],
      ['at_pickup', 'to_hospital'],
      ['to_hospital', 'completed'],
    ]);
  });

  it('a freed ambulance can be assigned to the next booking', async () => {
    const { bookingId, ambulanceId } = await bookingIn('to_hospital');
    await moveTo(bookingId, 'completed');

    const next = await createBookingRow();
    const res = await request(app).post(`/api/bookings/${next}/assign`);

    expect(res.status).toBe(StatusCodes.OK);
    expect(res.body.ambulance.id).toBe(ambulanceId);
  });
});

describe('PATCH /api/bookings/:id/status: cancelling', () => {
  it.each(['assigned', 'en_route', 'at_pickup'] as const)('cancelling from %s frees the ambulance', async (status) => {
    const { bookingId, ambulanceId } = await bookingIn(status);

    const res = await moveTo(bookingId, 'cancelled');

    expect(res.status).toBe(StatusCodes.OK);
    expect(res.body.status).toBe('cancelled');
    expect(await ambulanceStatus(ambulanceId)).toBe('available');
  });

  it('cancelling a requested booking works (no ambulance to free)', async () => {
    const bookingId = await createBookingRow();

    const res = await moveTo(bookingId, 'cancelled');

    expect(res.status).toBe(StatusCodes.OK);
    expect(res.body).toMatchObject({ status: 'cancelled', ambulance: null });
  });

  it('cancelling from to_hospital is rejected with 409 and the ambulance stays busy', async () => {
    const { bookingId, ambulanceId } = await bookingIn('to_hospital');

    const res = await moveTo(bookingId, 'cancelled');

    expect(res.status).toBe(StatusCodes.CONFLICT);
    expect(res.body.error).toMatchObject({
      code: 'INVALID_TRANSITION',
      message: 'Cannot move booking from to_hospital to cancelled. Allowed: completed.',
    });
    expect(await ambulanceStatus(ambulanceId)).toBe('busy');
  });
});

describe('PATCH /api/bookings/:id/status: rejected moves', () => {
  it.each([
    ['assigned', 'at_pickup'], // skipping a step
    ['at_pickup', 'en_route'], // going backwards
    ['to_hospital', 'at_pickup'], // going backwards after the patient is on board
    ['en_route', 'en_route'], // staying in place
  ] as const)('%s → %s returns 409 and changes nothing', async (from, to) => {
    const { bookingId } = await bookingIn(from);

    const res = await moveTo(bookingId, to);

    expect(res.status).toBe(StatusCodes.CONFLICT);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
    const { rows } = await pool.query('SELECT status FROM bookings WHERE id = $1', [bookingId]);
    expect(rows[0].status).toBe(from);
    const history = await pool.query('SELECT count(*)::int AS n FROM booking_status_history WHERE booking_id = $1', [
      bookingId,
    ]);
    expect(history.rows[0].n).toBe(0);
  });

  it.each(['completed', 'cancelled'] as const)('nothing can leave the final status %s', async (status) => {
    const bookingId = await createBookingRow({
      status,
      ambulanceId: status === 'completed' ? (await createAmbulance()).id : null,
    });

    const res = await moveTo(bookingId, 'en_route');

    expect(res.status).toBe(StatusCodes.CONFLICT);
    expect(res.body.error.message).toBe(`Cannot move booking from ${status} to en_route. ${status} is a final status.`);
  });

  it('setting assigned through PATCH is rejected and points to the assign endpoint', async () => {
    await createAmbulance();
    const bookingId = await createBookingRow();

    const res = await moveTo(bookingId, 'assigned');

    expect(res.status).toBe(StatusCodes.CONFLICT);
    expect(res.body.error.message).toBe(`Use POST /api/bookings/${bookingId}/assign to assign an ambulance`);
  });

  it('returns 400 for an unknown status or missing body, 404 for an unknown booking', async () => {
    const bookingId = await createBookingRow();
    expect((await moveTo(bookingId, 'flying')).status).toBe(StatusCodes.BAD_REQUEST);
    expect((await request(app).patch(`/api/bookings/${bookingId}/status`).send({})).status).toBe(
      StatusCodes.BAD_REQUEST,
    );
    expect((await moveTo('999999999', 'cancelled')).status).toBe(StatusCodes.NOT_FOUND);
  });
});

describe('PATCH /api/bookings/:id/status: concurrent requests', () => {
  it('cancel and en_route at the same time leave a consistent history', async () => {
    const { bookingId } = await bookingIn('assigned');

    const [a, b] = await Promise.all([moveTo(bookingId, 'en_route'), moveTo(bookingId, 'cancelled')]);

    // Whichever commits first wins. If en_route wins, cancel is still valid afterwards (both 200).
    // If cancel wins, en_route must then be rejected. Either way the history is consistent.
    const { rows } = await pool.query(
      'SELECT from_status, to_status FROM booking_status_history WHERE booking_id = $1 ORDER BY id',
      [bookingId],
    );
    if (a.status === StatusCodes.OK && b.status === StatusCodes.OK) {
      expect(rows).toEqual([
        { from_status: 'assigned', to_status: 'en_route' },
        { from_status: 'en_route', to_status: 'cancelled' },
      ]);
    } else {
      expect([a.status, b.status].sort()).toEqual([StatusCodes.OK, StatusCodes.CONFLICT]);
      expect(rows).toEqual([{ from_status: 'assigned', to_status: 'cancelled' }]);
    }
  });

  it('a double click on the same move: one 200, one 409, one history row', async () => {
    const { bookingId } = await bookingIn('en_route');

    const [a, b] = await Promise.all([moveTo(bookingId, 'at_pickup'), moveTo(bookingId, 'at_pickup')]);

    expect([a.status, b.status].sort()).toEqual([StatusCodes.OK, StatusCodes.CONFLICT]);
    const history = await pool.query(
      `SELECT count(*)::int AS n FROM booking_status_history WHERE booking_id = $1 AND to_status = 'at_pickup'`,
      [bookingId],
    );
    expect(history.rows[0].n).toBe(1);
  });
});
