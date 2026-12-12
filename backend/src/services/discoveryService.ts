import crypto from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import { cosineSimilarity, generateDeterministicEmbedding } from '../ai/embeddings';
import { parseJobDescription } from '../ai/jobParser';
import { normalizeSkill } from '../ai/skillsTaxonomy';
import { COMPANY_CAREER_WATCHLIST } from '../config/companyWatchlist';
import { stripHtml, type JobDiscoveryParams, type NormalizedJobPayload } from '../connectors/base';
import { getConnector } from '../connectors/registry';
import { UrlImporterConnector } from '../connectors/urlImporter';
import { AppError, NotFoundError } from '../core/errors';
import { decryptSecret, encryptSecret } from '../core/security';
import { getDb, parseBoolColumn, parseJsonColumn } from '../database/client';
import { createNotification } from './notificationService';

export interface JobDto {
  id: string;
  user_id: string;
  canonical_hash: string;
  external_id: string;
  company_name: string;
  company_website: string;
  company_logo_url: string;
  title: string;
  description: string;
  responsibilities: string[];
  required_skills: string[];
  preferred_skills: string[];
  experience_min_years: number | null;
  experience_max_years: number | null;
  experience_requirement: string;
  education_requirement: string;
  employment_type: string;
  work_mode: string;
  location: string;
  country: string;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string;
  salary_text: string;
  published_at: string | null;
  discovered_at: string;
  first_seen_at: string;
  last_verified_at: string | null;
  application_deadline: string | null;
  primary_source: string;
  source_url: string;
  application_url: string;
  career_page_url: string;
  contact_email: string;
  status: string;
  triage_status: string;
  is_synthetic: boolean;
  notes: string;
  match_score?: number | null;
  match_category?: string | null;
  eligibility_status?: string | null;
  matched_skills?: string[];
  missing_skills?: string[];
  application_status?: string | null;
  source_references?: Array<{
    id: string;
    source_name: string;
    source_job_id: string;
    source_url: string;
    application_url: string;
    first_seen_at: string;
    last_seen_at: string;
  }>;
}

export function normalizeApplicationUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const u = new URL(rawUrl.trim());
    const dropParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'ref', 'gh_src'];
    for (const p of dropParams) u.searchParams.delete(p);
    u.hash = '';
    const pathname = u.pathname.replace(/\/+$/, '') || '/';
    return `${u.protocol}//${u.host.toLowerCase()}${pathname}${u.search}`;
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

export function buildCanonicalHash(company: string, title: string, location: string): string {
  const norm = [company, title, location]
    .map((s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())
    .join('|');
  return crypto.createHash('sha256').update(norm).digest('hex').slice(0, 32);
}

function mapJobRow(row: Record<string, unknown>): JobDto {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    canonical_hash: String(row.canonical_hash),
    external_id: String(row.external_id ?? ''),
    company_name: String(row.company_name),
    company_website: String(row.company_website ?? ''),
    company_logo_url: String(row.company_logo_url ?? ''),
    title: String(row.title),
    description: String(row.description ?? ''),
    responsibilities: parseJsonColumn<string[]>(row.responsibilities, []),
    required_skills: parseJsonColumn<string[]>(row.required_skills, []),
    preferred_skills: parseJsonColumn<string[]>(row.preferred_skills, []),
    experience_min_years:
      row.experience_min_years !== null && row.experience_min_years !== undefined
        ? Number(row.experience_min_years)
        : null,
    experience_max_years:
      row.experience_max_years !== null && row.experience_max_years !== undefined
        ? Number(row.experience_max_years)
        : null,
    experience_requirement: String(row.experience_requirement ?? ''),
    education_requirement: String(row.education_requirement ?? ''),
    employment_type: String(row.employment_type ?? 'full_time'),
    work_mode: String(row.work_mode ?? 'unknown'),
    location: String(row.location ?? ''),
    country: String(row.country ?? ''),
    salary_min: row.salary_min !== null && row.salary_min !== undefined ? Number(row.salary_min) : null,
    salary_max: row.salary_max !== null && row.salary_max !== undefined ? Number(row.salary_max) : null,
    salary_currency: String(row.salary_currency ?? ''),
    salary_text: String(row.salary_text ?? ''),
    published_at: row.published_at ? String(row.published_at) : null,
    discovered_at: String(row.discovered_at),
    first_seen_at: String(row.first_seen_at),
    last_verified_at: row.last_verified_at ? String(row.last_verified_at) : null,
    application_deadline: row.application_deadline ? String(row.application_deadline) : null,
    primary_source: String(row.primary_source),
    source_url: String(row.source_url ?? ''),
    application_url: String(row.application_url ?? ''),
    career_page_url: String(row.career_page_url ?? ''),
    contact_email: String(row.contact_email ?? ''),
    status: String(row.status),
    triage_status: String(row.triage_status ?? 'new'),
    is_synthetic: parseBoolColumn(row.is_synthetic),
    notes: String(row.notes ?? ''),
    match_score: row.match_score !== undefined && row.match_score !== null ? Number(row.match_score) : null,
    match_category: row.match_category ? String(row.match_category) : null,
    eligibility_status: row.eligibility_status ? String(row.eligibility_status) : null,
    matched_skills: row.matched_skills ? parseJsonColumn<string[]>(row.matched_skills, []) : undefined,
    missing_skills: row.missing_skills ? parseJsonColumn<string[]>(row.missing_skills, []) : undefined,
    application_status: row.application_status ? String(row.application_status) : null,
  };
}

