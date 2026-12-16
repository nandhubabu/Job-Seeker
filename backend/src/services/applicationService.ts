import { v4 as uuidv4 } from 'uuid';
import {
  generateApplicationQuestionAnswers,
  generateEasyApplyAnswersWithAi,
  generateInterviewPrepPack,
  type ApplicationQuestionAnswer,
  type InterviewPrepItem,
} from '../ai/generator';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../core/errors';
import { getDb, parseBoolColumn, parseJsonColumn } from '../database/client';
import { buildCandidateMatchContext } from './candidateService';
import { getJobById } from './discoveryService';
import { createCoverLetterDocument } from './documentService';
import { matchJobForUser } from './matchingService';
import { createNotification } from './notificationService';

export const APPLICATION_STATUSES = [
  'New',
  'Review',
  'Saved',
  'Ready to Apply',
  'Applied',
  'Assessment',
  'Interview',
  'Offer',
  'Rejected',
  'Withdrawn',
  'Expired',
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export interface ApplicationDto {
  id: string;
  user_id: string;
  job_id: string;
  status: ApplicationStatus;
  submission_platform: string;
  application_url: string;
  resume_version_id: string | null;
  cover_letter_doc_id: string | null;
  prepared_answers: ApplicationQuestionAnswer[];
  interview_prep: InterviewPrepItem[];
  follow_up_draft: string;
  review_approved: boolean;
  approved_at: string | null;
  date_shortlisted: string | null;
  applied_at: string | null;
  assessment_date: string | null;
  interview_date: string | null;
  follow_up_date: string | null;
  response_date: string | null;
  employer_response: string;
  final_outcome: string;
  interview_notes: string;
  notes: string;
  created_at: string;
  updated_at: string;
  company_name?: string;
  job_title?: string;
  job_status?: string;
  match_score?: number | null;
  events?: Array<{
    id: string;
    event_type: string;
    from_status: string;
    to_status: string;
    details: Record<string, unknown>;
    created_at: string;
  }>;
}

function mapApplicationRow(row: Record<string, unknown>): ApplicationDto {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    job_id: String(row.job_id),
    status: String(row.status) as ApplicationStatus,
    submission_platform: String(row.submission_platform ?? ''),
    application_url: String(row.application_url ?? ''),
    resume_version_id: row.resume_version_id ? String(row.resume_version_id) : null,
    cover_letter_doc_id: row.cover_letter_doc_id ? String(row.cover_letter_doc_id) : null,
    prepared_answers: parseJsonColumn<ApplicationQuestionAnswer[]>(row.prepared_answers, []),
    interview_prep: parseJsonColumn<InterviewPrepItem[]>(row.interview_prep, []),
    follow_up_draft: String(row.follow_up_draft ?? ''),
    review_approved: parseBoolColumn(row.review_approved),
    approved_at: row.approved_at ? String(row.approved_at) : null,
    date_shortlisted: row.date_shortlisted ? String(row.date_shortlisted) : null,
    applied_at: row.applied_at ? String(row.applied_at) : null,
    assessment_date: row.assessment_date ? String(row.assessment_date) : null,
    interview_date: row.interview_date ? String(row.interview_date) : null,
    follow_up_date: row.follow_up_date ? String(row.follow_up_date) : null,
    response_date: row.response_date ? String(row.response_date) : null,
    employer_response: String(row.employer_response ?? ''),
    final_outcome: String(row.final_outcome ?? ''),
    interview_notes: String(row.interview_notes ?? ''),
    notes: String(row.notes ?? ''),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    company_name: row.company_name ? String(row.company_name) : undefined,
    job_title: row.job_title ? String(row.job_title) : undefined,
    job_status: row.job_status ? String(row.job_status) : undefined,
    match_score: row.match_score !== undefined && row.match_score !== null ? Number(row.match_score) : null,
  };
}

