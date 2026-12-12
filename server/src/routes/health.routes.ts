import { Router } from 'express';
import { StatusCodes } from 'http-status-codes';

import type { QueueHealthCheck } from '@/queue';
import { getHealth } from '@/services/health.service';

/**
 * GET /api/health: database, SQS and worker status.
 * Returns 503 only when the database is down, because then the API cannot serve anything.
 * SQS down or a lagging worker is reported as "degraded" with 200: bookings still work, and
 * notifications catch up through the outbox once the problem is fixed.
 */
export function createHealthRouter(queue: QueueHealthCheck): Router {
  const router = Router();

  router.get('/health', async (_req, res) => {
    const report = await getHealth(queue);
    res.status(report.status === 'down' ? StatusCodes.SERVICE_UNAVAILABLE : StatusCodes.OK).json(report);
  });

  return router;
}
