import type { Db } from '@/db/pool';
import type { BookingEventPayload, EventType } from '@/domain/events';

export type DeliveryPath = 'sqs' | 'direct';

/**
 * Records that an event's notification is being sent. Returns false if this event was already
 * handled (a duplicate delivery), in which case nothing is inserted.
 *
 * If two copies of the same event are processed at the same moment, the second INSERT waits on the
 * unique index until the first transaction commits, then conflicts and returns false.
 */
export async function insertNotificationOnce(
  db: Db,
  notification: { eventId: number; bookingId: number; message: string; deliveredVia: DeliveryPath },
): Promise<boolean> {
  const result = await db.query(
    `INSERT INTO notifications (event_id, booking_id, message, delivered_via)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (event_id) DO NOTHING`,
    [notification.eventId, notification.bookingId, notification.message, notification.deliveredVia],
  );
  return result.rowCount === 1;
}

/** One SMS-worthy event and, once the worker has sent it, its notification. */
export type NotificationFeedRow = {
  eventId: number;
  eventType: EventType;
  payload: BookingEventPayload;
  outboxStatus: 'pending' | 'published' | 'sent_directly' | 'failed';
  attempts: number;
  createdAt: Date;
  // null until the worker has sent the SMS (the notifications row commits together with the send)
  message: string | null;
  deliveredVia: DeliveryPath | null;
  sentAt: Date | null;
};

type FeedRow = {
  event_id: number;
  event_type: EventType;
  payload: BookingEventPayload;
  outbox_status: NotificationFeedRow['outboxStatus'];
  attempts: number;
  created_at: Date;
  message: string | null;
  delivered_via: DeliveryPath | null;
  sent_at: Date | null;
};

/**
 * The newest events, whether already sent or still on their way. Every notification comes from an
 * outbox event (notifications.event_id is the outbox row id), so the outbox is the list and the
 * notification, when there is one, says when and how it was sent. Newest first by id, which uses
 * the primary key index.
 */
export async function listNotificationFeed(db: Db, limit: number): Promise<NotificationFeedRow[]> {
  const { rows } = await db.query<FeedRow>(
    `SELECT o.id AS event_id, o.event_type, o.payload, o.status AS outbox_status, o.attempts, o.created_at,
            n.message, n.delivered_via, n.sent_at
     FROM outbox_events o
     LEFT JOIN notifications n ON n.event_id = o.id
     ORDER BY o.id DESC
     LIMIT $1`,
    [limit],
  );
  return rows.map((row) => ({
    eventId: row.event_id,
    eventType: row.event_type,
    payload: row.payload,
    outboxStatus: row.outbox_status,
    attempts: row.attempts,
    createdAt: row.created_at,
    message: row.message,
    deliveredVia: row.delivered_via,
    sentAt: row.sent_at,
  }));
}
