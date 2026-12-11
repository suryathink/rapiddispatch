import type { Db } from '../db/pool';
import type { BookingStatus, StatusHistoryEntry } from '../domain/types';

type HistoryRow = {
  from_status: BookingStatus | null;
  to_status: BookingStatus;
  changed_at: Date;
};

/** Records one status change. fromStatus is null for the initial 'requested' entry. */
export async function insertStatusHistory(
  db: Db,
  bookingId: string,
  fromStatus: BookingStatus | null,
  toStatus: BookingStatus,
): Promise<void> {
  await db.query(
    `INSERT INTO booking_status_history (booking_id, from_status, to_status)
     VALUES ($1, $2, $3)`,
    [bookingId, fromStatus, toStatus],
  );
}

/** A booking's status changes, oldest first. id breaks ties when two rows share a timestamp. */
export async function listStatusHistory(db: Db, bookingId: string): Promise<StatusHistoryEntry[]> {
  const { rows } = await db.query<HistoryRow>(
    `SELECT from_status, to_status, changed_at
     FROM booking_status_history
     WHERE booking_id = $1
     ORDER BY changed_at, id`,
    [bookingId],
  );
  return rows.map((row) => ({
    fromStatus: row.from_status,
    toStatus: row.to_status,
    changedAt: row.changed_at,
  }));
}
