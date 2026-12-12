import { StatusCodes } from 'http-status-codes';
import request from 'supertest';

import { createApp } from '@/app';
import { pool } from '@/db/pool';
import type { BookingStatus } from '@/domain/types';
import { todayInIst } from '@/services/reports.service';

import { closeDb, createAmbulance, createBookingRow, prepareTestDb, resetDb } from '../helpers/testDb';

const app = createApp();

beforeAll(prepareTestDb);
beforeEach(resetDb);
afterAll(closeDb);

/** Writes status history rows with explicit timestamps: [toStatus, minutes after `start`]. */
async function writeHistory(bookingId: string, start: Date, steps: [BookingStatus, number][]) {
  let from: BookingStatus | null = null;
  for (const [to, minutes] of steps) {
    await pool.query(
      'INSERT INTO booking_status_history (booking_id, from_status, to_status, changed_at) VALUES ($1, $2, $3, $4)',
      [bookingId, from, to, new Date(start.getTime() + minutes * 60_000)],
    );
    from = to;
  }
}

function summary(date?: string) {
  return request(app).get(`/api/reports/daily-summary${date ? `?date=${date}` : ''}`);
}

describe('GET /api/reports/daily-summary', () => {
  it('counts bookings per status for the IST day, listing every status', async () => {
    const amb = await createAmbulance();
    const noonIst = new Date('2026-12-11T06:30:00Z'); // 12:00 IST
    await createBookingRow({ status: 'requested', createdAt: noonIst });
    await createBookingRow({ status: 'requested', createdAt: noonIst });
    await createBookingRow({ status: 'completed', ambulanceId: amb.id, createdAt: noonIst });
    await createBookingRow({ status: 'cancelled', createdAt: noonIst });

    const res = await summary('2026-12-11');

    expect(res.status).toBe(StatusCodes.OK);
    expect(res.body).toMatchObject({
      date: '2026-12-11',
      timezone: 'Asia/Kolkata',
      totalBookings: 4,
      byStatus: {
        requested: 2,
        assigned: 0,
        en_route: 0,
        at_pickup: 0,
        to_hospital: 0,
        completed: 1,
        cancelled: 1,
      },
    });
  });

  it('uses IST day boundaries, not UTC', async () => {
    // 18:29 UTC on Dec 10 is 23:59 IST on Dec 10; 18:31 UTC is 00:01 IST on Dec 11.
    await createBookingRow({ patientName: 'late Dec 10', createdAt: new Date('2026-12-10T18:29:00Z') });
    await createBookingRow({ patientName: 'early Dec 11', createdAt: new Date('2026-12-10T18:31:00Z') });

    expect((await summary('2026-12-10')).body.totalBookings).toBe(1);
    expect((await summary('2026-12-11')).body.totalBookings).toBe(1);
  });

  it('averages requested → at_pickup over bookings that reached the pickup', async () => {
    const amb1 = await createAmbulance();
    const amb2 = await createAmbulance();
    const start = new Date('2026-12-11T05:00:00Z');

    const fast = await createBookingRow({ status: 'at_pickup', ambulanceId: amb1.id, createdAt: start });
    await writeHistory(fast, start, [
      ['requested', 0],
      ['assigned', 2],
      ['en_route', 3],
      ['at_pickup', 10],
    ]);

    const slow = await createBookingRow({ status: 'completed', ambulanceId: amb2.id, createdAt: start });
    await writeHistory(slow, start, [
      ['requested', 0],
      ['assigned', 5],
      ['en_route', 6],
      ['at_pickup', 21],
      ['to_hospital', 25],
      ['completed', 50],
    ]);

    // Never reached the pickup: must not count toward the average.
    const cancelled = await createBookingRow({ status: 'cancelled', createdAt: start });
    await writeHistory(cancelled, start, [
      ['requested', 0],
      ['cancelled', 90],
    ]);

    const res = await summary('2026-12-11');

    expect(res.body.averageMinutesRequestedToPickup).toBe(15.5); // (10 + 21) / 2
    expect(res.body.pickupsMeasured).toBe(2);
  });

  it('returns zeros and a null average for a day with no bookings', async () => {
    const res = await summary('2026-01-01');

    expect(res.status).toBe(StatusCodes.OK);
    expect(res.body).toMatchObject({ totalBookings: 0, averageMinutesRequestedToPickup: null, pickupsMeasured: 0 });
  });

  it('defaults to today in IST', async () => {
    await createBookingRow(); // created now

    const res = await summary();

    expect(res.body.date).toBe(todayInIst());
    expect(res.body.totalBookings).toBe(1);
  });

  it.each(['2026-02-30', '11-12-2026', 'yesterday'])('returns 400 for date=%s', async (date) => {
    const res = await summary(date);
    expect(res.status).toBe(StatusCodes.BAD_REQUEST);
    expect(res.body.error.details[0].field).toBe('date');
  });
});

describe('todayInIst', () => {
  it('rolls over at midnight IST, not midnight UTC', () => {
    expect(todayInIst(new Date('2026-12-10T18:29:00Z'))).toBe('2026-12-10');
    expect(todayInIst(new Date('2026-12-10T18:31:00Z'))).toBe('2026-12-11');
  });
});
