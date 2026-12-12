import { v4 as uuidv4 } from 'uuid';
import { computeHybridJobMatch } from '../ai/matcher';
import { NotFoundError } from '../core/errors';
import { getDb, parseJsonColumn } from '../database/client';
import { buildCandidateMatchContext } from './candidateService';
import { getJobById, isFresherJob, isSoftwareDeveloperJob } from './discoveryService';
import { createNotification } from './notificationService';

export interface JobMatchDto {
  id: string;
  user_id: string;
  job_id: string;
  candidate_id: string;
  match_score: number;
  manual_override_score: number | null;
  effective_score: number;
  match_category: string;
  eligibility_status: string;
  eligibility_reasons: string[];
  factor_scores: Record<string, unknown>;
  matched_skills: string[];
  related_skills: Array<{ requiredSkill: string; candidateSkill: string; relationship: string }>;
  missing_skills: string[];
  unverified_skills: string[];
  relevant_projects: Array<{ name: string; reason: string; score: number }>;
  matching_responsibilities: Array<{ responsibility: string; matchedEvidence: string; similarity: number }>;
  location_compatibility: string;
  recommendations: string[];
  explanation: string;
  model_used: string;
  user_feedback: string;
  computed_at: string;
  job_title?: string;
  company_name?: string;
  location?: string;
  work_mode?: string;
  application_url?: string;
  evidence?: Array<{
    id: string;
    evidence_type: string;
    requirement_text: string;
    candidate_evidence: string;
    confidence: number;
  }>;
}

function mapMatchRow(row: Record<string, unknown>): JobMatchDto {
  const matchScore = Number(row.match_score ?? 0);
  const overrideScore =
    row.manual_override_score !== null && row.manual_override_score !== undefined
      ? Number(row.manual_override_score)
      : null;

  return {
    id: String(row.id),
    user_id: String(row.user_id),
    job_id: String(row.job_id),
    candidate_id: String(row.candidate_id),
    match_score: matchScore,
    manual_override_score: overrideScore,
    effective_score: overrideScore ?? matchScore,
    match_category: String(row.match_category),
    eligibility_status: String(row.eligibility_status),
    eligibility_reasons: parseJsonColumn<string[]>(row.eligibility_reasons, []),
    factor_scores: parseJsonColumn<Record<string, unknown>>(row.factor_scores, {}),
    matched_skills: parseJsonColumn<string[]>(row.matched_skills, []),
    related_skills: parseJsonColumn(row.related_skills, []),
    missing_skills: parseJsonColumn<string[]>(row.missing_skills, []),
    unverified_skills: parseJsonColumn<string[]>(row.unverified_skills, []),
    relevant_projects: parseJsonColumn(row.relevant_projects, []),
    matching_responsibilities: parseJsonColumn(row.matching_responsibilities, []),
    location_compatibility: String(row.location_compatibility ?? 'unknown'),
    recommendations: parseJsonColumn<string[]>(row.recommendations, []),
    explanation: String(row.explanation ?? ''),
    model_used: String(row.model_used ?? ''),
    user_feedback: String(row.user_feedback ?? ''),
    computed_at: String(row.computed_at),
    job_title: row.job_title ? String(row.job_title) : undefined,
    company_name: row.company_name ? String(row.company_name) : undefined,
    location: row.location ? String(row.location) : undefined,
    work_mode: row.work_mode ? String(row.work_mode) : undefined,
    application_url: row.application_url ? String(row.application_url) : undefined,
  };
}

