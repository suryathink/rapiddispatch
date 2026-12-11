import { env } from '../config/env';
import { InMemoryQueue } from './inMemory.queue';
import type { Queue } from './queue.interface';
import { SqsQueue } from './sqs.queue';

/** Picks the queue implementation from QUEUE_DRIVER (sqs | memory). */
export function createQueue(): Queue {
  if (env.QUEUE_DRIVER === 'sqs') {
    // env.ts guarantees SQS_QUEUE_URL is set when the driver is sqs.
    return new SqsQueue(env.SQS_QUEUE_URL!, { region: env.AWS_REGION, endpoint: env.AWS_ENDPOINT_URL });
  }
  return new InMemoryQueue();
}

export type { Queue, QueueConsumer, QueuePublisher, ReceivedMessage } from './queue.interface';
