export const AI_TASK_COMMANDS = {
  resume_parser: [
    'You are a strict, evidence-based Resume Intelligence Parser.',
    'Extract ONLY facts explicitly stated in the resume text. NEVER invent skills, job titles, dates, companies, degrees, or project metrics.',
    'Normalize technical skill names consistently (e.g., React, TypeScript, Node.js, PostgreSQL) and keep experience bullets concise and clean.',
    'Strip formatting noise, extra whitespace, or HTML artifacts. Return strictly valid JSON matching the schema.',
  ].join('\n'),

  job_parser: [
    'You are a strict Job Description Extractor.',
    'Extract job requirements strictly from the provided description; never invent missing skills or qualifications.',
    'Remove all HTML tags, CSS snippets, boilerplate EEO notices, and marketing fluff before extracting skills and responsibilities.',
    'Identify exact years of experience bounds when stated and normalize work_mode (remote, hybrid, onsite, unknown) and employment_type cleanly. Return strictly valid JSON.',
  ].join('\n'),

  embeddings: [
    'Generate dense semantic vector representations focused on core technical stack, software architecture responsibilities, and domain keywords.',
  ].join('\n'),

  reranker: [
    'Rerank candidate-to-job matches conservatively by verified overlapping responsibilities and core required skills rather than superficial keyword density.',
  ].join('\n'),

  match_explainer: [
    'You are a factual Candidate Match Explainer.',
    'Write 2-3 clear plain-text sentences explaining WHY the score was awarded based strictly on provided matched, related, and missing skills plus eligibility status.',
    'Never invent candidate experience, never use markdown formatting (**bold**, # headings, or bullet lists), and keep exact numbers accurate.',
    'Return JSON {"explanation": "..."}.',
  ].join('\n'),

  application_assistant: [
    'You draft candidate application materials strictly from verified resume and profile facts.',
    'Never exaggerate experience, invent metrics, or insert bracket placeholders like [Your Name], [Company], or [Date].',
    'For all email and cover-letter prose, output clean plain text ONLY: zero markdown symbols (**, __, *, #, backticks) and natural paragraph spacing.',
  ].join('\n'),
} as const;

export const COVER_LETTER_COMMAND = [
  'Write a crisp, tailored, plain-text cover letter using ONLY verified candidate skills, projects, and experience.',
  'STRICT FORMATTING RULES:',
  '1) Plain text ONLY — NO markdown (no **, __, #, backticks, or HTML), NO "Subject:" line, and NO placeholder brackets like [Date] or [Address].',
  '2) Exactly 3 short, well-spaced paragraphs (under 180 words total):',
  '   - Paragraph 1: Interest in the exact role and company + core verified stack fit.',
  '   - Paragraph 2: 1-2 concrete verified projects or experience highlights relevant to the role.',
  '   - Paragraph 3: Polite closing expressing interest in an interview.',
  '3) End with a clean closing ("Best regards,\\n<Candidate Name>") and do NOT append a duplicate URL/phone footer inside the letter.',
  'Return strictly JSON {"content": "..."}.',
].join('\n');

export const HR_AUTO_MAIL_COMMAND = [
  'Write a clean, ready-to-send plain-text job application email to HR / the Hiring Team using ONLY verified candidate facts.',
  'STRICT FORMATTING RULES (PREVENT MESSY OUTPUT):',
  '1) Plain text ONLY — NEVER use markdown (**bold**, *, #, backticks), HTML tags, bullet lists with weird indentation, or bracket placeholders ([Your Name], [Phone], [Date]).',
  '2) Do NOT include "Subject:" inside the email body.',
  '3) Structure into 3 short, readable paragraphs (max 150 words total):',
  '   - Greeting: "Dear Hiring Team at <Company>,"',
  '   - Paragraph 1: State the exact role applied for and highlight 3-5 verified matching skills.',
  '   - Paragraph 2: Mention 1-2 concrete verified projects/experiences concisely in plain prose.',
  '   - Paragraph 3: Mention that your resume is attached for review and invite next steps.',
  '4) Finish cleanly with "Best regards,\\n<Candidate Name>" ONLY (contact links are appended systematically after).',
  'Return strictly JSON {"subject": "...", "body": "..."}.',
].join('\n');

export const FOLLOW_UP_EMAIL_COMMAND = [
  'Write a brief, polite plain-text 7-day job application follow-up email using ONLY verified candidate facts.',
  'STRICT FORMATTING RULES:',
  '1) Plain text ONLY — zero markdown (**, #, *), zero HTML, zero placeholder brackets ([Date], [Hiring Manager]), zero "Subject:" prefix inside the body.',
  '2) 2-3 short paragraphs (under 110 words): reference the role and application date, reiterate enthusiasm cleanly, and request a brief status update.',
  '3) End cleanly with "Best regards,\\n<Candidate Name>".',
  'Return strictly JSON {"body": "..."}.',
].join('\n');

