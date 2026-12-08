import fs from 'node:fs/promises';
import path from 'node:path';
import mammoth from 'mammoth';
import { z } from 'zod';
import { extractSkillsFromText } from './skillsTaxonomy';
import { runRoutedTask } from './modelRouter';

// Import internal parser to avoid pdf-parse v1 index debug fixture read
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (buf: Buffer) => Promise<{ text: string }>;

export const parsedResumeSchema = z.object({
  candidate: z.object({
    name: z.string().default(''),
    email: z.string().default(''),
    phone: z.string().default(''),
    location: z.string().default(''),
    headline: z.string().default(''),
    summary: z.string().default(''),
    portfolio_url: z.string().default(''),
    github_url: z.string().default(''),
    linkedin_url: z.string().default(''),
  }),
  education: z
    .array(
      z.object({
        degree: z.string().default(''),
        institution: z.string().default(''),
        field_of_study: z.string().default(''),
        graduation_year: z.string().default(''),
        grade: z.string().default(''),
        duration: z.string().default(''),
        evidence: z.string().default(''),
        confidence: z.number().min(0).max(1).default(0.8),
      })
    )
    .default([]),
  skills: z.object({
    programming: z.array(z.string()).default([]),
    frameworks: z.array(z.string()).default([]),
    databases: z.array(z.string()).default([]),
    cloud: z.array(z.string()).default([]),
    devops: z.array(z.string()).default([]),
    testing: z.array(z.string()).default([]),
    ai_ml: z.array(z.string()).default([]),
    tools: z.array(z.string()).default([]),
    embedded: z.array(z.string()).default([]),
    general: z.array(z.string()).default([]),
    nontechnical: z.array(z.string()).default([]),
  }),
  skill_evidence: z
    .array(
      z.object({
        name: z.string(),
        category: z.string(),
        evidence: z.string(),
        confidence: z.number().min(0).max(1),
      })
    )
    .default([]),
  experience: z
    .array(
      z.object({
        title: z.string().default(''),
        company: z.string().default(''),
        duration: z.string().default(''),
        is_internship: z.boolean().default(false),
        highlights: z.array(z.string()).default([]),
        evidence: z.string().default(''),
        confidence: z.number().min(0).max(1).default(0.8),
      })
    )
    .default([]),
  projects: z
    .array(
      z.object({
        name: z.string(),
        description: z.string().default(''),
        technologies: z.array(z.string()).default([]),
        responsibilities: z.array(z.string()).default([]),
        outcomes: z.array(z.string()).default([]),
        evidence: z.string().default(''),
        confidence: z.number().min(0).max(1).default(0.8),
      })
    )
    .default([]),
  certifications: z.array(z.string()).default([]),
  publications: z.array(z.string()).default([]),
  achievements: z.array(z.string()).default([]),
  total_experience_years: z.number().min(0).default(0),
});

export type ParsedResumeData = z.infer<typeof parsedResumeSchema>;

export interface ResumeSectionRecord {
  section_type: string;
  title: string;
  content: string;
  evidence_span: string;
  confidence: number;
}

export interface ResumeAnalysisResult {
  rawText: string;
  extracted: ParsedResumeData;
  sections: ResumeSectionRecord[];
  analysisMeta: {
    completeness_score: number;
    missing_or_ambiguous: string[];
    repeated_or_outdated: string[];
    confidence_levels: Record<string, number>;
    model_provider: string;
    model_name: string;
  };
}

export async function extractRawTextFromFile(filePath: string): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();
  const buffer = await fs.readFile(filePath);

  if (ext === '.txt') {
    return buffer.toString('utf-8').replace(/\r\n/g, '\n').trim();
  }
  if (ext === '.pdf') {
    const parsed = await pdfParse(Uint8Array.from(buffer) as unknown as Buffer);
    return (parsed.text || '').replace(/\r\n/g, '\n').trim();
  }
  if (ext === '.docx') {
    const res = await mammoth.extractRawText({ buffer });
    return (res.value || '').replace(/\r\n/g, '\n').trim();
  }
  throw new Error(`Unsupported resume extension: ${ext}`);
}

