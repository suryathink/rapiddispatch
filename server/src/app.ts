import cors from 'cors';
import express from 'express';
import helmet from 'helmet';

import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/requestLogger';
import { ambulancesRouter } from './routes/ambulances.routes';
import { bookingsRouter } from './routes/bookings.routes';
import { healthRouter } from './routes/health.routes';
import { reportsRouter } from './routes/reports.routes';

export function createApp() {
  const app = express();

  app.use(helmet());
  // Only the listed frontends (CORS_ORIGIN) may call the API from a browser.
  app.use(cors({ origin: env.CORS_ORIGIN }));
  app.use(express.json({ limit: '100kb' }));
  app.use(requestLogger);

  app.use('/api', healthRouter);
  app.use('/api', bookingsRouter);
  app.use('/api', ambulancesRouter);
  app.use('/api', reportsRouter);

  // Must come after all routes.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
