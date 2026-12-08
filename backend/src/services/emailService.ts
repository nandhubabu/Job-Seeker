import fs from 'node:fs/promises';
import nodemailer from 'nodemailer';
import { v4 as uuidv4 } from 'uuid';
import { runRoutedTask } from '../ai/modelRouter';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../core/errors';
import { decryptSecret, encryptSecret, maskSecret } from '../core/security';
import { getDb, parseBoolColumn } from '../database/client';
import { createApplication, getApplicationById, prepareApplicationPackage } from './applicationService';
import { getCandidateProfile } from './candidateService';
import { getJobById, isSoftwareDeveloperJob } from './discoveryService';
import { createCoverLetterDocument, getDocumentById } from './documentService';
import { createNotification } from './notificationService';

function buildComposeLinks(to: string, subject: string, body: string) {
  return {
    mailtoUrl: `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
    gmailComposeUrl: `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
  };
}

export interface SmtpSettingsMasked {
  configured: boolean;
  smtp_host: string;
  smtp_port: number;
  smtp_secure: boolean;
  smtp_user: string;
  masked_pass: string;
  from_name: string;
  from_email: string;
}

export interface ApplicationEmailDraft {
  applicationId: string;
  jobId: string;
  companyName: string;
  jobTitle: string;
  to: string;
  subject: string;
  body: string;
  attachmentFilename: string;
  attachmentResumeId: string | null;
  attachmentType: 'uploaded_resume';
  attachmentAvailable: boolean;
  mailtoUrl: string;
  gmailComposeUrl: string;
}

async function getRawSmtpRow(userId: string) {
  const db = getDb();
  return db.queryOne<{
    id: string;
    smtp_host: string;
    smtp_port: number;
    smtp_secure: unknown;
    smtp_user: string;
    encrypted_smtp_pass: string;
    from_name: string;
    from_email: string;
  }>(`SELECT * FROM user_smtp_settings WHERE user_id = $1`, [userId]);
}

export async function getSmtpSettingsMasked(userId: string): Promise<SmtpSettingsMasked> {
  const row = await getRawSmtpRow(userId);
  if (!row) {
    return {
      configured: false,
      smtp_host: 'smtp.gmail.com',
      smtp_port: 465,
      smtp_secure: true,
      smtp_user: '',
      masked_pass: '',
      from_name: '',
      from_email: '',
    };
  }
  const pass = row.encrypted_smtp_pass ? decryptSecret(row.encrypted_smtp_pass) : '';
  return {
    configured: Boolean(row.smtp_user && pass),
    smtp_host: row.smtp_host,
    smtp_port: Number(row.smtp_port),
    smtp_secure: parseBoolColumn(row.smtp_secure),
    smtp_user: row.smtp_user,
    masked_pass: pass ? maskSecret(pass) : '',
    from_name: row.from_name,
    from_email: row.from_email || row.smtp_user,
  };
}

