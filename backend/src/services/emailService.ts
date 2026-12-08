import fs from 'node:fs/promises';
import nodemailer from 'nodemailer';
import { v4 as uuidv4 } from 'uuid';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../core/errors';
import { decryptSecret, encryptSecret, maskSecret } from '../core/security';
import { getDb, parseBoolColumn } from '../database/client';
import { getApplicationById } from './applicationService';
import { getCandidateProfile } from './candidateService';
import { getJobById } from './discoveryService';
import { createCoverLetterDocument, getDocumentById } from './documentService';
import { createNotification } from './notificationService';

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
  attachmentType: 'uploaded_resume' | 'tailored_resume';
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
  attachmentType: 'uploaded_resume' | 'tailored_resume',
  resumeId?: string
): Promise<{ filename: string; filePath: string } | null> {
  const db = getDb();
  if (attachmentType === 'tailored_resume' && application.resume_version_id) {
    const doc = await getDocumentById(userId, application.resume_version_id).catch(() => null);
    if (doc?.file_path) {
      try {
        await fs.access(doc.file_path);
        return { filename: `${doc.title.replace(/[^A-Za-z0-9._-]+/g, '_')}.docx`, filePath: doc.file_path };
      } catch {
        // fallback below
      }
    }
  }

  const resumeRow = resumeId
    ? await db.queryOne<{ original_filename: string; stored_path: string }>(
        `SELECT original_filename, stored_path FROM resumes WHERE id = $1 AND user_id = $2 AND is_deleted = $3`,
        [resumeId, userId, false]
      )
    : await db.queryOne<{ original_filename: string; stored_path: string }>(
        `SELECT original_filename, stored_path FROM resumes WHERE user_id = $1 AND is_deleted = $2 ORDER BY is_primary DESC, created_at DESC LIMIT 1`,
        [userId, false]
      );

  if (resumeRow?.stored_path) {
    try {
      await fs.access(resumeRow.stored_path);
      return { filename: resumeRow.original_filename, filePath: resumeRow.stored_path };
    } catch {
      return null;
    }
  }
  return null;
}

export async function buildApplicationEmailDraft(
  userId: string,
  applicationId: string,
  options: { attachmentType?: 'uploaded_resume' | 'tailored_resume'; resumeId?: string } = {}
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
  const attachmentType = options.attachmentType ?? 'uploaded_resume';
  const attachment = await resolveResumeAttachment(userId, app, attachmentType, options.resumeId);

  const mailtoUrl = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const gmailComposeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return {
    applicationId: app.id,
    jobId: job.id,
    companyName: job.company_name,
    jobTitle: job.title,
    to,
    subject,
    body,
    attachmentFilename: attachment?.filename || 'No resume file attached',
    attachmentType,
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
    attachment_type?: 'uploaded_resume' | 'tailored_resume';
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

  const attachmentType = input.attachment_type ?? 'uploaded_resume';
  const attachment = await resolveResumeAttachment(userId, app, attachmentType, input.resume_id);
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
