import fs from 'node:fs/promises';
import { v4 as uuidv4 } from 'uuid';
import { analyzeResumeFile, parsedResumeSchema, type ParsedResumeData } from '../ai/resumeParser';
import { NotFoundError } from '../core/errors';
import { getDb, parseBoolColumn, parseJsonColumn } from '../database/client';
import { recordAuditLog } from './authService';
import { updateCandidateProfile } from './candidateService';

export interface ResumeDto {
  id: string;
  user_id: string;
  version_label: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  raw_text: string;
  extracted_json: ParsedResumeData | Record<string, unknown>;
  analysis_meta: Record<string, unknown>;
  parse_status: string;
  is_primary: boolean;
  is_approved: boolean;
  created_at: string;
  updated_at: string;
  sections?: Array<{
    id: string;
    section_type: string;
    title: string;
    content: string;
    evidence_span: string;
    confidence: number;
  }>;
}

function mapResumeRow(row: Record<string, unknown>): ResumeDto {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    version_label: String(row.version_label),
    original_filename: String(row.original_filename),
    mime_type: String(row.mime_type),
    file_size_bytes: Number(row.file_size_bytes),
    raw_text: String(row.raw_text ?? ''),
    extracted_json: parseJsonColumn<Record<string, unknown>>(row.extracted_json, {}),
    analysis_meta: parseJsonColumn<Record<string, unknown>>(row.analysis_meta, {}),
    parse_status: String(row.parse_status),
    is_primary: parseBoolColumn(row.is_primary),
    is_approved: parseBoolColumn(row.is_approved),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export async function createResumeRecord(input: {
  userId: string;
  versionLabel: string;
  originalFilename: string;
  storedPath: string;
  mimeType: string;
  fileSizeBytes: number;
  autoAnalyze?: boolean;
  setPrimary?: boolean;
}): Promise<ResumeDto> {
  const db = getDb();
  const existingCountRow = await db.queryOne<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM resumes WHERE user_id = $1 AND is_deleted = $2`,
    [input.userId, false]
  );
  const isFirst = Number(existingCountRow?.cnt ?? 0) === 0;
  const shouldBePrimary = isFirst || Boolean(input.setPrimary);
  const resumeId = uuidv4();

  await db.transaction(async (tx) => {
    if (shouldBePrimary && !isFirst) {
      await tx.execute(`UPDATE resumes SET is_primary = $1 WHERE user_id = $2`, [false, input.userId]);
    }
    await tx.execute(
      `INSERT INTO resumes (id, user_id, version_label, original_filename, stored_path, mime_type, file_size_bytes, parse_status, is_primary)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        resumeId,
        input.userId,
        input.versionLabel || `v${Number(existingCountRow?.cnt ?? 0) + 1}`,
        input.originalFilename,
        input.storedPath,
        input.mimeType,
        input.fileSizeBytes,
        'pending',
        shouldBePrimary,
      ]
    );
    if (shouldBePrimary) {
      await tx.execute(
        `UPDATE candidate_profiles SET active_resume_id = $1 WHERE user_id = $2`,
        [resumeId, input.userId]
      );
    }
  });

  await recordAuditLog({
    userId: input.userId,
    action: 'resume.upload',
    resourceType: 'resume',
    resourceId: resumeId,
    details: { filename: input.originalFilename, size: input.fileSizeBytes },
  });

  if (input.autoAnalyze !== false) {
    return analyzeResumeById(input.userId, resumeId);
  }
  return getResumeById(input.userId, resumeId);
}

export async function listResumes(userId: string): Promise<ResumeDto[]> {
  const db = getDb();
  const rows = await db.query<Record<string, unknown>>(
    `SELECT * FROM resumes WHERE user_id = $1 AND is_deleted = $2 ORDER BY created_at DESC`,
    [userId, false]
  );
  return rows.map(mapResumeRow);
}

