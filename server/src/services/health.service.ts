import { env } from '@/config/env';
import { pool } from '@/db/pool';
import { getOutboxBacklog } from '@/queries/outbox.db';
import type { QueueHealthCheck } from '@/queue';
import { DIRECT_SEND_AFTER_SECONDS } from '@/workers/outboxRelay';

/**
 * A healthy worker clears every outbox event within about DIRECT_SEND_AFTER_SECONDS, even when SQS is
 * down (it then sends the SMS itself). An event waiting twice that long means the worker is not running.
 */
export const WORKER_BEHIND_AFTER_SECONDS = DIRECT_SEND_AFTER_SECONDS * 2;

export type HealthReport = {
  /** ok: everything up. degraded: the API works but SQS is unreachable or the worker is behind. down: no database. */
  status: 'ok' | 'degraded' | 'down';
  db: 'up' | 'down';
  queue: {
    status: 'up' | 'down';
    provider: 'aws-sqs' | 'localstack';
    region: string;
    /** What happens to notifications while SQS is down; null when it is up. */
    fallback: string | null;
  };
  worker: {
    /** Judged from the outbox: the worker is a separate process the API cannot ask directly. */
    status: 'ok' | 'behind' | 'unknown';
    pendingEvents: number | null;
    oldestPendingSeconds: number | null;
  };
};

async function isUp(check: () => Promise<unknown>): Promise<boolean> {
  try {
    await check();
    return true;
  } catch {
    return false;
  }
}

/** Checks the database, SQS and the worker's outbox backlog at the same time. Never throws. */
export async function getHealth(queue: QueueHealthCheck): Promise<HealthReport> {
  const [dbUp, queueUp, backlog] = await Promise.all([
    isUp(() => pool.query('SELECT 1')),
    isUp(() => queue.ping()),
    getOutboxBacklog(pool).catch(() => null),
  ]);

  let workerStatus: HealthReport['worker']['status'] = 'unknown';
  if (backlog) workerStatus = backlog.oldestPendingSeconds > WORKER_BEHIND_AFTER_SECONDS ? 'behind' : 'ok';

  let status: HealthReport['status'] = 'ok';
  if (!queueUp || workerStatus === 'behind') status = 'degraded';
  if (!dbUp) status = 'down';

  return {
    status,
    db: dbUp ? 'up' : 'down',
    queue: {
      status: queueUp ? 'up' : 'down',
      provider: env.AWS_ENDPOINT_URL ? 'localstack' : 'aws-sqs',
      region: env.AWS_REGION,
      fallback: queueUp
        ? null
        : `SQS unreachable: events wait in the Postgres outbox and are retried; the worker sends the SMS directly after ${DIRECT_SEND_AFTER_SECONDS}s`,
    },
    worker: {
      status: workerStatus,
      pendingEvents: backlog?.pending ?? null,
      oldestPendingSeconds: backlog?.oldestPendingSeconds ?? null,
    },
  };
}
