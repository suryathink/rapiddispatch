import type { Db } from '@/db/pool';
import type { BookingStatus } from '@/domain/types';

// The service operates in Hyderabad, so a "day" is a calendar day in IST, not UTC.
// `'2026-12-11'::timestamp AT TIME ZONE 'Asia/Kolkata'` is the instant midnight IST begins;
// filtering created_at by that range (instead of converting every row's created_at) lets
// Postgres use an index on created_at if one is added later.
const CREATED_ON_IST_DAY = `
  b.created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Kolkata')
  AND b.created_at < (($1::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
`;

/** Number of bookings per status, for bookings created on the given IST date. */
export async function countBookingsByStatus(db: Db, date: string): Promise<Map<BookingStatus, number>> {
  const { rows } = await db.query<{ status: BookingStatus; count: number }>(
    `SELECT b.status, count(*)::int AS count
     FROM bookings b
     WHERE ${CREATED_ON_IST_DAY}
     GROUP BY b.status`,
    [date],
  );
  return new Map(rows.map((row) => [row.status, row.count]));
}

/**
 * Average minutes from 'requested' to 'at_pickup', using the status history timestamps,
 * over bookings created on the given IST date that have reached the pickup.
 * Returns the average (null if none reached pickup) and how many bookings it is based on.
 */
export async function averageMinutesToPickup(
  db: Db,
  date: string,
): Promise<{ averageMinutes: number | null; sampleSize: number }> {
  const { rows } = await db.query<{ average_minutes: number | null; sample_size: number }>(
    `SELECT avg(extract(epoch FROM pickup.changed_at - requested.changed_at) / 60)::float8 AS average_minutes,
            count(*)::int AS sample_size
     FROM bookings b
     JOIN booking_status_history requested
       ON requested.booking_id = b.id AND requested.to_status = 'requested'
     JOIN booking_status_history pickup
       ON pickup.booking_id = b.id AND pickup.to_status = 'at_pickup'
     WHERE ${CREATED_ON_IST_DAY}`,
    [date],
  );
  return { averageMinutes: rows[0]!.average_minutes, sampleSize: rows[0]!.sample_size };
}