export async function saveSmtpSettings(
  userId: string,
  input: {
    smtp_host: string;
    smtp_port: number;
    smtp_secure: boolean;
    smtp_user: string;
    smtp_pass?: string;
    from_name?: string;
    from_email?: string;
  }
): Promise<SmtpSettingsMasked> {
  const db = getDb();
  const existing = await getRawSmtpRow(userId);
  const encPass =
    input.smtp_pass !== undefined && input.smtp_pass !== ''
      ? encryptSecret(input.smtp_pass.trim())
      : existing?.encrypted_smtp_pass ?? '';
  const nowIso = new Date().toISOString();

  if (existing) {
    await db.execute(
      `UPDATE user_smtp_settings
       SET smtp_host=$1, smtp_port=$2, smtp_secure=$3, smtp_user=$4, encrypted_smtp_pass=$5,
           from_name=$6, from_email=$7, updated_at=$8
       WHERE id=$9`,
      [
        input.smtp_host.trim(),
        input.smtp_port,
        input.smtp_secure,
        input.smtp_user.trim(),
        encPass,
        input.from_name?.trim() ?? existing.from_name,
        input.from_email?.trim() || input.smtp_user.trim(),
        nowIso,
        existing.id,
      ]
    );
  } else {
    await db.execute(
      `INSERT INTO user_smtp_settings (id, user_id, smtp_host, smtp_port, smtp_secure, smtp_user, encrypted_smtp_pass, from_name, from_email)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        uuidv4(),
        userId,
        input.smtp_host.trim(),
        input.smtp_port,
        input.smtp_secure,
        input.smtp_user.trim(),
        encPass,
        input.from_name?.trim() ?? '',
        input.from_email?.trim() || input.smtp_user.trim(),
      ]
    );
  }

  return getSmtpSettingsMasked(userId);
}

async function createSmtpTransporter(userId: string) {
  const row = await getRawSmtpRow(userId);
  if (!row || !row.smtp_user || !row.encrypted_smtp_pass) {
    throw new ValidationError(
      'SMTP credentials are not configured yet. Add your email and App Password in Settings -> Email Sending (SMTP).'
    );
  }
  const pass = decryptSecret(row.encrypted_smtp_pass);
  if (!pass) {
    throw new ValidationError('Stored SMTP password could not be decrypted. Please re-enter it in Settings.');
  }
  const transporter = nodemailer.createTransport({
    host: row.smtp_host,
    port: Number(row.smtp_port),
    secure: parseBoolColumn(row.smtp_secure),
    auth: { user: row.smtp_user, pass },
  });
  return { transporter, row };
}

export async function testSmtpConnection(userId: string): Promise<{ ok: boolean; message: string }> {
  const { transporter, row } = await createSmtpTransporter(userId);
  await transporter.verify();
  return { ok: true, message: `SMTP connection verified for ${row.smtp_user} via ${row.smtp_host}:${row.smtp_port}` };
}

async function resolveResumeAttachment(
  userId: string,
  application: Awaited<ReturnType<typeof getApplicationById>>,
  resumeId?: string
): Promise<{ resumeId: string; filename: string; filePath: string } | null> {
  const db = getDb();
  const preferredId = resumeId || application.resume_version_id;
  let resumeRow = preferredId
    ? await db.queryOne<{ id: string; original_filename: string; stored_path: string }>(
        `SELECT id, original_filename, stored_path FROM resumes WHERE id = $1 AND user_id = $2 AND is_deleted = $3`,
        [preferredId, userId, false]
      )
    : null;

  if (!resumeRow) {
    resumeRow = await db.queryOne<{ id: string; original_filename: string; stored_path: string }>(
      `SELECT id, original_filename, stored_path FROM resumes WHERE user_id = $1 AND is_deleted = $2 ORDER BY is_primary DESC, created_at DESC LIMIT 1`,
      [userId, false]
    );
  }

  if (resumeRow?.stored_path) {
    try {
      await fs.access(resumeRow.stored_path);
      return {
        resumeId: String(resumeRow.id),
        filename: String(resumeRow.original_filename),
        filePath: String(resumeRow.stored_path),
      };
    } catch {
      return null;
    }
  }
  return null;
}

export async function buildApplicationEmailDraft(
  userId: string,
  applicationId: string,
  options: { attachmentType?: 'uploaded_resume'; resumeId?: string } = {}
): Promise<ApplicationEmailDraft> {
  const app = await getApplicationById(userId, applicationId);
  const job = await getJobById(userId, app.job_id);
  const profile = await getCandidateProfile(userId);

  let coverLetterText = '';
  if (app.cover_letter_doc_id) {
    const doc = await getDocumentById(userId, app.cover_letter_doc_id).catch(() => null);
    if (doc) coverLetterText = doc.content;
  }
  if (!coverLetterText) {
    const doc = await createCoverLetterDocument(userId, job.id, app.id);
    coverLetterText = doc.content;
    const db = getDb();
    await db.execute(`UPDATE applications SET cover_letter_doc_id = $1 WHERE id = $2`, [doc.id, app.id]);
  }

  const contactLines = [
    profile.phone ? `Phone: ${profile.phone}` : '',
    profile.email ? `Email: ${profile.email}` : '',
    profile.github_url ? `GitHub: ${profile.github_url}` : '',
    profile.linkedin_url ? `LinkedIn: ${profile.linkedin_url}` : '',
  ].filter(Boolean);

  const body = contactLines.length ? `${coverLetterText}\n\n${contactLines.join(' | ')}` : coverLetterText;
  const subject = `Application for ${job.title} - ${profile.full_name || 'Candidate'}`;
  const to = job.contact_email || '';
  const attachment = await resolveResumeAttachment(userId, app, options.resumeId);
  const { mailtoUrl, gmailComposeUrl } = buildComposeLinks(to, subject, body);

  return {
    applicationId: app.id,
    jobId: job.id,
    companyName: job.company_name,
    jobTitle: job.title,
    to,
    subject,
    body,
    attachmentFilename: attachment?.filename || 'No resume file attached',
    attachmentResumeId: attachment?.resumeId ?? null,
    attachmentType: 'uploaded_resume',
    attachmentAvailable: Boolean(attachment),
    mailtoUrl,
    gmailComposeUrl,
  };
}

export async function sendApplicationEmail(
  userId: string,
  applicationId: string,
  input: {
    to: string;
    subject: string;
    body: string;
    attachment_type?: 'uploaded_resume';
    resume_id?: string;
    user_confirmed: boolean;
    follow_up_days?: number;
  }
) {
  const db = getDb();
  const app = await getApplicationById(userId, applicationId);
  const job = await getJobById(userId, app.job_id);
  const profile = await getCandidateProfile(userId);

  if (job.status === 'expired') {
    throw new ConflictError('Email blocked: this vacancy is marked as expired.');
  }
  if (app.status === 'Applied') {
    throw new ConflictError('Duplicate application prevented: this application has already been sent/applied.');
  }
  if (!app.review_approved) {
    throw new ForbiddenError('Email blocked: review and approve the application before sending.');
  }
  if (!input.user_confirmed) {
    throw new ForbiddenError('Email blocked: explicit user confirmation is required before sending.');
  }

  const attachment = await resolveResumeAttachment(userId, app, input.resume_id);
  if (!attachment) {
    throw new ValidationError('No resume file found on disk to attach. Upload a resume in Resume Manager first.');
  }

  const { transporter, row } = await createSmtpTransporter(userId);
  const fromDisplay = row.from_name || profile.full_name || row.smtp_user;
  const fromAddr = row.from_email || row.smtp_user;

  const info = await transporter.sendMail({
    from: `"${fromDisplay}" <${fromAddr}>`,
    to: input.to.trim(),
    replyTo: profile.email || fromAddr,
    subject: input.subject.trim(),
    text: input.body,
    attachments: [
      {
        filename: attachment.filename,
        path: attachment.filePath,
      },
    ],
  });

  const now = new Date();
  const nowIso = now.toISOString();
  const followUpDays = input.follow_up_days ?? 7;
  const followUpIso = new Date(now.getTime() + followUpDays * 86400_000).toISOString();

  await db.execute(
    `UPDATE applications
     SET status=$1, submission_platform=$2, applied_at=$3, follow_up_date=$4, updated_at=$5
     WHERE id=$6 AND user_id=$7`,
    ['Applied', 'email_smtp', nowIso, followUpIso, nowIso, applicationId, userId]
  );

  await db.execute(
    `INSERT INTO application_events (id, application_id, event_type, from_status, to_status, details)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      uuidv4(),
      applicationId,
      'email_sent',
      app.status,
      'Applied',
      {
        to: input.to.trim(),
        subject: input.subject.trim(),
        attachmentFilename: attachment.filename,
        messageId: info.messageId || '',
        sentAt: nowIso,
      },
    ]
  );

  await createNotification({
    userId,
    type: 'email_sent',
    title: `Application emailed to ${job.company_name}`,
    message: `Sent '${input.subject}' to ${input.to} with ${attachment.filename}. Follow-up scheduled for ${followUpIso.slice(0, 10)}.`,
    metadata: { applicationId, jobId: job.id, to: input.to },
  });

  return {
    application: await getApplicationById(userId, applicationId),
    messageId: info.messageId || '',
    sentTo: input.to.trim(),
    attachmentFilename: attachment.filename,
  };
}