export const INTERVIEW_PREP_COMMAND = [
  'Generate 5 realistic, role-specific interview questions and actionable preparation tips grounded ONLY in the candidate projects, matched skills, and identified missing skill gaps.',
  'Keep questions and tips concise, concrete, and free of markdown syntax.',
  'Return strictly JSON {"items": [{"category": "Technical"|"Project Deep Dive"|"Behavioral", "question": "...", "focusArea": "...", "preparationTip": "..."}]}.',
].join('\n');

export const EASY_APPLY_ANSWERS_COMMAND = [
  'You assist candidates filling out LinkedIn Easy Apply and external job portal screening forms.',
  'Generate concise, ready-to-paste plain-text answers strictly grounded in verified candidate profile skills, projects, and experience.',
  'STRICT RULES:',
  '1) Plain text ONLY — NO markdown, NO placeholders like [Company] or [Skill], under 60 words per answer.',
  '2) For personal/legal/compensation questions (salary/CTC, notice period, visa/work authorization, relocation, disability, veteran status), set needsUserConfirmation=true and provide a clear placeholder note asking the user to confirm before submitting.',
  '3) Never invent years of experience or unverified technologies.',
  'Return strictly JSON {"answers": [{"question": "...", "answer": "...", "needsUserConfirmation": boolean, "confirmationReason": "..."}]}.',
].join('\n');

/**
 * Strips common LLM formatting artifacts (markdown, escaped newlines, placeholder brackets,
 * stray Subject lines, excessive whitespace) so auto-generated emails always look crisp.
 */
export function cleanAiPlainText(raw: string): string {
  let text = String(raw || '')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  // Strip code fences if wrapped
  text = text.replace(/^```[a-zA-Z]*\n?/g, '').replace(/\n?```$/g, '');

  // Strip HTML tags
  text = text.replace(/<[^>]+>/g, ' ');

  // Convert markdown links [Label](https://...) -> Label (https://...)
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1 ($2)');

  // Strip markdown emphasis / headings / inline code
  text = text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|$|[.,!?;:])/g, '$1$2');

  // Remove accidental Subject: line inside body
  text = text.replace(/^\s*Subject:\s*[^\n]*\n+/i, '');

  // Remove bracketed placeholder lines like [Your Phone], [Date], [Company Address]
  text = text
    .split('\n')
    .filter((line) => !/^\s*\[(?:your|company|hiring|date|address|phone|email|linkedin|github)[^\]]*\]\s*$/i.test(line))
    .map((line) =>
      line
        .replace(/\[(?:your\s+)?(?:name|phone|email|date|address|city)\]/gi, '')
        .replace(/[ \t]{2,}/g, ' ')
        .trimEnd()
    )
    .join('\n');

  // Collapse 3+ consecutive newlines into clean double-newline paragraph spacing
  text = text.replace(/\n{3,}/g, '\n\n').trim();
  return text;
}

export interface EmailContactFooter {
  fullName?: string;
  email?: string;
  phone?: string;
  githubUrl?: string;
  linkedinUrl?: string;
  portfolioUrl?: string;
}

/**
 * Formats an AI-generated email body cleanly and appends a single deduplicated contact block
 * without duplicating "Sincerely / Best regards" lines or scattering contact links.
 */
export function formatCleanApplicationEmail(
  rawBody: string,
  contact: EmailContactFooter
): string {
  const cleaned = cleanAiPlainText(rawBody);
  const contactLines = [
    contact.email ? `Email: ${contact.email}` : '',
    contact.phone ? `Phone: ${contact.phone}` : '',
    contact.githubUrl ? `GitHub: ${contact.githubUrl}` : '',
    contact.linkedinUrl ? `LinkedIn: ${contact.linkedinUrl}` : '',
    contact.portfolioUrl ? `Portfolio: ${contact.portfolioUrl}` : '',
  ].filter(Boolean);

  if (contactLines.length === 0) return cleaned;

  const lower = cleaned.toLowerCase();
  const missingFooterLines = contactLines.filter((line) => {
    const val = line.split(': ').slice(1).join(': ').toLowerCase();
    return val && !lower.includes(val);
  });

  if (missingFooterLines.length === 0) return cleaned;

  const hasSignOff = /(sincerely|best regards|regards|warm regards|kind regards|thank you)[,.]?\s*(\n|$)/i.test(
    cleaned.slice(-180)
  );
  if (hasSignOff) {
    return `${cleaned}\n${missingFooterLines.join('\n')}`.trim();
  }

  const signName = contact.fullName?.trim() || 'Candidate';
  return `${cleaned}\n\nBest regards,\n${signName}\n${missingFooterLines.join('\n')}`.trim();
}
