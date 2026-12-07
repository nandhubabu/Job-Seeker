import { createApp } from './app';
import { getEnv } from './config/env';
import { createLogger } from './core/logger';
import { getDb } from './database/client';
import { startScheduler, stopScheduler } from './services/schedulerService';

const log = createLogger('server');

async function bootstrap() {
  const env = getEnv();
  const db = getDb();
  await db.migrate();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    log.info(`Backend server listening on http://localhost:${env.PORT}`, { dialect: db.dialect });
  });

  startScheduler();

  const shutdown = async () => {
    log.info('Shutting down server...');
    stopScheduler();
    server.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

bootstrap().catch((err) => {
  log.error('Fatal startup error', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