async function addApplicationEvent(
  applicationId: string,
  eventType: string,
  fromStatus: string,
  toStatus: string,
  details: Record<string, unknown> = {}
) {
  const db = getDb();
  await db.execute(
    `INSERT INTO application_events (id, application_id, event_type, from_status, to_status, details)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [uuidv4(), applicationId, eventType, fromStatus, toStatus, details]
  );
}

export async function listApplications(userId: string, statusFilter?: string): Promise<ApplicationDto[]> {
  const db = getDb();
  const conds = ['a.user_id = $1'];
  const params: unknown[] = [userId];
  if (statusFilter) {
    params.push(statusFilter);
    conds.push(`a.status = $${params.length}`);
  }
  const rows = await db.query<Record<string, unknown>>(
    `SELECT a.*, j.company_name, j.title AS job_title, j.status AS job_status,
            COALESCE(m.manual_override_score, m.match_score) AS match_score
     FROM applications a
     JOIN jobs j ON j.id = a.job_id
     LEFT JOIN job_matches m ON m.job_id = j.id
     WHERE ${conds.join(' AND ')}
     ORDER BY a.updated_at DESC`,
    params
  );
  return rows.map(mapApplicationRow);
}

export async function getApplicationById(userId: string, applicationId: string): Promise<ApplicationDto> {
  const db = getDb();
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT a.*, j.company_name, j.title AS job_title, j.status AS job_status,
            COALESCE(m.manual_override_score, m.match_score) AS match_score
     FROM applications a
     JOIN jobs j ON j.id = a.job_id
     LEFT JOIN job_matches m ON m.job_id = j.id
     WHERE a.id = $1 AND a.user_id = $2`,
    [applicationId, userId]
  );
  if (!row) throw new NotFoundError('Application', applicationId);
  const dto = mapApplicationRow(row);
  const events = await db.query<Record<string, unknown>>(
    `SELECT * FROM application_events WHERE application_id = $1 ORDER BY created_at DESC`,
    [applicationId]
  );
  dto.events = events.map((e) => ({
    id: String(e.id),
    event_type: String(e.event_type),
    from_status: String(e.from_status ?? ''),
    to_status: String(e.to_status ?? ''),
    details: parseJsonColumn<Record<string, unknown>>(e.details, {}),
    created_at: String(e.created_at),
  }));
  return dto;
}

export async function createApplication(
  userId: string,
  input: { job_id: string; status?: ApplicationStatus; notes?: string }
): Promise<ApplicationDto> {
  const db = getDb();
  const job = await getJobById(userId, input.job_id);
  if (job.status === 'expired') {
    throw new ConflictError('Cannot create an active application for an expired vacancy.');
  }

  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM applications WHERE user_id = $1 AND job_id = $2`,
    [userId, input.job_id]
  );
  if (existing) {
    return getApplicationById(userId, existing.id);
  }

  const id = uuidv4();
  const initialStatus = input.status ?? 'Saved';
  const nowIso = new Date().toISOString();

  await db.execute(
    `INSERT INTO applications (
      id, user_id, job_id, status, submission_platform, application_url, date_shortlisted, notes
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      id,
      userId,
      input.job_id,
      initialStatus,
      job.primary_source,
      job.application_url || job.source_url,
      initialStatus === 'Saved' || initialStatus === 'Ready to Apply' ? nowIso : null,
      input.notes ?? '',
    ]
  );

  await addApplicationEvent(id, 'created', '', initialStatus, { jobId: job.id, company: job.company_name });
  return getApplicationById(userId, id);
}

/**
 * Marks a job post as Already Applied (for external/prior applications) so it is
 * tracked in Application Tracker and excluded from default job search results.
 */