export async function getResumeById(userId: string, resumeId: string): Promise<ResumeDto> {
  const db = getDb();
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM resumes WHERE id = $1 AND user_id = $2 AND is_deleted = $3`,
    [resumeId, userId, false]
  );
  if (!row) throw new NotFoundError('Resume', resumeId);
  const dto = mapResumeRow(row);
  const sections = await db.query<Record<string, unknown>>(
    `SELECT * FROM resume_sections WHERE resume_id = $1 ORDER BY sort_order ASC`,
    [resumeId]
  );
  dto.sections = sections.map((s) => ({
    id: String(s.id),
    section_type: String(s.section_type),
    title: String(s.title),
    content: String(s.content),
    evidence_span: String(s.evidence_span),
    confidence: Number(s.confidence ?? 1),
  }));
  return dto;
}

export async function analyzeResumeById(userId: string, resumeId: string): Promise<ResumeDto> {
  const db = getDb();
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM resumes WHERE id = $1 AND user_id = $2 AND is_deleted = $3`,
    [resumeId, userId, false]
  );
  if (!row) throw new NotFoundError('Resume', resumeId);

  const analysis = await analyzeResumeFile(userId, String(row.stored_path));

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE resumes SET raw_text=$1, extracted_json=$2, analysis_meta=$3, parse_status=$4, updated_at=$5 WHERE id=$6`,
      [
        analysis.rawText,
        analysis.extracted,
        analysis.analysisMeta,
        'completed',
        new Date().toISOString(),
        resumeId,
      ]
    );
    await tx.execute(`DELETE FROM resume_sections WHERE resume_id = $1`, [resumeId]);
    for (let i = 0; i < analysis.sections.length; i++) {
      const sec = analysis.sections[i];
      await tx.execute(
        `INSERT INTO resume_sections (id, resume_id, section_type, title, content, evidence_span, confidence, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [uuidv4(), resumeId, sec.section_type, sec.title, sec.content, sec.evidence_span, sec.confidence, i]
      );
    }
  });

  return getResumeById(userId, resumeId);
}

/**
 * Save candidate's manual corrections to extracted resume JSON and optionally approve & sync to Candidate Profile.
 */
export async function updateAndApproveResumeProfile(
  userId: string,
  resumeId: string,
  input: {
    extracted_json: ParsedResumeData;
    approve?: boolean;
    set_primary?: boolean;
  }
): Promise<ResumeDto> {
  const db = getDb();
  await getResumeById(userId, resumeId);
  const validated = parsedResumeSchema.parse(input.extracted_json);
  const approve = input.approve !== false;

  await db.transaction(async (tx) => {
    if (input.set_primary) {
      await tx.execute(`UPDATE resumes SET is_primary = $1 WHERE user_id = $2`, [false, userId]);
    }
    await tx.execute(
      `UPDATE resumes SET extracted_json=$1, is_approved=$2, is_primary=COALESCE($3, is_primary), updated_at=$4 WHERE id=$5 AND user_id=$6`,
      [
        validated,
        approve,
        input.set_primary !== undefined ? input.set_primary : null,
        new Date().toISOString(),
        resumeId,
        userId,
      ]
    );
  });

  if (approve) {
    const skillItems: Array<{ name: string; category: string; evidence_text: string }> = [];
    const evidenceMap = new Map(
      (validated.skill_evidence || []).map((se) => [se.name.toLowerCase(), se.evidence])
    );

    const catEntries = Object.entries(validated.skills) as Array<[string, string[]]>;
    for (const [cat, list] of catEntries) {
      if (cat === 'nontechnical') continue;
      for (const skillName of list) {
        skillItems.push({
          name: skillName,
          category: cat,
          evidence_text: evidenceMap.get(skillName.toLowerCase()) || `Extracted from resume ${resumeId}`,
        });
      }
    }

    await updateCandidateProfile(userId, {
      full_name: validated.candidate.name,
      email: validated.candidate.email,
      phone: validated.candidate.phone,
      location: validated.candidate.location,
      headline: validated.candidate.headline,
      summary: validated.candidate.summary,
      portfolio_url: validated.candidate.portfolio_url,
      github_url: validated.candidate.github_url,
      linkedin_url: validated.candidate.linkedin_url,
      total_experience_years: validated.total_experience_years,
      education: validated.education,
      experience: validated.experience,
      certifications: validated.certifications,
      publications: validated.publications,
      achievements: validated.achievements,
      is_verified: true,
      skills: skillItems,
      projects: validated.projects.map((p) => ({
        name: p.name,
        description: p.description,
        technologies: p.technologies,
        responsibilities: p.responsibilities,
        outcomes: p.outcomes,
        evidence_text: p.evidence,
      })),
    });

    await db.execute(
      `UPDATE candidate_profiles SET active_resume_id = $1 WHERE user_id = $2`,
      [resumeId, userId]
    );
  }

  return getResumeById(userId, resumeId);
}

