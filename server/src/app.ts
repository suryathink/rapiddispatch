import cors from 'cors';
import express from 'express';
import helmet from 'helmet';

import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/requestLogger';
import { type QueueHealthCheck, createQueue } from './queue';
import { ambulancesRouter } from './routes/ambulances.routes';
import { bookingsRouter } from './routes/bookings.routes';
import { createHealthRouter } from './routes/health.routes';
import { notificationsRouter } from './routes/notifications.routes';
import { reportsRouter } from './routes/reports.routes';

/**
 * The queue is only used by GET /api/health (the API never publishes; the worker does).
 * Tests pass a fake so they don't depend on SQS.
 */
export function createApp(queue: QueueHealthCheck = createQueue()) {
  const app = express();

  app.use(helmet());
  // Only the listed frontends (CORS_ORIGIN) may call the API from a browser.
  // exposedHeaders: lets the browser app read these response headers (CORS hides others by default).
  app.use(cors({ origin: env.CORS_ORIGIN, exposedHeaders: ['Location', 'Idempotent-Replayed'] }));
  app.use(express.json({ limit: '100kb' }));
  app.use(requestLogger);

  app.use('/api', createHealthRouter(queue));
  app.use('/api', bookingsRouter);
  app.use('/api', ambulancesRouter);
  app.use('/api', reportsRouter);
  app.use('/api', notificationsRouter);

  // Must come after all routes.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
