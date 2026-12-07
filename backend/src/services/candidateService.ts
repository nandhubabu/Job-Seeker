import { v4 as uuidv4 } from 'uuid';
import { generateDeterministicEmbedding } from '../ai/embeddings';
import { DEFAULT_MATCH_WEIGHTS, type CandidateMatchContext, type MatchWeights } from '../ai/matcher';
import { normalizeSkill } from '../ai/skillsTaxonomy';
import { NotFoundError } from '../core/errors';
import { getDb, parseBoolColumn, parseJsonColumn } from '../database/client';

export interface CandidateProfileDto {
  id: string;
  user_id: string;
  active_resume_id: string | null;
  full_name: string;
  email: string;
  phone: string;
  location: string;
  headline: string;
  summary: string;
  portfolio_url: string;
  github_url: string;
  linkedin_url: string;
  total_experience_years: number;
  education: Array<Record<string, unknown>>;
  experience: Array<Record<string, unknown>>;
  certifications: string[];
  publications: string[];
  achievements: string[];
  is_verified: boolean;
  completeness_score: number;
  skills: Array<{
    id: string;
    name: string;
    normalized_name: string;
    category: string;
    proficiency: string;
    years_used: number | null;
    is_verified: boolean;
    confidence: number;
    evidence_text: string;
  }>;
  projects: Array<{
    id: string;
    name: string;
    description: string;
    technologies: string[];
    responsibilities: string[];
    outcomes: string[];
    evidence_text: string;
    project_url: string;
    confidence: number;
  }>;
}

export interface CandidatePreferencesDto {
  id: string;
  candidate_id: string;
  preferred_titles: string[];
  target_industries: string[];
  technical_domains: string[];
  preferred_companies: string[];
  preferred_locations: string[];
  work_modes: string[];
  employment_types: string[];
  experience_levels: string[];
  min_salary: number | null;
  salary_currency: string;
  max_commute_km: number | null;
  open_to_relocation: boolean;
  notice_period_days: number | null;
  availability: string;
  excluded_companies: string[];
  excluded_keywords: string[];
  mandatory_constraints: Record<string, unknown>;
  match_weights: MatchWeights;
}