export interface HrEmailQueueItem {
  jobId: string;
  applicationId: string | null;
  applicationStatus: string | null;
  reviewApproved: boolean;
  companyName: string;
  jobTitle: string;
  location: string;
  contactEmail: string;
  primarySource: string;
  matchScore: number | null;
}

export async function getHrEmailQueue(
  userId: string,
  options: { minScore?: number; limit?: number } = {}
): Promise<HrEmailQueueItem[]> {
  const db = getDb();
  const minScore = options.minScore ?? 0;
  const limit = Math.min(100, Math.max(1, options.limit ?? 40));

  const rows = await db.query<Record<string, unknown>>(
    `SELECT j.id AS job_id, j.company_name, j.title, j.location, j.description, j.contact_email, j.primary_source,
            COALESCE(m.manual_override_score, m.match_score) AS match_score,
            a.id AS application_id, a.status AS application_status, a.review_approved
     FROM jobs j
     LEFT JOIN job_matches m ON m.job_id = j.id
     LEFT JOIN applications a ON a.job_id = j.id AND a.user_id = j.user_id
     WHERE j.user_id = $1 AND j.is_deleted = $2 AND j.status = 'active'
       AND j.contact_email IS NOT NULL AND j.contact_email != ''
       AND (a.status IS NULL OR a.status NOT IN ('Applied', 'Assessment', 'Interview', 'Offer', 'Rejected', 'Withdrawn'))
     ORDER BY COALESCE(m.manual_override_score, m.match_score, 0) DESC, j.discovered_at DESC`,
    [userId, false]
  );

  const items: HrEmailQueueItem[] = [];
  for (const r of rows) {
    if (items.length >= limit) break;
    const score = r.match_score !== null && r.match_score !== undefined ? Number(r.match_score) : null;
    if (minScore > 0 && (score === null || score < minScore)) continue;
    const isDev = isSoftwareDeveloperJob({
      title: String(r.title || ''),
      description: String(r.description || ''),
    });
    if (!isDev) continue;
    items.push({
      jobId: String(r.job_id),
      applicationId: r.application_id ? String(r.application_id) : null,
      applicationStatus: r.application_status ? String(r.application_status) : null,
      reviewApproved: parseBoolColumn(r.review_approved),
      companyName: String(r.company_name),
      jobTitle: String(r.title),
      location: String(r.location || ''),
      contactEmail: String(r.contact_email),
      primarySource: String(r.primary_source || ''),
      matchScore: score,
    });
  }
  return items;
}

