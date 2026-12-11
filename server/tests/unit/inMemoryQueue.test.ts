import type { QueueMessage } from '../../src/domain/events';
import { InMemoryQueue } from '../../src/queue/inMemory.queue';

const message: QueueMessage = {
  eventId: 'e1',
  type: 'booking.assigned',
  occurredAt: '2026-12-11T10:00:00.000Z',
  payload: {
    bookingId: 'b1',
    patientName: 'Test',
    phone: '9876543210',
    destinationHospital: 'H',
    vehicleNumber: 'TS09EA1001',
    ambulanceType: 'ALS',
    etaMinutes: 5,
  },
};

describe('InMemoryQueue', () => {
  it('delivers a published message once until it is deleted', async () => {
    const queue = new InMemoryQueue();
    await queue.publish(message);

    const [received] = await queue.receive();
    expect(JSON.parse(received!.body)).toEqual(message);
    expect(await queue.receive()).toEqual([]); // in flight, not visible

    await queue.delete(received!.receiptHandle);
    queue.redeliverInFlight();
    expect(await queue.receive()).toEqual([]); // deleted: gone for good
  });

  it('redelivers an undeleted message, like SQS after the visibility timeout', async () => {
    const queue = new InMemoryQueue();
    await queue.publish(message);
    const [first] = await queue.receive();

    queue.redeliverInFlight();
    const [again] = await queue.receive();

    expect(again!.body).toBe(first!.body);
    expect(again!.receiptHandle).not.toBe(first!.receiptHandle);
  });
});
