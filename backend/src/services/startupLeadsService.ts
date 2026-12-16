import path from 'node:path';
import pdfParse from 'pdf-parse';
import { CURATED_HYDERABAD_SHEET_JOBS, type JobSheetLead } from '../config/hyderabadJobSheetLeads';
import { CURATED_STARTUP_LAUNCH_LEADS, type StartupLead } from '../config/startupLaunchLeads';
import { ValidationError } from '../core/errors';
import { ingestNormalizedJob, isEligibleGeographyAndRemote } from './discoveryService';
import { matchJobForUser } from './matchingService';

const NON_OUTREACH_EMAIL_TYPES = new Set(['privacy / legal', 'privacy', 'legal', 'no public email', 'contact form']);

function normalizeEmailType(raw: string): 'General' | 'Support' | 'Founder' {
  const lower = raw.trim().toLowerCase();
  if (lower.includes('founder')) return 'Founder';
  if (lower.includes('support')) return 'Support';
  return 'General';
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function normalizeWebsite(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  return /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
}

export function parseStartupLeadsText(rawText: string): StartupLead[] {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (!lines.length) return [];

  // 1. Try CSV format (if header mentions startup & email)
  const firstCols = splitCsvLine(lines[0]).map((c) => c.toLowerCase());
  if (firstCols.length >= 3 && firstCols.some((c) => c.includes('email')) && firstCols.some((c) => c.includes('startup') || c.includes('company'))) {
    const idxStartup = firstCols.findIndex((c) => c.includes('startup') || c.includes('company') || c === 'name');
    const idxSite = firstCols.findIndex((c) => c.includes('website') || c.includes('url') || c.includes('domain'));
    const idxEmail = firstCols.findIndex((c) => c.includes('contact email') || c.includes('email'));
    const idxType = firstCols.findIndex((c) => c.includes('email type') || c === 'type');
    const idxDesc = firstCols.findIndex((c) => c.includes('what it does') || c.includes('description') || c.includes('summary'));
    const idxFounder = firstCols.findIndex((c) => c.includes('founder /') || c === 'founder' || c.includes('maker'));
    const idxLinkedIn = firstCols.findIndex((c) => c.includes('linkedin'));
    const idxSignal = firstCols.findIndex((c) => c.includes('signal'));
    const idxLaunched = firstCols.findIndex((c) => c.includes('launched') || c.includes('date'));

    const parsed: StartupLead[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = splitCsvLine(lines[i]);
      const startup = cols[idxStartup] || '';
      const email = cols[idxEmail] || '';
      const emailTypeRaw = (idxType >= 0 ? cols[idxType] : '') || '';
      if (!startup || !email || !email.includes('@')) continue;
      if (NON_OUTREACH_EMAIL_TYPES.has(emailTypeRaw.toLowerCase())) continue;

      const whatItDoes = (idxDesc >= 0 ? cols[idxDesc] : '') || '';
      const website = idxSite >= 0 ? normalizeWebsite(cols[idxSite] || '') : '';
      const country = /\b(?:india|\.in\b)/i.test(`${website} ${whatItDoes}`) ? 'IN' : '';

      parsed.push({
        startup,
        website,
        contactEmail: email.trim(),
        emailType: normalizeEmailType(emailTypeRaw),
        whatItDoes,
        founder: idxFounder >= 0 ? cols[idxFounder] || '' : '',
        founderLinkedin: idxLinkedIn >= 0 ? cols[idxLinkedIn] || '' : '',
        launchSignal: idxSignal >= 0 ? cols[idxSignal] || '' : '',
        launched: idxLaunched >= 0 ? cols[idxLaunched] || '' : '',
        country,
      });
    }
    return parsed;
  }

  // 2. Parse StartupsMap PDF / space-separated table rows matching emails + optional LinkedIn URLs
  const results: StartupLead[] = [];
  const seenEmails = new Set<string>();
  const joined = lines.join(' ');
  const rowRegex =
    /([A-Za-z0-9][A-Za-z0-9 .()&'-]{1,42}?)\s+([a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]+)?)\s+([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\s+(General|Support|Founder|Privacy\s*\/\s*legal)\s+([\s\S]{10,240}?)(?=(?:https:\/\/(?:www\.)?linkedin\.com\/[^\s]+)|(?:\s[A-Za-z0-9][A-Za-z0-9 .()&'-]{1,42}?\s+[a-z0-9.-]+\.[a-z]{2,}\s+[A-Za-z0-9._%+-]+@|$))/gi;

  let m: RegExpExecArray | null;
  while ((m = rowRegex.exec(joined)) !== null) {
    const startup = m[1].trim();
    const website = normalizeWebsite(m[2]);
    const email = m[3].trim();
    const emailTypeRaw = m[4].trim();
    const whatItDoes = m[5].trim();
    if (NON_OUTREACH_EMAIL_TYPES.has(emailTypeRaw.toLowerCase())) continue;
    if (seenEmails.has(email.toLowerCase())) continue;
    seenEmails.add(email.toLowerCase());

    const afterSlice = joined.slice(m.index + m[0].length, m.index + m[0].length + 220);
    const liMatch = /(https:\/\/(?:www\.)?linkedin\.com\/[^\s]+)/i.exec(afterSlice);
    const isIndia = /\b(?:india|\.in\b)/i.test(`${website} ${whatItDoes}`);

    results.push({
      startup,
      website,
      contactEmail: email,
      emailType: normalizeEmailType(emailTypeRaw),
      whatItDoes,
      founder: '',
      founderLinkedin: liMatch ? liMatch[1] : '',
      launchSignal: 'Startup Launch Lead',
      launched: '',
      country: isIndia ? 'IN' : '',
    });
  }

  return results;
}