export async function batchPrepareHrEmailApplications(userId: string, jobIds: string[]) {
  const db = getDb();
  const prepared: Array<{ jobId: string; applicationId: string; draft: ApplicationEmailDraft }> = [];
  for (const jobId of jobIds.slice(0, 15)) {
    const existing = await db.queryOne<{ id: string }>(
      `SELECT id FROM applications WHERE user_id = $1 AND job_id = $2`,
      [userId, jobId]
    );
    const appId = existing ? existing.id : (await createApplication(userId, { job_id: jobId, status: 'Saved' })).id;
    await prepareApplicationPackage(userId, appId);
    const draft = await buildApplicationEmailDraft(userId, appId);
    prepared.push({ jobId, applicationId: appId, draft });
  }
  return { preparedCount: prepared.length, items: prepared };
}

export interface FollowUpEmailDraft {
  applicationId: string;
  companyName: string;
  jobTitle: string;
  to: string;
  subject: string;
  body: string;
  appliedDate: string;
  mailtoUrl: string;
  gmailComposeUrl: string;
}

export async function buildFollowUpEmailDraft(userId: string, applicationId: string): Promise<FollowUpEmailDraft> {
  const db = getDb();
  const app = await getApplicationById(userId, applicationId);
  const job = await getJobById(userId, app.job_id);
  const profile = await getCandidateProfile(userId);
  const appliedDate = (app.applied_at || app.updated_at).slice(0, 10);

  const fallbackBody = [
    `Dear Hiring Team at ${job.company_name},`,
    '',
    `I hope you are doing well. I am writing to kindly follow up on my application for the ${job.title} position submitted on ${appliedDate}.`,
    '',
    `I remain very enthusiastic about contributing my skills to ${job.company_name} and would be glad to share any additional details or schedule a conversation at your convenience.`,
    '',
    `Thank you for your time and consideration.`,
    '',
    `Best regards,`,
    `${profile.full_name || 'Candidate'}`,
    profile.phone ? `Phone: ${profile.phone}` : '',
    profile.email ? `Email: ${profile.email}` : '',
  ]
    .filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== ''))
    .join('\n');

  const routed = await runRoutedTask<{ body: string }>({
    userId,
    taskName: 'application_assistant',
    prompt: {
      systemPrompt:
        'Write a brief, polite 3-paragraph job application follow-up email using ONLY verified candidate facts. Return JSON {"body": "..."}.',
      userPrompt: JSON.stringify({
        candidateName: profile.full_name,
        jobTitle: job.title,
        companyName: job.company_name,
        appliedDate,
      }),
      expectJson: true,
    },
    validate: (raw) => {
      const obj = raw as { body?: string };
      return { body: typeof obj.body === 'string' && obj.body ? obj.body : fallbackBody };
    },
    heuristicFallback: () => ({ body: fallbackBody }),
  });

  await db.execute(`UPDATE applications SET follow_up_draft = $1, updated_at = $2 WHERE id = $3 AND user_id = $4`, [
    routed.data.body,
    new Date().toISOString(),
    applicationId,
    userId,
  ]);

  const to = job.contact_email || '';
  const subject = `Following up: ${job.title} Application - ${profile.full_name || 'Candidate'}`;
  const { mailtoUrl, gmailComposeUrl } = buildComposeLinks(to, subject, routed.data.body);

  return {
    applicationId,
    companyName: job.company_name,
    jobTitle: job.title,
    to,
    subject,
    body: routed.data.body,
    appliedDate,
    mailtoUrl,
    gmailComposeUrl,
  };
}

