/**
 * Periodic Company Watchlist Scanner
 * Checks curated Indian startups, Kerala IT parks, and global remote companies for new
 * entry-level software developer positions and adds them to the jobs database.
 *
 * Run from `backend/`: `npm run sync:companies`
 */
import { getDb } from '../backend/src/database/client';
import {
  cleanupExistingHtmlDescriptions,
  expirePastDeadlineJobs,
  pruneNonRemoteOutsideIndiaJobs,
  syncCompanyWatchlist,
} from '../backend/src/services/discoveryService';
import { recalculateAllMatches } from '../backend/src/services/matchingService';

async function main() {
  const db = getDb();
  await db.migrate();
  const cleaned = await cleanupExistingHtmlDescriptions();
  console.log(`Cleaned ${cleaned} existing HTML job descriptions.`);
  const expired = await expirePastDeadlineJobs();
  console.log(`Marked ${expired} past-deadline jobs as expired.`);
  const pruned = await pruneNonRemoteOutsideIndiaJobs();
  console.log(`Removed ${pruned} non-remote outside-India jobs.`);

  const users = await db.query<{ id: string; email: string }>(
    `SELECT id, email FROM users WHERE is_active = $1 AND is_deleted = $2 AND email != $3`,
    [true, false, 'demo.candidate@example.com']
  );

  for (const user of users) {
    console.log(`\nScanning company watchlist for ${user.email}...`);
    const result = await syncCompanyWatchlist(user.id, { entryLevelOnly: true, devOnly: true });
    console.log(
      `Watchlist complete: checked=${result.companiesChecked}, fetched=${result.totalFetched}, newEntryDevJobs=${result.newJobsCreated}, errors=${result.errors.length}`
    );
    if (result.newJobsCreated > 0) {
      const matched = await recalculateAllMatches(user.id);
      console.log(`Recalculated matches for ${matched.processed} jobs.`);
    }
  }

  await db.close();
}

main().catch((err) => {
  console.error('Company watchlist scan failed:', err);
  process.exit(1);
});
