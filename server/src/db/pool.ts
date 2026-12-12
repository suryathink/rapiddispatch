import { Pool, type PoolClient, types } from 'pg';

import { env } from '@/config/env';
import { logger } from '@/utils/logger';

// Our ids are bigint (int8). pg returns int8 as a string by default, because a JavaScript number is
// only exact up to 2^53 (about 9 quadrillion). Our ids will never get near that, so parse them as
// plain numbers: the API then returns "id": 42 rather than "id": "42".
types.setTypeParser(types.builtins.INT8, (value) => Number(value));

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
