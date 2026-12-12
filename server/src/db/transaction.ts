import type { PoolClient } from 'pg';

import { logger } from '@/utils/logger';

import { pool } from './pool';

/**
 * Runs fn inside BEGIN/COMMIT on one pooled connection.
 * Any thrown error rolls the transaction back and is re-thrown to the caller.
 * The client is always released back to the pool (or destroyed if its connection broke).
 */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();

  // If the network drops the connection while we hold it (e.g. the worker is waiting on SQS mid
  // transaction), pg reports it as an 'error' event on this client. pool.on('error') only covers
  // idle clients, and an 'error' event nobody listens to crashes the whole process.
  let brokenConnection: Error | undefined;
  const onConnectionError = (err: Error) => {
    brokenConnection = err;
    logger.warn('Postgres connection lost during a transaction', { err });
  };
  client.on('error', onConnectionError);

  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      // The connection is unusable (Postgres rolls back on its own when a connection drops).
      // Keep the original error for the caller; the rollback failure is only a symptom.
      brokenConnection ??= rollbackErr instanceof Error ? rollbackErr : new Error(String(rollbackErr));
    }
    throw err;
  } finally {
    client.off('error', onConnectionError);
    // Passing an error makes the pool destroy this connection instead of handing it out again.
    client.release(brokenConnection);
  }
}