export async function getCandidateProfile(userId: string): Promise<CandidateProfileDto> {
  const db = getDb();
  let row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM candidate_profiles WHERE user_id = $1`,
    [userId]
  );

  if (!row) {
    const id = uuidv4();
    await db.execute(`INSERT INTO candidate_profiles (id, user_id) VALUES ($1,$2)`, [id, userId]);
    await db.execute(`INSERT INTO candidate_preferences (id, candidate_id) VALUES ($1,$2)`, [uuidv4(), id]);
    row = await db.queryOne<Record<string, unknown>>(`SELECT * FROM candidate_profiles WHERE id = $1`, [id]);
  }

  const candidateId = String(row!.id);
  const skillsRows = await db.query<Record<string, unknown>>(
    `SELECT * FROM candidate_skills WHERE candidate_id = $1 ORDER BY name ASC`,
    [candidateId]
  );
  const projectRows = await db.query<Record<string, unknown>>(
    `SELECT * FROM candidate_projects WHERE candidate_id = $1 ORDER BY created_at ASC`,
    [candidateId]
  );

  return {
    id: candidateId,
    user_id: String(row!.user_id),
    active_resume_id: row!.active_resume_id ? String(row!.active_resume_id) : null,
    full_name: String(row!.full_name ?? ''),
    email: String(row!.email ?? ''),
    phone: String(row!.phone ?? ''),
    location: String(row!.location ?? ''),
    headline: String(row!.headline ?? ''),
    summary: String(row!.summary ?? ''),
    portfolio_url: String(row!.portfolio_url ?? ''),
    github_url: String(row!.github_url ?? ''),
    linkedin_url: String(row!.linkedin_url ?? ''),
    total_experience_years: Number(row!.total_experience_years ?? 0),
    education: parseJsonColumn<Array<Record<string, unknown>>>(row!.education, []),
    experience: parseJsonColumn<Array<Record<string, unknown>>>(row!.experience, []),
    certifications: parseJsonColumn<string[]>(row!.certifications, []),
    publications: parseJsonColumn<string[]>(row!.publications, []),
    achievements: parseJsonColumn<string[]>(row!.achievements, []),
    is_verified: parseBoolColumn(row!.is_verified),
    completeness_score: Number(row!.completeness_score ?? 0),
    skills: skillsRows.map((s) => ({
      id: String(s.id),
      name: String(s.name),
      normalized_name: String(s.normalized_name),
      category: String(s.category),
      proficiency: String(s.proficiency),
      years_used: s.years_used !== null && s.years_used !== undefined ? Number(s.years_used) : null,
      is_verified: parseBoolColumn(s.is_verified),
      confidence: Number(s.confidence ?? 1),
      evidence_text: String(s.evidence_text ?? ''),
    })),
    projects: projectRows.map((p) => ({
      id: String(p.id),
      name: String(p.name),
      description: String(p.description ?? ''),
      technologies: parseJsonColumn<string[]>(p.technologies, []),
      responsibilities: parseJsonColumn<string[]>(p.responsibilities, []),
      outcomes: parseJsonColumn<string[]>(p.outcomes, []),
      evidence_text: String(p.evidence_text ?? ''),
      project_url: String(p.project_url ?? ''),
      confidence: Number(p.confidence ?? 1),
    })),
  };
}

export async function updateCandidateProfile(
  userId: string,
  patch: Partial<{
    full_name: string;
    email: string;
    phone: string;
    location: string;
    headline: string;
    summary: string;
    portfolio_url: string;
    github_url: string;
    linkedin_url: string;
    total_experience_years: number;
    education: Array<Record<string, unknown>>;
    experience: Array<Record<string, unknown>>;
    certifications: string[];
    publications: string[];
    achievements: string[];
    is_verified: boolean;
    skills: Array<{ name: string; category?: string; proficiency?: string; years_used?: number | null; evidence_text?: string }>;
    projects: Array<{ name: string; description?: string; technologies?: string[]; responsibilities?: string[]; outcomes?: string[]; evidence_text?: string; project_url?: string }>;
  }>
): Promise<CandidateProfileDto> {
  const db = getDb();
  const current = await getCandidateProfile(userId);

  const merged = {
    full_name: patch.full_name ?? current.full_name,
    email: patch.email ?? current.email,
    phone: patch.phone ?? current.phone,
    location: patch.location ?? current.location,
    headline: patch.headline ?? current.headline,
    summary: patch.summary ?? current.summary,
    portfolio_url: patch.portfolio_url ?? current.portfolio_url,
    github_url: patch.github_url ?? current.github_url,
    linkedin_url: patch.linkedin_url ?? current.linkedin_url,
    total_experience_years: patch.total_experience_years ?? current.total_experience_years,
    education: patch.education ?? current.education,
    experience: patch.experience ?? current.experience,
    certifications: patch.certifications ?? current.certifications,
    publications: patch.publications ?? current.publications,
    achievements: patch.achievements ?? current.achievements,
    is_verified: patch.is_verified ?? current.is_verified,
  };

  const skillText = (patch.skills ?? current.skills).map((s) => s.name).join(' ');
  const projText = (patch.projects ?? current.projects).map((p) => `${p.name} ${p.description || ''}`).join(' ');
  const embedding = generateDeterministicEmbedding(
    `${merged.headline} ${merged.summary} ${skillText} ${projText}`
  );

  let completeness = 0;
  if (merged.full_name) completeness += 15;
  if (merged.email) completeness += 15;
  if (merged.location) completeness += 10;
  if (merged.education.length > 0) completeness += 15;
  if ((patch.skills ?? current.skills).length >= 3) completeness += 20;
  if (merged.experience.length > 0) completeness += 15;
  if ((patch.projects ?? current.projects).length > 0) completeness += 10;

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE candidate_profiles
       SET full_name=$1, email=$2, phone=$3, location=$4, headline=$5, summary=$6,
           portfolio_url=$7, github_url=$8, linkedin_url=$9, total_experience_years=$10,
           education=$11, experience=$12, certifications=$13, publications=$14,
           achievements=$15, is_verified=$16, completeness_score=$17,
           profile_embedding=$18, updated_at=$19
       WHERE id=$20`,
      [
        merged.full_name,
        merged.email,
        merged.phone,
        merged.location,
        merged.headline,
        merged.summary,
        merged.portfolio_url,
        merged.github_url,
        merged.linkedin_url,
        merged.total_experience_years,
        merged.education,
        merged.experience,
        merged.certifications,
        merged.publications,
        merged.achievements,
        merged.is_verified,
        Math.min(100, completeness),
        tx.dialect === 'postgres' ? `[${embedding.join(',')}]` : embedding,
        new Date().toISOString(),
        current.id,
      ]
    );

    if (patch.skills) {
      await tx.execute(`DELETE FROM candidate_skills WHERE candidate_id = $1`, [current.id]);
      const seen = new Set<string>();
      for (const sk of patch.skills) {
        const norm = normalizeSkill(sk.name);
        if (!norm.normalizedKey || seen.has(norm.normalizedKey)) continue;
        seen.add(norm.normalizedKey);
        await tx.execute(
          `INSERT INTO candidate_skills (id, candidate_id, name, normalized_name, category, proficiency, years_used, is_verified, confidence, evidence_text)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            uuidv4(),
            current.id,
            norm.canonical,
            norm.normalizedKey,
            sk.category || norm.category,
            sk.proficiency || 'intermediate',
            sk.years_used ?? null,
            true,
            1.0,
            sk.evidence_text || '',
          ]
        );
      }
    }

    if (patch.projects) {
      await tx.execute(`DELETE FROM candidate_projects WHERE candidate_id = $1`, [current.id]);
      for (const proj of patch.projects) {
        if (!proj.name.trim()) continue;
        await tx.execute(
          `INSERT INTO candidate_projects (id, candidate_id, name, description, technologies, responsibilities, outcomes, evidence_text, project_url, confidence)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            uuidv4(),
            current.id,
            proj.name.trim(),
            proj.description || '',
            proj.technologies || [],
            proj.responsibilities || [],
            proj.outcomes || [],
            proj.evidence_text || '',
            proj.project_url || '',
            1.0,
          ]
        );
      }
    }
  });

  return getCandidateProfile(userId);
}

