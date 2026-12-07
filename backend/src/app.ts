import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import v1Router from './api/v1/router';
import { getEnv } from './config/env';
import { errorHandler } from './core/errors';
import { getDb } from './database/client';

export function createApp() {
  const env = getEnv();
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOriginList,
      credentials: true,
    })
  );
  app.use(
    rateLimit({
      windowMs: 60_000,
      max: env.NODE_ENV === 'test' ? 10_000 : env.RATE_LIMIT_PER_MINUTE,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/health', async (_req, res) => {
    try {
      const db = getDb();
      await db.queryOne('SELECT 1 AS ok');
      res.json({ status: 'ok', dialect: db.dialect, timestamp: new Date().toISOString() });
    } catch (err) {
      res.status(503).json({ status: 'degraded', error: err instanceof Error ? err.message : 'db_error' });
    }
  });

  app.use('/api/v1', v1Router);
  app.use(errorHandler);

  return app;
}
