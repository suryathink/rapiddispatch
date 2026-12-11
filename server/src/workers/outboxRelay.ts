import { withTransaction } from '../db/transaction';
import type { QueueMessage } from '../domain/events';
import { claimPendingEvents, markEventAttemptFailed, markEventPublished } from '../queries/outbox.db';
import type { QueuePublisher } from '../queue';
import { logger } from '../utils/logger';

/**
 * Outbox relay: moves events from the outbox_events table to the queue.
 *
 * Why an outbox: Postgres and SQS cannot share a transaction. Publishing from the API after COMMIT
 * loses the event if the process dies in between; publishing before COMMIT can send an SMS for a
 * change that then rolls back. Instead the API writes the event row in the same transaction as the
 * booking change, and this relay publishes it afterwards, retrying until it succeeds.
 *
 * Delivery is at-least-once: if the relay crashes after publishing but before marking the row,
 * the event is published again. The consumer dedupes on eventId, so that is safe.
 */

export const BATCH_SIZE = 20;
export const MAX_ATTEMPTS = 10;

export type RelayResult = { published: number; failed: number };

/**
 * Publishes one batch of pending events. Only outbox rows are locked here (never bookings or
 * ambulances), so the network calls inside this transaction never block dispatchers.
 */
export async function relayOutboxBatch(publisher: QueuePublisher, batchSize = BATCH_SIZE): Promise<RelayResult> {
  return withTransaction(async (client) => {
    const events = await claimPendingEvents(client, batchSize);
    const result: RelayResult = { published: 0, failed: 0 };

    for (const event of events) {
      const message: QueueMessage = {
        eventId: event.id,
        type: event.eventType,
        occurredAt: event.createdAt.toISOString(),
        payload: event.payload,
      };
      try {
        await publisher.publish(message);
        await markEventPublished(client, event.id);
        result.published += 1;
        logger.info('Outbox event published', { eventId: event.id, type: event.eventType });
      } catch (err) {
        const attempt = event.attempts + 1;
        await markEventAttemptFailed(client, event.id, (err as Error).message ?? String(err), MAX_ATTEMPTS);
        result.failed += 1;
        const log = { err, eventId: event.id, type: event.eventType, attempt };
        if (attempt >= MAX_ATTEMPTS) {
          logger.error('Outbox event gave up after max attempts; marked failed', log);
        } else {
          logger.warn('Outbox event publish failed; will retry', log);
        }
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
        const { published, failed } = await relayOutboxBatch(publisher);
        if (published + failed === BATCH_SIZE) delay = 0;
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