export async function getCandidatePreferences(userId: string): Promise<CandidatePreferencesDto> {
  const db = getDb();
  const profile = await getCandidateProfile(userId);
  let row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM candidate_preferences WHERE candidate_id = $1`,
    [profile.id]
  );
  if (!row) {
    const id = uuidv4();
    await db.execute(`INSERT INTO candidate_preferences (id, candidate_id) VALUES ($1,$2)`, [id, profile.id]);
    row = await db.queryOne<Record<string, unknown>>(`SELECT * FROM candidate_preferences WHERE id = $1`, [id]);
  }

  return {
    id: String(row!.id),
    candidate_id: String(row!.candidate_id),
    preferred_titles: parseJsonColumn<string[]>(row!.preferred_titles, []),
    target_industries: parseJsonColumn<string[]>(row!.target_industries, []),
    technical_domains: parseJsonColumn<string[]>(row!.technical_domains, []),
    preferred_companies: parseJsonColumn<string[]>(row!.preferred_companies, []),
    preferred_locations: parseJsonColumn<string[]>(row!.preferred_locations, []),
    work_modes: parseJsonColumn<string[]>(row!.work_modes, ['remote', 'hybrid', 'onsite']),
    employment_types: parseJsonColumn<string[]>(row!.employment_types, ['full_time']),
    experience_levels: parseJsonColumn<string[]>(row!.experience_levels, []),
    min_salary: row!.min_salary !== null && row!.min_salary !== undefined ? Number(row!.min_salary) : null,
    salary_currency: String(row!.salary_currency ?? 'INR'),
    max_commute_km: row!.max_commute_km !== null && row!.max_commute_km !== undefined ? Number(row!.max_commute_km) : null,
    open_to_relocation: parseBoolColumn(row!.open_to_relocation),
    notice_period_days:
      row!.notice_period_days !== null && row!.notice_period_days !== undefined ? Number(row!.notice_period_days) : null,
    availability: String(row!.availability ?? 'Immediate'),
    excluded_companies: parseJsonColumn<string[]>(row!.excluded_companies, []),
    excluded_keywords: parseJsonColumn<string[]>(row!.excluded_keywords, []),
    mandatory_constraints: parseJsonColumn<Record<string, unknown>>(row!.mandatory_constraints, {}),
    match_weights: parseJsonColumn<MatchWeights>(row!.match_weights, DEFAULT_MATCH_WEIGHTS),
  };
}

export async function updateCandidatePreferences(
  userId: string,
  patch: Partial<Omit<CandidatePreferencesDto, 'id' | 'candidate_id'>>
): Promise<CandidatePreferencesDto> {
  const db = getDb();
  const current = await getCandidatePreferences(userId);
  const next = { ...current, ...patch };

  await db.execute(
    `UPDATE candidate_preferences
     SET preferred_titles=$1, target_industries=$2, technical_domains=$3, preferred_companies=$4,
         preferred_locations=$5, work_modes=$6, employment_types=$7, experience_levels=$8,
         min_salary=$9, salary_currency=$10, max_commute_km=$11, open_to_relocation=$12,
         notice_period_days=$13, availability=$14, excluded_companies=$15, excluded_keywords=$16,
         mandatory_constraints=$17, match_weights=$18, updated_at=$19
     WHERE id=$20`,
    [
      next.preferred_titles,
      next.target_industries,
      next.technical_domains,
      next.preferred_companies,
      next.preferred_locations,
      next.work_modes,
      next.employment_types,
      next.experience_levels,
      next.min_salary,
      next.salary_currency,
      next.max_commute_km,
      next.open_to_relocation,
      next.notice_period_days,
      next.availability,
      next.excluded_companies,
      next.excluded_keywords,
      next.mandatory_constraints,
      next.match_weights,
      new Date().toISOString(),
      current.id,
    ]
  );

  return getCandidatePreferences(userId);
}

export async function listTargetRoles(userId: string) {
  const db = getDb();
  const profile = await getCandidateProfile(userId);
  const rows = await db.query<Record<string, unknown>>(
    `SELECT * FROM target_role_profiles WHERE candidate_id = $1 ORDER BY created_at ASC`,
    [profile.id]
  );
  return rows.map((r) => ({
    id: String(r.id),
    candidate_id: String(r.candidate_id),
    role_name: String(r.role_name),
    is_active: parseBoolColumn(r.is_active),
    resume_id: r.resume_id ? String(r.resume_id) : null,
    priority_skills: parseJsonColumn<string[]>(r.priority_skills, []),
    target_titles: parseJsonColumn<string[]>(r.target_titles, []),
    preferred_locations: parseJsonColumn<string[]>(r.preferred_locations, []),
    work_modes: parseJsonColumn<string[]>(r.work_modes, []),
    min_salary: r.min_salary !== null && r.min_salary !== undefined ? Number(r.min_salary) : null,
    summary_override: String(r.summary_override ?? ''),
  }));
}

export async function createTargetRole(
  userId: string,
  input: {
    role_name: string;
    priority_skills?: string[];
    target_titles?: string[];
    preferred_locations?: string[];
    work_modes?: string[];
    min_salary?: number | null;
    resume_id?: string | null;
    summary_override?: string;
  }
) {
  const db = getDb();
  const profile = await getCandidateProfile(userId);
  const id = uuidv4();
  await db.execute(
    `INSERT INTO target_role_profiles (id, candidate_id, role_name, resume_id, priority_skills, target_titles, preferred_locations, work_modes, min_salary, summary_override)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      id,
      profile.id,
      input.role_name.trim(),
      input.resume_id ?? null,
      input.priority_skills ?? [],
      input.target_titles ?? [input.role_name.trim()],
      input.preferred_locations ?? [],
      input.work_modes ?? [],
      input.min_salary ?? null,
      input.summary_override ?? '',
    ]
  );
  const roles = await listTargetRoles(userId);
  return roles.find((r) => r.id === id)!;
}

