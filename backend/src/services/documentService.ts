import { v4 as uuidv4 } from 'uuid';
import { generateCoverLetterDraft, generateTailoredResumeDraft } from '../ai/generator';
import { NotFoundError } from '../core/errors';
import { getDb, parseBoolColumn, parseJsonColumn } from '../database/client';
import { buildCandidateMatchContext } from './candidateService';
import { saveMarkdownAsDocx } from './docxGenerator';
import { getJobById } from './discoveryService';
import { matchJobForUser } from './matchingService';

export interface GeneratedDocumentDto {
  id: string;
  user_id: string;
  job_id: string | null;
  application_id: string | null;
  doc_type: 'resume' | 'cover_letter';
  version: number;
  title: string;
  content: string;
  structured_content: Record<string, unknown>;
  file_path: string;
  is_approved: boolean;
  model_used: string;
  created_at: string;
  updated_at: string;
}

function mapDocRow(row: Record<string, unknown>): GeneratedDocumentDto {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    job_id: row.job_id ? String(row.job_id) : null,
    application_id: row.application_id ? String(row.application_id) : null,
    doc_type: String(row.doc_type) as 'resume' | 'cover_letter',
    version: Number(row.version ?? 1),
    title: String(row.title),
    content: String(row.content),
    structured_content: parseJsonColumn<Record<string, unknown>>(row.structured_content, {}),
    file_path: String(row.file_path ?? ''),
    is_approved: parseBoolColumn(row.is_approved),
    model_used: String(row.model_used ?? ''),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

async function getNextDocVersion(userId: string, jobId: string | null, docType: string): Promise<number> {
  const db = getDb();
  const row = await db.queryOne<{ max_ver: number | null }>(
    jobId
      ? `SELECT MAX(version) AS max_ver FROM generated_documents WHERE user_id = $1 AND job_id = $2 AND doc_type = $3`
      : `SELECT MAX(version) AS max_ver FROM generated_documents WHERE user_id = $1 AND job_id IS NULL AND doc_type = $2`,
    jobId ? [userId, jobId, docType] : [userId, docType]
  );
  return Number(row?.max_ver ?? 0) + 1;
}

export async function createTailoredResumeDocument(
  userId: string,
  jobId: string,
  applicationId?: string | null
): Promise<GeneratedDocumentDto> {
  const db = getDb();
  const job = await getJobById(userId, jobId);
  const candidate = await buildCandidateMatchContext(userId);
  const match = await matchJobForUser(userId, jobId);

  const draft = await generateTailoredResumeDraft(
    userId,
    candidate,
    {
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
    },
    match.matched_skills
  );

  const version = await getNextDocVersion(userId, jobId, 'resume');
  const filePath = await saveMarkdownAsDocx(`resume_${job.company_name}_v${version}`, draft.markdownContent);
  const id = uuidv4();

  await db.execute(
    `INSERT INTO generated_documents (id, user_id, job_id, application_id, doc_type, version, title, content, structured_content, file_path, is_approved, model_used)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      id,
      userId,
      jobId,
      applicationId ?? null,
      'resume',
      version,
      `${draft.title} (v${version})`,
      draft.markdownContent,
      draft,
      filePath,
      false,
      draft.modelUsed,
    ]
  );

  return getDocumentById(userId, id);
}

export async function createCoverLetterDocument(
  userId: string,
  jobId: string,
  applicationId?: string | null
): Promise<GeneratedDocumentDto> {
  const db = getDb();
  const job = await getJobById(userId, jobId);
  const candidate = await buildCandidateMatchContext(userId);
  const match = await matchJobForUser(userId, jobId);

  const draft = await generateCoverLetterDraft(
    userId,
    candidate,
    {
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
    },
    match.matched_skills
  );

  const version = await getNextDocVersion(userId, jobId, 'cover_letter');
  const filePath = await saveMarkdownAsDocx(`cover_letter_${job.company_name}_v${version}`, draft.content);
  const id = uuidv4();

  await db.execute(
    `INSERT INTO generated_documents (id, user_id, job_id, application_id, doc_type, version, title, content, structured_content, file_path, is_approved, model_used)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      id,
      userId,
      jobId,
      applicationId ?? null,
      'cover_letter',
      version,
      `${draft.title} (v${version})`,
      draft.content,
      draft,
      filePath,
      false,
      draft.modelUsed,
    ]
  );

  return getDocumentById(userId, id);
}

export async function listDocuments(userId: string, jobId?: string): Promise<GeneratedDocumentDto[]> {
  const db = getDb();
  const rows = await db.query<Record<string, unknown>>(
    jobId
      ? `SELECT * FROM generated_documents WHERE user_id = $1 AND job_id = $2 ORDER BY created_at DESC`
      : `SELECT * FROM generated_documents WHERE user_id = $1 ORDER BY created_at DESC`,
    jobId ? [userId, jobId] : [userId]
  );
  return rows.map(mapDocRow);
}

export async function getDocumentById(userId: string, docId: string): Promise<GeneratedDocumentDto> {
  const db = getDb();
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM generated_documents WHERE id = $1 AND user_id = $2`,
    [docId, userId]
  );
  if (!row) throw new NotFoundError('GeneratedDocument', docId);
  return mapDocRow(row);
}

export async function updateDocument(
  userId: string,
  docId: string,
  patch: { title?: string; content?: string; is_approved?: boolean }
): Promise<GeneratedDocumentDto> {
  const db = getDb();
  const current = await getDocumentById(userId, docId);
  const nextContent = patch.content ?? current.content;
  let nextPath = current.file_path;
  if (patch.content && patch.content !== current.content) {
    nextPath = await saveMarkdownAsDocx(`${current.doc_type}_edited_v${current.version}`, nextContent);
  }

  await db.execute(
    `UPDATE generated_documents SET title=$1, content=$2, file_path=$3, is_approved=$4, updated_at=$5 WHERE id=$6 AND user_id=$7`,
    [
      patch.title ?? current.title,
      nextContent,
      nextPath,
      patch.is_approved ?? current.is_approved,
      new Date().toISOString(),
      docId,
      userId,
    ]
  );
  return getDocumentById(userId, docId);
}
