import fs from 'node:fs/promises';
import nodemailer from 'nodemailer';
import { v4 as uuidv4 } from 'uuid';
import { getEnv } from '../config/env';
import { runRoutedTask } from '../ai/modelRouter';
import {
  cleanAiPlainText,
  FOLLOW_UP_EMAIL_COMMAND,
  formatCleanApplicationEmail,
  HR_AUTO_MAIL_COMMAND,
} from '../ai/prompts';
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

const UNIVERSAL_SMTP_ROW_ID = 'default';

interface UniversalSmtpRow {
  id: string;
  smtp_host: string;
  smtp_port: number;
  smtp_secure: unknown;
  smtp_user: string;
  encrypted_smtp_pass: string;
  from_name: string;
  from_email: string;
}

async function getRawUniversalSmtpRow(): Promise<UniversalSmtpRow | null> {
  const db = getDb();
  return db.queryOne<UniversalSmtpRow>(
    `SELECT * FROM system_smtp_settings WHERE id = $1`,
    [UNIVERSAL_SMTP_ROW_ID]
  );
}

export async function getUniversalSmtpMasked(): Promise<
  SmtpSettingsMasked & { source: 'db' | 'env' | 'none' }
> {
  const row = await getRawUniversalSmtpRow();
  if (row) {
    const pass = row.encrypted_smtp_pass ? decryptSecret(row.encrypted_smtp_pass) : '';
    if (row.smtp_host && row.smtp_user && pass) {
      return {
        configured: true,
        source: 'db',
        smtp_host: row.smtp_host,
        smtp_port: Number(row.smtp_port),
        smtp_secure: parseBoolColumn(row.smtp_secure),
        smtp_user: row.smtp_user,
        masked_pass: maskSecret(pass),
        from_name: row.from_name || 'AI Job Seeker Platform',
        from_email: row.from_email || row.smtp_user,
      };
    }
  }

  const env = getEnv();
  if (env.SMTP_HOST.trim() && env.SMTP_USER.trim() && env.SMTP_PASS.trim()) {
    return {
      configured: true,
      source: 'env',
      smtp_host: env.SMTP_HOST.trim(),
      smtp_port: env.SMTP_PORT,
      smtp_secure: env.SMTP_SECURE,
      smtp_user: env.SMTP_USER.trim(),
      masked_pass: maskSecret(env.SMTP_PASS),
      from_name: env.SMTP_FROM_NAME || 'AI Job Seeker Platform',
      from_email: env.SMTP_FROM_EMAIL.trim() || env.SMTP_USER.trim(),
    };
  }

  return {
    configured: false,
    source: 'none',
    smtp_host: 'smtp.gmail.com',
    smtp_port: 465,
    smtp_secure: true,
    smtp_user: '',
    masked_pass: '',
    from_name: 'AI Job Seeker Platform',
    from_email: '',
  };
}