export async function deleteTargetRole(userId: string, roleId: string): Promise<void> {
  const db = getDb();
  const profile = await getCandidateProfile(userId);
  const res = await db.execute(
    `DELETE FROM target_role_profiles WHERE id = $1 AND candidate_id = $2`,
    [roleId, profile.id]
  );
  if (res.rowCount === 0) throw new NotFoundError('Target role', roleId);
}

export async function buildCandidateMatchContext(userId: string): Promise<CandidateMatchContext> {
  const profile = await getCandidateProfile(userId);
  const prefs = await getCandidatePreferences(userId);
  const roles = await listTargetRoles(userId);

  const activeTitles = Array.from(
    new Set([
      ...prefs.preferred_titles,
      ...roles.filter((r) => r.is_active).flatMap((r) => r.target_titles),
    ])
  );

  return {
    candidateId: profile.id,
    fullName: profile.full_name,
    location: profile.location,
    summary: profile.summary,
    headline: profile.headline,
    totalExperienceYears: profile.total_experience_years,
    education: profile.education,
    experience: profile.experience,
    skills: profile.skills.map((s) => ({ name: s.name, evidence_text: s.evidence_text })),
    projects: profile.projects,
    preferences: {
      preferred_titles: activeTitles,
      preferred_locations: prefs.preferred_locations,
      work_modes: prefs.work_modes,
      employment_types: prefs.employment_types,
      open_to_relocation: prefs.open_to_relocation,
      excluded_companies: prefs.excluded_companies,
      excluded_keywords: prefs.excluded_keywords,
      match_weights: prefs.match_weights,
    },
  };
}