export async function ingestNormalizedJob(
  userId: string,
  payload: NormalizedJobPayload,
  sourceId: string | null = null,
  options: { isSynthetic?: boolean } = {}
): Promise<{ job: JobDto; action: 'created' | 'updated' | 'duplicate' }> {
  const db = getDb();
  const normAppUrl = normalizeApplicationUrl(payload.applicationUrl);
  const canonicalHash = buildCanonicalHash(payload.companyName, payload.title, payload.location);
  const { parsed } = await parseJobDescription(userId, payload.title, payload.description, payload.location);
  const descEmbedding = generateDeterministicEmbedding(`${payload.title}\n${payload.description}`);
  const nowIso = new Date().toISOString();

  // 1. Check source_name + source_job_id reference
  let existingJobRow: Record<string, unknown> | null = null;
  if (payload.externalId) {
    const refRow = await db.queryOne<{ job_id: string }>(
      `SELECT r.job_id FROM job_source_references r
       JOIN jobs j ON j.id = r.job_id
       WHERE j.user_id = $1 AND r.source_name = $2 AND r.source_job_id = $3 AND j.is_deleted = $4`,
      [userId, payload.sourceName, payload.externalId, false]
    );
    if (refRow) {
      existingJobRow = await db.queryOne<Record<string, unknown>>(`SELECT * FROM jobs WHERE id = $1`, [refRow.job_id]);
    }
  }

  // 2. Check normalized application URL across sources
  if (!existingJobRow && normAppUrl) {
    const urlCandidates = await db.query<Record<string, unknown>>(
      `SELECT * FROM jobs WHERE user_id = $1 AND LOWER(company_name) = LOWER($2) AND is_deleted = $3`,
      [userId, payload.companyName, false]
    );
    existingJobRow =
      urlCandidates.find((c) => normalizeApplicationUrl(String(c.application_url || '')) === normAppUrl) || null;
  }

  // 3. Check canonical hash + description similarity guard (prevents falsely merging unrelated vacancies)
  if (!existingJobRow) {
    const hashCandidate = await db.queryOne<Record<string, unknown>>(
      `SELECT * FROM jobs WHERE user_id = $1 AND canonical_hash = $2 AND is_deleted = $3`,
      [userId, canonicalHash, false]
    );
    if (hashCandidate) {
      const existingEmb = parseJsonColumn<number[]>(hashCandidate.description_embedding, []);
      const sim =
        existingEmb.length === descEmbedding.length
          ? cosineSimilarity(existingEmb, descEmbedding)
          : String(hashCandidate.description) === payload.description
            ? 1.0
            : 0.5;
      if (sim >= 0.72) {
        existingJobRow = hashCandidate;
      }
    }
  }

  const finalWorkMode = payload.workMode !== 'unknown' ? payload.workMode : parsed.work_mode;
  const finalEmpType = payload.employmentType || parsed.employment_type;
  const extractedEmailMatch = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.exec(payload.description || '');
  const resolvedContactEmail =
    payload.contactEmail?.trim() ||
    (extractedEmailMatch && !/@(?:infopark\.in|technopark\.in)$/i.test(extractedEmailMatch[0])
      ? extractedEmailMatch[0]
      : '');
  const snapshotHash = crypto
    .createHash('sha256')
    .update(`${payload.title}|${payload.description}|${payload.location}`)
    .digest('hex')
    .slice(0, 24);

  if (existingJobRow) {
    const jobId = String(existingJobRow.id);
    const existingRef = await db.queryOne<{ id: string }>(
      `SELECT id FROM job_source_references WHERE job_id = $1 AND source_name = $2 AND source_job_id = $3`,
      [jobId, payload.sourceName, payload.externalId || canonicalHash]
    );

    await db.transaction(async (tx) => {
      await tx.execute(
        `UPDATE jobs
         SET last_verified_at = $1,
             updated_at = $2,
             contact_email = CASE WHEN contact_email = '' THEN $3 ELSE contact_email END,
             description = CASE WHEN LENGTH($4) > LENGTH(description) THEN $4 ELSE description END
         WHERE id = $5`,
        [nowIso, nowIso, resolvedContactEmail, payload.description, jobId]
      );
      await tx.execute(
        `INSERT INTO job_source_references (id, job_id, source_id, source_name, source_job_id, source_url, application_url, raw_payload, first_seen_at, last_seen_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (source_name, source_job_id, job_id) DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at`,
        [
          uuidv4(),
          jobId,
          sourceId,
          payload.sourceName,
          payload.externalId || canonicalHash,
          payload.sourceUrl,
          payload.applicationUrl,
          payload.rawPayload,
          nowIso,
          nowIso,
        ]
      );

      const lastSnap = await tx.queryOne<{ snapshot_hash: string }>(
        `SELECT snapshot_hash FROM job_snapshots WHERE job_id = $1 ORDER BY captured_at DESC LIMIT 1`,
        [jobId]
      );
      if (!lastSnap || lastSnap.snapshot_hash !== snapshotHash) {
        await tx.execute(
          `INSERT INTO job_snapshots (id, job_id, snapshot_hash, title, description, status, raw_data)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [uuidv4(), jobId, snapshotHash, payload.title, payload.description, 'active', payload.rawPayload]
        );
      }
    });

    const updated = await getJobById(userId, jobId);
    return { job: updated, action: existingRef ? 'duplicate' : 'updated' };
  }

  // Create new canonical vacancy
  const jobId = uuidv4();
  // Ensure unique canonical_hash even when distinct description had identical title+company+location
  const uniqueHashCheck = await db.queryOne<{ id: string }>(
    `SELECT id FROM jobs WHERE user_id = $1 AND canonical_hash = $2`,
    [userId, canonicalHash]
  );
  const safeCanonicalHash = uniqueHashCheck ? `${canonicalHash.slice(0, 22)}_${snapshotHash.slice(0, 8)}` : canonicalHash;

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO jobs (
        id, user_id, canonical_hash, external_id, company_name, company_website, company_logo_url,
        title, description, responsibilities, required_skills, preferred_skills,
        experience_min_years, experience_max_years, experience_requirement, education_requirement,
        employment_type, work_mode, location, country, salary_min, salary_max, salary_currency, salary_text,
        published_at, discovered_at, first_seen_at, last_verified_at, application_deadline,
        primary_source, source_url, application_url, career_page_url, contact_email, status, triage_status, is_synthetic, description_embedding
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38
      )`,
      [
        jobId,
        userId,
        safeCanonicalHash,
        payload.externalId,
        payload.companyName,
        payload.companyWebsite,
        payload.companyLogoUrl,
        payload.title,
        payload.description,
        parsed.responsibilities,
        parsed.required_skills,
        parsed.preferred_skills,
        parsed.experience_min_years,
        parsed.experience_max_years,
        parsed.experience_requirement,
        parsed.education_requirement,
        finalEmpType,
        finalWorkMode,
        payload.location,
        payload.country,
        payload.salaryMin,
        payload.salaryMax,
        payload.salaryCurrency,
        payload.salaryText,
        payload.publishedAt,
        nowIso,
        nowIso,
        nowIso,
        payload.applicationDeadline,
        payload.sourceName,
        payload.sourceUrl,
        payload.applicationUrl,
        payload.careerPageUrl,
        resolvedContactEmail,
        'active',
        'new',
        Boolean(options.isSynthetic),
        tx.dialect === 'postgres' ? `[${descEmbedding.join(',')}]` : descEmbedding,
      ]
    );

    await tx.execute(
      `INSERT INTO job_source_references (id, job_id, source_id, source_name, source_job_id, source_url, application_url, raw_payload, first_seen_at, last_seen_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        uuidv4(),
        jobId,
        sourceId,
        payload.sourceName,
        payload.externalId || safeCanonicalHash,
        payload.sourceUrl,
        payload.applicationUrl,
        payload.rawPayload,
        nowIso,
        nowIso,
      ]
    );

    await tx.execute(
      `INSERT INTO job_snapshots (id, job_id, snapshot_hash, title, description, status, raw_data)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [uuidv4(), jobId, snapshotHash, payload.title, payload.description, 'active', payload.rawPayload]
    );

    for (const sk of parsed.required_skills) {
      const norm = normalizeSkill(sk);
      await tx.execute(
        `INSERT INTO job_skills (id, job_id, name, normalized_name, requirement_level, category)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
        [uuidv4(), jobId, norm.canonical, norm.normalizedKey, 'required', norm.category]
      );
    }
    for (const sk of parsed.preferred_skills) {
      const norm = normalizeSkill(sk);
      await tx.execute(
        `INSERT INTO job_skills (id, job_id, name, normalized_name, requirement_level, category)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
        [uuidv4(), jobId, norm.canonical, norm.normalizedKey, 'preferred', norm.category]
      );
    }
  });

  const job = await getJobById(userId, jobId);
  return { job, action: 'created' };
}

export function isFresherJob(job: {
  title: string;
  description: string;
  experience_min_years: number | null;
  experience_requirement: string;
  employment_type: string;
}): boolean {
  const titleLower = job.title.toLowerCase();
  const combined = `${job.title} ${job.experience_requirement} ${job.description}`.toLowerCase();

  // Exclude explicit senior/lead/manager roles unless explicitly labeled intern/trainee/fresher
  const isSeniorTitle = /\b(senior|sr\.?|staff|principal|lead|manager|director|architect|head of|vp|chief|iii|iv)\b/i.test(
    titleLower
  );
  const isEntryKeyword = /\b(freshers?|entry[- ]level|new grad|graduate|trainee|intern(?:ship)?|junior|jr\.?|associate)\b/i.test(
    combined
  );

  if (job.experience_min_years !== null && job.experience_min_years > 1) {
    return false;
  }
  if (isSeniorTitle && !/\b(intern|trainee|fresher)\b/i.test(titleLower)) {
    return false;
  }
  if (job.employment_type === 'internship' || job.employment_type === 'trainee') {
    return true;
  }
  if (job.experience_min_years !== null && job.experience_min_years <= 1) {
    return true;
  }
  if (isEntryKeyword) {
    return true;
  }
  if (/\b0\s*[-–to]+\s*[12]\s*(?:yrs?|years?)\b/i.test(combined)) {
    return true;
  }
  return false;
}

export function isSoftwareDeveloperJob(job: {
  title: string;
  description: string;
  required_skills?: string[];
}): boolean {
  const titleLower = job.title.toLowerCase();
  const isNonDevTitle =
    /\b(business\s+development|bde|bda|sales|inside\s+sales|telecaller|tele-?sales|digital\s+marketing|seo|social\s+media|content\s+writer|copywriter|hr|human\s+resources|recruiter|talent\s+acquisition|placement|accountant|accounts|finance|tally|customer\s+support|voice\s+process|bpo|office\s+assistant|admin|data\s+entry)\b/i.test(
      titleLower
    );
  if (isNonDevTitle) return false;

  const devTitlePattern =
    /\b(software|developer|programmer|engineer|sde|full[- ]?stack|back[- ]?end|front[- ]?end|web\s+developer|mobile\s+developer|app\s+developer|python|java\b|node\.?js|react|angular|vue|next\.?js|typescript|javascript|\.net|php|laravel|django|flask|fastapi|flutter|android|ios|ai\b|ml\b|machine\s+learning|data\s+scien|data\s+engineer|devops|cloud|qa\b|test\s+automation|sdet|embedded|firmware|iot|mern|mean)\b/i;

  if (devTitlePattern.test(titleLower)) return true;

  const skillsCount = (job.required_skills || []).length;
  if (skillsCount >= 2 && /\b(coding|programming|api|database|git|software)\b/i.test(job.description)) {
    return true;
  }
  return false;
}

const INDIA_GEO_REGEX =
  /\b(india|bengaluru|bangalore|kochi|cochin|trivandrum|thiruvananthapuram|kozhikode|calicut|thrissur|kerala|chennai|coimbatore|madurai|tamil\s*nadu|hyderabad|secunderabad|telangana|visakhapatnam|vizag|vijayawada|andhra\s*pradesh|pune|mumbai|navi\s*mumbai|thane|nagpur|maharashtra|gurgaon|gurugram|faridabad|haryana|noida|greater\s*noida|lucknow|uttar\s*pradesh|new\s*delhi|delhi|ncr|ahmedabad|gandhinagar|surat|vadodara|gift\s*city|gujarat|kolkata|salt\s*lake|west\s*bengal|bhubaneswar|odisha|chandigarh|mohali|punjab|jaipur|rajasthan|indore|bhopal|madhya\s*pradesh|goa|technopark|infopark|cyberpark|hitec\s*city|hinjawadi|hinjewadi|magarpatta|tidel|elcot|electronic\s*city|whitefield|koramangala|hsr\s*layout|indiranagar|marathahalli|seepz)\b/i;

const FOREIGN_GEO_RESTRICTED_REGEX =
  /\b(us\s*only|usa\s*only|u\.s\.\s*only|uk\s*only|canada\s*only|eu\s*only|europe\s*only|emea\s*only|latam\s*only|north\s*america\s*only|americas\s*only|apac\s*only|united\s*states|united\s*kingdom|usa|u\.s\.a\.|germany|france|netherlands|canada|australia|singapore|japan|brazil|spain|poland|ireland|sweden|switzerland)\b/i;

const GLOBAL_REMOTE_ALLOW_REGEX =
  /\b(worldwide|anywhere|global|everywhere|international|remote[- ]first|distributed|100%\s*remote|fully\s*remote|any\s*time\s*zone|asia[- ]pacific|apac)\b/i;

export function isIndiaJobLocation(job: {
  location?: string;
  country?: string;
  title?: string;
}): boolean {
  const c = String(job.country || '').trim().toUpperCase();
  if (c === 'IN' || c === 'INDIA') return true;
  const text = `${job.location || ''} ${job.title || ''}`;
  return INDIA_GEO_REGEX.test(text);
}

/**
 * Policy: Accept all India-based vacancies (onsite/hybrid/remote).
 * Outside India: accept ONLY if the position is fully remote and not locked to a foreign-only region.
 */
export function isEligibleGeographyAndRemote(job: {
  location?: string;
  country?: string;
  workMode?: string;
  work_mode?: string;
  title?: string;
  description?: string;
}): boolean {
  if (isIndiaJobLocation(job)) {
    return true;
  }

  const mode = String(job.workMode ?? job.work_mode ?? '').toLowerCase();
  if (mode !== 'remote') {
    return false;
  }

  const headerText = `${job.location || ''} ${job.title || ''}`;
  if (/\b(hybrid|on[- ]site|onsite|in[- ]office)\b/i.test(headerText)) {
    return false;
  }

  const allowsGlobal = GLOBAL_REMOTE_ALLOW_REGEX.test(`${headerText} ${job.description || ''}`);
  const countryCode = String(job.country || '').trim().toUpperCase();
  if (countryCode && countryCode !== 'IN' && countryCode !== 'INDIA' && countryCode !== 'REMOTE' && !allowsGlobal) {
    return false;
  }

  if (FOREIGN_GEO_RESTRICTED_REGEX.test(headerText) && !allowsGlobal) {
    return false;
  }

  return true;
}

export function isEntryLevel0To2YearsJob(job: {
  title: string;
  description: string;
  experience_min_years: number | null;
  experience_max_years?: number | null;
  experience_requirement: string;
  employment_type: string;
}): boolean {
  if (isFresherJob(job)) return true;
  const titleLower = job.title.toLowerCase();
  if (/\b(senior|sr\.?|staff|principal|lead|manager|director|architect|head of|vp|chief|iii|iv|l5|l6)\b/i.test(titleLower)) {
    return false;
  }
  if (job.experience_min_years !== null) {
    return job.experience_min_years <= 2;
  }
  const combined = `${job.title} ${job.experience_requirement} ${job.description}`.toLowerCase();
  if (/\b([3-9]|1\d)\s*\+?\s*(?:yrs?|years?)\b/i.test(combined)) {
    return false;
  }
  if (/\b(sde[- ]?1|sde[- ]?i\b|engineer[- ]?i\b|level\s*1|0\s*[-–to]+\s*2\s*(?:yrs?|years?)|1\s*[-–to]+\s*2\s*(?:yrs?|years?)|early career)\b/i.test(combined)) {
    return true;
  }
  return false;
}

export async function expirePastDeadlineJobs(userId?: string): Promise<number> {
  const db = getDb();
  const rows = userId
    ? await db.query<{ id: string; application_deadline: string }>(
        `SELECT id, application_deadline FROM jobs WHERE user_id = $1 AND status = 'active' AND is_deleted = $2 AND application_deadline IS NOT NULL AND application_deadline != ''`,
        [userId, false]
      )
    : await db.query<{ id: string; application_deadline: string }>(
        `SELECT id, application_deadline FROM jobs WHERE status = 'active' AND is_deleted = $1 AND application_deadline IS NOT NULL AND application_deadline != ''`,
        [false]
      );

  const nowMs = Date.now();
  const nowIso = new Date().toISOString();
  let expiredCount = 0;
  for (const r of rows) {
    const deadlineMs = new Date(String(r.application_deadline)).getTime();
    if (!Number.isNaN(deadlineMs) && deadlineMs < nowMs) {
      await db.execute(
        `UPDATE jobs SET status = 'expired', last_verified_at = $1, updated_at = $2 WHERE id = $3`,
        [nowIso, nowIso, String(r.id)]
      );
      expiredCount++;
    }
  }
  return expiredCount;
}

export async function pruneNonRemoteOutsideIndiaJobs(userId?: string): Promise<number> {
  const db = getDb();
  const rows = userId
    ? await db.query<Record<string, unknown>>(
        `SELECT id, title, description, location, country, work_mode FROM jobs WHERE user_id = $1 AND is_deleted = $2 AND is_synthetic = $3`,
        [userId, false, false]
      )
    : await db.query<Record<string, unknown>>(
        `SELECT id, title, description, location, country, work_mode FROM jobs WHERE is_deleted = $1 AND is_synthetic = $2`,
        [false, false]
      );

  let pruned = 0;
  const nowIso = new Date().toISOString();
  for (const r of rows) {
    const ok = isEligibleGeographyAndRemote({
      title: String(r.title || ''),
      description: String(r.description || ''),
      location: String(r.location || ''),
      country: String(r.country || ''),
      work_mode: String(r.work_mode || ''),
    });
    if (!ok) {
      await db.execute(`UPDATE jobs SET is_deleted = $1, deleted_at = $2, updated_at = $3 WHERE id = $4`, [
        true,
        nowIso,
        nowIso,
        String(r.id),
      ]);
      pruned++;
    }
  }
  return pruned;
}

export async function listJobs(
  userId: string,
  filters: {
    search?: string;
    status?: string;
    triage_status?: string;
    work_mode?: string;
    source?: string;
    company?: string;
    location?: string;
    min_score?: number;
    eligibility?: string;
    fresher_only?: boolean;
    dev_only?: boolean;
    exclude_applied?: boolean;
    sort_by?: string;
    limit?: number;
    offset?: number;
  } = {}
): Promise<{ items: JobDto[]; total: number }> {
  const db = getDb();
  const conditions: string[] = ['j.user_id = $1', 'j.is_deleted = $2'];
  const params: unknown[] = [userId, false];

  const addParam = (val: unknown) => {
    params.push(val);
    return `$${params.length}`;
  };

  if (filters.status) {
    conditions.push(`j.status = ${addParam(filters.status)}`);
  }
  if (filters.triage_status) {
    conditions.push(`j.triage_status = ${addParam(filters.triage_status)}`);
  }
  if (filters.work_mode) {
    conditions.push(`j.work_mode = ${addParam(filters.work_mode)}`);
  }
  if (filters.source) {
    conditions.push(`j.primary_source = ${addParam(filters.source)}`);
  }
  if (filters.company) {
    conditions.push(`LOWER(j.company_name) LIKE LOWER(${addParam(`%${filters.company}%`)})`);
  }
  if (filters.location) {
    conditions.push(`LOWER(j.location) LIKE LOWER(${addParam(`%${filters.location}%`)})`);
  }
  if (filters.search) {
    const p = addParam(`%${filters.search}%`);
    conditions.push(`(LOWER(j.title) LIKE LOWER(${p}) OR LOWER(j.company_name) LIKE LOWER(${p}) OR LOWER(j.description) LIKE LOWER(${p}))`);
  }
  if (filters.min_score !== undefined) {
    conditions.push(`COALESCE(m.manual_override_score, m.match_score, 0) >= ${addParam(filters.min_score)}`);
  }
  if (filters.eligibility) {
    conditions.push(`m.eligibility_status = ${addParam(filters.eligibility)}`);
  }
  if (filters.exclude_applied) {
    conditions.push(
      `NOT EXISTS (SELECT 1 FROM applications a_ex WHERE a_ex.job_id = j.id AND a_ex.user_id = j.user_id AND a_ex.status IN ('Applied','Assessment','Interview','Offer','Rejected','Withdrawn'))`
    );
  }

  let orderClause = 'COALESCE(m.manual_override_score, m.match_score, -1) DESC, j.discovered_at DESC';
  switch (filters.sort_by) {
    case 'newest':
      orderClause = 'COALESCE(j.published_at, j.discovered_at) DESC';
      break;
    case 'company':
      orderClause = 'j.company_name ASC';
      break;
    case 'salary':
      orderClause = 'COALESCE(j.salary_max, j.salary_min, 0) DESC';
      break;
    case 'deadline':
      orderClause = 'COALESCE(j.application_deadline, \'9999-12-31\') ASC';
      break;
    case 'highest_match':
    default:
      orderClause = 'COALESCE(m.manual_override_score, m.match_score, -1) DESC, j.discovered_at DESC';
      break;
  }

  const whereSql = conditions.join(' AND ');
  const limit = Math.min(200, Math.max(1, filters.limit ?? 50));
  const offset = Math.max(0, filters.offset ?? 0);

  if (filters.fresher_only || filters.dev_only) {
    const allRows = await db.query<Record<string, unknown>>(
      `SELECT j.*,
              COALESCE(m.manual_override_score, m.match_score) AS match_score,
              m.match_category,
              m.eligibility_status,
              m.matched_skills,
              m.missing_skills,
              a.status AS application_status
       FROM jobs j
       LEFT JOIN job_matches m ON m.job_id = j.id
       LEFT JOIN applications a ON a.job_id = j.id AND a.user_id = j.user_id
       WHERE ${whereSql}
       ORDER BY ${orderClause}`,
      params
    );
    let filtered = allRows.map(mapJobRow);
    if (filters.fresher_only) filtered = filtered.filter((job) => isFresherJob(job));
    if (filters.dev_only) filtered = filtered.filter((job) => isSoftwareDeveloperJob(job));
    return {
      items: filtered.slice(offset, offset + limit),
      total: filtered.length,
    };
  }

  const countRow = await db.queryOne<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt
     FROM jobs j
     LEFT JOIN job_matches m ON m.job_id = j.id
     WHERE ${whereSql}`,
    params
  );

  const limitParam = addParam(limit);
  const offsetParam = addParam(offset);

  const rows = await db.query<Record<string, unknown>>(
    `SELECT j.*,
            COALESCE(m.manual_override_score, m.match_score) AS match_score,
            m.match_category,
            m.eligibility_status,
            m.matched_skills,
            m.missing_skills,
            a.status AS application_status
     FROM jobs j
     LEFT JOIN job_matches m ON m.job_id = j.id
     LEFT JOIN applications a ON a.job_id = j.id AND a.user_id = j.user_id
     WHERE ${whereSql}
     ORDER BY ${orderClause}
     LIMIT ${limitParam} OFFSET ${offsetParam}`,
    params
  );

  return {
    items: rows.map(mapJobRow),
    total: Number(countRow?.cnt ?? 0),
  };
}

export async function getJobById(userId: string, jobId: string): Promise<JobDto> {
  const db = getDb();
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT j.*,
            COALESCE(m.manual_override_score, m.match_score) AS match_score,
            m.match_category,
            m.eligibility_status,
            m.matched_skills,
            m.missing_skills,
            a.status AS application_status
     FROM jobs j
     LEFT JOIN job_matches m ON m.job_id = j.id
     LEFT JOIN applications a ON a.job_id = j.id AND a.user_id = j.user_id
     WHERE j.id = $1 AND j.user_id = $2 AND j.is_deleted = $3`,
    [jobId, userId, false]
  );
  if (!row) throw new NotFoundError('Job', jobId);
  const dto = mapJobRow(row);
  const refs = await db.query<Record<string, unknown>>(
    `SELECT * FROM job_source_references WHERE job_id = $1 ORDER BY first_seen_at ASC`,
    [jobId]
  );
  dto.source_references = refs.map((r) => ({
    id: String(r.id),
    source_name: String(r.source_name),
    source_job_id: String(r.source_job_id),
    source_url: String(r.source_url ?? ''),
    application_url: String(r.application_url ?? ''),
    first_seen_at: String(r.first_seen_at),
    last_seen_at: String(r.last_seen_at),
  }));
  return dto;
}

export async function updateJobTriage(
  userId: string,
  jobId: string,
  patch: { triage_status?: string; status?: string; notes?: string }
): Promise<JobDto> {
  const db = getDb();
  const current = await getJobById(userId, jobId);
  await db.execute(
    `UPDATE jobs SET triage_status=$1, status=$2, notes=$3, updated_at=$4 WHERE id=$5 AND user_id=$6`,
    [
      patch.triage_status ?? current.triage_status,
      patch.status ?? current.status,
      patch.notes ?? current.notes,
      new Date().toISOString(),
      jobId,
      userId,
    ]
  );
  return getJobById(userId, jobId);
}

function encryptSourceConfigSecrets(
  rawConfig: Record<string, unknown>,
  existingRaw?: Record<string, unknown>
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...(existingRaw || {}), ...rawConfig };
  if (typeof rawConfig.apiKey === 'string' && rawConfig.apiKey.trim()) {
    next.encryptedApiKey = encryptSecret(rawConfig.apiKey.trim());
  }
  if (typeof rawConfig.appKey === 'string' && rawConfig.appKey.trim()) {
    next.encryptedAppKey = encryptSecret(rawConfig.appKey.trim());
  }
  delete next.apiKey;
  delete next.appKey;
  delete next.hasApiKey;
  delete next.hasAppKey;
  return next;
}

