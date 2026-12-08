import { getDb, parseJsonColumn } from '../database/client';

export async function getAnalyticsOverview(userId: string) {
  const db = getDb();

  const jobStats = await db.queryOne<Record<string, unknown>>(
    `SELECT
       COUNT(*) AS total_jobs,
       SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_jobs,
       SUM(CASE WHEN status = 'expired' THEN 1 ELSE 0 END) AS expired_jobs,
       SUM(CASE WHEN triage_status = 'new' AND status = 'active' THEN 1 ELSE 0 END) AS new_jobs,
       SUM(CASE WHEN triage_status = 'saved' THEN 1 ELSE 0 END) AS saved_jobs,
       SUM(CASE WHEN triage_status = 'review' THEN 1 ELSE 0 END) AS review_jobs
     FROM jobs
     WHERE user_id = $1 AND is_deleted = $2`,
    [userId, false]
  );

  const matchStats = await db.queryOne<Record<string, unknown>>(
    `SELECT
       COUNT(*) AS matched_jobs,
       SUM(CASE WHEN COALESCE(manual_override_score, match_score) >= 85 THEN 1 ELSE 0 END) AS excellent_matches,
       SUM(CASE WHEN COALESCE(manual_override_score, match_score) >= 70 AND COALESCE(manual_override_score, match_score) < 85 THEN 1 ELSE 0 END) AS good_matches,
       SUM(CASE WHEN COALESCE(manual_override_score, match_score) >= 55 AND COALESCE(manual_override_score, match_score) < 70 THEN 1 ELSE 0 END) AS possible_matches,
       SUM(CASE WHEN COALESCE(manual_override_score, match_score) < 55 THEN 1 ELSE 0 END) AS low_matches,
       SUM(CASE WHEN eligibility_status = 'Needs Review' THEN 1 ELSE 0 END) AS needs_review_eligibility,
       ROUND(AVG(COALESCE(manual_override_score, match_score)), 1) AS avg_match_score
     FROM job_matches m
     JOIN jobs j ON j.id = m.job_id
     WHERE m.user_id = $1 AND j.is_deleted = $2`,
    [userId, false]
  );

  const appStats = await db.queryOne<Record<string, unknown>>(
    `SELECT
       COUNT(*) AS total_applications,
       SUM(CASE WHEN status IN ('Applied','Assessment','Interview','Offer','Rejected') THEN 1 ELSE 0 END) AS submitted_count,
       SUM(CASE WHEN status = 'Assessment' THEN 1 ELSE 0 END) AS assessments,
       SUM(CASE WHEN status = 'Interview' THEN 1 ELSE 0 END) AS interviews,
       SUM(CASE WHEN status = 'Offer' THEN 1 ELSE 0 END) AS offers,
       SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END) AS rejections
     FROM applications
     WHERE user_id = $1`,
    [userId]
  );

  const sourceBreakdown = await db.query<Record<string, unknown>>(
    `SELECT j.primary_source AS source,
            COUNT(*) AS total_jobs,
            ROUND(AVG(COALESCE(m.manual_override_score, m.match_score)), 1) AS avg_score
     FROM jobs j
     LEFT JOIN job_matches m ON m.job_id = j.id
     WHERE j.user_id = $1 AND j.is_deleted = $2
     GROUP BY j.primary_source
     ORDER BY total_jobs DESC`,
    [userId, false]
  );

  const statusBreakdown = await db.query<Record<string, unknown>>(
    `SELECT status, COUNT(*) AS count
     FROM applications
     WHERE user_id = $1
     GROUP BY status`,
    [userId]
  );

  const aiCostStats = await db.queryOne<Record<string, unknown>>(
    `SELECT COUNT(*) AS total_calls,
            COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS total_tokens,
            COALESCE(SUM(estimated_cost_usd), 0) AS total_cost_usd
     FROM model_execution_logs
     WHERE user_id = $1`,
    [userId]
  );

  const submitted = Number(appStats?.submitted_count ?? 0);
  const interviews = Number(appStats?.interviews ?? 0);
  const offers = Number(appStats?.offers ?? 0);

  return {
    kpis: {
      total_jobs: Number(jobStats?.total_jobs ?? 0),
      active_jobs: Number(jobStats?.active_jobs ?? 0),
      expired_jobs: Number(jobStats?.expired_jobs ?? 0),
      new_jobs: Number(jobStats?.new_jobs ?? 0),
      saved_jobs: Number(jobStats?.saved_jobs ?? 0),
      review_jobs: Number(jobStats?.review_jobs ?? 0),
      excellent_matches: Number(matchStats?.excellent_matches ?? 0),
      good_matches: Number(matchStats?.good_matches ?? 0),
      possible_matches: Number(matchStats?.possible_matches ?? 0),
      low_matches: Number(matchStats?.low_matches ?? 0),
      needs_review_eligibility: Number(matchStats?.needs_review_eligibility ?? 0),
      avg_match_score: Number(matchStats?.avg_match_score ?? 0),
      applications_submitted: submitted,
      assessments: Number(appStats?.assessments ?? 0),
      interviews,
      offers,
      rejections: Number(appStats?.rejections ?? 0),
      interview_conversion_rate: submitted > 0 ? Number(((interviews / submitted) * 100).toFixed(1)) : 0,
      offer_rate: submitted > 0 ? Number(((offers / submitted) * 100).toFixed(1)) : 0,
    },
    match_distribution: [
      { band: 'Excellent (85-100)', count: Number(matchStats?.excellent_matches ?? 0) },
      { band: 'Good (70-84)', count: Number(matchStats?.good_matches ?? 0) },
      { band: 'Possible (55-69)', count: Number(matchStats?.possible_matches ?? 0) },
      { band: 'Low (<55)', count: Number(matchStats?.low_matches ?? 0) },
    ],
    source_breakdown: sourceBreakdown.map((r) => ({
      source: String(r.source),
      total_jobs: Number(r.total_jobs ?? 0),
      avg_score: Number(r.avg_score ?? 0),
    })),
    application_status_breakdown: statusBreakdown.map((r) => ({
      status: String(r.status),
      count: Number(r.count ?? 0),
    })),
    ai_usage: {
      total_calls: Number(aiCostStats?.total_calls ?? 0),
      total_tokens: Number(aiCostStats?.total_tokens ?? 0),
      total_cost_usd: Number(Number(aiCostStats?.total_cost_usd ?? 0).toFixed(4)),
    },
  };
}

