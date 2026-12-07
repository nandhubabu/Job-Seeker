/**
 * Development Demonstration Seeder
 * NOTE: All candidate and job entries below are explicitly labeled SYNTHETIC TEST/DEMO DATA.
 * Run from `backend/`: `npm run seed`
 */
import path from 'node:path';
import { getDb } from '../backend/src/database/client';
import { registerUser } from '../backend/src/services/authService';
import { updateCandidatePreferences, updateCandidateProfile } from '../backend/src/services/candidateService';
import { ingestNormalizedJob } from '../backend/src/services/discoveryService';
import { matchJobForUser } from '../backend/src/services/matchingService';

async function main() {
  const db = getDb();
  await db.migrate();

  const email = 'demo.candidate@example.com';
  const existing = await db.queryOne<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email]);
  let userId = existing?.id;

  if (!userId) {
    const res = await registerUser({
      email,
      password: 'DemoPassword123!',
      fullName: 'Aarav Demo (Synthetic Profile)',
    });
    userId = res.user.id;
  }

  await updateCandidateProfile(userId, {
    full_name: 'Aarav Demo (Synthetic Profile)',
    email,
    location: 'Bengaluru, India',
    headline: 'Full Stack & Backend Software Engineer',
    summary:
      'Synthetic demo candidate with 2 years of experience building TypeScript, React, Express.js, Python, and PostgreSQL web platforms.',
    total_experience_years: 2,
    is_verified: true,
    skills: [
      { name: 'TypeScript', category: 'programming', evidence_text: 'Built production Express APIs' },
      { name: 'Python', category: 'programming', evidence_text: 'Built Flask backend services' },
      { name: 'React', category: 'frameworks', evidence_text: 'Built dashboard UI' },
      { name: 'Express.js', category: 'frameworks', evidence_text: 'Built REST APIs' },
      { name: 'Flask', category: 'frameworks', evidence_text: 'Built Python microservice' },
      { name: 'PostgreSQL', category: 'databases', evidence_text: 'Designed relational schemas' },
      { name: 'Docker', category: 'devops', evidence_text: 'Containerized services' },
    ],
    projects: [
      {
        name: 'Cloud Analytics Portal (Synthetic Demo)',
        description: 'Full-stack React + TypeScript + Express.js + PostgreSQL reporting tool.',
        technologies: ['React', 'TypeScript', 'Express.js', 'PostgreSQL'],
        responsibilities: ['Designed REST APIs and SQL queries'],
        outcomes: ['Reduced reporting latency by 40%'],
        evidence_text: 'Synthetic demo project',
      },
    ],
  });

  await updateCandidatePreferences(userId, {
    preferred_titles: ['Full Stack Engineer', 'Backend Engineer'],
    preferred_locations: ['Bengaluru', 'Remote'],
    work_modes: ['remote', 'hybrid'],
  });

  const syntheticJobs = [
    {
      externalId: 'demo-job-1',
      companyName: 'Synthetix Cloud (Demo Data)',
      companyWebsite: 'https://example.com',
      companyLogoUrl: '',
      title: 'Full Stack TypeScript Engineer (Demo)',
      description:
        'Responsibilities:\n- Build React and Express.js services backed by PostgreSQL\n- Write tests and deploy with Docker\nRequirements:\n- 1+ years experience with TypeScript, React, Express.js, PostgreSQL, Docker',
      location: 'Bengaluru, India (Hybrid)',
      country: 'IN',
      workMode: 'hybrid' as const,
      employmentType: 'full_time' as const,
      salaryMin: 1400000,
      salaryMax: 2000000,
      salaryCurrency: 'INR',
      salaryText: 'INR 14L - 20L',
      publishedAt: new Date().toISOString(),
      applicationDeadline: null,
      sourceName: 'demo_seed',
      sourceUrl: 'https://example.com/demo-job-1',
      applicationUrl: 'https://example.com/demo-job-1/apply',
      careerPageUrl: 'https://example.com/careers',
      rawPayload: { demo: true },
    },
    {
      externalId: 'demo-job-2',
      companyName: 'PyScale Labs (Demo Data)',
      companyWebsite: 'https://example.com',
      companyLogoUrl: '',
      title: 'Senior Python FastAPI Engineer (Demo)',
      description:
        'Requirements:\n- 5+ years experience with Python, FastAPI, PostgreSQL, Kubernetes, AWS',
      location: 'Remote',
      country: 'IN',
      workMode: 'remote' as const,
      employmentType: 'full_time' as const,
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: '',
      salaryText: '',
      publishedAt: null,
      applicationDeadline: null,
      sourceName: 'demo_seed',
      sourceUrl: 'https://example.com/demo-job-2',
      applicationUrl: 'https://example.com/demo-job-2/apply',
      careerPageUrl: 'https://example.com/careers',
      rawPayload: { demo: true },
    },
  ];

  for (const job of syntheticJobs) {
    const res = await ingestNormalizedJob(userId, job, null, { isSynthetic: true });
    await matchJobForUser(userId, res.job.id);
  }

  console.log(`Seeded synthetic demo account (${email} / DemoPassword123!) in ${path.resolve(process.cwd())}`);
  await db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
