import { runRoutedTask } from './modelRouter';
import { type CandidateMatchContext, type JobMatchInput } from './matcher';

export interface TailoredResumeDraft {
  title: string;
  headline: string;
  summary: string;
  prioritizedSkills: string[];
  relevantProjects: Array<{
    name: string;
    description: string;
    technologies: string[];
    highlights: string[];
  }>;
  experienceHighlights: Array<{
    title: string;
    company: string;
    duration: string;
    highlights: string[];
  }>;
  education: Array<{ degree: string; institution: string; graduation_year: string; grade: string }>;
  markdownContent: string;
  factualGuaranteeNote: string;
  modelUsed: string;
}

export interface CoverLetterDraft {
  title: string;
  content: string;
  modelUsed: string;
}

export interface ApplicationQuestionAnswer {
  question: string;
  answer: string;
  needsUserConfirmation: boolean;
  confirmationReason?: string;
}

export async function generateTailoredResumeDraft(
  userId: string,
  candidate: CandidateMatchContext,
  job: JobMatchInput,
  matchedSkills: string[]
): Promise<TailoredResumeDraft> {
  const reqSet = new Set(job.requiredSkills.map((s) => s.toLowerCase()));
  const prefSet = new Set(job.preferredSkills.map((s) => s.toLowerCase()));

  // Prioritize verified skills relevant to this role without adding unpossessed skills
  const prioritizedSkills = [...candidate.skills]
    .sort((a, b) => {
      const aScore = (reqSet.has(a.name.toLowerCase()) ? 2 : 0) + (prefSet.has(a.name.toLowerCase()) ? 1 : 0);
      const bScore = (reqSet.has(b.name.toLowerCase()) ? 2 : 0) + (prefSet.has(b.name.toLowerCase()) ? 1 : 0);
      return bScore - aScore;
    })
    .map((s) => s.name);

  // Rank projects by overlap with job skills
  const rankedProjects = [...candidate.projects]
    .map((p) => {
      const overlap = p.technologies.filter((t) => reqSet.has(t.toLowerCase()) || prefSet.has(t.toLowerCase())).length;
      return { project: p, overlap };
    })
    .sort((a, b) => b.overlap - a.overlap)
    .map(({ project }) => ({
      name: project.name,
      description: project.description,
      technologies: project.technologies,
      highlights: [...project.outcomes, ...project.responsibilities].slice(0, 4),
    }));

  const fallbackSummary =
    candidate.summary ||
    `${candidate.headline || 'Software Engineer'} with ${candidate.totalExperienceYears} years of experience` +
      (matchedSkills.length ? ` working with ${matchedSkills.slice(0, 6).join(', ')}.` : '.');

  const routed = await runRoutedTask<{ summary: string }>({
    userId,
    taskName: 'resume_generator',
    prompt: {
      systemPrompt:
        'Rewrite ONLY the candidate summary to emphasize verified experience relevant to the target job. NEVER invent skills, metrics, companies, or degrees not present in the input JSON. Return JSON {"summary": "..."}.',
      userPrompt: JSON.stringify({
        candidateName: candidate.fullName,
        verifiedSkills: prioritizedSkills,
        verifiedExperience: candidate.experience,
        verifiedProjects: rankedProjects,
        targetJobTitle: job.title,
        targetCompany: job.companyName,
      }),
      expectJson: true,
    },
    validate: (raw) => {
      const obj = raw as { summary?: string };
      return { summary: typeof obj.summary === 'string' && obj.summary ? obj.summary : fallbackSummary };
    },
    heuristicFallback: () => ({ summary: fallbackSummary }),
  });

  const eduList = candidate.education.map((e: Record<string, unknown>) => ({
    degree: String(e.degree || ''),
    institution: String(e.institution || ''),
    graduation_year: String(e.graduation_year || ''),
    grade: String(e.grade || ''),
  }));

  const expList = candidate.experience.map((e: Record<string, unknown>) => ({
    title: String(e.title || ''),
    company: String(e.company || ''),
    duration: String(e.duration || ''),
    highlights: Array.isArray(e.highlights) ? e.highlights.map(String) : [],
  }));

  const mdLines: string[] = [
    `# ${candidate.fullName || 'Candidate'}`,
    `${candidate.location ? `${candidate.location} | ` : ''}${candidate.headline || job.title}`,
    '',
    '## Summary',
    routed.data.summary,
    '',
    '## Core Technical Skills (Verified)',
    prioritizedSkills.join(' • ') || 'Not specified',
    '',
  ];

  if (expList.length) {
    mdLines.push('## Experience');
    for (const exp of expList) {
      mdLines.push(`### ${exp.title}${exp.company ? ` — ${exp.company}` : ''}${exp.duration ? ` (${exp.duration})` : ''}`);
      for (const h of exp.highlights) mdLines.push(`- ${h}`);
      mdLines.push('');
    }
  }

  if (rankedProjects.length) {
    mdLines.push('## Relevant Projects');
    for (const proj of rankedProjects) {
      mdLines.push(`### ${proj.name}${proj.technologies.length ? ` [${proj.technologies.join(', ')}]` : ''}`);
      if (proj.description) mdLines.push(proj.description);
      for (const h of proj.highlights) mdLines.push(`- ${h}`);
      mdLines.push('');
    }
  }

  if (eduList.length) {
    mdLines.push('## Education');
    for (const ed of eduList) {
      mdLines.push(`- **${ed.degree}** — ${ed.institution} ${ed.graduation_year ? `(${ed.graduation_year})` : ''} ${ed.grade}`.trim());
    }
  }

  return {
    title: `Tailored Resume - ${job.companyName} - ${job.title}`,
    headline: candidate.headline || job.title,
    summary: routed.data.summary,
    prioritizedSkills,
    relevantProjects: rankedProjects,
    experienceHighlights: expList,
    education: eduList,
    markdownContent: mdLines.join('\n').trim(),
    factualGuaranteeNote: 'Generated strictly from verified candidate profile facts; unverified job skills were excluded.',
    modelUsed: routed.provider === 'heuristic' ? routed.modelName : `${routed.provider}:${routed.modelName}`,
  };
}