const SECTION_HEADINGS: Array<{ type: string; patterns: RegExp[] }> = [
  { type: 'summary', patterns: [/^(?:professional\s+)?(?:summary|profile|objective|about(?:\s+me)?)$/i] },
  { type: 'skills', patterns: [/^(?:technical\s+)?skills(?:\s*&\s*tools)?$/i, /^(?:core\s+competencies|tech\s+stack|technologies)$/i] },
  { type: 'experience', patterns: [/^(?:additional\s+technical\s+|work\s+|professional\s+)?(?:experience|employment|internships?)$/i] },
  { type: 'projects', patterns: [/^(?:key\s+|research\s+work\s*&\s*|ai\s*&\s*data\s+science\s+|key\s+full-stack\s+|academic\s+|personal\s+|technical\s+)?projects$/i] },
  { type: 'education', patterns: [/^(?:education|academic\s+background|qualifications)$/i] },
  { type: 'certifications', patterns: [/^(?:leadership\s*&\s*)?(?:certifications|certificates|licenses|training)$/i] },
  { type: 'achievements', patterns: [/^(?:achievements|awards|honors|publications)$/i] },
];

const BULLET_LINE_REGEX = /^[-•*\u2013\u2014]\s+/;

export function splitResumeSections(rawText: string): ResumeSectionRecord[] {
  const lines = rawText.split(/\r?\n/);
  const sections: ResumeSectionRecord[] = [];
  let currentType = 'header';
  let currentTitle = 'Header & Contact';
  let buffer: string[] = [];

  const flush = () => {
    const content = buffer.join('\n').trim();
    if (content) {
      sections.push({
        section_type: currentType,
        title: currentTitle,
        content,
        evidence_span: content.slice(0, 300),
        confidence: currentType === 'header' ? 0.9 : 0.85,
      });
    }
    buffer = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    // Skip standalone PDF page numbers like "1", "2", "3"
    if (/^\d{1,2}$/.test(trimmed)) continue;

    const clean = trimmed.replace(/[:\-–—]+$/, '').trim();
    const matchedHeading =
      clean.length > 0 && clean.length <= 55 && !BULLET_LINE_REGEX.test(trimmed)
        ? SECTION_HEADINGS.find((h) => h.patterns.some((p) => p.test(clean)))
        : undefined;

    if (matchedHeading) {
      flush();
      currentType = matchedHeading.type;
      currentTitle = clean;
    } else {
      buffer.push(rawLine);
    }
  }
  flush();
  return sections;
}

const NONTECH_TERMS = [
  'Communication',
  'Leadership',
  'Problem Solving',
  'Teamwork',
  'Collaboration',
  'Mentoring',
  'Project Management',
  'Time Management',
  'Critical Thinking',
];

function estimateExperienceYears(experienceLines: string[], rawText: string): number {
  const explicitMatch = /(\d+(?:\.\d+)?)\+?\s+years?\s+of\s+(?:software|engineering|industry|work|professional)?\s*experience/i.exec(
    rawText
  );
  if (explicitMatch) return Number(explicitMatch[1]);

  let totalMonths = 0;
  const yearRangeRegex = /(20\d{2}|19\d{2})\s*[-–to]+\s*(20\d{2}|present|current)/gi;
  const seenRanges = new Set<string>();
  for (const line of experienceLines) {
    let m: RegExpExecArray | null;
    while ((m = yearRangeRegex.exec(line)) !== null) {
      const key = `${m[1]}-${m[2].toLowerCase()}`;
      if (seenRanges.has(key)) continue;
      seenRanges.add(key);
      const startYear = Number(m[1]);
      const endYear = /present|current/i.test(m[2]) ? new Date().getFullYear() : Number(m[2]);
      if (endYear >= startYear && endYear - startYear <= 40) {
        totalMonths += Math.max(6, (endYear - startYear) * 12);
      }
    }
  }
  return Number((totalMonths / 12).toFixed(1));
}

