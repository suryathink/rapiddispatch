import { pool } from '@/db/pool';
import { withTransaction } from '@/db/transaction';
import type { EventType, QueueMessage } from '@/domain/events';
import {
  type DeliveryPath,
  type NotificationFeedRow,
  insertNotificationOnce,
  listNotificationFeed,
} from '@/queries/notifications.db';
import { logger } from '@/utils/logger';

/** The SMS text for an event. */
export function buildSmsText(message: QueueMessage): string {
  const { payload } = message;
  if (message.type === 'booking.assigned') {
    const eta = payload.etaMinutes !== null ? ` ETA ~${payload.etaMinutes} min.` : '';
    return `Hi ${payload.patientName}, ambulance ${payload.vehicleNumber} (${payload.ambulanceType}) is on the way.${eta} RapidDispatch`;
  }
  return `Hi ${payload.patientName}, your trip to ${payload.destinationHospital} is complete. Take care. RapidDispatch`;
}

/**
 * Sends the SMS for an event at most once, however many times it is called for the same eventId.
 * Used by both delivery paths: the SQS consumer (normal) and the outbox relay (fallback when SQS is down).
 *
 *   BEGIN → insert notifications row (skipped if this eventId was already handled) → "send" → COMMIT
 *
 * The SMS is sent before COMMIT: if the process dies first, the row rolls back and a retry sends it.
 * Returns true if this call sent it, false if it had already been sent.
 *
 * deliveredVia records which path sent it ('sqs' from the consumer, 'direct' from the relay's fallback);
 * the Messages page shows it.
 */
export async function sendNotificationOnce(message: QueueMessage, deliveredVia: DeliveryPath): Promise<boolean> {
  return withTransaction(async (client) => {
    const smsText = buildSmsText(message);
    const isNew = await insertNotificationOnce(client, {
      eventId: message.eventId,
      bookingId: message.payload.bookingId,
      message: smsText,
      deliveredVia,
    });
    if (!isNew) {
      return false;
    }
    // The "send". A real SMS provider call would go here.
    logger.info('SMS sent', {
      eventId: message.eventId,
      type: message.type,
      // Not masked: this is an assignment with made-up data. A real production system would mask the phone (e.g. 98XXXXXX10)
      // in logs, since logs are copied to many places and kept for a long time.
      to: message.payload.phone,
      via: deliveredVia,
      sms: smsText,
    });
    return true;
  });
}

/**
 * Where an SMS is on its way to the patient:
 *   in_outbox  saved with the booking change; the relay has not published it yet (or is retrying)
 *   on_queue   published to SQS; the consumer has not sent it yet
 *   sent       the worker sent it (the notifications row exists)
 *   failed     the relay gave up after 24h
 */
export type SmsState = 'in_outbox' | 'on_queue' | 'sent' | 'failed';

/**
 * One entry of GET /api/notifications.
 * The phone is not masked: this is an assignment with made-up data. A real production system would mask it
 * (e.g. 98XXXXXX10), because the Messages page is shown on a shared dispatch screen.
 */
export type SmsFeedItem = {
  eventId: number;
  bookingId: number;
  type: EventType;
  patientName: string;
  to: string;
  /** The text that was sent, or that will be sent once it is delivered. */
  message: string;
  state: SmsState;
  via: DeliveryPath | null;
  /** Failed publish attempts so far; above 0 while in_outbox means SQS is being retried. */
  attempts: number;
  /** When the booking change happened (the outbox event was written in the same transaction). */
  createdAt: string;
  sentAt: string | null;
  /** From the booking change to the SMS being sent, in seconds. */
  deliverySeconds: number | null;
};

function smsState(row: NotificationFeedRow): SmsState {
  if (row.sentAt) return 'sent';
  if (row.outboxStatus === 'failed') return 'failed';
  if (row.outboxStatus === 'published') return 'on_queue';
  return 'in_outbox';
}

export function toSmsFeedItem(row: NotificationFeedRow): SmsFeedItem {
  const queued: QueueMessage = {
    eventId: row.eventId,
    type: row.eventType,
    occurredAt: row.createdAt.toISOString(),
    payload: row.payload,
  };
  return {
    eventId: row.eventId,
    bookingId: row.payload.bookingId,
    type: row.eventType,
    patientName: row.payload.patientName,
    to: row.payload.phone,
    message: row.message ?? buildSmsText(queued),
    state: smsState(row),
    via: row.deliveredVia,
    attempts: row.attempts,
    createdAt: row.createdAt.toISOString(),
    sentAt: row.sentAt?.toISOString() ?? null,
    deliverySeconds: row.sentAt ? Math.round((row.sentAt.getTime() - row.createdAt.getTime()) / 100) / 10 : null,
  };
}

/** The newest SMS events, sent or still on their way, newest first. */
export async function listSmsFeed(limit: number): Promise<SmsFeedItem[]> {
  const rows = await listNotificationFeed(pool, limit);
  return rows.map(toSmsFeedItem);
}
