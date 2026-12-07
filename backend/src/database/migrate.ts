import { getDb } from './client';
import { createLogger } from '../core/logger';

const log = createLogger('migrate');

async function run() {
  const db = getDb();
  await db.migrate();
  await db.close();
  log.info('Migration completed successfully');
}

run().catch((err) => {
  log.error('Migration failed', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
