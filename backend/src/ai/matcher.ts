import {
  cosineSimilarity,
  generateDeterministicEmbedding,
  generateSemanticEmbeddingForUser,
} from './embeddings';
import { runRoutedTask } from './modelRouter';
import { rerankCandidateJobFit } from './reranker';
import { compareSkillSets, type RelatedSkillMatch } from './skillsTaxonomy';

export interface MatchWeights {
  technical_skills: number;
  responsibilities_semantic: number;
  experience_eligibility: number;
  target_role_relevance: number;
  location_work_mode: number;
  job_freshness: number;
}

export const DEFAULT_MATCH_WEIGHTS: MatchWeights = {
  technical_skills: 40,
  responsibilities_semantic: 25,
  experience_eligibility: 15,
  target_role_relevance: 10,
  location_work_mode: 5,
  job_freshness: 5,
};

export type MatchCategory = 'Excellent match' | 'Good match' | 'Possible match' | 'Low match';
export type EligibilityStatus = 'Eligible' | 'Needs Review' | 'Ineligible';

export interface CandidateMatchContext {
  candidateId: string;
  fullName: string;
  location: string;
  summary: string;
  headline: string;
  totalExperienceYears: number;
  education: Array<{ degree?: string; field_of_study?: string }>;
  experience: Array<{ title?: string; company?: string; highlights?: string[] }>;
  skills: Array<{ name: string; evidence_text?: string }>;
  projects: Array<{ name: string; description: string; technologies: string[]; responsibilities: string[]; outcomes: string[] }>;
  preferences: {
    preferred_titles: string[];
    preferred_locations: string[];
    work_modes: string[];
    employment_types: string[];
    open_to_relocation: boolean;
    excluded_companies: string[];
    excluded_keywords: string[];
    match_weights: MatchWeights;
  };
  profileEmbedding?: number[] | null;
}

export interface JobMatchInput {
  jobId: string;
  companyName: string;
  title: string;
  description: string;
  responsibilities: string[];
  requiredSkills: string[];
  preferredSkills: string[];
  experienceMinYears: number | null;
  experienceMaxYears: number | null;
  experienceRequirement: string;
  educationRequirement: string;
  employmentType: string;
  workMode: string;
  location: string;
  publishedAt: string | null;
  discoveredAt: string;
  descriptionEmbedding?: number[] | null;
}

export interface MatchComputationOutput {
  matchScore: number;
  matchCategory: MatchCategory;
  eligibilityStatus: EligibilityStatus;
  eligibilityReasons: string[];
  factorScores: Record<string, { score: number; weight: number; maxWeight: number; note: string }>;
  matchedSkills: string[];
  relatedSkills: RelatedSkillMatch[];
  missingSkills: string[];
  unverifiedSkills: string[];
  relevantProjects: Array<{ name: string; reason: string; score: number }>;
  matchingResponsibilities: Array<{ responsibility: string; matchedEvidence: string; similarity: number }>;
  locationCompatibility: string;
  recommendations: string[];
  explanation: string;
  evidenceItems: Array<{ evidenceType: string; requirementText: string; candidateEvidence: string; confidence: number }>;
  modelUsed: string;
}

export function categorizeMatchScore(score: number): MatchCategory {
  if (score >= 85) return 'Excellent match';
  if (score >= 70) return 'Good match';
  if (score >= 55) return 'Possible match';
  return 'Low match';
}

function normalizeWeights(raw?: Partial<MatchWeights>): MatchWeights {
  const merged = { ...DEFAULT_MATCH_WEIGHTS, ...(raw || {}) };
  const sum =
    merged.technical_skills +
    merged.responsibilities_semantic +
    merged.experience_eligibility +
    merged.target_role_relevance +
    merged.location_work_mode +
    merged.job_freshness;
  if (sum <= 0) return DEFAULT_MATCH_WEIGHTS;
  if (sum === 100) return merged;
  const scale = 100 / sum;
  return {
    technical_skills: Number((merged.technical_skills * scale).toFixed(2)),
    responsibilities_semantic: Number((merged.responsibilities_semantic * scale).toFixed(2)),
    experience_eligibility: Number((merged.experience_eligibility * scale).toFixed(2)),
    target_role_relevance: Number((merged.target_role_relevance * scale).toFixed(2)),
    location_work_mode: Number((merged.location_work_mode * scale).toFixed(2)),
    job_freshness: Number((merged.job_freshness * scale).toFixed(2)),
  };
}

