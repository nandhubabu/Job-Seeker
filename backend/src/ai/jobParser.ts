import { z } from 'zod';
import { extractSkillsFromText } from './skillsTaxonomy';
import { runRoutedTask } from './modelRouter';

export const parsedJobSchema = z.object({
  required_skills: z.array(z.string()).default([]),
  preferred_skills: z.array(z.string()).default([]),
  responsibilities: z.array(z.string()).default([]),
  experience_min_years: z.number().nullable().default(null),
  experience_max_years: z.number().nullable().default(null),
  experience_requirement: z.string().default(''),
  education_requirement: z.string().default(''),
  work_mode: z.enum(['remote', 'hybrid', 'onsite', 'unknown']).default('unknown'),
  employment_type: z.enum(['full_time', 'internship', 'trainee', 'contract', 'part_time']).default('full_time'),
});

export type ParsedJobDetails = z.infer<typeof parsedJobSchema>;

export function heuristicParseJobDescription(title: string, description: string, location = ''): ParsedJobDetails {
  const combined = `${title}\n${description}`;
  const lower = combined.toLowerCase();
  const lines = description
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const requiredSet = new Set<string>();
  const preferredSet = new Set<string>();
  const responsibilities: string[] = [];

  let currentBucket: 'required' | 'preferred' | 'responsibilities' | 'general' = 'general';

  for (const line of lines) {
    if (/^(responsibilities|what you will do|your role|key duties)/i.test(line)) {
      currentBucket = 'responsibilities';
      continue;
    }
    if (/^(requirements|required skills|qualifications|must have|what we look for)/i.test(line)) {
      currentBucket = 'required';
      continue;
    }
    if (/^(preferred|nice to have|bonus|good to have)/i.test(line)) {
      currentBucket = 'preferred';
      continue;
    }

    const lineSkills = extractSkillsFromText(line);
    if (currentBucket === 'preferred' || /nice to have|bonus|plus|preferred/i.test(line)) {
      for (const s of lineSkills) preferredSet.add(s.canonical);
    } else {
      for (const s of lineSkills) requiredSet.add(s.canonical);
    }

    if (currentBucket === 'responsibilities' && /^[-•*]/.test(line)) {
      responsibilities.push(line.replace(/^[-•*]\s+/, ''));
    } else if (/^[-•*]\s+(build|design|develop|maintain|collaborate|implement|architect|lead|optimize|write|deploy)/i.test(line)) {
      responsibilities.push(line.replace(/^[-•*]\s+/, ''));
    }
  }

  // Fallback scan of title + full description
  for (const s of extractSkillsFromText(title)) {
    requiredSet.add(s.canonical);
  }
  if (requiredSet.size === 0) {
    for (const s of extractSkillsFromText(description)) {
      if (!preferredSet.has(s.canonical)) requiredSet.add(s.canonical);
    }
  }

  // Experience years extraction
  let expMin: number | null = null;
  let expMax: number | null = null;
  let expText = '';
  const rangeMatch = /(\d+)\s*[-–to]+\s*(\d+)\s*\+?\s*years?(?:\s+of\s+experience)?/i.exec(combined);
  const singleMatch = /(\d+)\s*\+\s*years?(?:\s+of\s+experience)?/i.exec(combined);
  const minOnlyMatch = /(?:at least|minimum)\s+(\d+)\s*years?/i.exec(combined);

  if (rangeMatch) {
    expMin = Number(rangeMatch[1]);
    expMax = Number(rangeMatch[2]);
    expText = rangeMatch[0];
  } else if (singleMatch) {
    expMin = Number(singleMatch[1]);
    expText = singleMatch[0];
  } else if (minOnlyMatch) {
    expMin = Number(minOnlyMatch[1]);
    expText = minOnlyMatch[0];
  } else if (/\b(freshers?|entry[- ]level|new grad|graduate|trainee|intern(?:ship)?)\b/i.test(combined)) {
    expMin = 0;
    expMax = 1;
    expText = 'Fresher / Entry-level (0-1 years)';
  }

  // Education requirement
  let eduReq = '';
  const eduMatch = /((?:Bachelor|B\.?Tech|B\.?E\.?|Master|M\.?Tech|BS|MS|Computer Science)[^\n.]{0,90})/i.exec(description);
  if (eduMatch) eduReq = eduMatch[1].trim();

  // Work mode
  let workMode: ParsedJobDetails['work_mode'] = 'unknown';
  if (/\bremote\b/i.test(`${location} ${combined}`)) workMode = 'remote';
  else if (/\bhybrid\b/i.test(`${location} ${combined}`)) workMode = 'hybrid';
  else if (/\b(on-site|onsite|in-office|in office)\b/i.test(`${location} ${combined}`)) workMode = 'onsite';

  // Employment type
  let employmentType: ParsedJobDetails['employment_type'] = 'full_time';
  if (/\bintern(?:ship)?\b/i.test(title) || /\binternship\b/i.test(lower)) employmentType = 'internship';
  else if (/\btrainee\b/i.test(title)) employmentType = 'trainee';
  else if (/\bcontract\b/i.test(title)) employmentType = 'contract';
  else if (/\bpart[- ]time\b/i.test(lower)) employmentType = 'part_time';

  return {
    required_skills: Array.from(requiredSet),
    preferred_skills: Array.from(preferredSet).filter((s) => !requiredSet.has(s)),
    responsibilities: responsibilities.slice(0, 12),
    experience_min_years: expMin,
    experience_max_years: expMax,
    experience_requirement: expText,
    education_requirement: eduReq,
    work_mode: workMode,
    employment_type: employmentType,
  };
}

export async function parseJobDescription(
  userId: string,
  title: string,
  description: string,
  location = ''
): Promise<{ parsed: ParsedJobDetails; modelUsed: string }> {
  const routed = await runRoutedTask<ParsedJobDetails>({
    userId,
    taskName: 'job_parser',
    prompt: {
      systemPrompt:
        'Extract job requirements strictly from the provided job description. Do not invent requirements. Return valid JSON.',
      userPrompt: `Title: ${title}\nLocation: ${location}\nDescription:\n${description.slice(0, 10000)}`,
      expectJson: true,
    },
    validate: (raw) => parsedJobSchema.parse(raw),
    heuristicFallback: () => heuristicParseJobDescription(title, description, location),
  });

  return {
    parsed: routed.data,
    modelUsed: `${routed.provider}:${routed.modelName}`,
  };
}
