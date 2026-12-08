import fs from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { getEnv } from '../config/env';
import { NotFoundError } from '../core/errors';
import { safeJoinPath, sanitizeFilename } from '../core/security';
import { getDb, parseJsonColumn } from '../database/client';
import { getCandidateProfile } from './candidateService';
import { getJobById } from './discoveryService';
import { generateResumePdfBuffer, type PdfSection } from './pdfGenerator';
import { createResumeRecord, type ResumeDto } from './resumeService';

export const RESUME_TEMPLATE_IDS = [
  'ats-minimal',
  'modern-developer',
  'fresher-projects',
  'compact-onepage',
] as const;

export type ResumeTemplateId = (typeof RESUME_TEMPLATE_IDS)[number];

export const RESUME_TEMPLATES: Array<{
  id: ResumeTemplateId;
  name: string;
  description: string;
  bestFor: string;
}> = [
  {
    id: 'ats-minimal',
    name: 'ATS Clean Minimal',
    description: 'Single-column high-contrast typography optimized for automated ATS parsers.',
    bestFor: 'Product & Enterprise Tech Applications',
  },
  {
    id: 'modern-developer',
    name: 'Modern Developer',
    description: 'Clean indigo header accent, skill badges, and crisp project & experience blocks.',
    bestFor: 'Full Stack, Backend & Startup Engineering Roles',
  },
  {
    id: 'fresher-projects',
    name: 'Fresher Project-Showcase',
    description: 'Places Technical Skills, Projects, and Education prominently above internships.',
    bestFor: 'Freshers, Interns & Final-Year Graduates',
  },
  {
    id: 'compact-onepage',
    name: 'Compact Two-Column',
    description: 'Sidebar for Contact, Skills, Education & Certifications with main column for Projects.',
    bestFor: 'Direct HR Emails & Dense Portfolios',
  },
];

export const studioResumeDataSchema = z.object({
  fullName: z.string().default(''),
  headline: z.string().default(''),
  email: z.string().default(''),
  phone: z.string().default(''),
  location: z.string().default(''),
  githubUrl: z.string().default(''),
  linkedinUrl: z.string().default(''),
  portfolioUrl: z.string().default(''),
  summary: z.string().default(''),
  skills: z.array(z.string()).default([]),
  projects: z
    .array(
      z.object({
        name: z.string(),
        description: z.string().default(''),
        technologies: z.array(z.string()).default([]),
        highlights: z.array(z.string()).default([]),
      })
    )
    .default([]),
  experience: z
    .array(
      z.object({
        title: z.string(),
        company: z.string().default(''),
        duration: z.string().default(''),
        highlights: z.array(z.string()).default([]),
      })
    )
    .default([]),
  education: z
    .array(
      z.object({
        degree: z.string(),
        institution: z.string().default(''),
        graduation_year: z.string().default(''),
        grade: z.string().default(''),
      })
    )
    .default([]),
  certifications: z.array(z.string()).default([]),
  achievements: z.array(z.string()).default([]),
});

export type StudioResumeData = z.infer<typeof studioResumeDataSchema>;

export interface ResumeStudioDraftDto {
  id: string;
  user_id: string;
  template_id: ResumeTemplateId;
  title: string;
  target_role: string;
  resume_data: StudioResumeData;
  html_preview: string;
  linked_resume_id: string | null;
  created_at: string;
  updated_at: string;
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatContactLine(d: StudioResumeData): string {
  return [d.location, d.email, d.phone, d.githubUrl, d.linkedinUrl, d.portfolioUrl]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' | ');
}