export interface SkillGapRoadmapItem {
  skill: string;
  demandCount: number;
  demandPercent: number;
  avgJobScore: number;
  sampleJobs: Array<{ jobId: string; title: string; companyName: string; score: number }>;
}

export async function getSkillGapsRoadmap(
  userId: string,
  limit = 15
): Promise<{ totalMatchedJobs: number; gaps: SkillGapRoadmapItem[] }> {
  const db = getDb();
  const rows = await db.query<Record<string, unknown>>(
    `SELECT j.id AS job_id, j.title, j.company_name, m.missing_skills,
            COALESCE(m.manual_override_score, m.match_score, 0) AS score
     FROM job_matches m
     JOIN jobs j ON j.id = m.job_id
     WHERE m.user_id = $1 AND j.is_deleted = $2 AND j.status = 'active'
     ORDER BY score DESC
     LIMIT 120`,
    [userId, false]
  );

  if (rows.length === 0) {
    return { totalMatchedJobs: 0, gaps: [] };
  }

  const map = new Map<
    string,
    {
      display: string;
      count: number;
      scoreSum: number;
      jobs: Array<{ jobId: string; title: string; companyName: string; score: number }>;
    }
  >();

  for (const r of rows) {
    const missing = parseJsonColumn<string[]>(r.missing_skills, []);
    const score = Number(r.score ?? 0);
    const jobInfo = {
      jobId: String(r.job_id),
      title: String(r.title),
      companyName: String(r.company_name),
      score,
    };

    const seenInJob = new Set<string>();
    for (const rawSkill of missing) {
      const clean = String(rawSkill || '').trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seenInJob.has(key)) continue;
      seenInJob.add(key);

      const entry = map.get(key) ?? { display: clean, count: 0, scoreSum: 0, jobs: [] };
      entry.count++;
      entry.scoreSum += score;
      if (entry.jobs.length < 3) entry.jobs.push(jobInfo);
      map.set(key, entry);
    }
  }

  const total = rows.length;
  const gaps: SkillGapRoadmapItem[] = Array.from(map.values())
    .sort((a, b) => b.count - a.count || b.scoreSum - a.scoreSum)
    .slice(0, limit)
    .map((e) => ({
      skill: e.display,
      demandCount: e.count,
      demandPercent: Number(((e.count / total) * 100).toFixed(1)),
      avgJobScore: Number((e.scoreSum / e.count).toFixed(1)),
      sampleJobs: e.jobs,
    }));

  return { totalMatchedJobs: total, gaps };
}
