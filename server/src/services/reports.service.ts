import { pool } from '@/db/pool';
import { BOOKING_STATUSES, type BookingStatus } from '@/domain/types';
import { averageMinutesToPickup, countBookingsByStatus } from '@/queries/reports.db';

export const REPORT_TIMEZONE = 'Asia/Kolkata';

/** Today's date in IST as YYYY-MM-DD ('en-CA' formats dates that way). */
export function todayInIst(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: REPORT_TIMEZONE }).format(now);
}

export type DailySummary = {
  date: string;
  timezone: string;
  totalBookings: number;
  byStatus: Record<BookingStatus, number>;
  averageMinutesRequestedToPickup: number | null;
  /** How many bookings the average is based on (only those that reached the pickup). */
  pickupsMeasured: number;
};

export async function getDailySummary(date: string = todayInIst()): Promise<DailySummary> {
  const [counts, pickup] = await Promise.all([countBookingsByStatus(pool, date), averageMinutesToPickup(pool, date)]);

  // Every status is listed, with 0 when there were none, so clients can render a fixed table.
  const byStatus = Object.fromEntries(BOOKING_STATUSES.map((s) => [s, counts.get(s) ?? 0])) as Record<
    BookingStatus,
    number
  >;
  const totalBookings = Object.values(byStatus).reduce((sum, n) => sum + n, 0);

  return {
    date,
    timezone: REPORT_TIMEZONE,
    totalBookings,
    byStatus,
    averageMinutesRequestedToPickup:
      pickup.averageMinutes === null ? null : Math.round(pickup.averageMinutes * 10) / 10,
    pickupsMeasured: pickup.sampleSize,
  };
}