function redactSourceConfigSecrets(rawConfig: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = { ...rawConfig };
  const hasApiKey = Boolean(rawConfig.encryptedApiKey || rawConfig.apiKey);
  const hasAppKey = Boolean(rawConfig.encryptedAppKey || rawConfig.appKey);
  delete safe.encryptedApiKey;
  delete safe.encryptedAppKey;
  delete safe.apiKey;
  delete safe.appKey;
  if (hasApiKey) safe.hasApiKey = true;
  if (hasAppKey) safe.hasAppKey = true;
  return safe;
}

function decryptSourceConfigSecrets(rawConfig: Record<string, unknown>): Record<string, unknown> {
  const decrypted: Record<string, unknown> = { ...rawConfig };
  if (typeof rawConfig.encryptedApiKey === 'string' && rawConfig.encryptedApiKey) {
    try {
      decrypted.apiKey = decryptSecret(rawConfig.encryptedApiKey);
    } catch {
      decrypted.apiKey = '';
    }
  }
  if (typeof rawConfig.encryptedAppKey === 'string' && rawConfig.encryptedAppKey) {
    try {
      decrypted.appKey = decryptSecret(rawConfig.encryptedAppKey);
    } catch {
      decrypted.appKey = '';
    }
  }
  return decrypted;
}

