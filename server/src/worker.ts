import { pool } from './db/pool';
import { createQueue } from './queue';
import { startNotificationConsumer } from './workers/notificationConsumer';
import { startOutboxRelay } from './workers/outboxRelay';
import { env } from './config/env';
import { logger } from './utils/logger';

// Worker process: same codebase and image as the API, different entrypoint (node dist/worker.js).
// Keeping it separate means slow queue work never competes with API requests, and each can be
// scaled or restarted on its own.

const queue = createQueue();
logger.info({ queueDriver: env.QUEUE_DRIVER }, 'Worker starting');

const relay = startOutboxRelay(queue);
const consumer = startNotificationConsumer(queue);

async function shutdown(signal: string) {
  logger.info({ signal }, 'Worker shutting down');
  await Promise.all([relay.stop(), consumer.stop()]);
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
