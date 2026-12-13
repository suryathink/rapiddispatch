import { withTransaction } from '@/db/transaction';
import type { QueueMessage } from '@/domain/events';
import {
  type OutboxEvent,
  claimDueEvents,
  markEventFailed,
  markEventPublished,
  markEventSentDirectly,
  scheduleRetry,
} from '@/queries/outbox.db';
import type { QueuePublisher } from '@/queue';
import { sendNotificationOnce } from '@/services/notifications.service';
import { logger } from '@/utils/logger';

/**
 * Outbox relay: moves events from the outbox_events table to the queue.
 *
 * Why an outbox: Postgres and SQS cannot share a transaction. Publishing from the API after COMMIT
 * loses the event if the process dies in between; publishing before COMMIT can send an SMS for a
 * change that then rolls back. Instead the API writes the event row in the same transaction as the
 * booking change, and this relay publishes it afterwards, retrying until it succeeds.
 *
 * If SQS is down, nothing breaks: the API never calls SQS, and events wait safely in Postgres.
 *  - Each failed publish is retried after a growing gap (1s, 2s, 4s … at most 5 min apart).
 *  - If an event is still unpublished DIRECT_SEND_AFTER_SECONDS after it was created, the worker
 *    sends the SMS itself (same idempotent code as the consumer), so patients are not left waiting.
 *    If SQS later delivers the same event anyway, the consumer sees it was already sent: one SMS.
 *  - Only if even that keeps failing for GIVE_UP_AFTER_SECONDS is the event marked 'failed'.
 *
 * Delivery is at-least-once: if the relay crashes after publishing but before marking the row,
 * the event is published again. The consumer dedupes on eventId, so that is safe.
 */

export const BATCH_SIZE = 20;
export const BASE_RETRY_DELAY_SECONDS = 1;
export const MAX_RETRY_DELAY_SECONDS = 5 * 60;
export const DIRECT_SEND_AFTER_SECONDS = 30;
export const GIVE_UP_AFTER_SECONDS = 24 * 60 * 60;

/** Wait before the next try, after `failures` failed attempts: 1s, 2s, 4s, 8s … capped at 5 minutes. */
export function retryDelaySeconds(failures: number): number {
  return Math.min(BASE_RETRY_DELAY_SECONDS * 2 ** Math.max(0, failures - 1), MAX_RETRY_DELAY_SECONDS);
}

export type FailureAction = 'retry' | 'send_directly' | 'give_up';

/** What to do with an event whose publish just failed, based on how old it is. */
export function decideAfterFailure(ageSeconds: number): FailureAction {
  if (ageSeconds >= GIVE_UP_AFTER_SECONDS) return 'give_up';
  if (ageSeconds >= DIRECT_SEND_AFTER_SECONDS) return 'send_directly';
  return 'retry';
}

export type RelayResult = { claimed: number; published: number; sentDirectly: number; retried: number; failed: number };

function toMessage(event: OutboxEvent): QueueMessage {
  return {
    eventId: event.id,
    type: event.eventType,
    occurredAt: event.createdAt.toISOString(),
    payload: event.payload,
  };
}

/**
 * Handles one batch of due events. Only outbox rows are locked here (never bookings or
 * ambulances), so the network calls inside this transaction never block dispatchers.
 */
export async function relayOutboxBatch(publisher: QueuePublisher, batchSize = BATCH_SIZE): Promise<RelayResult> {
  return withTransaction(async (client) => {
    const events = await claimDueEvents(client, batchSize);
    const result: RelayResult = { claimed: events.length, published: 0, sentDirectly: 0, retried: 0, failed: 0 };

    for (const event of events) {
      const message = toMessage(event);
      const log = { eventId: event.id, type: event.eventType };

      try {
        await publisher.publish(message);
        await markEventPublished(client, event.id);
        result.published += 1;
        logger.info('Outbox event published', log);
        continue;
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        const action = decideAfterFailure(event.ageSeconds);

        if (action === 'send_directly') {
          try {
            await sendNotificationOnce(message, 'direct');
            await markEventSentDirectly(client, event.id, error);
            result.sentDirectly += 1;
            logger.warn('SQS unavailable; SMS sent directly by the worker', { ...log, error });
            continue;
          } catch (directErr) {
            // Could not send directly either (e.g. database trouble): fall through and keep retrying.
            logger.error('Direct send failed; will retry', { ...log, err: directErr });
          }
        }

        if (action === 'give_up') {
          await markEventFailed(client, event.id, error);
          result.failed += 1;
          logger.error('Outbox event gave up after 24h; marked failed', { ...log, error });
          continue;
        }

        const delay = retryDelaySeconds(event.attempts + 1);
        await scheduleRetry(client, event.id, error, delay);
        result.retried += 1;
        logger.warn('Outbox event publish failed; will retry', { ...log, error, retryInSeconds: delay });
      }
    }
    return result;
  });
}

/**
 * Runs the relay in a loop: one batch every `intervalMs`, or immediately again if the last batch
 * was full (there is a backlog). Errors are logged and the loop keeps going.
 * Returns a stop() that resolves once the current batch has finished.
 */
export function startOutboxRelay(publisher: QueuePublisher, intervalMs = 1000): { stop: () => Promise<void> } {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();

  const tick = () => {
    running = (async () => {
      let delay = intervalMs;
      try {
        const { claimed } = await relayOutboxBatch(publisher);
        if (claimed === BATCH_SIZE) delay = 0;
      } catch (err) {
        logger.error('Outbox relay batch failed', { err });
      }
      if (!stopped) timer = setTimeout(tick, delay);
    })();
  };

  logger.info('Outbox relay started', { intervalMs });
  tick();

  return {
    stop: async () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      await running;
      logger.info('Outbox relay stopped');
    },
  };
}
