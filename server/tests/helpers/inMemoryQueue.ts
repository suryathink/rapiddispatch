import { randomUUID } from 'node:crypto';

import type { QueueMessage } from '@/domain/events';
import type { Queue, ReceivedMessage } from '@/queue/queue.interface';

/**
 * Test double: a minimal in-process queue with SQS-like semantics. Never used by the app itself.
 * A received message stays "in flight" until it is deleted; redeliverInFlight() simulates
 * SQS making it visible again after the visibility timeout (e.g. the consumer crashed).
 */
export class InMemoryQueue implements Queue {
  private visible: ReceivedMessage[] = [];
  private inFlight = new Map<string, ReceivedMessage>();

  /** Every message ever published, in order. Handy for test assertions. */
  readonly published: QueueMessage[] = [];

  async publish(message: QueueMessage): Promise<void> {
    this.published.push(message);
    this.visible.push({ body: JSON.stringify(message), receiptHandle: randomUUID() });
  }

  /** Test helper: put a raw body on the queue, e.g. a malformed message. */
  pushRaw(body: string): void {
    this.visible.push({ body, receiptHandle: randomUUID() });
  }

  async receive(maxMessages = 10): Promise<ReceivedMessage[]> {
    const batch = this.visible.splice(0, maxMessages);
    for (const message of batch) {
      this.inFlight.set(message.receiptHandle, message);
    }
    return batch;
  }

  async delete(receiptHandle: string): Promise<void> {
    this.inFlight.delete(receiptHandle);
  }

  /** Simulates the visibility timeout ending: undeleted messages are delivered again, with new receipt handles. */
  redeliverInFlight(): void {
    for (const message of this.inFlight.values()) {
      this.visible.push({ body: message.body, receiptHandle: randomUUID() });
    }
    this.inFlight.clear();
  }

  /** Set to false to simulate SQS being unreachable in health checks. */
  reachable = true;

  async ping(): Promise<void> {
    if (!this.reachable) throw new Error('queue unreachable (simulated)');
  }

  get inFlightCount(): number {
    return this.inFlight.size;
  }
}
