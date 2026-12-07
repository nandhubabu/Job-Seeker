import fs from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { getEnv } from '../config/env';
import { safeJoinPath } from '../core/security';
import { getDb, parseJsonColumn } from '../database/client';
import { APPLICATION_STATUSES, listApplications } from './applicationService';
import { getCandidatePreferences, getCandidateProfile, listTargetRoles } from './candidateService';
import { listJobSources, listJobs } from './discoveryService';
import { listMatches } from './matchingService';

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1E293B' },
};
const HEADER_FONT: Partial<ExcelJS.Font> = {
  bold: true,
  color: { argb: 'FFFFFFFF' },
  size: 11,
};
const SECTION_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE2E8F0' },
};

function styleHeaderRow(row: ExcelJS.Row) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  });
}

function toDateOrNull(iso: string | null | undefined): Date | string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d;
}

function csvEscape(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function generateJobsWorkbookBuffer(
  userId: string,
  options: { shortlistedOnly?: boolean; search?: string; minScore?: number; status?: string } = {}
): Promise<Buffer> {
  const [jobsRes, applications, matches, profile, prefs, targetRoles, sources] = await Promise.all([
    listJobs(userId, {
      search: options.search,
      min_score: options.minScore,
      status: options.status,
      limit: 200,
    }),
    listApplications(userId),
    listMatches(userId),
    getCandidateProfile(userId),
    getCandidatePreferences(userId),
    listTargetRoles(userId),
    listJobSources(userId),
  ]);

  let jobs = jobsRes.items;
  if (options.shortlistedOnly) {
    jobs = jobs.filter(
      (j) =>
        j.triage_status === 'saved' ||
        j.triage_status === 'shortlisted' ||
        (j.application_status && j.application_status !== 'Rejected' && j.application_status !== 'Withdrawn')
    );
  }

  const appByJobId = new Map(applications.map((a) => [a.job_id, a]));
  const matchByJobId = new Map(matches.map((m) => [m.job_id, m]));
  const db = getDb();

  // Active counts per source for Sources sheet
  const sourceJobCounts = await db.query<{ primary_source: string; total: number; active_cnt: number }>(
    `SELECT primary_source,
            COUNT(*) AS total,
            SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_cnt
     FROM jobs WHERE user_id = $1 AND is_deleted = $2
     GROUP BY primary_source`,
    [userId, false]
  );
  const countBySource = new Map(sourceJobCounts.map((r) => [r.primary_source, r]));

  const wb = new ExcelJS.Workbook();
  wb.creator = 'AI Job Seeker Platform';
  wb.created = new Date();

  // ===========================================================================
  // Sheet 1: Dashboard (Formula-driven summary)
  // ===========================================================================
  const dash = wb.addWorksheet('Dashboard', { views: [{ state: 'frozen', ySplit: 3 }] });
  dash.mergeCells('A1:D1');
  dash.getCell('A1').value = 'AI Job Seeker Platform — Live Executive Dashboard';
  dash.getCell('A1').font = { bold: true, size: 15, color: { argb: 'FF0F172A' } };
  dash.getCell('A2').value = `Generated: ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC`;
  dash.getCell('A2').font = { italic: true, size: 10, color: { argb: 'FF475569' } };

  dash.getRow(4).values = ['KPI Metric', 'Count / Value', 'Formula Scope', 'Notes'];
  styleHeaderRow(dash.getRow(4));

  const jobLastRow = Math.max(2, jobs.length + 1);
  const appLastRow = Math.max(2, applications.length + 1);

  const kpiRows: Array<[string, ExcelJS.CellFormulaValue, string, string]> = [
    ['Total Discovered Vacancies', { formula: `COUNTA('Job Tracker'!A2:A${jobLastRow})` }, 'Job Tracker', 'All tracked jobs'],
    ['Total Active Vacancies', { formula: `COUNTIF('Job Tracker'!AA2:AA${jobLastRow},"<>expired")` }, 'Job Tracker', 'Non-expired jobs'],
    ['Excellent Matches (85-100)', { formula: `COUNTIF('Job Tracker'!Q2:Q${jobLastRow},">=85")` }, 'Job Tracker', 'Top priority'],
    ['Good Matches (70-84)', { formula: `COUNTIFS('Job Tracker'!Q2:Q${jobLastRow},">=70",'Job Tracker'!Q2:Q${jobLastRow},"<85")` }, 'Job Tracker', 'Strong fit'],
    ['Average Match Score', { formula: `IFERROR(AVERAGE('Job Tracker'!Q2:Q${jobLastRow}),0)` }, 'Job Tracker', '0-100 scale'],
    ['Applications Submitted', { formula: `COUNTIF('Application Log'!J2:J${appLastRow},"Applied")` }, 'Application Log', 'Confirmed submissions'],
    ['Interviews', { formula: `COUNTIF('Application Log'!J2:J${appLastRow},"Interview")` }, 'Application Log', 'Active interview stage'],
    ['Offers', { formula: `COUNTIF('Application Log'!J2:J${appLastRow},"Offer")` }, 'Application Log', 'Offers received'],
    ['Rejections', { formula: `COUNTIF('Application Log'!J2:J${appLastRow},"Rejected")` }, 'Application Log', 'Closed rejections'],
    ['Expired Jobs', { formula: `COUNTIF('Job Tracker'!X2:X${jobLastRow},"Expired")` }, 'Job Tracker', 'Closed/expired roles'],
  ];

  kpiRows.forEach((r, idx) => {
    const row = dash.getRow(5 + idx);
    row.values = [r[0], r[1], r[2], r[3]];
    row.getCell(1).font = { bold: true };
    row.getCell(2).numFmt = r[0].includes('Average') ? '0.0' : '#,##0';
  });

  // Match Distribution & Source Breakdown side tables on Dashboard
  dash.getRow(17).values = ['Match Category', 'Count', 'Application Status', 'Count'];
  styleHeaderRow(dash.getRow(17));
  const distLabels = ['Excellent match', 'Good match', 'Possible match', 'Low match'];
  const statusLabels = ['Saved', 'Ready to Apply', 'Applied', 'Assessment', 'Interview', 'Offer', 'Rejected', 'Expired'];
  const maxBreakRows = Math.max(distLabels.length, statusLabels.length);
  for (let i = 0; i < maxBreakRows; i++) {
    const r = dash.getRow(18 + i);
    const distName = distLabels[i];
    const stName = statusLabels[i];
    r.getCell(1).value = distName || '';
    r.getCell(2).value = distName ? { formula: `COUNTIF('Job Tracker'!R2:R${jobLastRow},"${distName}")` } : '';
    r.getCell(3).value = stName || '';
    r.getCell(4).value = stName ? { formula: `COUNTIF('Application Log'!J2:J${appLastRow},"${stName}")` } : '';
  }

  // Source breakdown
  dash.getRow(28).values = ['Source Name', 'Jobs Found', 'Active Jobs', 'Avg Match Score'];
  styleHeaderRow(dash.getRow(28));
  sourceJobCounts.forEach((sc, idx) => {
    const r = dash.getRow(29 + idx);
    r.values = [
      sc.primary_source,
      { formula: `COUNTIF('Job Tracker'!D2:D${jobLastRow},"${sc.primary_source}")` },
      Number(sc.active_cnt),
      { formula: `IFERROR(AVERAGEIF('Job Tracker'!D2:D${jobLastRow},"${sc.primary_source}",'Job Tracker'!Q2:Q${jobLastRow}),0)` },
    ];
    r.getCell(4).numFmt = '0.0';
  });

  dash.columns = [{ width: 32 }, { width: 18 }, { width: 24 }, { width: 32 }];

  // ===========================================================================
  // Sheet 2: Job Tracker (28 columns, Table, Filters, Conditional Formatting)
  // ===========================================================================
  const jt = wb.addWorksheet('Job Tracker', { views: [{ state: 'frozen', ySplit: 1, xSplit: 3 }] });
  const jtHeaders = [
    'Job ID',
    'Company',
    'Job Title',
    'Source',
    'Date Posted',
    'Date Found',
    'Location',
    'Country',
    'Work Mode',
    'Employment Type',
    'Experience Requirement',
    'Education Requirement',
    'Salary',
    'Required Skills',
    'Preferred Skills',
    'Job Description',
    'Match Score',
    'Match Category',
    'Eligibility',
    'Missing Skills',
    'Application Deadline',
    'Original Job URL',
    'Application URL',
    'Application Status',
    'Date Applied',
    'Follow-up Date',
    'Last Verified Date',
    'Notes',
  ];

  const jtRows = jobs.map((job) => {
    const app = appByJobId.get(job.id);
    const m = matchByJobId.get(job.id);
    const effScore = m ? m.effective_score : job.match_score ?? '';
    return [
      job.id,
      job.company_name,
      job.title,
      job.primary_source,
      toDateOrNull(job.published_at),
      toDateOrNull(job.discovered_at),
      job.location,
      job.country,
      job.work_mode,
      job.employment_type,
      job.experience_requirement,
      job.education_requirement,
      job.salary_text || (job.salary_min ? `${job.salary_currency} ${job.salary_min}-${job.salary_max ?? ''}` : ''),
      job.required_skills.join(', '),
      job.preferred_skills.join(', '),
      job.description.slice(0, 1500),
      effScore,
      m?.match_category || job.match_category || '',
      m?.eligibility_status || job.eligibility_status || '',
      (m?.missing_skills || job.missing_skills || []).join(', '),
      toDateOrNull(job.application_deadline),
      job.source_url,
      job.application_url,
      job.status === 'expired' ? 'Expired' : app?.status || 'New',
      toDateOrNull(app?.applied_at),
      toDateOrNull(app?.follow_up_date),
      toDateOrNull(job.last_verified_at),
      app?.notes || job.notes || '',
    ];
  });

  if (jtRows.length > 0) {
    jt.addTable({
      name: 'JobTrackerTable',
      ref: 'A1',
      headerRow: true,
      totalsRow: false,
      style: { theme: 'TableStyleMedium2', showRowStripes: true },
      columns: jtHeaders.map((name) => ({ name, filterButton: true })),
      rows: jtRows,
    });
  } else {
    jt.addRow(jtHeaders);
    jt.autoFilter = 'A1:AB1';
  }
  styleHeaderRow(jt.getRow(1));

  // Format date columns, hyperlinks, and dropdown validations
  for (let rIdx = 2; rIdx <= jtRows.length + 1; rIdx++) {
    const row = jt.getRow(rIdx);
    for (const dateCol of [5, 6, 21, 25, 26, 27]) {
      if (row.getCell(dateCol).value instanceof Date) {
        row.getCell(dateCol).numFmt = 'yyyy-mm-dd';
      }
    }
    row.getCell(17).numFmt = '0.0';
    for (const urlCol of [22, 23]) {
      const val = String(row.getCell(urlCol).value || '');
      if (val.startsWith('http')) {
        row.getCell(urlCol).value = { text: val, hyperlink: val };
        row.getCell(urlCol).font = { color: { argb: 'FF2563EB' }, underline: true };
      }
    }
    row.getCell(24).dataValidation = {
      type: 'list',
      allowBlank: false,
      formulae: [`"${APPLICATION_STATUSES.join(',')}"`],
    };
    row.getCell(19).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Eligible,Needs Review,Ineligible"'],
    };
  }

  // Conditional formatting on Match Score (Col Q) & Status (Col X)
  const cfEnd = Math.max(2, jtRows.length + 1);
  jt.addConditionalFormatting({
    ref: `Q2:Q${cfEnd}`,
    rules: [
      {
        type: 'cellIs',
        operator: 'greaterThan',
        formulae: [84.99],
        priority: 1,
        style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFDCFCE7' } }, font: { bold: true, color: { argb: 'FF166534' } } },
      },
      {
        type: 'cellIs',
        operator: 'between',
        formulae: [70, 84.99],
        priority: 2,
        style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFDBEAFE' } }, font: { bold: true, color: { argb: 'FF1E40AF' } } },
      },
      {
        type: 'cellIs',
        operator: 'between',
        formulae: [55, 69.99],
        priority: 3,
        style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFEF3C7' } }, font: { color: { argb: 'FF92400E' } } },
      },
      {
        type: 'cellIs',
        operator: 'lessThan',
        formulae: [55],
        priority: 4,
        style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFEE2E2' } }, font: { color: { argb: 'FF991B1B' } } },
      },
    ],
  });

  jt.addConditionalFormatting({
    ref: `X2:X${cfEnd}`,
    rules: [
      {
        type: 'containsText',
        operator: 'containsText',
        text: 'Offer',
        priority: 1,
        style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFDCFCE7' } }, font: { bold: true } },
      },
      {
        type: 'containsText',
        operator: 'containsText',
        text: 'Interview',
        priority: 2,
        style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFDBEAFE' } }, font: { bold: true } },
      },
      {
        type: 'containsText',
        operator: 'containsText',
        text: 'Expired',
        priority: 3,
        style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFE2E8F0' } }, font: { color: { argb: 'FF64748B' } } },
      },
    ],
  });

  jt.columns = jtHeaders.map((h) => ({
    width: h.includes('Description') ? 45 : h.includes('URL') || h.includes('Skills') ? 28 : h.includes('Title') ? 26 : 18,
  }));

  // ===========================================================================
  // Sheet 3: Application Log
  // ===========================================================================
  const al = wb.addWorksheet('Application Log', { views: [{ state: 'frozen', ySplit: 1, xSplit: 3 }] });
  const alHeaders = [
    'Application ID',
    'Job ID',
    'Company',
    'Job Title',
    'Submission Date',
    'Submission Platform',
    'Application URL',
    'Resume Version',
    'Cover Letter Version',
    'Application Status',
    'Assessment Date',
    'Interview Date',
    'Last Update',
    'Follow-up Date',
    'Employer Response',
    'Final Outcome',
    'Notes',
  ];

  const alRows = applications.map((a) => [
    a.id,
    a.job_id,
    a.company_name || '',
    a.job_title || '',
    toDateOrNull(a.applied_at),
    a.submission_platform,
    a.application_url,
    a.resume_version_id || '',
    a.cover_letter_doc_id || '',
    a.status,
    toDateOrNull(a.assessment_date),
    toDateOrNull(a.interview_date),
    toDateOrNull(a.updated_at),
    toDateOrNull(a.follow_up_date),
    a.employer_response,
    a.final_outcome,
    a.notes,
  ]);

  if (alRows.length > 0) {
    al.addTable({
      name: 'ApplicationLogTable',
      ref: 'A1',
      headerRow: true,
      style: { theme: 'TableStyleMedium9', showRowStripes: true },
      columns: alHeaders.map((name) => ({ name, filterButton: true })),
      rows: alRows,
    });
  } else {
    al.addRow(alHeaders);
    al.autoFilter = 'A1:Q1';
  }
  styleHeaderRow(al.getRow(1));
  for (let rIdx = 2; rIdx <= alRows.length + 1; rIdx++) {
    const row = al.getRow(rIdx);
    for (const dateCol of [5, 11, 12, 13, 14]) {
      if (row.getCell(dateCol).value instanceof Date) row.getCell(dateCol).numFmt = 'yyyy-mm-dd';
    }
    const u = String(row.getCell(7).value || '');
    if (u.startsWith('http')) {
      row.getCell(7).value = { text: u, hyperlink: u };
      row.getCell(7).font = { color: { argb: 'FF2563EB' }, underline: true };
    }
  }
  al.columns = alHeaders.map((h) => ({ width: h.includes('URL') || h.includes('Notes') ? 28 : 19 }));

  // ===========================================================================
  // Sheet 4: Candidate Profile
  // ===========================================================================
  const cp = wb.addWorksheet('Candidate Profile');
  cp.addRow(['Section', 'Field / Item', 'Details']).eachCell((c) => {
    c.fill = HEADER_FILL;
    c.font = HEADER_FONT;
  });
  cp.addRow(['Personal', 'Full Name', profile.full_name]);
  cp.addRow(['Personal', 'Email', profile.email]);
  cp.addRow(['Personal', 'Phone', profile.phone]);
  cp.addRow(['Personal', 'Location', profile.location]);
  cp.addRow(['Personal', 'Headline', profile.headline]);
  cp.addRow(['Personal', 'Total Experience (Years)', profile.total_experience_years]);
  cp.addRow(['Personal', 'GitHub', profile.github_url]);
  cp.addRow(['Personal', 'LinkedIn', profile.linkedin_url]);
  cp.addRow(['Personal', 'Verified Profile', profile.is_verified ? 'Yes' : 'No']);
  cp.addRow(['Preferences', 'Target Positions', prefs.preferred_titles.join(', ')]);
  cp.addRow(['Preferences', 'Preferred Locations', prefs.preferred_locations.join(', ')]);
  cp.addRow(['Preferences', 'Work Modes', prefs.work_modes.join(', ')]);
  cp.addRow(['Preferences', 'Target Role Profiles', targetRoles.map((t) => t.role_name).join(', ')]);
  cp.addRow(['Skills', 'Verified Skills', profile.skills.map((s) => `${s.name} (${s.category})`).join(', ')]);
  profile.education.forEach((e) => cp.addRow(['Education', String(e.degree || ''), `${e.institution || ''} (${e.graduation_year || ''})`]));
  profile.experience.forEach((e) => cp.addRow(['Experience', `${e.title || ''} @ ${e.company || ''}`, String(e.duration || '')]));
  profile.projects.forEach((p) => cp.addRow(['Project', p.name, `${p.description} [${p.technologies.join(', ')}]`]));
  profile.certifications.forEach((c) => cp.addRow(['Certification', c, 'Verified']));
  cp.columns = [{ width: 18 }, { width: 32 }, { width: 70 }];

  // ===========================================================================
  // Sheet 5: Sources (Never includes API keys or secrets!)
  // ===========================================================================
  const srcSheet = wb.addWorksheet('Sources', { views: [{ state: 'frozen', ySplit: 1 }] });
  const srcHeaders = [
    'Source Name',
    'Integration Type',
    'API Endpoint / Website',
    'Last Synchronization',
    'Jobs Discovered',
    'Active Jobs',
    'Synchronization Status',
    'Error Details',
  ];
  srcSheet.addRow(srcHeaders);
  styleHeaderRow(srcSheet.getRow(1));
  sources.forEach((s) => {
    const counts = countBySource.get(s.connector_type);
    srcSheet.addRow([
      s.name,
      s.connector_type,
      s.base_url || s.connector_type,
      toDateOrNull(s.last_synced_at),
      Number(counts?.total ?? s.jobs_discovered_count),
      Number(counts?.active_cnt ?? 0),
      s.last_status,
      s.last_error,
    ]);
  });
  srcSheet.columns = srcHeaders.map(() => ({ width: 24 }));

  // ===========================================================================
  // Sheet 6: Match Analysis
  // ===========================================================================
  const ma = wb.addWorksheet('Match Analysis', { views: [{ state: 'frozen', ySplit: 1 }] });
  const maHeaders = [
    'Job ID',
    'Company',
    'Job Title',
    'Match Score',
    'Skill Score (40)',
    'Responsibility Score (25)',
    'Eligibility Score (15)',
    'Role Relevance Score (10)',
    'Location Score (5)',
    'Freshness Score (5)',
    'Matching Skills',
    'Missing Skills',
    'Supporting Candidate Evidence',
    'AI Explanation',
  ];
  ma.addRow(maHeaders);
  styleHeaderRow(ma.getRow(1));
  matches.forEach((m) => {
    const fs = m.factor_scores as Record<string, { score?: number }>;
    ma.addRow([
      m.job_id,
      m.company_name || '',
      m.job_title || '',
      m.effective_score,
      fs.technical_skills?.score ?? 0,
      fs.responsibilities_semantic?.score ?? 0,
      fs.experience_eligibility?.score ?? 0,
      fs.target_role_relevance?.score ?? 0,
      fs.location_work_mode?.score ?? 0,
      fs.job_freshness?.score ?? 0,
      m.matched_skills.join(', '),
      m.missing_skills.join(', '),
      m.relevant_projects.map((p) => `${p.name}: ${p.reason}`).join(' | '),
      m.explanation,
    ]);
  });
  ma.columns = maHeaders.map((h) => ({ width: h.includes('Explanation') || h.includes('Evidence') ? 42 : 18 }));

  // ===========================================================================
  // Sheet 7: Scoring Guide
  // ===========================================================================
  const sg = wb.addWorksheet('Scoring Guide');
  sg.addRow(['Component', 'Weight / Rule', 'Description']).eachCell((c) => {
    c.fill = HEADER_FILL;
    c.font = HEADER_FONT;
  });
  const guideRows: Array<[string, string, string]> = [
    ['Technical Skill Match', `${prefs.match_weights.technical_skills} pts`, 'Exact/alias matches earn full credit; related skills earn partial credit and remain marked unverified.'],
    ['Responsibilities & Semantic Fit', `${prefs.match_weights.responsibilities_semantic} pts`, '384-d semantic cosine similarity + responsibility-to-project reranking.'],
    ['Experience & Eligibility', `${prefs.match_weights.experience_eligibility} pts`, 'Calculated alongside an independent Eligibility Gate (Eligible / Needs Review / Ineligible).'],
    ['Target Role Relevance', `${prefs.match_weights.target_role_relevance} pts`, 'Alignment between vacancy title and active target-role profiles.'],
    ['Location & Work Mode', `${prefs.match_weights.location_work_mode} pts`, 'Remote/hybrid/onsite and preferred location compatibility.'],
    ['Job Freshness', `${prefs.match_weights.job_freshness} pts`, 'Recency based on original publication date or discovery date.'],
    ['85 - 100', 'Excellent match', 'High alignment; prioritize application preparation.'],
    ['70 - 84', 'Good match', 'Strong fit with minor skill or preference gaps.'],
    ['55 - 69', 'Possible match', 'Review missing skills and eligibility before applying.'],
    ['Below 55', 'Low match', 'Significant requirement mismatch.'],
  ];
  guideRows.forEach((r) => sg.addRow(r));
  sg.columns = [{ width: 32 }, { width: 20 }, { width: 70 }];

  // ===========================================================================
  // Sheet 8: Start Here
  // ===========================================================================
  const sh = wb.addWorksheet('Start Here');
  const titleRow = sh.addRow(['AI Job Seeker Platform — Workbook Guide']);
  titleRow.getCell(1).font = { bold: true, size: 14 };
  sh.addRow(['']);
  sh.addRow(['Worksheet', 'Purpose']).eachCell((c) => {
    c.fill = SECTION_FILL;
    c.font = { bold: true };
  });
  const instructions: Array<[string, string]> = [
    ['Dashboard', 'Formula-driven KPIs summarizing discovered vacancies, matches, and application outcomes.'],
    ['Job Tracker', 'Primary vacancy table with filters, conditional match colors, status dropdowns, and apply links.'],
    ['Application Log', 'Tracks submission dates, resume/cover letter versions, interviews, and follow-up dates.'],
    ['Candidate Profile', 'Verified snapshot of your skills, projects, education, and target preferences.'],
    ['Sources', 'Sync status and counts per job source connector (credentials are never exported).'],
    ['Match Analysis', 'Per-factor score breakdown, missing skills, candidate evidence, and AI explanation.'],
    ['Scoring Guide', 'Explains the 100-point weighted scoring rubric and eligibility classification.'],
    ['Important Rule', 'PostgreSQL/SQLite is the source of truth; regenerate this workbook anytime from Excel Manager.'],
  ];
  instructions.forEach((r) => sh.addRow(r));
  sh.columns = [{ width: 24 }, { width: 85 }];

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

export async function generateJobsCsv(userId: string, options: { shortlistedOnly?: boolean } = {}): Promise<string> {
  const { items } = await listJobs(userId, { limit: 200 });
  const filtered = options.shortlistedOnly
    ? items.filter((j) => j.triage_status === 'saved' || j.application_status)
    : items;

  const headers = [
    'Job ID',
    'Company',
    'Job Title',
    'Source',
    'Location',
    'Work Mode',
    'Employment Type',
    'Match Score',
    'Match Category',
    'Eligibility',
    'Required Skills',
    'Missing Skills',
    'Application Status',
    'Published At',
    'Discovered At',
    'Application URL',
  ];

  const lines = [headers.map(csvEscape).join(',')];
  for (const j of filtered) {
    lines.push(
      [
        j.id,
        j.company_name,
        j.title,
        j.primary_source,
        j.location,
        j.work_mode,
        j.employment_type,
        j.match_score ?? '',
        j.match_category ?? '',
        j.eligibility_status ?? '',
        j.required_skills.join('; '),
        (j.missing_skills ?? []).join('; '),
        j.application_status ?? j.triage_status,
        j.published_at ?? '',
        j.discovered_at,
        j.application_url,
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  return lines.join('\n');
}

export async function generateApplicationsWorkbookBuffer(userId: string): Promise<Buffer> {
  const applications = await listApplications(userId);
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Applications', { views: [{ state: 'frozen', ySplit: 1 }] });
  const headers = [
    'Application ID',
    'Job ID',
    'Company',
    'Job Title',
    'Status',
    'Submission Platform',
    'Applied At',
    'Assessment Date',
    'Interview Date',
    'Follow-up Date',
    'Application URL',
    'Notes',
  ];
  sheet.addRow(headers);
  styleHeaderRow(sheet.getRow(1));
  for (const a of applications) {
    sheet.addRow([
      a.id,
      a.job_id,
      a.company_name || '',
      a.job_title || '',
      a.status,
      a.submission_platform,
      toDateOrNull(a.applied_at),
      toDateOrNull(a.assessment_date),
      toDateOrNull(a.interview_date),
      toDateOrNull(a.follow_up_date),
      a.application_url,
      a.notes,
    ]);
  }
  sheet.columns = headers.map(() => ({ width: 22 }));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function saveExportSnapshot(userId: string): Promise<string> {
  const env = getEnv();
  const buffer = await generateJobsWorkbookBuffer(userId);
  const filename = `job_tracker_${new Date().toISOString().slice(0, 10)}_${Date.now()}.xlsx`;
  const target = safeJoinPath(env.exportsPath, filename);
  await fs.writeFile(target, buffer);
  return path.basename(target);
}

// Keep unused import guard clean
void parseJsonColumn;
