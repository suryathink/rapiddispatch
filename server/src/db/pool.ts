import { Pool, type PoolClient } from 'pg';
import { env } from '../config/env';
import { logger } from '../utils/logger';

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 10,
});

// An idle client can error if Postgres restarts. Log it instead of crashing the process.
pool.on('error', (err) => {
  logger.error('Unexpected error on idle Postgres client', { err });
});

/**
 * Anything that can run a query: the pool itself (one-off reads) or a client
 * checked out for a transaction. Query functions accept either.
 */
export type Db = Pool | PoolClient;