export async function generateCoverLetterDraft(
  userId: string,
  candidate: CandidateMatchContext,
  job: JobMatchInput,
  matchedSkills: string[]
): Promise<CoverLetterDraft> {
  const topProject = candidate.projects[0];
  const topExp = candidate.experience[0];

  const evidenceParagraph = topProject
    ? `In my project "${topProject.name}", I worked with ${topProject.technologies.slice(0, 5).join(', ') || 'core technologies'}${
        topProject.outcomes[0] ? ` and achieved: ${topProject.outcomes[0]}` : '.'
      }`
    : topExp
      ? `In my role as ${topExp.title || 'Engineer'}${topExp.company ? ` at ${topExp.company}` : ''}, I applied ${matchedSkills.slice(0, 4).join(', ') || 'my technical background'} to deliver production solutions.`
      : `I have hands-on experience with ${matchedSkills.slice(0, 5).join(', ') || 'software engineering fundamentals'}.`;

  const fallbackLetter = [
    `Dear Hiring Team at ${job.companyName},`,
    '',
    `I am writing to express my interest in the ${job.title} position at ${job.companyName}. With ${candidate.totalExperienceYears} years of experience${
      matchedSkills.length ? ` and verified proficiency in ${matchedSkills.slice(0, 5).join(', ')}` : ''
    }, my background aligns well with the technical scope of this role.`,
    '',
    evidenceParagraph,
    '',
    `I would welcome the opportunity to discuss how my verified skills and project work can contribute to ${job.companyName}. Thank you for your time and consideration.`,
    '',
    `Sincerely,`,
    `${candidate.fullName || 'Candidate'}`,
  ].join('\n');

  const routed = await runRoutedTask<{ content: string }>({
    userId,
    taskName: 'application_assistant',
    prompt: {
      systemPrompt:
        'Write a concise, grounded, non-generic cover letter using ONLY verified candidate facts. Never fabricate experience or achievements. Return JSON {"content": "..."}.',
      userPrompt: JSON.stringify({
        candidateName: candidate.fullName,
        skills: matchedSkills,
        experience: candidate.experience.slice(0, 2),
        projects: candidate.projects.slice(0, 2),
        jobTitle: job.title,
        company: job.companyName,
        responsibilities: job.responsibilities.slice(0, 4),
      }),
      expectJson: true,
    },
    validate: (raw) => {
      const obj = raw as { content?: string };
      return { content: typeof obj.content === 'string' && obj.content ? obj.content : fallbackLetter };
    },
    heuristicFallback: () => ({ content: fallbackLetter }),
  });

  return {
    title: `Cover Letter - ${job.companyName} - ${job.title}`,
    content: routed.data.content,
    modelUsed: routed.provider === 'heuristic' ? routed.modelName : `${routed.provider}:${routed.modelName}`,
  };
}