export async function markJobAlreadyApplied(
  userId: string,
  jobId: string,
  notes?: string
): Promise<{ application: ApplicationDto; job: Awaited<ReturnType<typeof getJobById>> }> {
  const db = getDb();
  const job = await getJobById(userId, jobId);
  const nowIso = new Date().toISOString();
  const cleanNotes = notes?.trim() || '';

  const existing = await db.queryOne<{ id: string; status: string; notes: string }>(
    `SELECT id, status, notes FROM applications WHERE user_id = $1 AND job_id = $2`,
    [userId, jobId]
  );

  let applicationId: string;
  if (existing) {
    applicationId = existing.id;
    await db.execute(
      `UPDATE applications
       SET status = $1,
           review_approved = $2,
           approved_at = COALESCE(approved_at, $3),
           applied_at = COALESCE(applied_at, $3),
           notes = $4,
           updated_at = $3
       WHERE id = $5 AND user_id = $6`,
      [
        'Applied',
        true,
        nowIso,
        cleanNotes || existing.notes || 'Marked as Already Applied',
        applicationId,
        userId,
      ]
    );
    await addApplicationEvent(applicationId, 'marked_already_applied', existing.status, 'Applied', {
      jobId,
      company: job.company_name,
    });
  } else {
    applicationId = uuidv4();
    await db.execute(
      `INSERT INTO applications (
        id, user_id, job_id, status, submission_platform, application_url,
        review_approved, approved_at, date_shortlisted, applied_at, notes
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        applicationId,
        userId,
        jobId,
        'Applied',
        job.primary_source || 'External',
        job.application_url || job.source_url || '',
        true,
        nowIso,
        nowIso,
        nowIso,
        cleanNotes || 'Marked as Already Applied',
      ]
    );
    await addApplicationEvent(applicationId, 'marked_already_applied', '', 'Applied', {
      jobId,
      company: job.company_name,
    });
  }

  if (job.triage_status === 'new' || job.triage_status === 'review') {
    await db.execute(`UPDATE jobs SET triage_status = $1, updated_at = $2 WHERE id = $3 AND user_id = $4`, [
      'shortlisted',
      nowIso,
      jobId,
      userId,
    ]);
  }

  return {
    application: await getApplicationById(userId, applicationId),
    job: await getJobById(userId, jobId),
  };
}

export async function updateApplication(
  userId: string,
  applicationId: string,
  patch: Partial<{
    status: ApplicationStatus;
    resume_version_id: string | null;
    cover_letter_doc_id: string | null;
    prepared_answers: ApplicationQuestionAnswer[];
  interview_prep: InterviewPrepItem[];
  follow_up_draft: string;
    assessment_date: string | null;
    interview_date: string | null;
    follow_up_date: string | null;
    response_date: string | null;
    employer_response: string;
    final_outcome: string;
    interview_notes: string;
    notes: string;
  }>
): Promise<ApplicationDto> {
  const db = getDb();
  const current = await getApplicationById(userId, applicationId);
  const nextStatus = patch.status ?? current.status;
  if (!APPLICATION_STATUSES.includes(nextStatus)) {
    throw new ValidationError(`Invalid application status '${nextStatus}'.`);
  }

  // Prevent jumping directly to 'Applied' via update without going through approval/submit flow
  if (nextStatus === 'Applied' && current.status !== 'Applied' && !current.review_approved) {
    throw new ForbiddenError(
      'Application must be reviewed, approved, and confirmed via the submission workflow before marking as Applied.'
    );
  }

  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE applications
     SET status=$1, resume_version_id=$2, cover_letter_doc_id=$3, prepared_answers=$4,
         assessment_date=$5, interview_date=$6, follow_up_date=$7, response_date=$8,
         employer_response=$9, final_outcome=$10, interview_notes=$11, notes=$12, updated_at=$13
     WHERE id=$14 AND user_id=$15`,
    [
      nextStatus,
      patch.resume_version_id !== undefined ? patch.resume_version_id : current.resume_version_id,
      patch.cover_letter_doc_id !== undefined ? patch.cover_letter_doc_id : current.cover_letter_doc_id,
      patch.prepared_answers ?? current.prepared_answers,
      patch.assessment_date !== undefined ? patch.assessment_date : current.assessment_date,
      patch.interview_date !== undefined ? patch.interview_date : current.interview_date,
      patch.follow_up_date !== undefined ? patch.follow_up_date : current.follow_up_date,
      patch.response_date !== undefined ? patch.response_date : current.response_date,
      patch.employer_response ?? current.employer_response,
      patch.final_outcome ?? current.final_outcome,
      patch.interview_notes ?? current.interview_notes,
      patch.notes ?? current.notes,
      nowIso,
      applicationId,
      userId,
    ]
  );

  if (nextStatus !== current.status) {
    await addApplicationEvent(applicationId, 'status_change', current.status, nextStatus, {
      updatedAt: nowIso,
    });
  }

  return getApplicationById(userId, applicationId);
}

/**
 * Level 1 Automation: Associate uploaded resume and prepare cover letter + screening answers.
 */
export async function prepareApplicationPackage(
  userId: string,
  applicationId: string,
  customQuestions: string[] = [],
  resumeId?: string
) {
  const db = getDb();
  const app = await getApplicationById(userId, applicationId);
  const job = await getJobById(userId, app.job_id);
  if (job.status === 'expired') {
    throw new ConflictError('Cannot prepare an application for an expired vacancy.');
  }

  const candidate = await buildCandidateMatchContext(userId);
  const match = await matchJobForUser(userId, job.id);

  // Select user-uploaded resume: explicit resumeId -> application's current uploaded resume -> primary/latest uploaded resume
  const candidateResumeId = resumeId || app.resume_version_id;
  let uploadedResume = candidateResumeId
    ? await db.queryOne<{ id: string; original_filename: string; version_label: string; is_primary: unknown }>(
        `SELECT id, original_filename, version_label, is_primary FROM resumes WHERE id = $1 AND user_id = $2 AND is_deleted = $3`,
        [candidateResumeId, userId, false]
      )
    : null;
  if (!uploadedResume) {
    uploadedResume = await db.queryOne<{ id: string; original_filename: string; version_label: string; is_primary: unknown }>(
      `SELECT id, original_filename, version_label, is_primary FROM resumes WHERE user_id = $1 AND is_deleted = $2 ORDER BY is_primary DESC, created_at DESC LIMIT 1`,
      [userId, false]
    );
  }

  const coverDoc = await createCoverLetterDocument(userId, job.id, applicationId);
  const jobMatchInput = {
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
  };
  const { answers, modelUsed } =
    customQuestions.length > 0
      ? await generateEasyApplyAnswersWithAi(userId, candidate, jobMatchInput, match.matched_skills, customQuestions)
      : {
          answers: generateApplicationQuestionAnswers(candidate, jobMatchInput, match.matched_skills, customQuestions),
          modelUsed: 'deterministic',
        };

  const nowIso = new Date().toISOString();
  const nextStatus: ApplicationStatus =
    app.status === 'New' || app.status === 'Saved' || app.status === 'Review' ? 'Ready to Apply' : app.status;
  const selectedResumeId = uploadedResume ? String(uploadedResume.id) : null;

  await db.execute(
    `UPDATE applications
     SET resume_version_id=$1, cover_letter_doc_id=$2, prepared_answers=$3, status=$4, review_approved=$5, updated_at=$6
     WHERE id=$7 AND user_id=$8`,
    [selectedResumeId, coverDoc.id, answers, nextStatus, false, nowIso, applicationId, userId]
  );

  await addApplicationEvent(applicationId, 'package_prepared', app.status, nextStatus, {
    uploadedResumeId: selectedResumeId,
    coverLetterDocId: coverDoc.id,
    answerCount: answers.length,
    modelUsed,
  });

  return {
    application: await getApplicationById(userId, applicationId),
    uploadedResume: uploadedResume
      ? {
          id: String(uploadedResume.id),
          original_filename: String(uploadedResume.original_filename),
          version_label: String(uploadedResume.version_label),
          is_primary: parseBoolColumn(uploadedResume.is_primary),
        }
      : null,
    coverLetterDocument: coverDoc,
    answers,
    modelUsed,
  };
}

/**
 * Mandatory human-in-the-loop review & approval step before submission.
 */
export async function approveApplicationForSubmission(
  userId: string,
  applicationId: string,
  confirmAnswersReviewed = true
): Promise<ApplicationDto> {
  const db = getDb();
  const app = await getApplicationById(userId, applicationId);
  const job = await getJobById(userId, app.job_id);
  if (job.status === 'expired') {
    throw new ConflictError('Cannot approve an application for an expired vacancy.');
  }
  if (!confirmAnswersReviewed) {
    throw new ValidationError('User must confirm review of application package before approval.');
  }

  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE applications SET review_approved=$1, approved_at=$2, status=$3, updated_at=$4 WHERE id=$5 AND user_id=$6`,
    [true, nowIso, app.status === 'Applied' ? 'Applied' : 'Ready to Apply', nowIso, applicationId, userId]
  );

  if (app.cover_letter_doc_id) {
    await db.execute(`UPDATE generated_documents SET is_approved=$1 WHERE id=$2 AND user_id=$3`, [
      true,
      app.cover_letter_doc_id,
      userId,
    ]);
  }

  await addApplicationEvent(applicationId, 'approved', app.status, 'Ready to Apply', {
    approvedAt: nowIso,
    resumeVersionId: app.resume_version_id,
    coverLetterDocId: app.cover_letter_doc_id,
  });

  return getApplicationById(userId, applicationId);
}

/**
 * Level 3 Controlled Submission:
 * - Blocks duplicate submissions, expired vacancies, and unapproved applications.
 * - Never submits blindly or bypasses CAPTCHA/auth.
 * - Records submission only after explicit user confirmation of external submission or authorised API method.
 */
export async function submitApplication(
  userId: string,
  applicationId: string,
  input: {
    submission_mode: 'user_confirmed_external' | 'authorized_api';
    user_confirmed: boolean;
    follow_up_days?: number;
    notes?: string;
  }
): Promise<ApplicationDto> {
  const db = getDb();
  const app = await getApplicationById(userId, applicationId);
  const job = await getJobById(userId, app.job_id);

  if (job.status === 'expired') {
    throw new ConflictError('Submission blocked: this vacancy is marked as expired.');
  }
  if (app.status === 'Applied') {
    throw new ConflictError('Duplicate submission prevented: this application was already submitted.');
  }
  if (!app.review_approved) {
    throw new ForbiddenError('Submission blocked: candidate review and approval are required first.');
  }
  if (!input.user_confirmed) {
    throw new ForbiddenError(
      'Submission blocked: explicit user confirmation is required before recording a submission.'
    );
  }
  if (input.submission_mode === 'authorized_api') {
    throw new ValidationError(
      'No authorized automated ATS submission API key is active for this employer; use user_confirmed_external after submitting on the official employer portal.'
    );
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const followUpDays = input.follow_up_days ?? 7;
  const followUpIso = new Date(now.getTime() + followUpDays * 86400_000).toISOString();

  await db.execute(
    `UPDATE applications
     SET status=$1, applied_at=$2, follow_up_date=$3, notes=$4, updated_at=$5
     WHERE id=$6 AND user_id=$7`,
    [
      'Applied',
      nowIso,
      followUpIso,
      input.notes ? `${app.notes ? app.notes + '\n' : ''}${input.notes}` : app.notes,
      nowIso,
      applicationId,
      userId,
    ]
  );

  await addApplicationEvent(applicationId, 'submitted', app.status, 'Applied', {
    submissionMode: input.submission_mode,
    destinationUrl: app.application_url || job.application_url,
    resumeVersionId: app.resume_version_id,
    coverLetterDocId: app.cover_letter_doc_id,
    appliedAt: nowIso,
    followUpScheduledFor: followUpIso,
  });

  await createNotification({
    userId,
    type: 'application_submitted',
    title: `Application recorded: ${job.title} at ${job.company_name}`,
    message: `Follow-up reminder scheduled for ${followUpIso.slice(0, 10)}.`,
    metadata: { applicationId, jobId: job.id, followUpDate: followUpIso },
  });

  return getApplicationById(userId, applicationId);
}

export async function generateApplicationInterviewPrep(userId: string, applicationId: string) {
  const db = getDb();
  const app = await getApplicationById(userId, applicationId);
  const job = await getJobById(userId, app.job_id);
  const candidate = await buildCandidateMatchContext(userId);
  const match = await matchJobForUser(userId, job.id);

  const prep = await generateInterviewPrepPack(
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
    match.matched_skills,
    match.missing_skills
  );

  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE applications SET interview_prep = $1, updated_at = $2 WHERE id = $3 AND user_id = $4`,
    [prep.items, nowIso, applicationId, userId]
  );

  await addApplicationEvent(applicationId, 'interview_prep_generated', app.status, app.status, {
    questionCount: prep.items.length,
    modelUsed: prep.modelUsed,
  });

  return {
    application: await getApplicationById(userId, applicationId),
    items: prep.items,
    modelUsed: prep.modelUsed,
  };
}
