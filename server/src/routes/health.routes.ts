import { Router } from 'express';
import { StatusCodes } from 'http-status-codes';

import { pool } from '@/db/pool';

export const healthRouter = Router();

// Liveness plus a real dependency check: returns 503 if Postgres is unreachable.
healthRouter.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(StatusCodes.OK).json({ status: 'ok', db: 'up' });
  } catch {
    res.status(StatusCodes.SERVICE_UNAVAILABLE).json({ status: 'degraded', db: 'down' });
  }
});
