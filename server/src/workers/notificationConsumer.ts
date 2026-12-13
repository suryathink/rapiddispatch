import type { QueueConsumer, ReceivedMessage } from '@/queue';
import { sendNotificationOnce } from '@/services/notifications.service';
import { logger } from '@/utils/logger';
import { queueMessageSchema } from '@/validation/queueMessage.schema';

export type ProcessOutcome = 'sent' | 'duplicate' | 'invalid';

/**
 * Handles one queue message:
 *   validate → sendNotificationOnce (skipped if this eventId was already handled) → delete message
 *
 * Ordering matters for at-least-once delivery:
 *  - The message is deleted only after the notification is committed. If the delete fails, SQS redelivers it, and the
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

  const sent = await sendNotificationOnce(message, 'sqs');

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
