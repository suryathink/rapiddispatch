import type { Db } from '@/db/pool';
import type { BookingEventPayload, EventType } from '@/domain/events';

export type OutboxEvent = {
  id: string;
  eventType: EventType;
  payload: BookingEventPayload;
  attempts: number;
  createdAt: Date;
  /** How long ago the event was created, in seconds. */
  ageSeconds: number;
};

type OutboxRow = {
  id: string;
  event_type: EventType;
  payload: BookingEventPayload; // pg parses jsonb into an object
  attempts: number;
  created_at: Date;
  age_seconds: number;
};

/** Called inside the business transaction, so the event exists if and only if the change commits. */
export async function insertOutboxEvent(db: Db, eventType: EventType, payload: BookingEventPayload): Promise<void> {
  await db.query(`INSERT INTO outbox_events (event_type, payload) VALUES ($1, $2)`, [
    eventType,
    JSON.stringify(payload),
  ]);
}

/**
 * Claims up to `limit` pending events that are due (their retry time has come), oldest first, and
 * LOCKS them until the transaction ends. SKIP LOCKED lets several relay instances run side by side:
 * each one claims different rows. ageSeconds comes from the database clock, so it is not affected
 * by the app server's clock.
 */
export async function claimDueEvents(db: Db, limit: number): Promise<OutboxEvent[]> {
  const { rows } = await db.query<OutboxRow>(
    `SELECT id, event_type, payload, attempts, created_at,
            extract(epoch FROM now() - created_at)::float8 AS age_seconds
     FROM outbox_events
     WHERE status = 'pending' AND next_attempt_at <= now()
     ORDER BY next_attempt_at, created_at, id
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
    ageSeconds: row.age_seconds,
  }));
}

export async function markEventPublished(db: Db, id: string): Promise<void> {
  await db.query(
    `UPDATE outbox_events SET status = 'published', published_at = now(), attempts = attempts + 1, last_error = NULL
     WHERE id = $1`,
    [id],
  );
}

/** SQS stayed down, so the worker sent the SMS itself. The event is done; it will not be published. */
export async function markEventSentDirectly(db: Db, id: string, error: string): Promise<void> {
  await db.query(
    `UPDATE outbox_events SET status = 'sent_directly', attempts = attempts + 1, last_error = $2
     WHERE id = $1`,
    [id, error.slice(0, 1000)],
  );
}

/** Records a failed publish and schedules the next try `delaySeconds` from now. */
export async function scheduleRetry(db: Db, id: string, error: string, delaySeconds: number): Promise<void> {
  await db.query(
    `UPDATE outbox_events
     SET attempts = attempts + 1,
         last_error = $2,
         next_attempt_at = now() + make_interval(secs => $3)
     WHERE id = $1`,
    [id, error.slice(0, 1000), delaySeconds],
  );
}

/** Gives up on an event: it stays in the table as 'failed' for a human to look at. */
export async function markEventFailed(db: Db, id: string, error: string): Promise<void> {
  await db.query(
    `UPDATE outbox_events SET status = 'failed', attempts = attempts + 1, last_error = $2
     WHERE id = $1`,
    [id, error.slice(0, 1000)],
  );
}
