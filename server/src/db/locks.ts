import type { PoolClient } from 'pg';

/**
 * Caps how long any statement in the current transaction waits for a row lock.
 * If a lock is held longer (e.g. a stuck transaction), Postgres raises 55P03 and the
 * error handler returns 503 "busy, please retry" instead of the request hanging.
 * SET LOCAL only lasts until the transaction ends.
 */
export async function setLockTimeout(client: PoolClient, timeout = '3s'): Promise<void> {
  await client.query(`SET LOCAL lock_timeout = '${timeout}'`);
}