export async function saveUniversalSmtpSettings(
  updatedByUserId: string,
  input: {
    smtp_host: string;
    smtp_port: number;
    smtp_secure: boolean;
    smtp_user: string;
    smtp_pass?: string;
    from_name?: string;
    from_email?: string;
  }
): Promise<SmtpSettingsMasked & { source: 'db' | 'env' | 'none' }> {
  const db = getDb();
  const existing = await getRawUniversalSmtpRow();
  const encPass =
    input.smtp_pass !== undefined && input.smtp_pass.trim() !== ''
      ? encryptSecret(input.smtp_pass.trim())
      : existing?.encrypted_smtp_pass ?? '';

  if (!encPass) {
    throw new ValidationError('App Password / SMTP password is required when setting up Universal Email.');
  }

  const nowIso = new Date().toISOString();
  const fromName = input.from_name?.trim() || existing?.from_name || 'AI Job Seeker Platform';
  const fromEmail = input.from_email?.trim() || input.smtp_user.trim();

  if (existing) {
    await db.execute(
      `UPDATE system_smtp_settings
       SET smtp_host=$1, smtp_port=$2, smtp_secure=$3, smtp_user=$4, encrypted_smtp_pass=$5,
           from_name=$6, from_email=$7, updated_by_user_id=$8, updated_at=$9
       WHERE id=$10`,
      [
        input.smtp_host.trim(),
        input.smtp_port,
        input.smtp_secure,
        input.smtp_user.trim(),
        encPass,
        fromName,
        fromEmail,
        updatedByUserId,
        nowIso,
        UNIVERSAL_SMTP_ROW_ID,
      ]
    );
  } else {
    await db.execute(
      `INSERT INTO system_smtp_settings (id, smtp_host, smtp_port, smtp_secure, smtp_user, encrypted_smtp_pass, from_name, from_email, updated_by_user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        UNIVERSAL_SMTP_ROW_ID,
        input.smtp_host.trim(),
        input.smtp_port,
        input.smtp_secure,
        input.smtp_user.trim(),
        encPass,
        fromName,
        fromEmail,
        updatedByUserId,
      ]
    );
  }

  return getUniversalSmtpMasked();
}

export async function clearUniversalSmtpSettings(): Promise<void> {
  const db = getDb();
  await db.execute(`DELETE FROM system_smtp_settings WHERE id = $1`, [UNIVERSAL_SMTP_ROW_ID]);
}

async function resolveUniversalSmtpTransporter(): Promise<{
  transporter: ReturnType<typeof nodemailer.createTransport>;
  fromDisplay: string;
  fromAddr: string;
  smtpUser: string;
  smtpHost: string;
  smtpPort: number;
} | null> {
  const row = await getRawUniversalSmtpRow();
  if (row && row.smtp_host && row.smtp_user && row.encrypted_smtp_pass) {
    const pass = decryptSecret(row.encrypted_smtp_pass);
    if (pass) {
      return {
        transporter: nodemailer.createTransport({
          host: row.smtp_host,
          port: Number(row.smtp_port),
          secure: parseBoolColumn(row.smtp_secure),
          auth: { user: row.smtp_user, pass },
        }),
        fromDisplay: row.from_name || 'AI Job Seeker Platform',
        fromAddr: row.from_email || row.smtp_user,
        smtpUser: row.smtp_user,
        smtpHost: row.smtp_host,
        smtpPort: Number(row.smtp_port),
      };
    }
  }

  const env = getEnv();
  if (env.SMTP_HOST.trim() && env.SMTP_USER.trim() && env.SMTP_PASS.trim()) {
    return {
      transporter: nodemailer.createTransport({
        host: env.SMTP_HOST.trim(),
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        auth: { user: env.SMTP_USER.trim(), pass: env.SMTP_PASS },
      }),
      fromDisplay: env.SMTP_FROM_NAME || 'AI Job Seeker Platform',
      fromAddr: env.SMTP_FROM_EMAIL.trim() || env.SMTP_USER.trim(),
      smtpUser: env.SMTP_USER.trim(),
      smtpHost: env.SMTP_HOST.trim(),
      smtpPort: env.SMTP_PORT,
    };
  }

  return null;
}

export async function testUniversalSmtpConnection(): Promise<{ ok: boolean; message: string }> {
  const resolved = await resolveUniversalSmtpTransporter();
  if (!resolved) {
    throw new ValidationError(
      'Universal Email is not configured yet. Enter a sender email & App Password first.'
    );
  }
  await resolved.transporter.verify();
  return {
    ok: true,
    message: `Universal email connection verified for ${resolved.smtpUser} via ${resolved.smtpHost}:${resolved.smtpPort}`,
  };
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

  const attachment = await resolveResumeAttachment(userId, app, options.resumeId);
  const defaultSubject = `Application for ${job.title} - ${profile.full_name || 'Candidate'}`;
  const cleanFallbackBody = formatCleanApplicationEmail(coverLetterText, {
    fullName: profile.full_name,
    email: profile.email,
    phone: profile.phone,
    githubUrl: profile.github_url,
    linkedinUrl: profile.linkedin_url,
    portfolioUrl: profile.portfolio_url,
  });

  const routed = await runRoutedTask<{ subject: string; body: string }>({
    userId,
    taskName: 'application_assistant',
    promptOverrideKey: 'mail_command',
    prompt: {
      systemPrompt: HR_AUTO_MAIL_COMMAND,
      userPrompt: JSON.stringify({
        candidateName: profile.full_name,
        headline: profile.headline,
        jobTitle: job.title,
        companyName: job.company_name,
        attachmentFilename: attachment?.filename || 'Resume',
        verifiedDraftReference: cleanAiPlainText(coverLetterText).slice(0, 1200),
      }),
      expectJson: true,
    },
    validate: (raw) => {
      const obj = raw as { subject?: string; body?: string };
      const subj = typeof obj.subject === 'string' && obj.subject.trim()
        ? cleanAiPlainText(obj.subject).replace(/\n+/g, ' ').slice(0, 160)
        : defaultSubject;
      const bodyRaw = typeof obj.body === 'string' && obj.body.trim() ? obj.body : coverLetterText;
      return {
        subject: subj,
        body: formatCleanApplicationEmail(bodyRaw, {
          fullName: profile.full_name,
          email: profile.email,
          phone: profile.phone,
          githubUrl: profile.github_url,
          linkedinUrl: profile.linkedin_url,
          portfolioUrl: profile.portfolio_url,
        }),
      };
    },
    heuristicFallback: () => ({ subject: defaultSubject, body: cleanFallbackBody }),
  });

  const subject = routed.data.subject;
  const body = routed.data.body;
  const to = job.contact_email || '';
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
    promptOverrideKey: 'mail_command',
    prompt: {
      systemPrompt: FOLLOW_UP_EMAIL_COMMAND,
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
      const bodyRaw = typeof obj.body === 'string' && obj.body.trim() ? obj.body : fallbackBody;
      return {
        body: formatCleanApplicationEmail(bodyRaw, {
          fullName: profile.full_name,
          email: profile.email,
          phone: profile.phone,
        }),
      };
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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function hasSystemSmtpConfig(): Promise<boolean> {
  const universal = await getUniversalSmtpMasked();
  return universal.configured;
}

export async function getEmailAuthDeliveryStatus(userId?: string): Promise<{
  systemSmtpConfigured: boolean;
  userSmtpConfigured: boolean;
  passwordRecoveryReady: boolean;
  activeChannel: 'system_smtp' | 'user_smtp' | 'unconfigured';
}> {
  const systemSmtpConfigured = await hasSystemSmtpConfig();
  let userSmtpConfigured = false;
  if (userId) {
    const masked = await getSmtpSettingsMasked(userId);
    userSmtpConfigured = masked.configured;
  }
  const activeChannel = systemSmtpConfigured
    ? 'system_smtp'
    : userSmtpConfigured
      ? 'user_smtp'
      : 'unconfigured';
  return {
    systemSmtpConfigured,
    userSmtpConfigured,
    passwordRecoveryReady: activeChannel !== 'unconfigured',
    activeChannel,
  };
}

export async function sendPasswordResetOtpEmail(params: {
  userId: string;
  toEmail: string;
  fullName: string;
  otpCode: string;
  expiresMinutes: number;
  resetUrl: string;
}): Promise<{ channel: 'system_smtp' | 'user_smtp'; messageId: string }> {
  let transporter: ReturnType<typeof nodemailer.createTransport>;
  let fromDisplay: string;
  let fromAddr: string;
  let channel: 'system_smtp' | 'user_smtp';

  const universal = await resolveUniversalSmtpTransporter();
  if (universal) {
    channel = 'system_smtp';
    transporter = universal.transporter;
    fromDisplay = universal.fromDisplay;
    fromAddr = universal.fromAddr;
  } else {
    channel = 'user_smtp';
    const userSmtp = await createSmtpTransporter(params.userId);
    transporter = userSmtp.transporter;
    fromDisplay = userSmtp.row.from_name || 'AI Job Seeker Platform';
    fromAddr = userSmtp.row.from_email || userSmtp.row.smtp_user;
  }

  const safeName = escapeHtml(params.fullName || 'Candidate');
  const safeUrl = escapeHtml(params.resetUrl);
  const subject = 'Password Reset Verification Code - AI Job Seeker Platform';
  const text = [
    `Hi ${params.fullName || 'Candidate'},`,
    '',
    'We received a request to reset your password.',
    `Your 6-digit email verification code is: ${params.otpCode}`,
    `This code expires in ${params.expiresMinutes} minutes.`,
    '',
    `Or complete your reset directly at: ${params.resetUrl}`,
    '',
    'If you did not request this password reset, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6; max-width: 520px;">
      <h2 style="margin-bottom: 8px; color: #312e81;">Password Reset Verification</h2>
      <p>Hi ${safeName},</p>
      <p>Use the 6-digit email authentication code below to reset your password:</p>
      <div style="margin: 18px 0; padding: 14px 20px; background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 8px; font-size: 26px; font-weight: bold; letter-spacing: 6px; color: #312e81; text-align: center;">
        ${escapeHtml(params.otpCode)}
      </div>
      <p style="font-size: 13px; color: #475569;">This verification code expires in ${params.expiresMinutes} minutes and can only be used once.</p>
      <p style="margin-top: 16px;">
        <a href="${safeUrl}" style="display: inline-block; background: #4f46e5; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-weight: 600;">Reset Password</a>
      </p>
      <p style="font-size: 12px; color: #64748b; margin-top: 18px;">If you did not request this change, ignore this message.</p>
    </div>
  `;

  const info = await transporter.sendMail({
    from: `"${fromDisplay}" <${fromAddr}>`,
    to: params.toEmail,
    subject,
    text,
    html,
  });

  return { channel, messageId: info.messageId || '' };
}
