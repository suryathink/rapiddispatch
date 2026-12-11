import { withTransaction } from '@/db/transaction';
import type { QueueMessage } from '@/domain/events';
import { insertNotificationOnce } from '@/queries/notifications.db';
import type { QueueConsumer, ReceivedMessage } from '@/queue';
import { logger } from '@/utils/logger';
import { queueMessageSchema } from '@/validation/queueMessage.schema';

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

export type ProcessOutcome = 'sent' | 'duplicate' | 'invalid';

/**
 * Handles one queue message:
 *   BEGIN → insert notifications row (skip if this eventId was already handled) → "send" the SMS → COMMIT → delete message
 *
 * Ordering matters for at-least-once delivery:
 *  - The SMS is sent before COMMIT. If the process dies before COMMIT, the row rolls back and the
 *    redelivered message sends again. (Committing first and sending after could lose the SMS.)
 *  - The message is deleted only after COMMIT. If the delete fails, SQS redelivers it, and the
 *    redelivery is recognised as a duplicate and just deleted.
 *  - An invalid message is NOT deleted: SQS retries it and, after 5 receives, moves it to the
 *    dead-letter queue where it can be inspected.
 */
export async function processMessage(consumer: QueueConsumer, received: ReceivedMessage): Promise<ProcessOutcome> {
  let parsed;
  try {
    parsed = queueMessageSchema.safeParse(JSON.parse(received.body));
  } catch {
    parsed = undefined;
  }
  if (!parsed?.success) {
    logger.error('Invalid queue message; leaving it for retry/DLQ', { issues: parsed?.error.issues });
    return 'invalid';
  }
  const message = parsed.data;

  const sent = await withTransaction(async (client) => {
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

  await consumer.delete(received.receiptHandle);

  if (!sent) {
    logger.info('Duplicate event skipped', { eventId: message.eventId });
    return 'duplicate';
  }
  return 'sent';
}

/**
 * Polls the queue in a loop and processes each message. One failing message never stops the loop.
 * stop() waits only for the batch being processed, not for a long poll in progress: a message
 * received during shutdown is simply never deleted and SQS delivers it again later.
 */
export function startNotificationConsumer(
  consumer: QueueConsumer,
  errorBackoffMs = 5000,
): { stop: () => Promise<void> } {
  let stopped = false;
  let processing: Promise<void> = Promise.resolve();

  const loop = async () => {
    while (!stopped) {
      let batch: ReceivedMessage[];
      try {
        batch = await consumer.receive();
      } catch (err) {
        logger.error('Queue receive failed; backing off', { err });
        await new Promise((resolve) => setTimeout(resolve, errorBackoffMs));
        continue;
      }
      if (stopped) break;

      processing = (async () => {
        for (const received of batch) {
          try {
            await processMessage(consumer, received);
          } catch (err) {
            // Not deleted, so it will be retried (and eventually dead-lettered).
            logger.error('Processing message failed; it will be redelivered', { err });
          }
        }
      })();
      await processing;
    }
  };

  logger.info('Notification consumer started');
  void loop();

  return {
    stop: async () => {
      stopped = true;
      await processing;
      logger.info('Notification consumer stopped');
    },
  };
}
