import { StatusCodes } from 'http-status-codes';
import request from 'supertest';

import { createApp } from '@/app';

import { closeDb, createAmbulance, createBookingRow, prepareTestDb, resetDb } from '../helpers/testDb';

const app = createApp();

beforeAll(prepareTestDb);
beforeEach(resetDb);
afterAll(closeDb);

describe('GET /api/ambulances', () => {
  it('lists every ambulance with its location and status, ordered by vehicle number', async () => {
    await createAmbulance({ vehicleNumber: 'TS09EA0002', type: 'BLS', lat: 17.4, lng: 78.4 });
    await createAmbulance({ vehicleNumber: 'TS09EA0001', type: 'ALS', lat: 17.45, lng: 78.35 });

    const res = await request(app).get('/api/ambulances');

    expect(res.status).toBe(StatusCodes.OK);
    expect(res.body.data).toEqual([
      expect.objectContaining({
        vehicleNumber: 'TS09EA0001',
        type: 'ALS',
        location: { lat: 17.45, lng: 78.35 },
        status: 'available',
        activeBookingId: null,
      }),
      expect.objectContaining({ vehicleNumber: 'TS09EA0002', type: 'BLS' }),
    ]);
  });

  it('filters by status and shows the active booking of a busy ambulance', async () => {
    const busy = await createAmbulance({ status: 'busy' });
    await createAmbulance({ status: 'available' });
    // A finished booking on the same ambulance must not be reported as its active booking.
    await createBookingRow({ status: 'completed', ambulanceId: busy.id });
    const activeId = await createBookingRow({ status: 'en_route', ambulanceId: busy.id });

    const res = await request(app).get('/api/ambulances?status=busy');

    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ id: busy.id, status: 'busy', activeBookingId: activeId });
  });

  it('returns 400 for an unknown status', async () => {
    const res = await request(app).get('/api/ambulances?status=sleeping');
    expect(res.status).toBe(StatusCodes.BAD_REQUEST);
    expect(res.body.error.details).toEqual([{ field: 'status', issue: 'must be one of available, busy' }]);
  });
});