function redactSecretStrings(msg: string, config: Record<string, unknown>): string {
  let out = msg;
  for (const k of ['apiKey', 'appKey']) {
    const val = typeof config[k] === 'string' ? config[k].trim() : '';
    if (val) out = out.split(val).join('***');
  }
  return out;
}

export async function listJobSources(userId: string) {
  const db = getDb();
  const rows = await db.query<Record<string, unknown>>(
    `SELECT js.*,
            COALESCE(
              (SELECT COUNT(DISTINCT jsr.job_id)
               FROM job_source_references jsr
               JOIN jobs j ON j.id = jsr.job_id
               WHERE jsr.source_id = js.id AND j.is_deleted = $2),
              0
            ) AS linked_jobs_count,
            COALESCE(
              (SELECT l.jobs_fetched FROM job_sync_logs l WHERE l.source_id = js.id ORDER BY l.started_at DESC LIMIT 1),
              0
            ) AS last_sync_fetched,
            COALESCE(
              (SELECT l.duplicates_skipped FROM job_sync_logs l WHERE l.source_id = js.id ORDER BY l.started_at DESC LIMIT 1),
              0
            ) AS last_sync_duplicates
     FROM job_sources js
     WHERE js.user_id = $1
     ORDER BY js.created_at DESC`,
    [userId, false]
  );
  return rows.map((r) => ({
    id: String(r.id),
    user_id: String(r.user_id),
    name: String(r.name),
    connector_type: String(r.connector_type),
    base_url: String(r.base_url ?? ''),
    config: redactSourceConfigSecrets(parseJsonColumn<Record<string, unknown>>(r.config, {})),
    schedule_interval: String(r.schedule_interval ?? 'manual'),
    is_enabled: parseBoolColumn(r.is_enabled),
    last_synced_at: r.last_synced_at ? String(r.last_synced_at) : null,
    last_status: String(r.last_status ?? 'never'),
    last_error: String(r.last_error ?? ''),
    jobs_discovered_count: Number(r.jobs_discovered_count ?? 0),
    linked_jobs_count: Number(r.linked_jobs_count ?? 0),
    last_sync_fetched: Number(r.last_sync_fetched ?? 0),
    last_sync_duplicates: Number(r.last_sync_duplicates ?? 0),
    created_at: String(r.created_at),
  }));
}