export async function computeHybridJobMatch(
  userId: string,
  candidate: CandidateMatchContext,
  job: JobMatchInput
): Promise<MatchComputationOutput> {
  const weights = normalizeWeights(candidate.preferences.match_weights);

  // 1. Technical Skill Match (default 40)
  const candSkillNames = candidate.skills.map((s) => s.name);
  const skillComp = compareSkillSets(candSkillNames, job.requiredSkills, job.preferredSkills);

  let skillRatio = 0.6;
  if (job.requiredSkills.length > 0) {
    const exactCredit = skillComp.exactMatches.length;
    const relatedCredit = skillComp.relatedMatches.length * 0.4; // Partial credit only; stays unverified!
    skillRatio = Math.min(1, (exactCredit + relatedCredit) / job.requiredSkills.length);
  }
  if (job.preferredSkills.length > 0) {
    const prefRatio = skillComp.preferredMatches.length / job.preferredSkills.length;
    skillRatio = Math.min(1, skillRatio * 0.85 + prefRatio * 0.15);
  }
  const skillScore = Number((skillRatio * weights.technical_skills).toFixed(2));

  // 2. Responsibilities & Semantic Fit (default 25)
  const candText = `${candidate.headline} ${candidate.summary} ${candSkillNames.join(' ')} ${candidate.projects
    .map((p) => `${p.name} ${p.description}`)
    .join(' ')}`;
  const jobText = `${job.title} ${job.description}`;

  const candEmbRes = await generateSemanticEmbeddingForUser(userId, candText);
  let candVec = candEmbRes.vector;
  let jobVec =
    candEmbRes.provider === 'heuristic' && job.descriptionEmbedding && job.descriptionEmbedding.length > 0
      ? job.descriptionEmbedding
      : (await generateSemanticEmbeddingForUser(userId, jobText)).vector;

  if (candVec.length !== jobVec.length) {
    candVec = generateDeterministicEmbedding(candText);
    jobVec = generateDeterministicEmbedding(jobText);
  }

  const embeddingSim = cosineSimilarity(candVec, jobVec);
  const rerank = rerankCandidateJobFit({
    jobTitle: job.title,
    responsibilities: job.responsibilities,
    jobDescription: job.description,
    candidateSummary: candidate.summary,
    candidateExperiences: candidate.experience,
    candidateProjects: candidate.projects,
  });
  const semanticComposite = Math.min(1, embeddingSim * 0.45 + rerank.rerankScore * 0.55 + (skillRatio > 0.5 ? 0.12 : 0));
  const semanticScore = Number((semanticComposite * weights.responsibilities_semantic).toFixed(2));

  // 3. Experience & Separate Eligibility Check (default 15)
  let eligibilityStatus: EligibilityStatus = 'Eligible';
  const eligibilityReasons: string[] = [];
  let expRatio = 1.0;

  if (job.experienceMinYears !== null && job.experienceMinYears !== undefined) {
    const gap = job.experienceMinYears - candidate.totalExperienceYears;
    if (gap <= 0) {
      eligibilityReasons.push(
        `Meets minimum experience (${candidate.totalExperienceYears} yrs vs ${job.experienceMinYears} yrs required).`
      );
      expRatio = 1.0;
    } else if (gap <= 0.8) {
      eligibilityStatus = 'Needs Review';
      eligibilityReasons.push(
        `Slightly below required experience (${candidate.totalExperienceYears} yrs vs ${job.experienceMinYears} yrs required).`
      );
      expRatio = 0.65;
    } else {
      eligibilityStatus = 'Ineligible';
      eligibilityReasons.push(
        `Mandatory experience gap: requires ${job.experienceMinYears}+ yrs, candidate has ${candidate.totalExperienceYears} yrs.`
      );
      expRatio = Math.max(0.15, 1 - gap * 0.25);
    }
  } else {
    eligibilityStatus = 'Needs Review';
    eligibilityReasons.push('Job does not specify explicit minimum years of experience.');
    expRatio = 0.75;
  }

  // Check excluded companies / keywords
  const lowerCompany = job.companyName.toLowerCase();
  if (candidate.preferences.excluded_companies.some((c) => lowerCompany.includes(c.toLowerCase()))) {
    eligibilityStatus = 'Ineligible';
    eligibilityReasons.push(`Company '${job.companyName}' is in your excluded companies list.`);
  }
  const lowerCombined = `${job.title} ${job.description}`.toLowerCase();
  const hitExcludedKw = candidate.preferences.excluded_keywords.find((kw) =>
    kw.trim() && lowerCombined.includes(kw.toLowerCase())
  );
  if (hitExcludedKw) {
    eligibilityStatus = 'Ineligible';
    eligibilityReasons.push(`Contains excluded keyword '${hitExcludedKw}'.`);
  }

  if (job.educationRequirement && candidate.education.length === 0 && eligibilityStatus === 'Eligible') {
    eligibilityStatus = 'Needs Review';
    eligibilityReasons.push(`Education requirement (${job.educationRequirement}) needs manual verification.`);
  }

  const expScore = Number((expRatio * weights.experience_eligibility).toFixed(2));

  // 4. Target Role Relevance (default 10)
  const titles = candidate.preferences.preferred_titles;
  let roleRatio = 0.6;
  if (titles.length > 0) {
    const jobTitleLower = job.title.toLowerCase();
    const exactTitleHit = titles.some((t) => jobTitleLower.includes(t.toLowerCase()));
    if (exactTitleHit) {
      roleRatio = 1.0;
    } else {
      const titleTokens = new Set(jobTitleLower.split(/[^a-z0-9]+/).filter((w) => w.length > 2));
      const prefTokens = titles.flatMap((t) => t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
      const overlap = prefTokens.filter((tok) => titleTokens.has(tok)).length;
      roleRatio = prefTokens.length > 0 ? Math.min(1, 0.35 + (overlap / Math.max(1, titleTokens.size)) * 0.65) : 0.5;
    }
  }
  const roleScore = Number((roleRatio * weights.target_role_relevance).toFixed(2));

  // 5. Location & Work Mode (default 5)
  let locationCompatibility = 'Compatible';
  let locRatio = 0.85;
  const prefModes = candidate.preferences.work_modes.map((m) => m.toLowerCase());
  const prefLocs = candidate.preferences.preferred_locations.map((l) => l.toLowerCase());
  const jobLocLower = job.location.toLowerCase();

  if (job.workMode === 'remote' && (prefModes.length === 0 || prefModes.includes('remote'))) {
    locRatio = 1.0;
    locationCompatibility = 'Remote match';
  } else if (prefLocs.length > 0 && prefLocs.some((pl) => jobLocLower.includes(pl))) {
    locRatio = 1.0;
    locationCompatibility = `Preferred location match (${job.location})`;
  } else if (prefModes.length > 0 && job.workMode !== 'unknown' && !prefModes.includes(job.workMode.toLowerCase())) {
    locRatio = 0.3;
    locationCompatibility = `Work mode mismatch (${job.workMode})`;
  } else if (candidate.preferences.open_to_relocation) {
    locRatio = 0.7;
    locationCompatibility = 'Relocation acceptable';
  } else {
    locRatio = 0.45;
    locationCompatibility = `Location '${job.location || 'Unspecified'}' needs review`;
  }
  const locScore = Number((locRatio * weights.location_work_mode).toFixed(2));

  // 6. Job Freshness (default 5)
  const refDateStr = job.publishedAt || job.discoveredAt;
  const ageDays = Math.max(0, (Date.now() - new Date(refDateStr).getTime()) / (1000 * 60 * 60 * 24));
  let freshRatio = 1.0;
  if (ageDays > 30) freshRatio = 0.3;
  else if (ageDays > 14) freshRatio = 0.6;
  else if (ageDays > 7) freshRatio = 0.8;
  const freshScore = Number((freshRatio * weights.job_freshness).toFixed(2));

  const totalScore = Math.max(
    0,
    Math.min(100, Number((skillScore + semanticScore + expScore + roleScore + locScore + freshScore).toFixed(1)))
  );
  const matchCategory = categorizeMatchScore(totalScore);

  const recommendations: string[] = [];
  if (skillComp.missingSkills.length > 0) {
    recommendations.push(`Highlight transferable work or upskill on missing skills: ${skillComp.missingSkills.slice(0, 4).join(', ')}.`);
  }
  if (skillComp.relatedMatches.length > 0) {
    recommendations.push(
      `Bridge related skills clearly in your cover letter (${skillComp.relatedMatches
        .slice(0, 2)
        .map((r) => `${r.candidateSkill} -> ${r.requiredSkill}`)
        .join('; ')}).`
    );
  }
  if (eligibilityStatus !== 'Eligible') {
    recommendations.push(`Review eligibility before applying: ${eligibilityReasons[0]}`);
  }

  // Build evidence items from candidate skills & projects
  const evidenceItems: MatchComputationOutput['evidenceItems'] = [];
  for (const matched of skillComp.exactMatches.slice(0, 8)) {
    const sk = candidate.skills.find((s) => s.name.toLowerCase() === matched.toLowerCase());
    evidenceItems.push({
      evidenceType: 'skill',
      requirementText: matched,
      candidateEvidence: sk?.evidence_text || `Verified skill in candidate profile: ${matched}`,
      confidence: 0.95,
    });
  }
  for (const resp of rerank.matchingResponsibilities.slice(0, 4)) {
    evidenceItems.push({
      evidenceType: 'responsibility',
      requirementText: resp.responsibility,
      candidateEvidence: resp.matchedEvidence,
      confidence: resp.similarity,
    });
  }

  const defaultExplanation =
    `Overall score ${totalScore}/100 (${matchCategory}). ` +
    `Matched ${skillComp.exactMatches.length}/${Math.max(1, job.requiredSkills.length)} required skills` +
    (skillComp.relatedMatches.length ? ` plus ${skillComp.relatedMatches.length} related skill(s)` : '') +
    `. Eligibility: ${eligibilityStatus}.`;

  // Optional AI Explainer enhancement via Model Router (never overrides verified numbers or invents facts)
  const explained = await runRoutedTask<{ explanation: string }>({
    userId,
    taskName: 'match_explainer',
    prompt: {
      systemPrompt:
        'You explain job match scores factually based ONLY on provided match metrics. Never invent candidate skills or experience. Return JSON {"explanation": "..."}.',
      userPrompt: JSON.stringify({
        jobTitle: job.title,
        company: job.companyName,
        totalScore,
        matchCategory,
        eligibilityStatus,
        eligibilityReasons,
        matchedSkills: skillComp.exactMatches,
        relatedSkills: skillComp.relatedMatches,
        missingSkills: skillComp.missingSkills,
      }),
      expectJson: true,
    },
    validate: (raw) => {
      const obj = raw as { explanation?: string };
      return { explanation: typeof obj.explanation === 'string' && obj.explanation ? obj.explanation : defaultExplanation };
    },
    heuristicFallback: () => ({ explanation: defaultExplanation }),
  });

  return {
    matchScore: totalScore,
    matchCategory,
    eligibilityStatus,
    eligibilityReasons,
    factorScores: {
      technical_skills: {
        score: skillScore,
        weight: weights.technical_skills,
        maxWeight: weights.technical_skills,
        note: `${skillComp.exactMatches.length} exact, ${skillComp.relatedMatches.length} related, ${skillComp.missingSkills.length} missing`,
      },
      responsibilities_semantic: {
        score: semanticScore,
        weight: weights.responsibilities_semantic,
        maxWeight: weights.responsibilities_semantic,
        note: `Semantic cosine ${(embeddingSim * 100).toFixed(0)}%, reranker ${(rerank.rerankScore * 100).toFixed(0)}%`,
      },
      experience_eligibility: {
        score: expScore,
        weight: weights.experience_eligibility,
        maxWeight: weights.experience_eligibility,
        note: eligibilityReasons[0] || eligibilityStatus,
      },
      target_role_relevance: {
        score: roleScore,
        weight: weights.target_role_relevance,
        maxWeight: weights.target_role_relevance,
        note: `Title alignment ${(roleRatio * 100).toFixed(0)}%`,
      },
      location_work_mode: {
        score: locScore,
        weight: weights.location_work_mode,
        maxWeight: weights.location_work_mode,
        note: locationCompatibility,
      },
      job_freshness: {
        score: freshScore,
        weight: weights.job_freshness,
        maxWeight: weights.job_freshness,
        note: `${Math.round(ageDays)} day(s) old`,
      },
    },
    matchedSkills: skillComp.exactMatches,
    relatedSkills: skillComp.relatedMatches,
    missingSkills: skillComp.missingSkills,
    unverifiedSkills: skillComp.unverifiedSkills,
    relevantProjects: rerank.relevantProjects,
    matchingResponsibilities: rerank.matchingResponsibilities,
    locationCompatibility,
    recommendations,
    explanation: explained.data.explanation,
    evidenceItems,
    modelUsed: explained.provider === 'heuristic' ? 'hybrid-heuristic-v1' : `${explained.provider}:${explained.modelName}`,
  };
}