export function parseJobSheetRows(rawText: string, embeddedUris: string[] = []): JobSheetLead[] {
  const applyLines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((s) => s.trim())
    .filter((l) => /Apply\s*→/i.test(l));

  if (!applyLines.length) return [];

  const rowRegex =
    /^(.*?)(Software engineering|Sofware engineering|Data & AI|Cloud, DevOps & security|Sales & marketing|Customer success & operations|Finance & accounting|Fince & accounting|Product & project management|Hardware & core engineering|Consulting|Design|Risk & compliance|HR & talent|Other roles|Othr roles)\s*(Entry level|Mid level|Senior|Lead|Principal|Director|VP|C-level|Not specified)\s*Apply\s*→\s*(.+)$/i;

  const results: JobSheetLead[] = [];
  for (let i = 0; i < applyLines.length; i++) {
    const m = rowRegex.exec(applyLines[i]);
    if (!m) continue;
    const prefix = m[1].trim();
    const category = m[2].trim();
    const level = m[3].trim();
    const postedDate = m[4].trim();
    const uri = embeddedUris[i] || '';

    let company = prefix;
    let title = prefix;
    const slugMatch = /\/job\/[A-Za-z0-9]+-([a-z0-9-]+)-[a-z0-9]+(?:\?|$)/i.exec(uri);
    const words = slugMatch ? slugMatch[1].split('-').filter(Boolean) : [];
    if (words.length >= 1) {
      const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const wPattern = words.slice(0, 2).map(esc).join('[^a-zA-Z0-9]*');
      const m2 = words.length >= 2 ? new RegExp(wPattern, 'i').exec(prefix) : null;
      const m1 = new RegExp(esc(words[0]) + (words[0].length <= 3 ? '[^a-z]' : ''), 'i').exec(prefix);
      const idx = m2 && m2.index > 1 ? m2.index : m1 && m1.index > 1 ? m1.index : -1;
      if (idx > 1) {
        company = prefix.slice(0, idx).trim();
        title = prefix.slice(idx).trim();
      }
    }

    const isTechCat = /(Software engineering|Data & AI|Cloud, DevOps|Design|Hardware)/i.test(category);
    const isEntryOrOpen = /(Entry level|Not specified)/i.test(level);
    const hasSeniority = /\b(senior|sr\.?|staff|principal|director|dir|vp|mgr|manager|iii|l4|l5|l6)\b/i.test(title);
    const hasJunior = /\b(associate|junior|intern|entry)\b/i.test(title);
    const isNonDevRole = /\b(sales|compliance|treasury|equity|payroll|accountant|materials|manufacturing|sar analyst|fraud|hcm|audit|deal desk|alliances)\b/i.test(
      title
    );

    if (isTechCat && isEntryOrOpen && (!hasSeniority || hasJunior) && !isNonDevRole) {
      results.push({ company, title, category, level, applyUrl: uri, postedDate });
    }
  }
  return results;
}

