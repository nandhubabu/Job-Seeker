import { runRoutedTask } from './modelRouter';
import { type CandidateMatchContext, type JobMatchInput } from './matcher';
import { cleanAiPlainText, COVER_LETTER_COMMAND, EASY_APPLY_ANSWERS_COMMAND, INTERVIEW_PREP_COMMAND } from './prompts';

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
      systemPrompt: COVER_LETTER_COMMAND,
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
      const cleaned = typeof obj.content === 'string' ? cleanAiPlainText(obj.content) : '';
      return { content: cleaned || fallbackLetter };
    },
    heuristicFallback: () => ({ content: fallbackLetter }),
  });

  return {
    title: `Cover Letter - ${job.companyName} - ${job.title}`,
    content: cleanAiPlainText(routed.data.content),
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

export interface InterviewPrepItem {
  category: 'Technical' | 'Project Deep Dive' | 'Behavioral';
  question: string;
  focusArea: string;
  preparationTip: string;
}

export async function generateInterviewPrepPack(
  userId: string,
  candidate: CandidateMatchContext,
  job: JobMatchInput,
  matchedSkills: string[],
  missingSkills: string[]
): Promise<{ items: InterviewPrepItem[]; modelUsed: string }> {
  const topProj = candidate.projects[0];
  const secondProj = candidate.projects[1];
  const primaryTech = matchedSkills.slice(0, 4).join(', ') || candidate.skills.slice(0, 4).map((s) => s.name).join(', ') || 'Core Stack';

  const fallbackItems: InterviewPrepItem[] = [
    {
      category: 'Technical',
      question: `Walk through how you design and debug APIs or application state using ${primaryTech} for a production ${job.title} workflow.`,
      focusArea: primaryTech,
      preparationTip: 'Cover request/response validation, error handling, database queries, and automated tests you actually built.',
    },
    ...(missingSkills.length > 0
      ? [
          {
            category: 'Technical' as const,
            question: `This role lists ${missingSkills.slice(0, 3).join(', ')}. How do your existing fundamentals map to these tools?`,
            focusArea: `Gap bridge: ${missingSkills.slice(0, 3).join(', ')}`,
            preparationTip: 'Be transparent about what you have used vs. what you are actively learning, and map concepts to similar tools you know.',
          },
        ]
      : []),
    {
      category: 'Project Deep Dive',
      question: topProj
        ? `Deep dive into "${topProj.name}": why did you choose ${topProj.technologies.slice(0, 4).join(', ') || 'this architecture'} and what trade-offs did you make?`
        : `Describe the toughest technical bug you solved in a college, personal, or internship project.`,
      focusArea: topProj ? topProj.name : 'Project Architecture',
      preparationTip: topProj?.outcomes[0]
        ? `Highlight your verified result: ${topProj.outcomes[0]}`
        : 'Structure your explanation around Problem -> Architecture -> Edge Cases -> Outcome.',
    },
    ...(secondProj
      ? [
          {
            category: 'Project Deep Dive' as const,
            question: `In "${secondProj.name}", how would you scale it or add automated testing if traffic grew 10x?`,
            focusArea: secondProj.name,
            preparationTip: 'Discuss indexing, caching, pagination, and separating business logic from transport layers.',
          },
        ]
      : []),
    {
      category: 'Behavioral',
      question: `Why ${job.companyName} and why are you targeting the ${job.title} role right now?`,
      focusArea: 'Role Motivation',
      preparationTip: `Connect ${job.companyName}'s domain with 1-2 verified skills (${matchedSkills.slice(0, 3).join(', ') || 'software engineering'}) you want to grow.`,
    },
  ];

  const routed = await runRoutedTask<{ items: InterviewPrepItem[] }>({
    userId,
    taskName: 'application_assistant',
    prompt: {
      systemPrompt: INTERVIEW_PREP_COMMAND,
      userPrompt: JSON.stringify({
        jobTitle: job.title,
        company: job.companyName,
        requiredSkills: job.requiredSkills,
        matchedSkills,
        missingSkills,
        projects: candidate.projects.slice(0, 3).map((p) => ({
          name: p.name,
          technologies: p.technologies,
          outcomes: p.outcomes,
        })),
      }),
      expectJson: true,
    },
    validate: (raw) => {
      const obj = raw as { items?: InterviewPrepItem[] };
      if (Array.isArray(obj.items) && obj.items.length >= 3) {
        return { items: obj.items };
      }
      return { items: fallbackItems };
    },
    heuristicFallback: () => ({ items: fallbackItems }),
  });

  return {
    items: routed.data.items,
    modelUsed: routed.provider === 'heuristic' ? routed.modelName : `${routed.provider}:${routed.modelName}`,
  };
}

export async function generateEasyApplyAnswersWithAi(
  userId: string,
  candidate: CandidateMatchContext,
  job: JobMatchInput,
  matchedSkills: string[],
  customQuestions: string[] = []
): Promise<{ answers: ApplicationQuestionAnswer[]; modelUsed: string }> {
  const fallback = generateApplicationQuestionAnswers(candidate, job, matchedSkills, customQuestions);
  const questions = fallback.map((f) => f.question);

  const routed = await runRoutedTask<{ answers: ApplicationQuestionAnswer[] }>({
    userId,
    taskName: 'application_assistant',
    prompt: {
      systemPrompt: EASY_APPLY_ANSWERS_COMMAND,
      userPrompt: JSON.stringify({
        companyName: job.companyName,
        jobTitle: job.title,
        workMode: job.workMode,
        location: job.location,
        matchedSkills,
        candidateSkills: candidate.skills.slice(0, 12).map((s) => s.name),
        totalExperienceYears: candidate.totalExperienceYears,
        projects: candidate.projects.slice(0, 3).map((p) => ({
          name: p.name,
          description: p.description,
          technologies: p.technologies,
          outcomes: p.outcomes,
        })),
        questions,
      }),
      expectJson: true,
    },
    validate: (raw) => {
      const obj = raw as { answers?: ApplicationQuestionAnswer[] };
      if (!Array.isArray(obj.answers) || obj.answers.length === 0) {
        return { answers: fallback };
      }
      const normalized = obj.answers.map((a, idx) => {
        const question = String(a.question || questions[idx] || '').trim();
        const isSensitive =
          /salary|ctc|compensation|notice|visa|authorization|relocat|disability|veteran|gender|race|ethnicity|availability/i.test(
            question
          );
        const fb = fallback[idx];
        return {
          question,
          answer: cleanAiPlainText(String(a.answer || fb?.answer || '')),
          needsUserConfirmation: isSensitive ? true : Boolean(a.needsUserConfirmation),
          confirmationReason: isSensitive
            ? fb?.confirmationReason || 'Personal, legal, or compensation details require your confirmation.'
            : a.confirmationReason,
        };
      });
      return { answers: normalized.length ? normalized : fallback };
    },
    heuristicFallback: () => ({ answers: fallback }),
  });

  return {
    answers: routed.data.answers,
    modelUsed: routed.provider === 'heuristic' ? routed.modelName : `${routed.provider}:${routed.modelName}`,
  };
}
