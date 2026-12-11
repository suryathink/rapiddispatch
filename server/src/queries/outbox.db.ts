import type { Db } from '@/db/pool';
import type { BookingEventPayload, EventType } from '@/domain/events';

export type OutboxEvent = {
  id: string;
  eventType: EventType;
  payload: BookingEventPayload;
  attempts: number;
  createdAt: Date;
};

type OutboxRow = {
  id: string;
  event_type: EventType;
  payload: BookingEventPayload; // pg parses jsonb into an object
  attempts: number;
  created_at: Date;
};

/** Called inside the business transaction, so the event exists if and only if the change commits. */
export async function insertOutboxEvent(db: Db, eventType: EventType, payload: BookingEventPayload): Promise<void> {
  await db.query(`INSERT INTO outbox_events (event_type, payload) VALUES ($1, $2)`, [
    eventType,
    JSON.stringify(payload),
  ]);
}

/**
 * Claims up to `limit` pending events, oldest first, and LOCKS them until the transaction ends.
 * SKIP LOCKED lets several relay instances run side by side: each one claims different rows.
 */
export async function claimPendingEvents(db: Db, limit: number): Promise<OutboxEvent[]> {
  const { rows } = await db.query<OutboxRow>(
    `SELECT id, event_type, payload, attempts, created_at
     FROM outbox_events
     WHERE status = 'pending'
     ORDER BY created_at, id
     LIMIT $1
     FOR UPDATE SKIP LOCKED`,
    [limit],
  );
  return rows.map((row) => ({
    id: row.id,
    eventType: row.event_type,
    payload: row.payload,
    attempts: row.attempts,
    createdAt: row.created_at,
  }));
}

export async function markEventPublished(db: Db, id: string): Promise<void> {
  await db.query(
    `UPDATE outbox_events SET status = 'published', published_at = now(), attempts = attempts + 1, last_error = NULL
     WHERE id = $1`,
    [id],
  );
}

/** Records a failed publish. After maxAttempts the event is parked as 'failed' for a human to look at. */
export async function markEventAttemptFailed(db: Db, id: string, error: string, maxAttempts: number): Promise<void> {
  await db.query(
    `UPDATE outbox_events
     SET attempts = attempts + 1,
         last_error = $2,
         status = CASE WHEN attempts + 1 >= $3 THEN 'failed' ELSE 'pending' END
     WHERE id = $1`,
    [id, error.slice(0, 1000), maxAttempts],
  );
}