export async function parseStartupLeadsFile(buffer: Buffer, filename: string): Promise<StartupLead[]> {
  const ext = path.extname(filename).toLowerCase();
  let rawText = '';
  if (ext === '.pdf') {
    const parsed = await pdfParse(Uint8Array.from(buffer) as unknown as Buffer);
    rawText = parsed.text || '';
  } else if (ext === '.csv' || ext === '.txt') {
    rawText = buffer.toString('utf-8');
  } else {
    throw new ValidationError(`Unsupported leads file format '${ext}'. Please upload PDF, CSV, or TXT.`);
  }

  const leads = parseStartupLeadsText(rawText);
  if (leads.length === 0) {
    throw new ValidationError(
      'No valid outreach startup leads with General/Founder/Support emails were detected in the file.'
    );
  }
  return leads;
}

export async function importAnyLeadsFileForUser(
  userId: string,
  buffer: Buffer,
  filename: string
): Promise<{ totalLeads: number; created: number; updated: number; duplicates: number }> {
  const ext = path.extname(filename).toLowerCase();
  let rawText = '';
  let embeddedUris: string[] = [];
  if (ext === '.pdf') {
    const parsed = await pdfParse(Uint8Array.from(buffer) as unknown as Buffer);
    rawText = parsed.text || '';
    embeddedUris = [...buffer.toString('latin1').matchAll(/\/URI\s*\((https?:\/\/[^)]+)\)/g)].map((m) => m[1]);
  } else if (ext === '.csv' || ext === '.txt') {
    rawText = buffer.toString('utf-8');
  } else {
    throw new ValidationError(`Unsupported leads file format '${ext}'. Please upload PDF, CSV, or TXT.`);
  }

  const emailLeads = parseStartupLeadsText(rawText);
  if (emailLeads.length > 0) {
    return importStartupLeadsForUser(userId, emailLeads);
  }

  const sheetJobs = parseJobSheetRows(rawText, embeddedUris);
  if (sheetJobs.length > 0) {
    return importJobSheetJobsForUser(userId, sheetJobs);
  }

  throw new ValidationError(
    'No valid startup outreach emails or job-sheet Apply rows were detected in the uploaded file.'
  );
}