export async function replaceResumeFile(
  userId: string,
  resumeId: string,
  input: {
    versionLabel?: string;
    originalFilename: string;
    storedPath: string;
    mimeType: string;
    fileSizeBytes: number;
    autoAnalyze?: boolean;
  }
): Promise<ResumeDto> {
  const db = getDb();
  const existing = await db.queryOne<{ stored_path: string; version_label: string }>(
    `SELECT stored_path, version_label FROM resumes WHERE id = $1 AND user_id = $2 AND is_deleted = $3`,
    [resumeId, userId, false]
  );
  if (!existing) throw new NotFoundError('Resume', resumeId);

  const nextLabel = input.versionLabel?.trim() || String(existing.version_label || 'updated');
  await db.execute(
    `UPDATE resumes
     SET version_label=$1, original_filename=$2, stored_path=$3, mime_type=$4, file_size_bytes=$5,
         parse_status=$6, is_approved=$7, updated_at=$8
     WHERE id=$9 AND user_id=$10`,
    [
      nextLabel,
      input.originalFilename,
      input.storedPath,
      input.mimeType,
      input.fileSizeBytes,
      'pending',
      false,
      new Date().toISOString(),
      resumeId,
      userId,
    ]
  );

  if (existing.stored_path && String(existing.stored_path) !== input.storedPath) {
    await fs.unlink(String(existing.stored_path)).catch(() => undefined);
  }

  await recordAuditLog({
    userId,
    action: 'resume.replace',
    resourceType: 'resume',
    resourceId: resumeId,
    details: { filename: input.originalFilename, size: input.fileSizeBytes },
  });

  if (input.autoAnalyze !== false) {
    return analyzeResumeById(userId, resumeId);
  }
  return getResumeById(userId, resumeId);
}

export async function setPrimaryResume(userId: string, resumeId: string): Promise<ResumeDto> {
  const db = getDb();
  await getResumeById(userId, resumeId);
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(`UPDATE resumes SET is_primary = $1 WHERE user_id = $2`, [false, userId]);
    await tx.execute(`UPDATE resumes SET is_primary = $1, updated_at = $2 WHERE id = $3 AND user_id = $4`, [
      true,
      nowIso,
      resumeId,
      userId,
    ]);
    await tx.execute(`UPDATE candidate_profiles SET active_resume_id = $1 WHERE user_id = $2`, [resumeId, userId]);
  });

  await recordAuditLog({
    userId,
    action: 'resume.set_primary',
    resourceType: 'resume',
    resourceId: resumeId,
  });

  return getResumeById(userId, resumeId);
}

export async function getResumeDownloadInfo(
  userId: string,
  resumeId: string
): Promise<{ filename: string; filePath: string; mimeType: string }> {
  const db = getDb();
  const row = await db.queryOne<{ original_filename: string; stored_path: string; mime_type: string }>(
    `SELECT original_filename, stored_path, mime_type FROM resumes WHERE id = $1 AND user_id = $2 AND is_deleted = $3`,
    [resumeId, userId, false]
  );
  if (!row || !row.stored_path) throw new NotFoundError('Resume file', resumeId);
  try {
    await fs.access(String(row.stored_path));
  } catch {
    throw new NotFoundError('Resume file on disk', resumeId);
  }
  return {
    filename: String(row.original_filename),
    filePath: String(row.stored_path),
    mimeType: String(row.mime_type || 'application/octet-stream'),
  };
}

export async function deleteResume(userId: string, resumeId: string): Promise<void> {
  const db = getDb();
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT stored_path FROM resumes WHERE id = $1 AND user_id = $2 AND is_deleted = $3`,
    [resumeId, userId, false]
  );
  if (!row) throw new NotFoundError('Resume', resumeId);

  if (row.stored_path) {
    await fs.unlink(String(row.stored_path)).catch(() => undefined);
  }
  await db.execute(
    `UPDATE resumes SET is_deleted = $1, deleted_at = $2 WHERE id = $3 AND user_id = $4`,
    [true, new Date().toISOString(), resumeId, userId]
  );

  await recordAuditLog({
    userId,
    action: 'resume.delete',
    resourceType: 'resume',
    resourceId: resumeId,
  });
}
