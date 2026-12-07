import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Document, Packer, Paragraph } from 'docx';
import { describe, expect, it } from 'vitest';
import { generateApplicationQuestionAnswers } from '../../src/ai/generator';
import { heuristicParseJobDescription } from '../../src/ai/jobParser';
import { computeHybridJobMatch, DEFAULT_MATCH_WEIGHTS } from '../../src/ai/matcher';
import { analyzeResumeFile } from '../../src/ai/resumeParser';
import { compareSkillSets, normalizeSkill } from '../../src/ai/skillsTaxonomy';
import { createDatabaseClient, setDbForTesting } from '../../src/database/client';

describe('Unit: Skills Taxonomy, Resume Parser, Job Parser & Hybrid Matcher', () => {
  it('normalizes skill aliases and keeps related skills unverified', () => {
    expect(normalizeSkill('py').canonical).toBe('Python');
    expect(normalizeSkill('postgres').canonical).toBe('PostgreSQL');
    expect(normalizeSkill('reactjs').canonical).toBe('React');

    // Candidate knows Flask, job requires FastAPI -> related, NOT exact match
    const comp = compareSkillSets(['Python', 'Flask', 'PostgreSQL'], ['Python', 'FastAPI', 'Docker']);
    expect(comp.exactMatches).toEqual(['Python']);
    expect(comp.relatedMatches).toHaveLength(1);
    expect(comp.relatedMatches[0].requiredSkill).toBe('FastAPI');
    expect(comp.relatedMatches[0].candidateSkill).toBe('Flask');
    expect(comp.unverifiedSkills).toContain('FastAPI');
    expect(comp.missingSkills).toContain('Docker');
  });

  it('parses a DOCX resume without fabricating missing fields and computes completeness', async () => {
    const db = createDatabaseClient({ dialect: 'sqlite', sqlitePath: ':memory:' });
    await db.migrate();
    setDbForTesting(db);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'resume-test-'));
    const docxPath = path.join(tmpDir, 'synthetic_candidate_resume.docx');
    const doc = new Document({
      sections: [
        {
          children: [
            new Paragraph('Aarav Sharma (Synthetic Test Resume)'),
            new Paragraph('aarav.test@example.com | +91 98765 43210 | Bengaluru, India'),
            new Paragraph('https://github.com/aarav-test'),
            new Paragraph('SKILLS'),
            new Paragraph('Python, TypeScript, React, Flask, PostgreSQL, Docker'),
            new Paragraph('EXPERIENCE'),
            new Paragraph('Software Engineer Intern at DemoTech Labs | 2024 - 2025'),
            new Paragraph('- Built REST APIs with Flask and PostgreSQL serving 10,000 requests/day'),
            new Paragraph('PROJECTS'),
            new Paragraph('Smart Inventory Tracker'),
            new Paragraph('- Implemented React + TypeScript dashboard reducing stock lookup latency by 40%'),
            new Paragraph('EDUCATION'),
            new Paragraph('B.Tech in Computer Science - Demo Institute of Technology (2025) CGPA: 8.6'),
          ],
        },
      ],
    });
    const buf = await Packer.toBuffer(doc);
    await fs.writeFile(docxPath, buf);

    const result = await analyzeResumeFile('test-user-ignored', docxPath).catch(async () => {
      // Create test user so model_execution_logs FK succeeds
      await db.execute(
        `INSERT INTO users (id, email, full_name, hashed_password) VALUES ($1,$2,$3,$4)`,
        ['u1', 'u1@example.com', 'Test', 'hash']
      );
      return analyzeResumeFile('u1', docxPath);
    });

    expect(result.extracted.candidate.email).toBe('aarav.test@example.com');
    expect(result.extracted.skills.programming).toContain('Python');
    expect(result.extracted.skills.frameworks).toContain('React');
    expect(result.extracted.projects.length).toBeGreaterThanOrEqual(1);
    expect(result.analysisMeta.completeness_score).toBeGreaterThanOrEqual(70);

    await fs.rm(tmpDir, { recursive: true, force: true });
    await db.close();
  });

  it('parses job description requirements and computes explainable match with separate eligibility', async () => {
    const db = createDatabaseClient({ dialect: 'sqlite', sqlitePath: ':memory:' });
    await db.migrate();
    await db.execute(
      `INSERT INTO users (id, email, full_name, hashed_password) VALUES ($1,$2,$3,$4)`,
      ['u2', 'u2@example.com', 'Test', 'hash']
    );
    setDbForTesting(db);

    const parsedJob = heuristicParseJobDescription(
      'Senior Backend Engineer (Python / FastAPI)',
      `Responsibilities:
      - Design and build high-throughput REST APIs using FastAPI and PostgreSQL
      - Deploy containerized microservices with Docker and Redis
      Requirements:
      - 4+ years of backend software engineering experience
      - Strong proficiency in Python, FastAPI, PostgreSQL, Docker
      Preferred:
      - Experience with Kubernetes and AWS
      Work mode: Hybrid in Bengaluru`,
      'Bengaluru, India'
    );

    expect(parsedJob.required_skills).toEqual(expect.arrayContaining(['Python', 'FastAPI', 'PostgreSQL', 'Docker']));
    expect(parsedJob.preferred_skills).toEqual(expect.arrayContaining(['Kubernetes', 'AWS']));
    expect(parsedJob.experience_min_years).toBe(4);
    expect(parsedJob.work_mode).toBe('hybrid');

    // Candidate has 1 year experience & Flask (related to FastAPI) -> Eligibility MUST be Ineligible!
    const match = await computeHybridJobMatch(
      'u2',
      {
        candidateId: 'c1',
        fullName: 'Aarav Test',
        location: 'Bengaluru, India',
        summary: 'Backend developer experienced in Python, Flask, PostgreSQL, and Docker.',
        headline: 'Backend Developer',
        totalExperienceYears: 1,
        education: [{ degree: 'B.Tech', field_of_study: 'CS' }],
        experience: [{ title: 'Backend Intern', company: 'DemoTech', highlights: ['Built REST APIs with Flask and PostgreSQL'] }],
        skills: [
          { name: 'Python', evidence_text: 'Built REST APIs' },
          { name: 'Flask', evidence_text: 'Flask service' },
          { name: 'PostgreSQL', evidence_text: 'PostgreSQL queries' },
          { name: 'Docker', evidence_text: 'Docker containers' },
        ],
        projects: [
          {
            name: 'API Gateway',
            description: 'Containerized Python REST API with PostgreSQL',
            technologies: ['Python', 'Flask', 'PostgreSQL', 'Docker'],
            responsibilities: ['Designed REST APIs'],
            outcomes: ['Reduced p95 latency by 30%'],
          },
        ],
        preferences: {
          preferred_titles: ['Backend Engineer', 'Python Developer'],
          preferred_locations: ['Bengaluru'],
          work_modes: ['hybrid', 'remote'],
          employment_types: ['full_time'],
          open_to_relocation: true,
          excluded_companies: [],
          excluded_keywords: [],
          match_weights: DEFAULT_MATCH_WEIGHTS,
        },
      },
      {
        jobId: 'j1',
        companyName: 'Synthetic Corp',
        title: 'Senior Backend Engineer',
        description: 'Build FastAPI services with PostgreSQL and Docker.',
        responsibilities: parsedJob.responsibilities,
        requiredSkills: parsedJob.required_skills,
        preferredSkills: parsedJob.preferred_skills,
        experienceMinYears: 4,
        experienceMaxYears: null,
        experienceRequirement: '4+ years',
        educationRequirement: 'B.Tech',
        employmentType: 'full_time',
        workMode: 'hybrid',
        location: 'Bengaluru',
        publishedAt: new Date().toISOString(),
        discoveredAt: new Date().toISOString(),
      }
    );

    expect(match.matchedSkills).toEqual(expect.arrayContaining(['Python', 'PostgreSQL', 'Docker']));
    expect(match.unverifiedSkills).toContain('FastAPI');
    expect(match.eligibilityStatus).toBe('Ineligible');
    expect(match.eligibilityReasons[0]).toContain('4+ yrs');

    const qa = generateApplicationQuestionAnswers(
      {
        candidateId: 'c1',
        fullName: 'Aarav Test',
        location: 'Bengaluru',
        summary: '',
        headline: 'Backend Developer',
        totalExperienceYears: 1,
        education: [],
        experience: [],
        skills: [{ name: 'Python' }],
        projects: [],
        preferences: {
          preferred_titles: [],
          preferred_locations: [],
          work_modes: [],
          employment_types: [],
          open_to_relocation: true,
          excluded_companies: [],
          excluded_keywords: [],
          match_weights: DEFAULT_MATCH_WEIGHTS,
        },
      },
      {
        jobId: 'j1',
        companyName: 'Synthetic Corp',
        title: 'Backend Engineer',
        description: '',
        responsibilities: [],
        requiredSkills: ['Python'],
        preferredSkills: [],
        experienceMinYears: 1,
        experienceMaxYears: null,
        experienceRequirement: '',
        educationRequirement: '',
        employmentType: 'full_time',
        workMode: 'remote',
        location: 'Remote',
        publishedAt: null,
        discoveredAt: new Date().toISOString(),
      },
      ['Python'],
      ['What is your visa sponsorship status?']
    );

    const salaryQ = qa.find((q) => q.question.toLowerCase().includes('salary'));
    const visaQ = qa.find((q) => q.question.toLowerCase().includes('visa'));
    expect(salaryQ?.needsUserConfirmation).toBe(true);
    expect(visaQ?.needsUserConfirmation).toBe(true);

    await db.close();
  });
});