function buildLeadDescription(lead: StartupLead): string {
  const techHints: string[] = [];
  if (/\b(ai|agent|llm|mcp)\b/i.test(lead.whatItDoes)) techHints.push('AI, APIs, Python, TypeScript');
  if (/\b(web|saas|dashboard|browser|chrome|ui|cms|landing)\b/i.test(lead.whatItDoes)) {
    techHints.push('React, TypeScript, Web Development');
  }
  if (/\b(api|backend|pdf|plugin|voice|video|data)\b/i.test(lead.whatItDoes)) {
    techHints.push('Node.js, REST APIs, Software Development');
  }

  return [
    '[Startup Launch Lead — Cold Outreach Opportunity]',
    `Startup: ${lead.startup}`,
    lead.website ? `Website: ${lead.website}` : '',
    `Product / Focus: ${lead.whatItDoes}`,
    lead.founder ? `Founder / Maker: ${lead.founder}` : '',
    lead.founderLinkedin ? `Founder LinkedIn: ${lead.founderLinkedin}` : '',
    `Outreach Email (${lead.emailType}): ${lead.contactEmail}`,
    lead.launchSignal ? `Launch Signal: ${lead.launchSignal}${lead.launched ? ` (${lead.launched})` : ''}` : '',
    techHints.length ? `Relevant Engineering Focus (Inferred): ${techHints.join(', ')}` : '',
    'Note: Fresh startup launch lead suitable for direct fresher/junior developer cold outreach with tailored resume and cover letter.',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function importStartupLeadsForUser(
  userId: string,
  leads: StartupLead[]
): Promise<{ totalLeads: number; created: number; updated: number; duplicates: number }> {
  let created = 0;
  let updated = 0;
  let duplicates = 0;
  const touchedIds: string[] = [];

  for (const lead of leads) {
    const isIndia = lead.country === 'IN' || /\b(?:india|\.in\b)/i.test(`${lead.website} ${lead.whatItDoes}`);
    const description = buildLeadDescription(lead);
    const payload = {
      externalId: `startup-lead-${lead.startup.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      companyName: lead.startup,
      companyWebsite: lead.website,
      companyLogoUrl: '',
      title: `Junior Software / AI Developer (Startup Outreach) - ${lead.startup}`,
      description,
      location: isIndia ? 'India (Remote / Startup)' : 'Global Remote (Startup Launch)',
      country: isIndia ? 'IN' : '',
      workMode: 'remote' as const,
      employmentType: 'full_time' as const,
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: isIndia ? 'INR' : 'USD',
      salaryText: '',
      publishedAt: new Date().toISOString(),
      applicationDeadline: null,
      sourceName: 'startup_leads',
      sourceUrl: lead.founderLinkedin || lead.website,
      applicationUrl: lead.website || lead.founderLinkedin,
      careerPageUrl: lead.website,
      contactEmail: lead.contactEmail,
      rawPayload: lead as unknown as Record<string, unknown>,
    };

    if (!isEligibleGeographyAndRemote(payload)) continue;
    const res = await ingestNormalizedJob(userId, payload, null);
    if (res.action === 'created') {
      created++;
      touchedIds.push(res.job.id);
    } else if (res.action === 'updated') {
      updated++;
      touchedIds.push(res.job.id);
    } else {
      duplicates++;
    }
  }

  for (const jobId of touchedIds) {
    await matchJobForUser(userId, jobId);
  }

  return { totalLeads: leads.length, created, updated, duplicates };
}

export async function importJobSheetJobsForUser(
  userId: string,
  sheetJobs: JobSheetLead[]
): Promise<{ totalLeads: number; created: number; updated: number; duplicates: number }> {
  let created = 0;
  let updated = 0;
  let duplicates = 0;
  const touchedIds: string[] = [];

  for (const row of sheetJobs) {
    const slug = `${row.company}-${row.title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const description = [
      `[Hyderabad Tech Job Sheet — ${row.level}]`,
      `Company: ${row.company}`,
      `Category: ${row.category}`,
      `Seniority: ${row.level}`,
      row.postedDate ? `Listed Date: ${row.postedDate}` : '',
      `Official Apply Portal: ${row.applyUrl || 'See job link'}`,
      'Suitable for software engineering / AI / cloud / web development candidates in India.',
    ]
      .filter(Boolean)
      .join('\n');

    const payload = {
      externalId: `job-sheet-${slug}`,
      companyName: row.company,
      companyWebsite: row.applyUrl,
      companyLogoUrl: '',
      title: row.title,
      description,
      location: 'Hyderabad, India',
      country: 'IN',
      workMode: 'onsite' as const,
      employmentType: 'full_time' as const,
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: 'INR',
      salaryText: '',
      publishedAt: new Date().toISOString(),
      applicationDeadline: null,
      sourceName: 'job_sheet',
      sourceUrl: row.applyUrl,
      applicationUrl: row.applyUrl,
      careerPageUrl: row.applyUrl,
      contactEmail: undefined,
      rawPayload: row as unknown as Record<string, unknown>,
    };

    if (!isEligibleGeographyAndRemote(payload)) continue;
    const res = await ingestNormalizedJob(userId, payload, null);
    if (res.action === 'created') {
      created++;
      touchedIds.push(res.job.id);
    } else if (res.action === 'updated') {
      updated++;
      touchedIds.push(res.job.id);
    } else {
      duplicates++;
    }
  }

  for (const jobId of touchedIds) {
    await matchJobForUser(userId, jobId);
  }

  return { totalLeads: sheetJobs.length, created, updated, duplicates };
}

export async function syncCuratedStartupLeadsForUser(userId: string) {
  const startupRes = await importStartupLeadsForUser(userId, CURATED_STARTUP_LAUNCH_LEADS);
  const sheetRes = await importJobSheetJobsForUser(userId, CURATED_HYDERABAD_SHEET_JOBS);
  return {
    totalLeads: startupRes.totalLeads + sheetRes.totalLeads,
    created: startupRes.created + sheetRes.created,
    updated: startupRes.updated + sheetRes.updated,
    duplicates: startupRes.duplicates + sheetRes.duplicates,
  };
}
