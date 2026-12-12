import { StatusCodes } from 'http-status-codes';
import request from 'supertest';

import { createApp } from '@/app';
import { pool } from '@/db/pool';

import { closeDb, createAmbulance, createBookingRow, prepareTestDb, resetDb } from '../helpers/testDb';

const app = createApp();

const validBooking = {
  patientName: 'Ravi Kumar',
  phone: '9876543210',
  pickup: { lat: 17.4435, lng: 78.3772 },
  destinationHospital: 'Care Hospital, Banjara Hills',
  priority: 'urgent',
};

beforeAll(prepareTestDb);
beforeEach(resetDb);
afterAll(closeDb);

describe('POST /api/bookings', () => {
  it('creates a requested booking with its first history row', async () => {
    const res = await request(app).post('/api/bookings').send(validBooking);

    expect(res.status).toBe(StatusCodes.CREATED);
    expect(res.headers.location).toBe(`/api/bookings/${res.body.id}`);
    expect(res.body).toMatchObject({
      patientName: 'Ravi Kumar',
      phone: '9876543210',
      pickup: { lat: 17.4435, lng: 78.3772 },
      destinationHospital: 'Care Hospital, Banjara Hills',
      priority: 'urgent',
      status: 'requested',
      ambulance: null,
      etaMinutes: null,
      allowedTransitions: ['cancelled'],
    });

    const history = await pool.query(
      'SELECT from_status, to_status FROM booking_status_history WHERE booking_id = $1',
      [res.body.id],
    );
    expect(history.rows).toEqual([{ from_status: null, to_status: 'requested' }]);
  });

  it('returns ids as plain numbers that increase with each new booking', async () => {
    const first = await request(app).post('/api/bookings').send(validBooking);
    const second = await request(app).post('/api/bookings').send(validBooking);

    expect(typeof first.body.id).toBe('number');
    expect(second.body.id).toBeGreaterThan(first.body.id);
  });

  it('returns 400 with field details and writes nothing when input is invalid', async () => {
    const res = await request(app)
      .post('/api/bookings')
      .send({ ...validBooking, phone: '123', pickup: { lat: 28.6, lng: 78.38 } });

    expect(res.status).toBe(StatusCodes.BAD_REQUEST);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([
        { field: 'phone', issue: 'must be a 10 digit Indian mobile number' },
        expect.objectContaining({ field: 'pickup.lat' }),
      ]),
    );

    const { rows } = await pool.query('SELECT count(*)::int AS n FROM bookings');
    expect(rows[0].n).toBe(0);
  });

  it('rejects a client-supplied status instead of ignoring it', async () => {
    const res = await request(app)
      .post('/api/bookings')
      .send({ ...validBooking, status: 'completed' });
    expect(res.status).toBe(StatusCodes.BAD_REQUEST);
  });
});

describe('GET /api/bookings', () => {
  it('orders by priority (critical first), then oldest first', async () => {
    const t = (min: number) => new Date(Date.UTC(2026, 11, 11, 10, min));
    await createBookingRow({ patientName: 'normal-old', priority: 'normal', createdAt: t(0) });
    await createBookingRow({ patientName: 'critical-new', priority: 'critical', createdAt: t(5) });
    await createBookingRow({ patientName: 'urgent', priority: 'urgent', createdAt: t(2) });
    await createBookingRow({ patientName: 'critical-old', priority: 'critical', createdAt: t(1) });

    const res = await request(app).get('/api/bookings');

    expect(res.status).toBe(StatusCodes.OK);
    expect(res.body.data.map((b: { patientName: string }) => b.patientName)).toEqual([
      'critical-old',
      'critical-new',
      'urgent',
      'normal-old',
    ]);
  });

  it('filters by comma-separated status and by priority', async () => {
    const amb = await createAmbulance();
    await createBookingRow({ patientName: 'req-critical', priority: 'critical' });
    await createBookingRow({ patientName: 'req-normal', priority: 'normal' });
    await createBookingRow({ patientName: 'assigned', status: 'assigned', ambulanceId: amb.id });
    await createBookingRow({ patientName: 'cancelled', status: 'cancelled' });

    const byStatus = await request(app).get('/api/bookings?status=requested,assigned');
    expect(byStatus.body.total).toBe(3);

    const byBoth = await request(app).get('/api/bookings?status=requested&priority=critical');
    expect(byBoth.body.data.map((b: { patientName: string }) => b.patientName)).toEqual(['req-critical']);
  });

  it('active=true returns everything except completed and cancelled', async () => {
    const amb = await createAmbulance();
    await createBookingRow({ status: 'requested' });
    await createBookingRow({ status: 'to_hospital', ambulanceId: amb.id });
    await createBookingRow({ status: 'completed', ambulanceId: amb.id });
    await createBookingRow({ status: 'cancelled' });

    const res = await request(app).get('/api/bookings?active=true');

    expect(res.body.total).toBe(2);
    expect(res.body.data.map((b: { status: string }) => b.status).sort()).toEqual(['requested', 'to_hospital']);
  });

  it('includes the assigned ambulance and allowed moves on each booking', async () => {
    const amb = await createAmbulance({ vehicleNumber: 'TS09EA9999', type: 'ALS' });
    await createBookingRow({ status: 'en_route', ambulanceId: amb.id });

    const res = await request(app).get('/api/bookings');

    expect(res.body.data[0].ambulance).toEqual({ id: amb.id, vehicleNumber: 'TS09EA9999', type: 'ALS' });
    expect(res.body.data[0].allowedTransitions).toEqual(['at_pickup', 'cancelled']);
  });

  it('paginates and reports the total', async () => {
    for (let i = 0; i < 5; i++) {
      await createBookingRow({ patientName: `p${i}`, createdAt: new Date(Date.UTC(2026, 11, 11, 10, i)) });
    }

    const res = await request(app).get('/api/bookings?page=2&limit=2');

    expect(res.body).toMatchObject({ page: 2, limit: 2, total: 5 });
    expect(res.body.data.map((b: { patientName: string }) => b.patientName)).toEqual(['p2', 'p3']);
  });

  it('returns 400 for an invalid filter', async () => {
    const res = await request(app).get('/api/bookings?status=flying&limit=500');
    expect(res.status).toBe(StatusCodes.BAD_REQUEST);
    expect(res.body.error.details.map((d: { field: string }) => d.field).sort()).toEqual(['limit', 'status.0']);
  });
});

describe('GET /api/bookings/:id', () => {
  it('returns the booking with its status history, oldest first', async () => {
    const created = await request(app).post('/api/bookings').send(validBooking);

    const res = await request(app).get(`/api/bookings/${created.body.id}`);

    expect(res.status).toBe(StatusCodes.OK);
    expect(res.body.id).toBe(created.body.id);
    expect(res.body.history).toEqual([{ fromStatus: null, toStatus: 'requested', changedAt: expect.any(String) }]);
  });

  it('returns 404 for an unknown id', async () => {
    const res = await request(app).get('/api/bookings/999999999');
    expect(res.status).toBe(StatusCodes.NOT_FOUND);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('returns 400 for a malformed id instead of a database error', async () => {
    const res = await request(app).get('/api/bookings/not-a-number');
    expect(res.status).toBe(StatusCodes.BAD_REQUEST);
    expect(res.body.error.details).toEqual([
      { field: 'id', issue: 'must be a valid booking id (a positive whole number)' },
    ]);
  });
});