export async function matchJobForUser(userId: string, jobId: string): Promise<JobMatchDto> {
  const db = getDb();
  const job = await getJobById(userId, jobId);
  const candidate = await buildCandidateMatchContext(userId);

  const result = await computeHybridJobMatch(userId, candidate, {
    jobId: job.id,
    companyName: job.company_name,
    title: job.title,
    description: job.description,
    responsibilities: job.responsibilities,
    requiredSkills: job.required_skills,
    preferredSkills: job.preferred_skills,
    experienceMinYears: job.experience_min_years,
    experienceMaxYears: job.experience_max_years,
    experienceRequirement: job.experience_requirement,
    educationRequirement: job.education_requirement,
    employmentType: job.employment_type,
    workMode: job.work_mode,
    location: job.location,
    publishedAt: job.published_at,
    discoveredAt: job.discovered_at,
  });

  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM job_matches WHERE job_id = $1 AND candidate_id = $2`,
    [jobId, candidate.candidateId]
  );
  const matchId = existing ? existing.id : uuidv4();
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    if (existing) {
      await tx.execute(
        `UPDATE job_matches
         SET match_score=$1, match_category=$2, eligibility_status=$3, eligibility_reasons=$4,
             factor_scores=$5, matched_skills=$6, related_skills=$7, missing_skills=$8,
             unverified_skills=$9, relevant_projects=$10, matching_responsibilities=$11,
             location_compatibility=$12, recommendations=$13, explanation=$14, model_used=$15,
             computed_at=$16, updated_at=$17
         WHERE id=$18`,
        [
          result.matchScore,
          result.matchCategory,
          result.eligibilityStatus,
          result.eligibilityReasons,
          result.factorScores,
          result.matchedSkills,
          result.relatedSkills,
          result.missingSkills,
          result.unverifiedSkills,
          result.relevantProjects,
          result.matchingResponsibilities,
          result.locationCompatibility,
          result.recommendations,
          result.explanation,
          result.modelUsed,
          nowIso,
          nowIso,
          matchId,
        ]
      );
      await tx.execute(`DELETE FROM match_evidence WHERE match_id = $1`, [matchId]);
    } else {
      await tx.execute(
        `INSERT INTO job_matches (
          id, user_id, job_id, candidate_id, match_score, match_category, eligibility_status,
          eligibility_reasons, factor_scores, matched_skills, related_skills, missing_skills,
          unverified_skills, relevant_projects, matching_responsibilities, location_compatibility,
          recommendations, explanation, model_used, computed_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
        [
          matchId,
          userId,
          jobId,
          candidate.candidateId,
          result.matchScore,
          result.matchCategory,
          result.eligibilityStatus,
          result.eligibilityReasons,
          result.factorScores,
          result.matchedSkills,
          result.relatedSkills,
          result.missingSkills,
          result.unverifiedSkills,
          result.relevantProjects,
          result.matchingResponsibilities,
          result.locationCompatibility,
          result.recommendations,
          result.explanation,
          result.modelUsed,
          nowIso,
          nowIso,
        ]
      );
    }

    for (const ev of result.evidenceItems) {
      await tx.execute(
        `INSERT INTO match_evidence (id, match_id, evidence_type, requirement_text, candidate_evidence, confidence)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [uuidv4(), matchId, ev.evidenceType, ev.requirementText, ev.candidateEvidence, ev.confidence]
      );
    }
  });

  if (result.matchScore >= 85 && !existing) {
    await createNotification({
      userId,
      type: 'excellent_match',
      title: `Excellent Match (${result.matchScore}%): ${job.title}`,
      message: `${job.company_name} — ${result.eligibilityStatus}`,
      metadata: { jobId, matchId, score: result.matchScore },
    });
  }

  return getMatchById(userId, matchId);
}

export async function recalculateAllMatches(userId: string): Promise<{ processed: number; matches: JobMatchDto[] }> {
  const db = getDb();
  const jobs = await db.query<{ id: string }>(
    `SELECT id FROM jobs WHERE user_id = $1 AND is_deleted = $2 AND status != $3`,
    [userId, false, 'expired']
  );

  const matches: JobMatchDto[] = [];
  for (const j of jobs) {
    matches.push(await matchJobForUser(userId, j.id));
  }
  return { processed: matches.length, matches };
}

export async function listMatches(
  userId: string,
  filters: {
    min_score?: number;
    category?: string;
    eligibility?: string;
    fresher_only?: boolean;
    dev_only?: boolean;
    exclude_applied?: boolean;
  } = {}
): Promise<JobMatchDto[]> {
  const db = getDb();
  const conds = ['m.user_id = $1', 'j.is_deleted = $2'];
  const params: unknown[] = [userId, false];

  if (filters.min_score !== undefined) {
    params.push(filters.min_score);
    conds.push(`COALESCE(m.manual_override_score, m.match_score) >= $${params.length}`);
  }
  if (filters.category) {
    params.push(filters.category);
    conds.push(`m.match_category = $${params.length}`);
  }
  if (filters.eligibility) {
    params.push(filters.eligibility);
    conds.push(`m.eligibility_status = $${params.length}`);
  }
  if (filters.exclude_applied) {
    conds.push(
      `NOT EXISTS (SELECT 1 FROM applications a_ex WHERE a_ex.job_id = j.id AND a_ex.user_id = m.user_id AND a_ex.status IN ('Applied','Assessment','Interview','Offer','Rejected','Withdrawn'))`
    );
  }

  const rows = await db.query<Record<string, unknown>>(
    `SELECT m.*, j.title AS job_title, j.company_name, j.location, j.work_mode, j.application_url,
            j.description AS job_description, j.required_skills AS job_required_skills,
            j.experience_min_years, j.experience_requirement, j.employment_type
     FROM job_matches m
     JOIN jobs j ON j.id = m.job_id
     WHERE ${conds.join(' AND ')}
     ORDER BY COALESCE(m.manual_override_score, m.match_score) DESC`,
    params
  );

  let filtered = rows;
  if (filters.fresher_only) {
    filtered = filtered.filter((r) =>
      isFresherJob({
        title: String(r.job_title ?? ''),
        description: String(r.job_description ?? ''),
        experience_min_years:
          r.experience_min_years !== null && r.experience_min_years !== undefined
            ? Number(r.experience_min_years)
            : null,
        experience_requirement: String(r.experience_requirement ?? ''),
        employment_type: String(r.employment_type ?? ''),
      })
    );
  }
  if (filters.dev_only) {
    filtered = filtered.filter((r) =>
      isSoftwareDeveloperJob({
        title: String(r.job_title ?? ''),
        description: String(r.job_description ?? ''),
        required_skills: parseJsonColumn<string[]>(r.job_required_skills, []),
      })
    );
  }

  return filtered.map(mapMatchRow);
}

export async function getMatchById(userId: string, matchId: string): Promise<JobMatchDto> {
  const db = getDb();
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT m.*, j.title AS job_title, j.company_name, j.location, j.work_mode, j.application_url
     FROM job_matches m
     JOIN jobs j ON j.id = m.job_id
     WHERE m.id = $1 AND m.user_id = $2`,
    [matchId, userId]
  );
  if (!row) throw new NotFoundError('JobMatch', matchId);
  const dto = mapMatchRow(row);
  const evRows = await db.query<Record<string, unknown>>(
    `SELECT * FROM match_evidence WHERE match_id = $1`,
    [matchId]
  );
  dto.evidence = evRows.map((e) => ({
    id: String(e.id),
    evidence_type: String(e.evidence_type),
    requirement_text: String(e.requirement_text),
    candidate_evidence: String(e.candidate_evidence),
    confidence: Number(e.confidence ?? 1),
  }));
  return dto;
}

export async function overrideMatchScore(
  userId: string,
  matchId: string,
  input: { manual_override_score?: number | null; user_feedback?: string }
): Promise<JobMatchDto> {
  const db = getDb();
  const current = await getMatchById(userId, matchId);
  await db.execute(
    `UPDATE job_matches SET manual_override_score=$1, user_feedback=$2, updated_at=$3 WHERE id=$4 AND user_id=$5`,
    [
      input.manual_override_score !== undefined ? input.manual_override_score : current.manual_override_score,
      input.user_feedback ?? current.user_feedback,
      new Date().toISOString(),
      matchId,
      userId,
    ]
  );
  return getMatchById(userId, matchId);
}