export function renderResumeTemplateHtml(data: StudioResumeData, templateId: ResumeTemplateId): string {
  const contactParts = [
    data.location,
    data.email,
    data.phone,
    data.githubUrl,
    data.linkedinUrl,
    data.portfolioUrl,
  ]
    .map((s) => s.trim())
    .filter(Boolean);

  const renderSkills = (asPills: boolean) => {
    if (!data.skills.length) return '';
    return asPills
      ? `<div class="pills">${data.skills.map((s) => `<span class="pill">${escapeHtml(s)}</span>`).join('')}</div>`
      : `<p class="skills-line">${data.skills.map(escapeHtml).join(' &bull; ')}</p>`;
  };

  const renderProjects = () => {
    if (!data.projects.length) return '';
    return `<section>
      <h2>Projects</h2>
      ${data.projects
        .map(
          (p) => `<div class="item">
            <div class="item-head">
              <strong>${escapeHtml(p.name)}</strong>
              ${p.technologies.length ? `<span class="muted">${escapeHtml(p.technologies.join(', '))}</span>` : ''}
            </div>
            ${p.description ? `<p>${escapeHtml(p.description)}</p>` : ''}
            ${p.highlights.length ? `<ul>${p.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul>` : ''}
          </div>`
        )
        .join('')}
    </section>`;
  };

  const renderExperience = () => {
    if (!data.experience.length) return '';
    return `<section>
      <h2>Experience &amp; Internships</h2>
      ${data.experience
        .map(
          (e) => `<div class="item">
            <div class="item-head">
              <strong>${escapeHtml(e.title)}${e.company ? ` &mdash; ${escapeHtml(e.company)}` : ''}</strong>
              ${e.duration ? `<span class="muted">${escapeHtml(e.duration)}</span>` : ''}
            </div>
            ${e.highlights.length ? `<ul>${e.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul>` : ''}
          </div>`
        )
        .join('')}
    </section>`;
  };

  const renderEducation = () => {
    if (!data.education.length) return '';
    return `<section>
      <h2>Education</h2>
      ${data.education
        .map(
          (ed) => `<div class="item">
            <div class="item-head">
              <strong>${escapeHtml(ed.degree)}</strong>
              <span class="muted">${escapeHtml([ed.graduation_year, ed.grade].filter(Boolean).join(' | '))}</span>
            </div>
            ${ed.institution ? `<div class="sub">${escapeHtml(ed.institution)}</div>` : ''}
          </div>`
        )
        .join('')}
    </section>`;
  };

  const renderExtras = () => {
    const certHtml = data.certifications.length
      ? `<section><h2>Certifications</h2><ul>${data.certifications.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul></section>`
      : '';
    const achHtml = data.achievements.length
      ? `<section><h2>Achievements</h2><ul>${data.achievements.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}</ul></section>`
      : '';
    return `${certHtml}${achHtml}`;
  };

  const summaryBlock = data.summary
    ? `<section><h2>Professional Summary</h2><p>${escapeHtml(data.summary)}</p></section>`
    : '';
  const skillsSection = data.skills.length
    ? `<section><h2>Technical Skills</h2>${renderSkills(templateId === 'modern-developer' || templateId === 'compact-onepage')}</section>`
    : '';

  const accent =
    templateId === 'modern-developer'
      ? '#4338ca'
      : templateId === 'fresher-projects'
        ? '#0f766e'
        : templateId === 'compact-onepage'
          ? '#1e293b'
          : '#111827';

  let bodyHtml = '';
  if (templateId === 'compact-onepage') {
    bodyHtml = `
      <header class="hdr hdr-compact">
        <h1>${escapeHtml(data.fullName || 'Candidate')}</h1>
        ${data.headline ? `<div class="headline">${escapeHtml(data.headline)}</div>` : ''}
      </header>
      <div class="cols">
        <aside class="sidebar">
          <section><h2>Contact</h2><ul class="plain">${contactParts.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul></section>
          ${skillsSection}
          ${renderEducation()}
          ${renderExtras()}
        </aside>
        <main class="maincol">
          ${summaryBlock}
          ${renderProjects()}
          ${renderExperience()}
        </main>
      </div>`;
  } else if (templateId === 'fresher-projects') {
    bodyHtml = `
      <header class="hdr">
        <h1>${escapeHtml(data.fullName || 'Candidate')}</h1>
        ${data.headline ? `<div class="headline">${escapeHtml(data.headline)}</div>` : ''}
        <div class="contact">${contactParts.map(escapeHtml).join(' &bull; ')}</div>
      </header>
      ${summaryBlock}
      ${skillsSection}
      ${renderProjects()}
      ${renderEducation()}
      ${renderExperience()}
      ${renderExtras()}`;
  } else {
    bodyHtml = `
      <header class="hdr">
        <h1>${escapeHtml(data.fullName || 'Candidate')}</h1>
        ${data.headline ? `<div class="headline">${escapeHtml(data.headline)}</div>` : ''}
        <div class="contact">${contactParts.map(escapeHtml).join(' &bull; ')}</div>
      </header>
      ${summaryBlock}
      ${skillsSection}
      ${renderExperience()}
      ${renderProjects()}
      ${renderEducation()}
      ${renderExtras()}`;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(data.fullName || 'Resume')}</title>
<style>
  @page { size: A4; margin: 14mm 15mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; margin: 0; padding: 24px 28px; font-size: 11.5px; line-height: 1.45; background: #fff; }
  .hdr { border-bottom: 2px solid ${accent}; padding-bottom: 10px; margin-bottom: 14px; }
  .hdr h1 { margin: 0; font-size: 22px; color: #0f172a; letter-spacing: -0.02em; }
  .headline { margin-top: 2px; font-size: 12.5px; font-weight: 600; color: ${accent}; }
  .contact { margin-top: 5px; font-size: 10.5px; color: #475569; word-break: break-word; }
  section { margin-bottom: 12px; }
  h2 { font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.06em; color: ${accent}; border-bottom: 1px solid #e2e8f0; padding-bottom: 3px; margin: 0 0 7px 0; }
  p { margin: 0 0 5px 0; }
  .item { margin-bottom: 8px; }
  .item-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
  .muted { font-size: 10.5px; color: #64748b; font-weight: 500; }
  .sub { font-size: 11px; color: #334155; }
  ul { margin: 3px 0 0 16px; padding: 0; }
  li { margin-bottom: 2px; }
  ul.plain { list-style: none; margin: 0; padding: 0; font-size: 10.5px; word-break: break-word; }
  .pills { display: flex; flex-wrap: wrap; gap: 4px; }
  .pill { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 4px; padding: 2px 7px; font-size: 10.5px; font-weight: 500; color: #0f172a; }
  .skills-line { font-size: 11px; color: #0f172a; }
  .cols { display: grid; grid-template-columns: 33% 67%; gap: 18px; }
  .sidebar { border-right: 1px solid #e2e8f0; padding-right: 14px; }
  @media print { body { padding: 0; } }
</style>
</head>
<body>${bodyHtml}</body>
</html>`;
}

export function buildPdfInputFromStudioData(data: StudioResumeData, templateId: ResumeTemplateId): {
  name: string;
  subtitle: string;
  contactLine: string;
  sections: PdfSection[];
} {
  const sections: PdfSection[] = [];
  if (data.summary) {
    sections.push({ heading: 'Professional Summary', lines: [{ text: data.summary }] });
  }
  if (data.skills.length) {
    sections.push({ heading: 'Technical Skills', lines: [{ text: data.skills.join(' | ') }] });
  }

  const projectsSec: PdfSection = {
    heading: 'Projects',
    lines: data.projects.flatMap((p) => {
      const lines: Array<{ text: string; bold?: boolean }> = [
        { text: `${p.name}${p.technologies.length ? ` (${p.technologies.join(', ')})` : ''}`, bold: true },
      ];
      if (p.description) lines.push({ text: p.description });
      for (const h of p.highlights) lines.push({ text: `* ${h}` });
      return lines;
    }),
  };

  const expSec: PdfSection = {
    heading: 'Experience & Internships',
    lines: data.experience.flatMap((e) => {
      const lines: Array<{ text: string; bold?: boolean }> = [
        {
          text: `${e.title}${e.company ? ` - ${e.company}` : ''}${e.duration ? ` (${e.duration})` : ''}`,
          bold: true,
        },
      ];
      for (const h of e.highlights) lines.push({ text: `* ${h}` });
      return lines;
    }),
  };

  const eduSec: PdfSection = {
    heading: 'Education',
    lines: data.education.map((ed) => ({
      text: `${ed.degree} - ${ed.institution}${ed.graduation_year ? ` (${ed.graduation_year})` : ''}${ed.grade ? ` | ${ed.grade}` : ''}`.trim(),
      bold: true,
    })),
  };

  if (templateId === 'fresher-projects') {
    sections.push(projectsSec, eduSec, expSec);
  } else {
    sections.push(expSec, projectsSec, eduSec);
  }

  if (data.certifications.length) {
    sections.push({
      heading: 'Certifications',
      lines: data.certifications.map((c) => ({ text: `* ${c}` })),
    });
  }
  if (data.achievements.length) {
    sections.push({
      heading: 'Achievements',
      lines: data.achievements.map((a) => ({ text: `* ${a}` })),
    });
  }

  return {
    name: data.fullName || 'Candidate',
    subtitle: data.headline,
    contactLine: formatContactLine(data),
    sections: sections.filter((s) => s.lines.length > 0),
  };
}

function mapDraftRow(row: Record<string, unknown>): ResumeStudioDraftDto {
  const templateIdRaw = String(row.template_id || 'ats-minimal');
  const templateId = (RESUME_TEMPLATE_IDS as readonly string[]).includes(templateIdRaw)
    ? (templateIdRaw as ResumeTemplateId)
    : 'ats-minimal';
  const resumeData = studioResumeDataSchema.parse(parseJsonColumn<Record<string, unknown>>(row.resume_data, {}));

  return {
    id: String(row.id),
    user_id: String(row.user_id),
    template_id: templateId,
    title: String(row.title),
    target_role: String(row.target_role ?? ''),
    resume_data: resumeData,
    html_preview: renderResumeTemplateHtml(resumeData, templateId),
    linked_resume_id: row.linked_resume_id ? String(row.linked_resume_id) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export async function buildStudioDataFromVerifiedProfile(
  userId: string,
  targetJobId?: string | null
): Promise<{ data: StudioResumeData; targetRole: string }> {
  const profile = await getCandidateProfile(userId);

  let prioritySet = new Set<string>();
  let targetRole = profile.headline || '';
  if (targetJobId) {
    const job = await getJobById(userId, targetJobId);
    targetRole = `${job.title} @ ${job.company_name}`;
    prioritySet = new Set([...job.required_skills, ...job.preferred_skills].map((s) => s.toLowerCase()));
  }

  const orderedSkills = [...profile.skills]
    .sort((a, b) => Number(prioritySet.has(b.name.toLowerCase())) - Number(prioritySet.has(a.name.toLowerCase())))
    .map((s) => s.name);

  const orderedProjects = [...profile.projects]
    .map((p) => ({
      p,
      overlap: p.technologies.filter((t) => prioritySet.has(t.toLowerCase())).length,
    }))
    .sort((a, b) => b.overlap - a.overlap)
    .map(({ p }) => ({
      name: p.name,
      description: p.description,
      technologies: p.technologies,
      highlights: [...p.outcomes, ...p.responsibilities].filter(Boolean).slice(0, 4),
    }));

  const data: StudioResumeData = {
    fullName: profile.full_name || '',
    headline: profile.headline || '',
    email: profile.email || '',
    phone: profile.phone || '',
    location: profile.location || '',
    githubUrl: profile.github_url || '',
    linkedinUrl: profile.linkedin_url || '',
    portfolioUrl: profile.portfolio_url || '',
    summary: profile.summary || '',
    skills: orderedSkills,
    projects: orderedProjects,
    experience: profile.experience.map((e) => ({
      title: String(e.title || ''),
      company: String(e.company || ''),
      duration: String(e.duration || ''),
      highlights: Array.isArray(e.highlights) ? e.highlights.map(String) : [],
    })),
    education: profile.education.map((ed) => ({
      degree: String(ed.degree || ''),
      institution: String(ed.institution || ''),
      graduation_year: String(ed.graduation_year || ''),
      grade: String(ed.grade || ''),
    })),
    certifications: profile.certifications || [],
    achievements: profile.achievements || [],
  };

  return { data, targetRole };
}

export async function listStudioDrafts(userId: string): Promise<ResumeStudioDraftDto[]> {
  const db = getDb();
  const rows = await db.query<Record<string, unknown>>(
    `SELECT * FROM resume_studio_drafts WHERE user_id = $1 ORDER BY updated_at DESC`,
    [userId]
  );
  return rows.map(mapDraftRow);
}

export async function getStudioDraftById(userId: string, draftId: string): Promise<ResumeStudioDraftDto> {
  const db = getDb();
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM resume_studio_drafts WHERE id = $1 AND user_id = $2`,
    [draftId, userId]
  );
  if (!row) throw new NotFoundError('ResumeStudioDraft', draftId);
  return mapDraftRow(row);
}

export async function createStudioDraft(
  userId: string,
  input: { template_id: ResumeTemplateId; title?: string; target_job_id?: string | null }
): Promise<ResumeStudioDraftDto> {
  const db = getDb();
  const { data, targetRole } = await buildStudioDataFromVerifiedProfile(userId, input.target_job_id);
  const templateMeta = RESUME_TEMPLATES.find((t) => t.id === input.template_id);
  const id = uuidv4();
  const nowIso = new Date().toISOString();
  const title = input.title?.trim() || `${data.fullName || 'Resume'} - ${templateMeta?.name || input.template_id}`;

  await db.execute(
    `INSERT INTO resume_studio_drafts (id, user_id, template_id, title, target_role, resume_data, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, userId, input.template_id, title, targetRole, data, nowIso, nowIso]
  );

  return getStudioDraftById(userId, id);
}

export async function updateStudioDraft(
  userId: string,
  draftId: string,
  patch: {
    template_id?: ResumeTemplateId;
    title?: string;
    target_role?: string;
    resume_data?: StudioResumeData;
  }
): Promise<ResumeStudioDraftDto> {
  const db = getDb();
  const current = await getStudioDraftById(userId, draftId);
  const nextData = patch.resume_data ? studioResumeDataSchema.parse(patch.resume_data) : current.resume_data;
  const nowIso = new Date().toISOString();

  await db.execute(
    `UPDATE resume_studio_drafts
     SET template_id=$1, title=$2, target_role=$3, resume_data=$4, updated_at=$5
     WHERE id=$6 AND user_id=$7`,
    [
      patch.template_id ?? current.template_id,
      patch.title?.trim() || current.title,
      patch.target_role ?? current.target_role,
      nextData,
      nowIso,
      draftId,
      userId,
    ]
  );

  return getStudioDraftById(userId, draftId);
}

export async function deleteStudioDraft(userId: string, draftId: string): Promise<void> {
  const db = getDb();
  await getStudioDraftById(userId, draftId);
  await db.execute(`DELETE FROM resume_studio_drafts WHERE id = $1 AND user_id = $2`, [draftId, userId]);
}

export async function exportStudioDraftPdf(
  userId: string,
  draftId: string
): Promise<{ filename: string; buffer: Buffer }> {
  const draft = await getStudioDraftById(userId, draftId);
  const pdfInput = buildPdfInputFromStudioData(draft.resume_data, draft.template_id);
  const buffer = await generateResumePdfBuffer(pdfInput);
  const filename = `${sanitizeFilename(draft.title || 'resume')}.pdf`;
  return { filename, buffer };
}

export async function saveStudioDraftAsUploadedResume(
  userId: string,
  draftId: string,
  setPrimary = true
): Promise<{ draft: ResumeStudioDraftDto; resume: ResumeDto }> {
  const db = getDb();
  const { filename, buffer } = await exportStudioDraftPdf(userId, draftId);
  const draft = await getStudioDraftById(userId, draftId);

  const env = getEnv();
  const resumesDir = path.join(env.storagePath, 'resumes');
  const safeName = `${uuidv4()}_${filename}`;
  const storedPath = safeJoinPath(resumesDir, safeName);
  await fs.writeFile(storedPath, buffer);

  const resume = await createResumeRecord({
    userId,
    versionLabel: `studio-${draft.template_id}`,
    originalFilename: filename,
    storedPath,
    mimeType: 'application/pdf',
    fileSizeBytes: buffer.length,
    autoAnalyze: true,
    setPrimary,
  });

  await db.execute(
    `UPDATE resume_studio_drafts SET linked_resume_id = $1, updated_at = $2 WHERE id = $3 AND user_id = $4`,
    [resume.id, new Date().toISOString(), draftId, userId]
  );

  return {
    draft: await getStudioDraftById(userId, draftId),
    resume,
  };
}