export function generateApplicationQuestionAnswers(
  candidate: CandidateMatchContext,
  job: JobMatchInput,
  matchedSkills: string[],
  customQuestions: string[] = []
): ApplicationQuestionAnswer[] {
  const topProj = candidate.projects[0];
  const baseAnswers: ApplicationQuestionAnswer[] = [
    {
      question: `Why are you interested in the ${job.title} role at ${job.companyName}?`,
      answer: `The ${job.title} role at ${job.companyName} matches my verified background in ${
        matchedSkills.slice(0, 5).join(', ') || candidate.skills.slice(0, 5).map((s) => s.name).join(', ') || 'software engineering'
      } and aligns with my target role goals.`,
      needsUserConfirmation: false,
    },
    {
      question: 'Describe your most relevant project.',
      answer: topProj
        ? `${topProj.name}: ${topProj.description} (Technologies: ${topProj.technologies.join(', ')})${
            topProj.outcomes[0] ? `. Outcome: ${topProj.outcomes[0]}` : ''
          }`
        : 'No project saved in candidate profile yet — please add a verified project before submitting.',
      needsUserConfirmation: !topProj,
      confirmationReason: !topProj ? 'No verified project found in profile.' : undefined,
    },
    {
      question: 'What are your technical strengths?',
      answer: `Verified technical skills include: ${candidate.skills.slice(0, 10).map((s) => s.name).join(', ') || 'None recorded yet'}.`,
      needsUserConfirmation: candidate.skills.length === 0,
    },
    {
      question: 'What is your notice period / availability?',
      answer: '[CONFIRM REQUIRED] Please verify your current notice period or exact joining date before submitting.',
      needsUserConfirmation: true,
      confirmationReason: 'Notice period and availability require personal confirmation.',
    },
    {
      question: 'What are your salary expectations?',
      answer: '[CONFIRM REQUIRED] Please enter your specific compensation expectation for this role.',
      needsUserConfirmation: true,
      confirmationReason: 'Compensation expectations must be confirmed by the candidate.',
    },
  ];

  for (const q of customQuestions) {
    const cleanQ = q.trim();
    if (!cleanQ) continue;
    const isSensitive = /salary|compensation|notice|visa|authorization|relocat|disability|veteran|gender|race|ethnicity/i.test(
      cleanQ
    );
    baseAnswers.push({
      question: cleanQ,
      answer: isSensitive
        ? '[CONFIRM REQUIRED] This question involves personal/legal/compensation attestation and must be answered directly by you.'
        : `Based on my verified profile (${candidate.totalExperienceYears} yrs experience; skills: ${matchedSkills.slice(0, 4).join(', ') || 'see resume'}), I recommend tailoring this response with specific context.`,
      needsUserConfirmation: true,
      confirmationReason: isSensitive ? 'Personal or legal attestation requires direct candidate input.' : 'Review custom answer before submission.',
    });
  }

  return baseAnswers;
}
