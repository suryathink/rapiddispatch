import type { Db } from '../db/pool';

/**
 * Records that an event's notification is being sent. Returns false if this event was already
 * handled (a duplicate delivery), in which case nothing is inserted.
 *
 * If two copies of the same event are processed at the same moment, the second INSERT waits on the
 * unique index until the first transaction commits, then conflicts and returns false.
 */
export async function insertNotificationOnce(
  db: Db,
  notification: { eventId: string; bookingId: string; message: string },
): Promise<boolean> {
  const result = await db.query(
    `INSERT INTO notifications (event_id, booking_id, message)
     VALUES ($1, $2, $3)
     ON CONFLICT (event_id) DO NOTHING`,
    [notification.eventId, notification.bookingId, notification.message],
  );
  return result.rowCount === 1;
}
