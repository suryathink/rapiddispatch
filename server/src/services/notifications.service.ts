import { withTransaction } from '@/db/transaction';
import type { QueueMessage } from '@/domain/events';
import { insertNotificationOnce } from '@/queries/notifications.db';
import { logger } from '@/utils/logger';

/** '9876543210' → '98XXXXXX10'. Phone numbers are personal data and never logged in full. */
export function maskPhone(phone: string): string {
  if (phone.length <= 4) return 'X'.repeat(phone.length);
  return phone.slice(0, 2) + 'X'.repeat(phone.length - 4) + phone.slice(-2);
}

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
 */
export async function sendNotificationOnce(message: QueueMessage): Promise<boolean> {
  return withTransaction(async (client) => {
    const smsText = buildSmsText(message);
    const isNew = await insertNotificationOnce(client, {
      eventId: message.eventId,
      bookingId: message.payload.bookingId,
      message: smsText,
    });
    if (!isNew) {
      return false;
    }
    // The "send". A real SMS provider call would go here.
    logger.info('SMS sent', {
      eventId: message.eventId,
      type: message.type,
      to: maskPhone(message.payload.phone),
      sms: smsText,
    });
    return true;
  });
}
