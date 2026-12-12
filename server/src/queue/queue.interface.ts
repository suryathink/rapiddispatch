import type { QueueMessage } from '@/domain/events';

// The rest of the app only sees these interfaces, so the queue can be swapped
// (SQS in Docker/production, in-memory in tests) without touching business code.

export interface QueuePublisher {
  publish(message: QueueMessage): Promise<void>;
}

/**
 * A received message. body is the raw string: the consumer validates it, because a queue
 * can deliver anything (a malformed message must not crash the consumer).
 * receiptHandle identifies this delivery and is needed to delete (acknowledge) it.
 */
export type ReceivedMessage = {
  body: string;
  receiptHandle: string;
};

export interface QueueConsumer {
  /** Waits for and returns a batch of messages (possibly empty). Received messages are hidden until deleted or their visibility timeout ends. */
  receive(): Promise<ReceivedMessage[]>;
  /** Acknowledges a message so it is never delivered again. */
  delete(receiptHandle: string): Promise<void>;
}

/** Used by GET /api/health. Resolves if the queue is reachable with our credentials, throws otherwise. */
export interface QueueHealthCheck {
  ping(): Promise<void>;
}

export type Queue = QueuePublisher & QueueConsumer & QueueHealthCheck;
