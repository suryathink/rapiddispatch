import { StatusCodes } from 'http-status-codes';
import request from 'supertest';

import { createApp } from '@/app';
import { pool } from '@/db/pool';

import { closeDb, createAmbulance, createBookingRow, prepareTestDb, resetDb } from '../helpers/testDb';

const app = createApp();

// Pickup at Hitech City. "near" is ~0.5 km away, "far" is ~8 km away (Banjara Hills).
const PICKUP = { pickupLat: 17.4435, pickupLng: 78.3772 };
const NEAR = { lat: 17.4475, lng: 78.38 };
const FAR = { lat: 17.4156, lng: 78.4347 };

beforeAll(prepareTestDb);
beforeEach(resetDb);
afterAll(closeDb);

async function assign(bookingId: string) {
  return request(app).post(`/api/bookings/${bookingId}/assign`);
}

describe('POST /api/bookings/:id/assign: which ambulance is chosen', () => {
  it('critical: sends an ALS even when a BLS is closer', async () => {
    await createAmbulance({ vehicleNumber: 'BLS-NEAR', type: 'BLS', ...NEAR });
    await createAmbulance({ vehicleNumber: 'ALS-FAR', type: 'ALS', ...FAR });
    const bookingId = await createBookingRow({ priority: 'critical', ...PICKUP });

    const res = await assign(bookingId);

    expect(res.status).toBe(StatusCodes.OK);
    expect(res.body.ambulance.vehicleNumber).toBe('ALS-FAR');
  });

  it('critical: falls back to the nearest BLS when no ALS is free', async () => {
    await createAmbulance({ vehicleNumber: 'ALS-BUSY', type: 'ALS', status: 'busy', ...NEAR });
    await createAmbulance({ vehicleNumber: 'BLS-FAR', type: 'BLS', ...FAR });
    const bookingId = await createBookingRow({ priority: 'critical', ...PICKUP });

    const res = await assign(bookingId);

    expect(res.status).toBe(StatusCodes.OK);
    expect(res.body.ambulance.vehicleNumber).toBe('BLS-FAR');
  });

  it.each(['urgent', 'normal'] as const)('%s: prefers a BLS (keeps ALS free for critical calls)', async (priority) => {
    await createAmbulance({ vehicleNumber: 'ALS-NEAR', type: 'ALS', ...NEAR });
    await createAmbulance({ vehicleNumber: 'BLS-FAR', type: 'BLS', ...FAR });
    const bookingId = await createBookingRow({ priority, ...PICKUP });

    const res = await assign(bookingId);

    expect(res.body.ambulance.vehicleNumber).toBe('BLS-FAR');
  });

  it('non-critical: falls back to an ALS when no BLS is free', async () => {
    await createAmbulance({ vehicleNumber: 'ALS-ONLY', type: 'ALS', ...FAR });
    const bookingId = await createBookingRow({ priority: 'normal', ...PICKUP });

    const res = await assign(bookingId);

    expect(res.body.ambulance.vehicleNumber).toBe('ALS-ONLY');
  });

  it('picks the nearest of the preferred type and never a busy one', async () => {
    await createAmbulance({
      vehicleNumber: 'ALS-BUSY-NEAREST',
      type: 'ALS',
      status: 'busy',
      lat: 17.4436,
      lng: 78.3773,
    });
    await createAmbulance({ vehicleNumber: 'ALS-FAR', type: 'ALS', ...FAR });
    await createAmbulance({ vehicleNumber: 'ALS-NEAR', type: 'ALS', ...NEAR });
    const bookingId = await createBookingRow({ priority: 'critical', ...PICKUP });

    const res = await assign(bookingId);

    expect(res.body.ambulance.vehicleNumber).toBe('ALS-NEAR');
  });
});

describe('POST /api/bookings/:id/assign: effects and errors', () => {
  it('assigns the booking, marks the ambulance busy, sets an ETA and records history', async () => {
    const amb = await createAmbulance({ type: 'ALS', ...FAR });
    const bookingId = await createBookingRow({ priority: 'critical', ...PICKUP });

    const res = await assign(bookingId);

    expect(res.status).toBe(StatusCodes.OK);
    expect(res.body).toMatchObject({
      id: bookingId,
      status: 'assigned',
      ambulance: { id: amb.id, type: 'ALS' },
      allowedTransitions: ['en_route', 'cancelled'],
    });
    // ~6.4 km straight line at 30 km/h ≈ 13 min.
    expect(res.body.etaMinutes).toBeGreaterThanOrEqual(12);
    expect(res.body.etaMinutes).toBeLessThanOrEqual(14);

    const ambulance = await pool.query('SELECT status FROM ambulances WHERE id = $1', [amb.id]);
    expect(ambulance.rows[0].status).toBe('busy');

    const history = await pool.query(
      'SELECT from_status, to_status FROM booking_status_history WHERE booking_id = $1 ORDER BY id',
      [bookingId],
    );
    expect(history.rows).toEqual([{ from_status: 'requested', to_status: 'assigned' }]);
  });

  it('returns 409 NO_AMBULANCE_AVAILABLE and changes nothing when every ambulance is busy', async () => {
    await createAmbulance({ status: 'busy' });
    const bookingId = await createBookingRow();

    const res = await assign(bookingId);

    expect(res.status).toBe(StatusCodes.CONFLICT);
    expect(res.body.error.code).toBe('NO_AMBULANCE_AVAILABLE');
    const booking = await pool.query('SELECT status, ambulance_id FROM bookings WHERE id = $1', [bookingId]);
    expect(booking.rows[0]).toEqual({ status: 'requested', ambulance_id: null });
  });

  it.each(['en_route', 'cancelled', 'completed'] as const)(
    'returns 409 BOOKING_NOT_ASSIGNABLE for a %s booking',
    async (status) => {
      const amb = await createAmbulance({ status: 'busy' });
      await createAmbulance(); // a free one exists, so the 409 is about the booking, not supply
      const bookingId = await createBookingRow({ status, ambulanceId: status === 'cancelled' ? null : amb.id });

      const res = await assign(bookingId);

      expect(res.status).toBe(StatusCodes.CONFLICT);
      expect(res.body.error.code).toBe('BOOKING_NOT_ASSIGNABLE');
    },
  );

  it('returns 404 for an unknown booking and 400 for a malformed id', async () => {
    expect((await assign('3f0b8f9e-2a8e-4c1e-9d3b-5b0f6f7a1c2d')).status).toBe(StatusCodes.NOT_FOUND);
    expect((await assign('nope')).status).toBe(StatusCodes.BAD_REQUEST);
  });
});
