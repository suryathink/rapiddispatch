import {
  DeleteMessageCommand,
  GetQueueAttributesCommand,
  ReceiveMessageCommand,
  SQSClient,
  SendMessageCommand,
} from '@aws-sdk/client-sqs';

import type { QueueMessage } from '@/domain/events';

import type { Queue, ReceivedMessage } from './queue.interface';

/**
 * AWS SQS standard queue. Locally it talks to LocalStack (endpoint set); in production the
 * endpoint is unset and credentials come from the instance role, so no keys live in config.
 * Standard queues are at-least-once: the consumer must handle duplicates (it dedupes on eventId).
 */
/** How long the health check waits for SQS before calling it unreachable. */
const PING_TIMEOUT_MS = 3000;

export class SqsQueue implements Queue {
  private readonly client: SQSClient;

  constructor(
    private readonly queueUrl: string,
    options: { region: string; endpoint?: string },
  ) {
    this.client = new SQSClient({ region: options.region, endpoint: options.endpoint });
  }

  async publish(message: QueueMessage): Promise<void> {
    await this.client.send(
      new SendMessageCommand({
        QueueUrl: this.queueUrl,
        MessageBody: JSON.stringify(message),
        MessageAttributes: {
          eventType: { DataType: 'String', StringValue: message.type },
        },
      }),
    );
  }

  /** Long polling: waits up to 20s for messages instead of hammering the API with empty receives. */
  async receive(): Promise<ReceivedMessage[]> {
    const result = await this.client.send(
      new ReceiveMessageCommand({
        QueueUrl: this.queueUrl,
        MaxNumberOfMessages: 10,
        WaitTimeSeconds: 20,
      }),
    );
    return (result.Messages ?? [])
      .filter((m) => m.Body !== undefined && m.ReceiptHandle !== undefined)
      .map((m) => ({ body: m.Body!, receiptHandle: m.ReceiptHandle! }));
  }

  async delete(receiptHandle: string): Promise<void> {
    await this.client.send(new DeleteMessageCommand({ QueueUrl: this.queueUrl, ReceiptHandle: receiptHandle }));
  }

  /**
   * Cheapest real call that proves the queue exists and our credentials may use it (the IAM policy
   * already allows GetQueueAttributes). Gives up after PING_TIMEOUT_MS so a slow SQS can't stall /health.
   */
  async ping(): Promise<void> {
    await this.client.send(new GetQueueAttributesCommand({ QueueUrl: this.queueUrl, AttributeNames: ['QueueArn'] }), {
      abortSignal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });
  }
}
