import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { healthRouter } from './routes/health.routes';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN }));
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', healthRouter);

  return app;
}