export async function createJobSource(
  userId: string,
  input: {
    name: string;
    connector_type: string;
    base_url?: string;
    config?: Record<string, unknown>;
    schedule_interval?: string;
    is_enabled?: boolean;
  }
) {
  getConnector(input.connector_type);
  const db = getDb();
  const id = uuidv4();
  const securedConfig = encryptSourceConfigSecrets(input.config ?? {});
  await db.execute(
    `INSERT INTO job_sources (id, user_id, name, connector_type, base_url, config, schedule_interval, is_enabled)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      id,
      userId,
      input.name.trim(),
      input.connector_type.toLowerCase(),
      input.base_url ?? '',
      securedConfig,
      input.schedule_interval ?? 'manual',
      input.is_enabled !== false,
    ]
  );
  const list = await listJobSources(userId);
  return list.find((s) => s.id === id)!;
}

export async function seedDefaultJobSources(userId: string) {
  const existing = await listJobSources(userId);

  const defaults = [
    {
      name: 'Infopark Kochi / Kerala Jobs',
      connector_type: 'infopark',
      base_url: 'https://infopark.in/companies-job',
      config: { limit: 60 },
      schedule_interval: 'daily',
      is_enabled: true,
    },
    {
      name: 'Technopark Trivandrum Jobs',
      connector_type: 'technopark',
      base_url: 'https://technopark.in/job-search',
      config: { limit: 30 },
      schedule_interval: 'daily',
      is_enabled: true,
    },
    {
      name: 'Remotive Remote Tech Jobs',
      connector_type: 'remotive',
      base_url: 'https://remotive.com/api/remote-jobs',
      config: { category: 'software-dev', limit: 30 },
      schedule_interval: 'daily',
      is_enabled: true,
    },
    {
      name: 'Himalayas Global Remote Tech',
      connector_type: 'himalayas',
      base_url: 'https://himalayas.app/jobs/api',
      config: { limit: 30 },
      schedule_interval: 'daily',
      is_enabled: true,
    },
    {
      name: 'Jobicy Remote Dev Jobs',
      connector_type: 'jobicy',
      base_url: 'https://jobicy.com/api/v2/remote-jobs',
      config: { tag: 'dev', limit: 30 },
      schedule_interval: 'daily',
      is_enabled: true,
    },
    {
      name: 'Arbeitnow Public Tech Board',
      connector_type: 'arbeitnow',
      base_url: 'https://www.arbeitnow.com/api/job-board-api',
      config: { limit: 25 },
      schedule_interval: 'daily',
      is_enabled: true,
    },
    {
      name: 'Working Nomads Remote Dev',
      connector_type: 'workingnomads',
      base_url: 'https://www.workingnomads.com/api/exposed_jobs/?category=development',
      config: { category: 'development', limit: 40 },
      schedule_interval: 'daily',
      is_enabled: true,
    },
    {
      name: 'Razorpay India (Greenhouse)',
      connector_type: 'greenhouse',
      base_url: 'https://boards.greenhouse.io/razorpaysoftwareprivatelimited',
      config: { boardToken: 'razorpaysoftwareprivatelimited', companyName: 'Razorpay' },
      schedule_interval: 'daily',
      is_enabled: true,
    },
    {
      name: 'Groww India (Greenhouse)',
      connector_type: 'greenhouse',
      base_url: 'https://boards.greenhouse.io/groww',
      config: { boardToken: 'groww', companyName: 'Groww' },
      schedule_interval: 'daily',
      is_enabled: true,
    },
    {
      name: 'CRED India (Lever)',
      connector_type: 'lever',
      base_url: 'https://jobs.lever.co/cred',
      config: { companySlug: 'cred', companyName: 'CRED' },
      schedule_interval: 'daily',
      is_enabled: true,
    },
    {
      name: 'Meesho India (Lever)',
      connector_type: 'lever',
      base_url: 'https://jobs.lever.co/meesho',
      config: { companySlug: 'meesho', companyName: 'Meesho' },
      schedule_interval: 'daily',
      is_enabled: true,
    },
    {
      name: 'Supabase Remote (Ashby)',
      connector_type: 'ashby',
      base_url: 'https://jobs.ashbyhq.com/supabase',
      config: { boardName: 'supabase', companyName: 'Supabase' },
      schedule_interval: 'daily',
      is_enabled: true,
    },
    {
      name: 'Cloudflare (Greenhouse)',
      connector_type: 'greenhouse',
      base_url: 'https://boards.greenhouse.io/cloudflare',
      config: { boardToken: 'cloudflare', companyName: 'Cloudflare' },
      schedule_interval: 'daily',
      is_enabled: true,
    },
    {
      name: 'Linear (Ashby)',
      connector_type: 'ashby',
      base_url: 'https://jobs.ashbyhq.com/linear',
      config: { boardName: 'linear', companyName: 'Linear' },
      schedule_interval: 'daily',
      is_enabled: true,
    },
  ];

  const existingNames = new Set(existing.map((e) => e.name.toLowerCase()));
  for (const src of defaults) {
    if (!existingNames.has(src.name.toLowerCase())) {
      await createJobSource(userId, src);
    }
  }
  return listJobSources(userId);
}

export async function cleanupExistingHtmlDescriptions(userId?: string): Promise<number> {
  const db = getDb();
  const rows = userId
    ? await db.query<{ id: string; description: string }>(`SELECT id, description FROM jobs WHERE user_id = $1`, [userId])
    : await db.query<{ id: string; description: string }>(`SELECT id, description FROM jobs`);

  let cleanedCount = 0;
  for (const r of rows) {
    if (/<[a-z/][^>]*>|&lt;|&gt;|&amp;|&nbsp;|&quot;/i.test(r.description)) {
      const cleaned = stripHtml(r.description);
      if (cleaned !== r.description) {
        await db.execute(`UPDATE jobs SET description = $1, updated_at = $2 WHERE id = $3`, [
          cleaned,
          new Date().toISOString(),
          r.id,
        ]);
        cleanedCount++;
      }
    }
  }
  return cleanedCount;
}

export interface EffectiveWatchlistItem {
  id: string;
  watchlist_key: string;
  name: string;
  region: string;
  state_hub: string;
  connector_type: string;
  careers_url: string;
  config: Record<string, unknown>;
  is_enabled: boolean;
  is_custom: boolean;
}

export async function getEffectiveWatchlistForUser(userId: string): Promise<EffectiveWatchlistItem[]> {
  const db = getDb();
  const rows = await db.query<Record<string, unknown>>(
    `SELECT * FROM user_watchlist_companies WHERE user_id = $1 ORDER BY created_at ASC`,
    [userId]
  );

  const overrideEnabledByKey = new Map<string, boolean>();
  const customItems: EffectiveWatchlistItem[] = [];

  for (const r of rows) {
    const key = String(r.watchlist_key ?? '');
    if (key) {
      overrideEnabledByKey.set(key, parseBoolColumn(r.is_enabled));
    } else {
      customItems.push({
        id: String(r.id),
        watchlist_key: '',
        name: String(r.name),
        region: String(r.region || 'Small Startup'),
        state_hub: String(r.state_hub || ''),
        connector_type: String(r.connector_type),
        careers_url: String(r.careers_url || ''),
        config: parseJsonColumn<Record<string, unknown>>(r.config, {}),
        is_enabled: parseBoolColumn(r.is_enabled),
        is_custom: true,
      });
    }
  }

  const builtInItems: EffectiveWatchlistItem[] = COMPANY_CAREER_WATCHLIST.map((c) => ({
    id: c.id,
    watchlist_key: c.id,
    name: c.name,
    region: c.region,
    state_hub: c.state_hub || '',
    connector_type: c.connector_type,
    careers_url: c.careers_url,
    config: c.config,
    is_enabled: overrideEnabledByKey.has(c.id) ? Boolean(overrideEnabledByKey.get(c.id)) : true,
    is_custom: false,
  }));

  return [...customItems, ...builtInItems];
}

export async function addCustomWatchlistCompany(
  userId: string,
  input: {
    name: string;
    region?: string;
    state_hub?: string;
    connector_type: string;
    careers_url?: string;
    config?: Record<string, unknown>;
  }
): Promise<EffectiveWatchlistItem> {
  getConnector(input.connector_type);
  const db = getDb();
  const id = uuidv4();
  const nowIso = new Date().toISOString();
  await db.execute(
    `INSERT INTO user_watchlist_companies (id, user_id, watchlist_key, name, region, state_hub, connector_type, careers_url, config, is_enabled, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      id,
      userId,
      '',
      input.name.trim(),
      input.region?.trim() || 'Small Startup',
      input.state_hub?.trim() || '',
      input.connector_type.toLowerCase(),
      input.careers_url?.trim() || '',
      input.config ?? {},
      true,
      nowIso,
      nowIso,
    ]
  );
  const all = await getEffectiveWatchlistForUser(userId);
  return all.find((x) => x.id === id)!;
}

