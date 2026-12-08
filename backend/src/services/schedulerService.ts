import cron, { type ScheduledTask } from 'node-cron';
import { getEnv } from '../config/env';
import { createLogger } from '../core/logger';
import { getDb } from '../database/client';
import {
  expirePastDeadlineJobs,
  pruneNonRemoteOutsideIndiaJobs,
  syncCompanyWatchlist,
  syncJobSource,
  verifyJobStatus,
} from './discoveryService';
import { recalculateAllMatches } from './matchingService';
import { createNotification } from './notificationService';

const log = createLogger('scheduler');

let taskHandles: ScheduledTask[] = [];
let isRunningCycle = false;

function intervalToMs(interval: string): number {
  switch (interval) {
    case '6h':
      return 6 * 3600_000;
    case '12h':
      return 12 * 3600_000;
    case 'daily':
      return 24 * 3600_000;
    case 'weekly':
      return 7 * 24 * 3600_000;
    default:
      return Number.POSITIVE_INFINITY;
  }
}

export async function runScheduledDiscoveryCycle(): Promise<{ syncedSources: number; checkedJobs: number }> {
  if (isRunningCycle) return { syncedSources: 0, checkedJobs: 0 };
  isRunningCycle = true;
  let syncedSources = 0;
  let checkedJobs = 0;

  try {
    const db = getDb();
    const sources = await db.query<Record<string, unknown>>(
      `SELECT * FROM job_sources WHERE is_enabled = $1 AND schedule_interval != $2`,
      [true, 'manual']
    );

    const now = Date.now();
    for (const s of sources) {
      const intervalMs = intervalToMs(String(s.schedule_interval));
      const lastSynced = s.last_synced_at ? new Date(String(s.last_synced_at)).getTime() : 0;
      if (now - lastSynced >= intervalMs) {
        try {
          await syncJobSource(String(s.user_id), String(s.id));
          syncedSources++;
        } catch (err) {
          log.warn('Scheduled source sync failed', {
            sourceId: String(s.id),
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    // Periodically scan the internal company watchlist (India startups, Kerala IT parks, global remote)
    // for any new entry-level developer positions
    const activeUsers = await db.query<{ id: string }>(
      `SELECT id FROM users WHERE is_active = $1 AND is_deleted = $2`,
      [true, false]
    );
    for (const u of activeUsers) {
      try {
        const wl = await syncCompanyWatchlist(u.id, { entryLevelOnly: true, devOnly: true });
        if (wl.newJobsCreated > 0) {
          await recalculateAllMatches(u.id);
        }
      } catch (err) {
        log.warn('Watchlist scan error', { userId: u.id, error: err instanceof Error ? err.message : String(err) });
      }
    }

    // Expire vacancies whose closing deadline has passed & ensure geo/remote policy holds
    await expirePastDeadlineJobs().catch(() => 0);
    await pruneNonRemoteOutsideIndiaJobs().catch(() => 0);

    // Check due follow-up reminders
    const dueApps = await db.query<Record<string, unknown>>(
      `SELECT a.id, a.user_id, a.follow_up_date, j.title, j.company_name
       FROM applications a
       JOIN jobs j ON j.id = a.job_id
       WHERE a.status = 'Applied' AND a.follow_up_date IS NOT NULL AND a.follow_up_date <= $1`,
      [new Date().toISOString()]
    );
    for (const app of dueApps) {
      await createNotification({
        userId: String(app.user_id),
        type: 'follow_up_due',
        title: `Follow-up due: ${String(app.title)} at ${String(app.company_name)}`,
        message: `Scheduled follow-up date (${String(app.follow_up_date).slice(0, 10)}) has arrived.`,
        metadata: { applicationId: String(app.id) },
      });
    }

    // Verify stale active jobs (not verified in 72h)
    const staleCutoff = new Date(now - 72 * 3600_000).toISOString();
    const staleJobs = await db.query<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM jobs
       WHERE status = 'active' AND is_deleted = $1 AND is_synthetic = $2
         AND (last_verified_at IS NULL OR last_verified_at < $3)
       LIMIT 10`,
      [false, false, staleCutoff]
    );
    for (const j of staleJobs) {
      await verifyJobStatus(j.user_id, j.id).catch(() => undefined);
      checkedJobs++;
    }
  } finally {
    isRunningCycle = false;
  }

  return { syncedSources, checkedJobs };
}

export function startScheduler(): void {
  const env = getEnv();
  if (!env.ENABLE_SCHEDULER || env.NODE_ENV === 'test') return;
  stopScheduler();

  // Check every 30 minutes for sources whose interval (6h, 12h, daily, weekly) is due
  const handle = cron.schedule('*/30 * * * *', () => {
    void runScheduledDiscoveryCycle().catch((err) => {
      log.error('Scheduled discovery cycle error', { error: err instanceof Error ? err.message : String(err) });
    });
  });
  taskHandles.push(handle);
  log.info('Background scheduler started (30m tick)');
}

export function stopScheduler(): void {
  for (const h of taskHandles) h.stop();
  taskHandles = [];
}

export function getSchedulerStatus() {
  return {
    active: taskHandles.length > 0,
    isRunningCycle,
  };
}
