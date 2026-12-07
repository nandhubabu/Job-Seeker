import { getDb } from '../backend/src/database/client';
import { recalculateAllMatches } from '../backend/src/services/matchingService';
import { analyzeResumeById, updateAndApproveResumeProfile } from '../backend/src/services/resumeService';
import { seedDefaultJobSources, syncJobSource } from '../backend/src/services/discoveryService';

async function main() {
  const db = getDb();
  await db.migrate();

  const users = await db.query<{ id: string; email: string }>(`SELECT id, email FROM users WHERE email != $1`, [
    'demo.candidate@example.com',
  ]);
  for (const u of users) {
    const resumes = await db.query<{ id: string }>(`SELECT id FROM resumes WHERE user_id = $1 AND is_deleted = $2`, [
      u.id,
      false,
    ]);
    for (const r of resumes) {
      const reanalyzed = await analyzeResumeById(u.id, r.id);
      console.log(
        `Reanalyzed ${u.email}:`,
        'projects=',
        reanalyzed.extracted_json.projects.length,
        'completeness=',
        reanalyzed.analysis_meta.completeness_score,
        'github=',
        reanalyzed.extracted_json.candidate.github_url
      );
      await updateAndApproveResumeProfile(u.id, r.id, {
        extracted_json: reanalyzed.extracted_json,
        approve: true,
        set_primary: true,
      });
    }

    const sources = await seedDefaultJobSources(u.id);
    for (const s of sources) {
      if (s.last_status !== 'never') continue;
      try {
        const res = await syncJobSource(u.id, s.id, { limit: s.connector_type === 'infopark' ? 60 : 25 });
        console.log(`Synced ${s.name}:`, res);
      } catch (err) {
        console.warn(`Sync warning ${s.name}:`, err instanceof Error ? err.message : String(err));
      }
    }
    const matched = await recalculateAllMatches(u.id);
    console.log(`Matched ${matched.processed} jobs for ${u.email}`);
  }
  await db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