export function heuristicParseResume(rawText: string, sections: ResumeSectionRecord[]): ParsedResumeData {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const emailMatch = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.exec(rawText);
  const phoneMatch = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3,5}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4}/.exec(rawText);
  const githubMatch = /(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9_-]+/i.exec(rawText);
  const linkedinMatch = /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_-]+/i.exec(rawText);
  const urlMatches = rawText.match(/https?:\/\/[^\s,)]+/gi) || [];
  const portfolioUrl =
    urlMatches.find((u) => !/github\.com|linkedin\.com/i.test(u)) || '';
  const normalizeWebUrl = (u: string) => (u ? (u.startsWith('http') ? u : `https://${u}`) : '');

  // Candidate name heuristic: first clean line not containing email/URL/phone/heading
  let candidateName = '';
  for (const line of lines.slice(0, 5)) {
    if (
      !/@|http|www\.|\d{5}/i.test(line) &&
      line.split(/\s+/).length >= 1 &&
      line.split(/\s+/).length <= 5 &&
      line.length <= 60
    ) {
      candidateName = line;
      break;
    }
  }

  let location = '';
  const locMatch = /(?:Location|Address|City)\s*[:|-]\s*([^\n|•]+)/i.exec(rawText);
  if (locMatch) {
    location = locMatch[1].trim();
  } else {
    const cityLine = lines.slice(0, 6).find((l) => /,\s*(India|USA|UK|Canada|Germany|Remote|Karnataka|Maharashtra|Tamil Nadu|Kerala|Delhi|Bengaluru|Bangalore|Hyderabad|Pune|Chennai|Mumbai)/i.test(l));
    if (cityLine) {
      location = cityLine.split('|')[0].trim().slice(0, 80);
    }
  }

  const summarySec = sections.find((s) => s.section_type === 'summary');
  const skillHits = extractSkillsFromText(rawText);

  const skillsBucket: ParsedResumeData['skills'] = {
    programming: [],
    frameworks: [],
    databases: [],
    cloud: [],
    devops: [],
    testing: [],
    ai_ml: [],
    tools: [],
    embedded: [],
    general: [],
    nontechnical: [],
  };

  for (const hit of skillHits) {
    skillsBucket[hit.category].push(hit.canonical);
  }
  for (const nt of NONTECH_TERMS) {
    if (new RegExp(`\\b${nt}\\b`, 'i').test(rawText)) {
      skillsBucket.nontechnical.push(nt);
    }
  }

  // Education extraction
  const eduSec = sections.find((s) => s.section_type === 'education');
  const education: ParsedResumeData['education'] = [];
  if (eduSec) {
    const eduLines = eduSec.content.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < eduLines.length; i++) {
      const line = eduLines[i];
      if (/(B\.?Tech|B\.?E\.?|M\.?Tech|B\.?Sc|M\.?Sc|Bachelor|Master|BCA|MCA|Ph\.?D|Diploma)/i.test(line)) {
        const rangeCtx = `${line} ${eduLines[i + 1] || ''}`;
        const yearRangeM = /(19\d{2}|20\d{2})\s*[-–]\s*(19\d{2}|20\d{2}|Present)/i.exec(rangeCtx);
        const yearM = /(20\d{2}|19\d{2})/.exec(rangeCtx);
        const gpaM = /(?:CGPA|GPA|Percentage)\s*[:|-]?\s*(\d{1,2}\.\d{1,2}|\d{2,3}(?:\.\d+)?%)/i.exec(rangeCtx);
        const prevInst =
          i > 0 && !/(B\.?Tech|B\.?E|Bachelor|Master|Diploma)/i.test(eduLines[i - 1]) ? eduLines[i - 1] : '';
        const nextInst =
          eduLines[i + 1] && !/(B\.?Tech|B\.?E|Bachelor|Master|Diploma)/i.test(eduLines[i + 1]) ? eduLines[i + 1] : '';
        education.push({
          degree: line.replace(/(?:CGPA|GPA)[\s\S]*$/i, '').trim().slice(0, 120),
          institution: (prevInst || nextInst).slice(0, 140),
          field_of_study: '',
          graduation_year: yearRangeM ? yearRangeM[2] : yearM ? yearM[1] : '',
          grade: gpaM ? gpaM[1] : '',
          duration: yearRangeM ? yearRangeM[0] : '',
          evidence: line,
          confidence: 0.85,
        });
      }
    }
  }

  // Experience extraction (combine all experience-typed sections)
  const expSections = sections.filter((s) => s.section_type === 'experience');
  const experience: ParsedResumeData['experience'] = [];
  const expLines = expSections.flatMap((s) => s.content.split(/\n+/).map((l) => l.trim()).filter(Boolean));
  if (expLines.length) {
    let currentExp: ParsedResumeData['experience'][number] | null = null;
    for (const line of expLines) {
      const isBullet = BULLET_LINE_REGEX.test(line);
      if (!isBullet && (/(20\d{2}|present|current|intern|engineer|developer|analyst|architect)/i.test(line) || !currentExp)) {
        if (currentExp) experience.push(currentExp);
        const durM = /((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)?\s*20\d{2}\s*[-–to]+\s*(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)?\s*20\d{2}|Present|Current))/i.exec(line);
        const parts = line.replace(durM ? durM[0] : '', '').split(/\s+at\s+|\s*[|–-]\s*/i).map((p) => p.trim()).filter(Boolean);
        currentExp = {
          title: parts[0] || line.slice(0, 100),
          company: parts[1] || '',
          duration: durM ? durM[0].trim() : '',
          is_internship: /intern/i.test(line),
          highlights: [],
          evidence: line,
          confidence: 0.8,
        };
      } else {
        if (!currentExp) {
          const labelPart = line.replace(BULLET_LINE_REGEX, '').split(':')[0]?.trim() || 'Technical Experience';
          currentExp = {
            title: labelPart.slice(0, 100),
            company: '',
            duration: '',
            is_internship: false,
            highlights: [],
            evidence: line,
            confidence: 0.8,
          };
        }
        currentExp.highlights.push(line.replace(BULLET_LINE_REGEX, ''));
      }
    }
    if (currentExp) experience.push(currentExp);
  }

  // Projects extraction (combine all project-typed sections; handle wrapped PDF bullets cleanly)
  const projSections = sections.filter((s) => s.section_type === 'projects');
  const projects: ParsedResumeData['projects'] = [];
  for (const projSec of projSections) {
    const rawProjLines = projSec.content.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    // Rejoin PDF wrapped continuation lines onto previous bullet/paragraph unless the line looks like a new project title
    const mergedLines: string[] = [];
    for (const line of rawProjLines) {
      const isBullet = BULLET_LINE_REGEX.test(line);
      const isTitleCandidate =
        !isBullet &&
        (/\|/.test(line) ||
          (/^[A-Z]/.test(line) &&
            line.length <= 85 &&
            !/[.,;]$/.test(line) &&
            (mergedLines.length === 0 || BULLET_LINE_REGEX.test(mergedLines[mergedLines.length - 1]))));
      if (isBullet || isTitleCandidate) {
        mergedLines.push(line);
      } else if (mergedLines.length > 0) {
        const prev = mergedLines[mergedLines.length - 1];
        mergedLines[mergedLines.length - 1] = prev.endsWith('-') ? `${prev.slice(0, -1)}${line}` : `${prev} ${line}`;
      } else {
        mergedLines.push(line);
      }
    }

    let currentProj: ParsedResumeData['projects'][number] | null = null;
    for (const line of mergedLines) {
      const isBullet = BULLET_LINE_REGEX.test(line);
      if (!isBullet && line.length <= 130) {
        if (currentProj) projects.push(currentProj);
        const projName = line.split(/[|–:-]/)[0].trim();
        const techHits = extractSkillsFromText(line).map((s) => s.canonical);
        currentProj = {
          name: projName,
          description: line,
          technologies: techHits,
          responsibilities: [],
          outcomes: [],
          evidence: line,
          confidence: 0.85,
        };
      } else if (currentProj) {
        const cleanBullet = line.replace(BULLET_LINE_REGEX, '');
        const techHits = extractSkillsFromText(cleanBullet).map((s) => s.canonical);
        currentProj.technologies = Array.from(new Set([...currentProj.technologies, ...techHits]));
        if (/\d+%|\d+x|reduced|improved|increased|saved|latency|users|fault tolerance|real-time/i.test(cleanBullet)) {
          currentProj.outcomes.push(cleanBullet);
        } else {
          currentProj.responsibilities.push(cleanBullet);
        }
        if (!currentProj.description || currentProj.description === currentProj.name || currentProj.description.includes('|')) {
          currentProj.description = cleanBullet;
        }
      }
    }
    if (currentProj) projects.push(currentProj);
  }

  // Certifications & achievements
  const certSec = sections.find((s) => s.section_type === 'certifications');
  const certifications = certSec
    ? certSec.content
        .split(/\n+/)
        .map((l) => l.replace(BULLET_LINE_REGEX, '').trim())
        .filter(Boolean)
    : [];

  const achSec = sections.find((s) => s.section_type === 'achievements');
  const achievements = achSec
    ? achSec.content
        .split(/\n+/)
        .map((l) => l.replace(BULLET_LINE_REGEX, '').trim())
        .filter(Boolean)
    : [];

  return {
    candidate: {
      name: candidateName,
      email: emailMatch ? emailMatch[0] : '',
      phone: phoneMatch ? phoneMatch[0].trim() : '',
      location,
      headline: experience[0]?.title || '',
      summary: summarySec ? summarySec.content.slice(0, 600) : '',
      portfolio_url: portfolioUrl,
      github_url: normalizeWebUrl(githubMatch ? githubMatch[0] : ''),
      linkedin_url: normalizeWebUrl(linkedinMatch ? linkedinMatch[0] : ''),
    },
    education,
    skills: skillsBucket,
    skill_evidence: skillHits.map((s) => ({
      name: s.canonical,
      category: s.category,
      evidence: s.evidence,
      confidence: 0.9,
    })),
    experience,
    projects,
    certifications,
    publications: [],
    achievements,
    total_experience_years: estimateExperienceYears(expLines, rawText),
  };
}

