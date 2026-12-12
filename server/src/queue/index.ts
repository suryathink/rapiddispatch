import { env } from '@/config/env';

import type { Queue } from './queue.interface';
import { SqsQueue } from './sqs.queue';

/**
 * The app always uses SQS: LocalStack in development (AWS_ENDPOINT_URL set), real AWS in production.
 * There is deliberately no in-memory option at runtime: messages held in one process's memory are lost
 * on restart and invisible to other servers. (Tests use a fake from tests/helpers/inMemoryQueue.ts.)
 */
export function createQueue(): Queue {
  return new SqsQueue(env.SQS_QUEUE_URL, { region: env.AWS_REGION, endpoint: env.AWS_ENDPOINT_URL });
}

export type { Queue, QueueConsumer, QueueHealthCheck, QueuePublisher, ReceivedMessage } from './queue.interface';