export async function sendFollowUpEmail(
  userId: string,
  applicationId: string,
  input: { to: string; subject: string; body: string; user_confirmed: boolean }
) {
  if (!input.user_confirmed) {
    throw new ForbiddenError('Follow-up email blocked: explicit user confirmation is required.');
  }
  const db = getDb();
  const app = await getApplicationById(userId, applicationId);
  const job = await getJobById(userId, app.job_id);
  const profile = await getCandidateProfile(userId);
  const { transporter, row } = await createSmtpTransporter(userId);
  const fromDisplay = row.from_name || profile.full_name || row.smtp_user;
  const fromAddr = row.from_email || row.smtp_user;

  const info = await transporter.sendMail({
    from: `"${fromDisplay}" <${fromAddr}>`,
    to: input.to.trim(),
    replyTo: profile.email || fromAddr,
    subject: input.subject.trim(),
    text: input.body,
  });

  const now = new Date();
  const nowIso = now.toISOString();
  const nextFollowUpIso = new Date(now.getTime() + 7 * 86400_000).toISOString();

  await db.execute(`UPDATE applications SET follow_up_date = $1, follow_up_draft = $2, updated_at = $3 WHERE id = $4 AND user_id = $5`, [
    nextFollowUpIso,
    input.body,
    nowIso,
    applicationId,
    userId,
  ]);

  await db.execute(
    `INSERT INTO application_events (id, application_id, event_type, from_status, to_status, details)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      uuidv4(),
      applicationId,
      'follow_up_sent',
      app.status,
      app.status,
      { to: input.to.trim(), subject: input.subject.trim(), messageId: info.messageId || '', sentAt: nowIso },
    ]
  );

  return {
    application: await getApplicationById(userId, applicationId),
    sentTo: input.to.trim(),
    companyName: job.company_name,
  };
}
