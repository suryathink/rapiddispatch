import { StatusCodes } from 'http-status-codes';
import request from 'supertest';

import { createApp } from '@/app';
import { pool } from '@/db/pool';
import { WORKER_BEHIND_AFTER_SECONDS } from '@/services/health.service';

import { InMemoryQueue } from '../helpers/inMemoryQueue';
import { closeDb, prepareTestDb, resetDb } from '../helpers/testDb';

beforeAll(prepareTestDb);
beforeEach(resetDb);
afterAll(closeDb);

/** Adds a pending outbox event created `ageSeconds` ago, as if the worker had not picked it up. */
async function pendingEventAged(ageSeconds: number) {
  await pool.query(
    `INSERT INTO outbox_events (event_type, payload, created_at)
     VALUES ('booking.assigned', '{}', now() - make_interval(secs => $1))`,
    [ageSeconds],
  );
}

describe('GET /api/health', () => {
  it('reports ok when the database, the queue and the worker are all fine', async () => {
    const res = await request(createApp(new InMemoryQueue())).get('/api/health');

    expect(res.status).toBe(StatusCodes.OK);
    expect(res.body).toMatchObject({
      status: 'ok',
      db: 'up',
      queue: { status: 'up', fallback: null },
      worker: { status: 'ok', pendingEvents: 0, oldestPendingSeconds: 0 },
    });
  });

  it('reports degraded (still 200) with the fallback explained when SQS is unreachable', async () => {
    const queue = new InMemoryQueue();
    queue.reachable = false;

    const res = await request(createApp(queue)).get('/api/health');

    expect(res.status).toBe(StatusCodes.OK);
    expect(res.body.status).toBe('degraded');
    expect(res.body.db).toBe('up');
    expect(res.body.queue.status).toBe('down');
    expect(res.body.queue.fallback).toMatch(/outbox.*sends the SMS directly/);
  });

  it('reports the worker as behind when an event has waited too long', async () => {
    await pendingEventAged(WORKER_BEHIND_AFTER_SECONDS + 5);

    const res = await request(createApp(new InMemoryQueue())).get('/api/health');

    expect(res.status).toBe(StatusCodes.OK);
    expect(res.body.status).toBe('degraded');
    expect(res.body.worker).toMatchObject({ status: 'behind', pendingEvents: 1 });
  });

  it('does not count a fresh pending event as the worker being behind', async () => {
    await pendingEventAged(1);

    const res = await request(createApp(new InMemoryQueue())).get('/api/health');

    expect(res.body.status).toBe('ok');
    expect(res.body.worker).toMatchObject({ status: 'ok', pendingEvents: 1 });
  });
});