export async function toggleWatchlistCompany(
  userId: string,
  idOrKey: string,
  isEnabled: boolean
): Promise<EffectiveWatchlistItem> {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const existingCustom = await db.queryOne<{ id: string }>(
    `SELECT id FROM user_watchlist_companies WHERE id = $1 AND user_id = $2`,
    [idOrKey, userId]
  );

  if (existingCustom) {
    await db.execute(`UPDATE user_watchlist_companies SET is_enabled=$1, updated_at=$2 WHERE id=$3 AND user_id=$4`, [
      isEnabled,
      nowIso,
      existingCustom.id,
      userId,
    ]);
  } else {
    const builtIn = COMPANY_CAREER_WATCHLIST.find((c) => c.id === idOrKey);
    if (!builtIn) throw new NotFoundError('WatchlistCompany', idOrKey);

    const existingOverride = await db.queryOne<{ id: string }>(
      `SELECT id FROM user_watchlist_companies WHERE watchlist_key = $1 AND user_id = $2`,
      [builtIn.id, userId]
    );
    if (existingOverride) {
      await db.execute(`UPDATE user_watchlist_companies SET is_enabled=$1, updated_at=$2 WHERE id=$3 AND user_id=$4`, [
        isEnabled,
        nowIso,
        existingOverride.id,
        userId,
      ]);
    } else {
      await db.execute(
        `INSERT INTO user_watchlist_companies (id, user_id, watchlist_key, name, region, state_hub, connector_type, careers_url, config, is_enabled, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          uuidv4(),
          userId,
          builtIn.id,
          builtIn.name,
          builtIn.region,
          builtIn.state_hub || '',
          builtIn.connector_type,
          builtIn.careers_url,
          builtIn.config,
          isEnabled,
          nowIso,
          nowIso,
        ]
      );
    }
  }

  const all = await getEffectiveWatchlistForUser(userId);
  return all.find((x) => x.id === idOrKey || x.watchlist_key === idOrKey)!;
}

export async function deleteCustomWatchlistCompany(userId: string, id: string): Promise<void> {
  const db = getDb();
  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM user_watchlist_companies WHERE id = $1 AND user_id = $2 AND watchlist_key = ''`,
    [id, userId]
  );
  if (!existing) throw new NotFoundError('CustomWatchlistCompany', id);
  await db.execute(`DELETE FROM user_watchlist_companies WHERE id = $1 AND user_id = $2`, [id, userId]);
}

export async function syncCompanyWatchlist(
  userId: string,
  options: { entryLevelOnly?: boolean; maxExperienceYears?: 1 | 2; devOnly?: boolean } = {}
) {
  const existingSources = await listJobSources(userId);
  const sourceByName = new Map(existingSources.map((s) => [s.name.toLowerCase(), s]));
  const effectiveWatchlist = (await getEffectiveWatchlistForUser(userId)).filter((c) => c.is_enabled);

  let companiesChecked = 0;
  let totalFetched = 0;
  let newJobsCreated = 0;
  const newEntries: Array<{ title: string; company: string; source: string; url: string }> = [];
  const errors: Array<{ company: string; error: string }> = [];

  const expMode = options.maxExperienceYears ?? 1;
  const BATCH_SIZE = 8;

  for (let start = 0; start < effectiveWatchlist.length; start += BATCH_SIZE) {
    const batch = effectiveWatchlist.slice(start, start + BATCH_SIZE);

    // Fetch company feeds concurrently in small batches, then ingest sequentially for SQLite safety
    const fetchedBatch = await Promise.all(
      batch.map(async (company) => {
        try {
          const connector = getConnector(company.connector_type);
          const companyLimit = Math.min(100, Number(company.config.limit) || 40);
          const items = await connector.discoverJobs({ limit: companyLimit }, company.config);
          return { company, items, error: null as string | null };
        } catch (err) {
          return {
            company,
            items: [] as NormalizedJobPayload[],
            error: err instanceof Error ? err.message : String(err),
          };
        }
      })
    );

    for (const entry of fetchedBatch) {
      const { company, items, error } = entry;
      companiesChecked++;

      let src = sourceByName.get(company.name.toLowerCase());
      if (!src) {
        src = await createJobSource(userId, {
          name: company.name,
          connector_type: company.connector_type,
          base_url: company.careers_url,
          config: company.config,
          schedule_interval: 'daily',
          is_enabled: true,
        });
        sourceByName.set(company.name.toLowerCase(), src);
      }

      const startedAt = new Date().toISOString();
      if (error) {
        errors.push({ company: company.name, error });
        await getDb().execute(
          `INSERT INTO job_sync_logs (id, source_id, status, jobs_fetched, jobs_created, duplicates_skipped, error_message, started_at, finished_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [uuidv4(), src.id, 'error', 0, 0, 0, error, startedAt, startedAt]
        );
        await getDb().execute(
          `UPDATE job_sources SET last_synced_at=$1, last_status=$2, last_error=$3, updated_at=$4 WHERE id=$5`,
          [startedAt, 'error', error, startedAt, src.id]
        );
        continue;
      }

      totalFetched += items.length;
      let companyCreated = 0;
      let companyDupes = 0;

      for (const item of items) {
        const cleanDesc = stripHtml(item.description);
        const normalizedItem = { ...item, description: cleanDesc };
        if (!isEligibleGeographyAndRemote(normalizedItem)) {
          continue;
        }
        const parsed = await parseJobDescription(userId, normalizedItem.title, cleanDesc, normalizedItem.location);

        if (options.entryLevelOnly) {
          const matchInput = {
            title: normalizedItem.title,
            description: cleanDesc,
            experience_min_years: parsed.parsed.experience_min_years,
            experience_max_years: parsed.parsed.experience_max_years,
            experience_requirement: parsed.parsed.experience_requirement,
            employment_type: normalizedItem.employmentType,
          };
          const passesExp = expMode === 2 ? isEntryLevel0To2YearsJob(matchInput) : isFresherJob(matchInput);
          if (!passesExp) continue;
        }
        if (options.devOnly) {
          const isDev = isSoftwareDeveloperJob({
            title: normalizedItem.title,
            description: cleanDesc,
            required_skills: parsed.parsed.required_skills,
          });
          if (!isDev) continue;
        }

        const res = await ingestNormalizedJob(userId, normalizedItem, src.id);
        if (res.action === 'created') {
          newJobsCreated++;
          companyCreated++;
          newEntries.push({
            title: res.job.title,
            company: res.job.company_name,
            source: res.job.primary_source,
            url: res.job.application_url,
          });
        } else {
          companyDupes++;
        }
      }

      const nowIso = new Date().toISOString();
      await getDb().execute(
        `INSERT INTO job_sync_logs (id, source_id, status, jobs_fetched, jobs_created, duplicates_skipped, error_message, started_at, finished_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [uuidv4(), src.id, 'success', items.length, companyCreated, companyDupes, '', startedAt, nowIso]
      );
      await getDb().execute(
        `UPDATE job_sources SET last_synced_at=$1, last_status=$2, last_error=$3, jobs_discovered_count=jobs_discovered_count+$4, updated_at=$5 WHERE id=$6`,
        [nowIso, 'success', '', companyCreated, nowIso, src.id]
      );
    }
  }

  if (newJobsCreated > 0) {
    await createNotification({
      userId,
      type: 'watchlist_discovery',
      title: `Watchlist found ${newJobsCreated} new ${options.entryLevelOnly ? 'entry-level ' : ''}job(s)`,
      message: newEntries
        .slice(0, 4)
        .map((e) => `${e.title} @ ${e.company}`)
        .join(', '),
      metadata: { newJobsCreated, sample: newEntries.slice(0, 5) },
    });
  }

  return {
    companiesChecked,
    totalFetched,
    newJobsCreated,
    newEntries,
    errors,
  };
}

export async function updateJobSource(
  userId: string,
  sourceId: string,
  patch: Partial<{ name: string; config: Record<string, unknown>; schedule_interval: string; is_enabled: boolean }>
) {
  const db = getDb();
  const rawRow = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM job_sources WHERE id = $1 AND user_id = $2`,
    [sourceId, userId]
  );
  if (!rawRow) throw new NotFoundError('JobSource', sourceId);
  const existingConfig = parseJsonColumn<Record<string, unknown>>(rawRow.config, {});
  const nextConfig = patch.config ? encryptSourceConfigSecrets(patch.config, existingConfig) : existingConfig;

  await db.execute(
    `UPDATE job_sources SET name=$1, config=$2, schedule_interval=$3, is_enabled=$4, updated_at=$5 WHERE id=$6 AND user_id=$7`,
    [
      patch.name ?? String(rawRow.name),
      nextConfig,
      patch.schedule_interval ?? String(rawRow.schedule_interval ?? 'manual'),
      patch.is_enabled ?? parseBoolColumn(rawRow.is_enabled),
      new Date().toISOString(),
      sourceId,
      userId,
    ]
  );
  const updated = await listJobSources(userId);
  return updated.find((s) => s.id === sourceId)!;
}

export async function syncJobSource(
  userId: string,
  sourceId: string,
  params: JobDiscoveryParams = {}
) {
  const db = getDb();
  const rawRow = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM job_sources WHERE id = $1 AND user_id = $2`,
    [sourceId, userId]
  );
  if (!rawRow) throw new NotFoundError('JobSource', sourceId);
  const source = {
    id: String(rawRow.id),
    name: String(rawRow.name),
    connector_type: String(rawRow.connector_type),
    config: decryptSourceConfigSecrets(parseJsonColumn<Record<string, unknown>>(rawRow.config, {})),
  };

  const logId = uuidv4();
  const startedAt = new Date().toISOString();
  await db.execute(
    `INSERT INTO job_sync_logs (id, source_id, status, started_at) VALUES ($1,$2,$3,$4)`,
    [logId, sourceId, 'running', startedAt]
  );

  let fetched = 0;
  let created = 0;
  let updated = 0;
  let duplicates = 0;

  try {
    const connector = getConnector(source.connector_type);
    const items = await connector.discoverJobs(params, source.config);
    fetched = items.length;

    for (const item of items) {
      if (!isEligibleGeographyAndRemote(item)) {
        continue;
      }
      const res = await ingestNormalizedJob(userId, item, sourceId);
      if (res.action === 'created') created++;
      else if (res.action === 'updated') updated++;
      else duplicates++;
    }

    const finishedAt = new Date().toISOString();
    await db.execute(
      `UPDATE job_sync_logs SET status=$1, jobs_fetched=$2, jobs_created=$3, jobs_updated=$4, duplicates_skipped=$5, finished_at=$6 WHERE id=$7`,
      ['success', fetched, created, updated, duplicates, finishedAt, logId]
    );
    await db.execute(
      `UPDATE job_sources SET last_synced_at=$1, last_status=$2, last_error=$3, jobs_discovered_count=jobs_discovered_count+$4, updated_at=$5 WHERE id=$6`,
      [finishedAt, 'success', '', created, finishedAt, sourceId]
    );

    if (created > 0) {
      await createNotification({
        userId,
        type: 'job_discovery',
        title: `Discovered ${created} new jobs from ${source.name}`,
        message: `Sync fetched ${fetched} listings (${created} new, ${duplicates} duplicates skipped).`,
        metadata: { sourceId, created, fetched },
      });
    }

    return { logId, status: 'success', fetched, created, updated, duplicates };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const errorMsg = redactSecretStrings(rawMsg, source.config);
    const finishedAt = new Date().toISOString();
    await db.execute(
      `UPDATE job_sync_logs SET status=$1, jobs_fetched=$2, jobs_created=$3, error_message=$4, finished_at=$5 WHERE id=$6`,
      ['error', fetched, created, errorMsg, finishedAt, logId]
    );
    await db.execute(
      `UPDATE job_sources SET last_synced_at=$1, last_status=$2, last_error=$3, updated_at=$4 WHERE id=$5`,
      [finishedAt, 'error', errorMsg, finishedAt, sourceId]
    );
    if (err instanceof AppError) {
      err.message = errorMsg;
      throw err;
    }
    throw new Error(errorMsg);
  }
}

export async function getSourceSyncLogs(userId: string, sourceId: string) {
  const db = getDb();
  const source = await db.queryOne(`SELECT id FROM job_sources WHERE id = $1 AND user_id = $2`, [sourceId, userId]);
  if (!source) throw new NotFoundError('JobSource', sourceId);
  return db.query<Record<string, unknown>>(
    `SELECT * FROM job_sync_logs WHERE source_id = $1 ORDER BY started_at DESC LIMIT 50`,
    [sourceId]
  );
}

export async function importJobFromUrl(userId: string, rawUrl: string): Promise<JobDto> {
  const importer = new UrlImporterConnector();
  const normalized = await importer.importFromUrl(rawUrl);
  const res = await ingestNormalizedJob(userId, normalized, null);
  return res.job;
}

export async function verifyJobStatus(userId: string, jobId: string) {
  const db = getDb();
  const job = await getJobById(userId, jobId);
  const nowIso = new Date().toISOString();

  // Pick first reference with a source_id to retrieve board config if applicable
  const refs = await db.query<Record<string, unknown>>(
    `SELECT r.*, s.config FROM job_source_references r
     LEFT JOIN job_sources s ON s.id = r.source_id
     WHERE r.job_id = $1 LIMIT 1`,
    [jobId]
  );
  const ref = refs[0];
  const sourceType = ref ? String(ref.source_name) : job.primary_source;
  const sourceConfig = ref ? parseJsonColumn<Record<string, unknown>>(ref.config, {}) : {};

  let nextStatus: 'active' | 'expired' | 'unavailable' = 'active';
  let reason = 'Job checked';

  try {
    const connector = getConnector(sourceType);
    const check = await connector.checkJobStatus(
      {
        externalId: job.external_id,
        sourceUrl: job.source_url,
        applicationUrl: job.application_url,
      },
      sourceConfig
    );
    nextStatus = check.status;
    reason = check.reason;
  } catch (err) {
    nextStatus = 'unavailable';
    reason = err instanceof Error ? err.message : 'Verification failed';
  }

  await db.execute(
    `UPDATE jobs SET status=$1, last_verified_at=$2, updated_at=$3 WHERE id=$4 AND user_id=$5`,
    [nextStatus === 'unavailable' ? job.status : nextStatus, nowIso, nowIso, jobId, userId]
  );

  if (nextStatus === 'expired') {
    await createNotification({
      userId,
      type: 'job_expired',
      title: `Job expired: ${job.title} at ${job.company_name}`,
      message: reason,
      metadata: { jobId },
    });
  }

  return { job: await getJobById(userId, jobId), verification: { status: nextStatus, reason } };
}
