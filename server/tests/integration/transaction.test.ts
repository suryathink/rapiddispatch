import { pool } from '@/db/pool';
import { withTransaction } from '@/db/transaction';

import { closeDb, prepareTestDb } from '../helpers/testDb';

beforeAll(prepareTestDb);
afterAll(closeDb);

describe('withTransaction when the connection drops', () => {
  it('rejects with the original error instead of crashing, and the pool keeps working', async () => {
    // Postgres ends this transaction's own connection, like a network reset to RDS mid-transaction.
    // pg then emits an 'error' event on the client; without a listener Node would exit the process.
    const run = withTransaction(async (client) => {
      await client.query('SELECT pg_terminate_backend(pg_backend_pid())');
    });

    await expect(run).rejects.toThrow(/terminat/i);

    // The broken connection was destroyed, not handed out again: new queries still succeed.
    const { rows } = await pool.query<{ ok: number }>('SELECT 1 AS ok');
    expect(rows[0]!.ok).toBe(1);
    await expect(withTransaction((client) => client.query('SELECT 1'))).resolves.toBeDefined();
  });

  it('destroys the connection when an error event arrives while it is checked out', async () => {
    let releasedWith: unknown;
    await withTransaction(async (client) => {
      const realRelease = client.release.bind(client);
      client.release = (err?: Error | boolean) => {
        releasedWith = err;
        realRelease(err);
      };
      client.emit('error', new Error('connection reset (simulated)'));
    });

    expect(releasedWith).toBeInstanceOf(Error);
  });
});
