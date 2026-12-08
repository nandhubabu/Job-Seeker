import { runRoutedTask } from './modelRouter';
import { type CandidateMatchContext, type JobMatchInput } from './matcher';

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