function evaluateResumeQuality(data: ParsedResumeData, rawText: string) {
  const missing: string[] = [];
  const repeatedOrOutdated: string[] = [];

  if (!data.candidate.name) missing.push('Candidate full name not clearly detected');
  if (!data.candidate.email) missing.push('Email address missing');
  if (!data.candidate.location) missing.push('Current location missing or ambiguous');
  if (data.education.length === 0) missing.push('Education section not detected');
  if (data.experience.length === 0 && data.projects.length === 0) {
    missing.push('No work experience or projects detected');
  }
  const hasOutcomes = data.projects.some((p) => p.outcomes.length > 0);
  if (data.projects.length > 0 && !hasOutcomes) {
    missing.push('Projects lack measurable outcomes (metrics, latency, scale, or impact)');
  }

  // Repeated words/phrases or legacy terms
  const allSkillNames = Object.values(data.skills).flat();
  if (allSkillNames.length === 0) missing.push('No technical skills recognized');

  const lowerWords = rawText.toLowerCase().split(/\s+/);
  const wordCounts = new Map<string, number>();
  for (const w of lowerWords) {
    if (w.length > 6) wordCounts.set(w, (wordCounts.get(w) ?? 0) + 1);
  }
  for (const [word, count] of wordCounts.entries()) {
    if (count >= 12) {
      repeatedOrOutdated.push(`Word '${word}' repeated ${count} times`);
    }
  }
  if (/\b(objective:|references available upon request)\b/i.test(rawText)) {
    repeatedOrOutdated.push('Contains outdated resume phrasing ("Objective" or "References available upon request")');
  }

  let score = 0;
  if (data.candidate.name) score += 15;
  if (data.candidate.email) score += 15;
  if (data.candidate.location) score += 10;
  if (data.education.length > 0) score += 15;
  if (allSkillNames.length >= 3) score += 20;
  if (data.experience.length > 0) score += 15;
  if (data.projects.length > 0) score += 10;

  const confidenceLevels = {
    personal: data.candidate.name && data.candidate.email ? 0.92 : 0.65,
    education: data.education.length > 0 ? 0.85 : 0.4,
    skills: allSkillNames.length > 0 ? 0.9 : 0.5,
    experience: data.experience.length > 0 ? 0.82 : 0.5,
    projects: data.projects.length > 0 ? 0.85 : 0.5,
  };

  return {
    completeness_score: Math.min(100, score),
    missing_or_ambiguous: missing,
    repeated_or_outdated: repeatedOrOutdated,
    confidence_levels: confidenceLevels,
  };
}

export async function analyzeResumeFile(userId: string, filePath: string): Promise<ResumeAnalysisResult> {
  const rawText = await extractRawTextFromFile(filePath);
  const sections = splitResumeSections(rawText);

  const routed = await runRoutedTask<ParsedResumeData>({
    userId,
    taskName: 'resume_parser',
    prompt: {
      systemPrompt:
        'You are a strict resume parser. Extract ONLY facts explicitly stated in the resume text. NEVER invent skills, dates, companies, degrees, or project metrics. Return valid JSON matching the schema.',
      userPrompt: `Extract structured candidate JSON from this resume text:\n\n${rawText.slice(0, 12000)}`,
      expectJson: true,
    },
    validate: (raw) => parsedResumeSchema.parse(raw),
    heuristicFallback: () => heuristicParseResume(rawText, sections),
  });

  const quality = evaluateResumeQuality(routed.data, rawText);

  return {
    rawText,
    extracted: routed.data,
    sections,
    analysisMeta: {
      ...quality,
      model_provider: routed.provider,
      model_name: routed.modelName,
    },
  };
}
