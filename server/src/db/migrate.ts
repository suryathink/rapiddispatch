import fs from 'node:fs';
import path from 'node:path';

import type { Pool } from 'pg';

import { logger } from '@/utils/logger';

import { pool } from './pool';

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

// Arbitrary constant key. If two API containers start at once, only one runs migrations;
// the other waits on this lock and then finds nothing left to apply.
const MIGRATION_LOCK_KEY = 727001;

/**
 * Applies every .sql file in migrations/ that is not yet recorded in schema_migrations,
 * in filename order. Each file runs in its own transaction, so a failing migration
 * leaves no partial changes behind and is retried on the next start.
 */
export async function runMigrations(db: Pool = pool): Promise<void> {
  const client = await db.connect();
  // A dropped connection is reported as an 'error' event; without a listener it would crash the
  // process. The failing query rejects as well, so logging here is enough.
  client.on('error', (err) => logger.warn('Postgres connection lost while migrating', { err }));
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename   text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const { rows } = await client.query<{ filename: string }>('SELECT filename FROM schema_migrations');
    const applied = new Set(rows.map((r) => r.filename));

    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (applied.has(file)) continue;

      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
        logger.info('Migration applied', { migration: file });
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
    client.release();
  }
}

// Allows `node dist/db/migrate.js` / `npm run migrate` as a standalone command.
if (require.main === module) {
  runMigrations()
    .then(() => {
      logger.info('Migrations up to date');
      return pool.end();
    })
    .catch((err: unknown) => {
      logger.error('Migration run failed', { err });
      process.exit(1);
    });
}
