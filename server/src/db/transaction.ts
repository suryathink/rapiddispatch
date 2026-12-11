import type { PoolClient } from 'pg';

import { pool } from './pool';

/**
 * Runs fn inside BEGIN/COMMIT on one pooled connection.
 * Any thrown error rolls the transaction back and is re-thrown to the caller.
 * The client is always released back to the pool.
 */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
