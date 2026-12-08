import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { createDatabaseClient, setDbForTesting, type DatabaseClient } from '../../src/database/client';

describe('E2E: Complete 14-Step Candidate Job Seeker & Controlled Application Journey', () => {
  let db: DatabaseClient;
  let app: ReturnType<typeof createApp>;
  let token = '';

  beforeAll(async () => {
    db = createDatabaseClient({ dialect: 'sqlite', sqlitePath: ':memory:' });
    await db.migrate();
    setDbForTesting(db);
    app = createApp();
  });

  afterAll(async () => {
    await db.close();
  });

  it('executes resume upload -> profile approval -> preferences -> discovery -> match -> tailoring -> review & controlled submit -> tracker & Excel export', async () => {
    // 1. Register & authenticate
    const regRes = await request(app).post('/api/v1/auth/register').send({
      email: 'e2e.candidate@example.com',
      password: 'SecureTestPassword123!',
      fullName: 'Priya Nair (Test)',
    });
    expect(regRes.status).toBe(201);
    token = regRes.body.token;
    const authHeader = { Authorization: `Bearer ${token}` };

    // 2. Upload synthetic resume (TXT)
    const syntheticResume = [
      'Priya Nair',
      'priya.nair.test@example.com | +91 99887 76655 | Bengaluru, India',
      'https://github.com/priya-test | https://linkedin.com/in/priya-test',
      '',
      'SUMMARY',
      'Full Stack Software Engineer with 2 years of experience building TypeScript, React, Node.js, Express.js, and PostgreSQL applications.',
      '',
      'SKILLS',
      'TypeScript, JavaScript, Python, React, Express.js, Node.js, PostgreSQL, Docker, Git, Vitest',
      '',
      'EXPERIENCE',
      'Software Engineer at TestWorks Systems | 2024 - Present',
      '- Engineered React + Express.js analytics workflows and PostgreSQL queries',
      '- Automated CI tests with Vitest and Docker',
      '',
      'PROJECTS',
      'Job Workflow Engine',
      '- Built TypeScript API and React UI reducing manual triage time by 45%',
      '',
      'EDUCATION',
      'B.Tech Computer Science - Test Engineering College (2024) CGPA: 8.8',
    ].join('\n');

    const uploadRes = await request(app)
      .post('/api/v1/resumes/upload')
      .set(authHeader)
      .field('version_label', 'v1-fullstack')
      .attach('file', Buffer.from(syntheticResume, 'utf-8'), 'priya_synthetic_resume.txt');
    expect(uploadRes.status).toBe(201);
    const resumeId = uploadRes.body.resume.id;
    expect(uploadRes.body.resume.extracted_json.skills.frameworks).toEqual(
      expect.arrayContaining(['React', 'Express.js'])
    );

    // 3. Review, edit & approve extracted resume into candidate profile
    const extracted = uploadRes.body.resume.extracted_json;
    extracted.total_experience_years = 2;
    const approveResumeRes = await request(app)
      .put(`/api/v1/resumes/${resumeId}/profile`)
      .set(authHeader)
      .send({ extracted_json: extracted, approve: true, set_primary: true });
    expect(approveResumeRes.status).toBe(200);
    expect(approveResumeRes.body.resume.is_approved).toBe(true);

    // 4. Configure job preferences & target role profile
    const prefsRes = await request(app)
      .put('/api/v1/candidate/preferences')
      .set(authHeader)
      .send({
        preferred_titles: ['Full Stack Engineer', 'Backend Engineer'],
        preferred_locations: ['Bengaluru', 'Remote'],
        work_modes: ['remote', 'hybrid'],
        min_salary: 1200000,
      });
    expect(prefsRes.status).toBe(200);

    const roleRes = await request(app)
      .post('/api/v1/candidate/target-roles')
      .set(authHeader)
      .send({
        role_name: 'Full Stack TypeScript Engineer',
        priority_skills: ['TypeScript', 'React', 'Express.js', 'PostgreSQL'],
      });
    expect(roleRes.status).toBe(201);

    // 5. Add synthetic job vacancies & run matching
    const job1Res = await request(app)
      .post('/api/v1/jobs/manual')
      .set(authHeader)
      .send({
        company_name: 'Acme Cloud (Synthetic Test)',
        title: 'Full Stack Engineer',
        location: 'Bengaluru, India (Hybrid)',
        work_mode: 'hybrid',
        application_url: 'https://example.com/jobs/acme-fullstack',
        description: `Responsibilities:
        - Build TypeScript, React, Express.js, and PostgreSQL web applications
        - Write automated tests using Vitest and deploy with Docker
        Requirements:
        - 1+ years of experience with React, TypeScript, Express.js, PostgreSQL, Docker`,
      });
    expect(job1Res.status).toBe(201);
    const jobId = job1Res.body.job.id;
    expect(job1Res.body.match.match_score).toBeGreaterThanOrEqual(75);
    expect(job1Res.body.match.eligibility_status).toBe('Eligible');

    // 6. Ranked matches endpoint
    const matchesRes = await request(app).get('/api/v1/matches').set(authHeader);
    expect(matchesRes.status).toBe(200);
    expect(matchesRes.body.items.length).toBe(1);

    // 7. Create application & attach uploaded resume, cover letter, and Q&A (no DOCX tailored resume generated)
    const appCreateRes = await request(app)
      .post('/api/v1/applications')
      .set(authHeader)
      .send({ job_id: jobId, status: 'Saved' });
    expect(appCreateRes.status).toBe(201);
    const applicationId = appCreateRes.body.application.id;

    const prepRes = await request(app)
      .post(`/api/v1/applications/${applicationId}/prepare`)
      .set(authHeader)
      .send({ custom_questions: ['Why Acme Cloud?'] });
    expect(prepRes.status).toBe(200);
    expect(prepRes.body.resumeDocument).toBeUndefined();
    expect(prepRes.body.uploadedResume.id).toBe(resumeId);
    expect(prepRes.body.application.resume_version_id).toBe(resumeId);
    expect(prepRes.body.coverLetterDocument.doc_type).toBe('cover_letter');
    expect(prepRes.body.answers.length).toBeGreaterThanOrEqual(5);

    const disabledTailorRes = await request(app)
      .post('/api/v1/documents/resume')
      .set(authHeader)
      .send({ job_id: jobId, application_id: applicationId });
    expect(disabledTailorRes.status).toBe(404);

    // 7b. Upload an updated resume and verify it can be downloaded and attached
    const updatedUploadRes = await request(app)
      .post('/api/v1/resumes/upload')
      .set(authHeader)
      .field('version_label', 'v2-updated')
      .field('set_primary', 'true')
      .attach('file', Buffer.from(syntheticResume + '\nUpdated v2', 'utf-8'), 'priya_updated_resume.txt');
    expect(updatedUploadRes.status).toBe(201);
    expect(updatedUploadRes.body.resume.is_primary).toBe(true);
    const downloadUpdatedRes = await request(app)
      .get(`/api/v1/resumes/${updatedUploadRes.body.resume.id}/download`)
      .set(authHeader);
    expect(downloadUpdatedRes.status).toBe(200);
    expect(downloadUpdatedRes.text).toContain('Updated v2');

    // 8. Verify submission is BLOCKED before explicit approval!
    const blockedSubmitRes = await request(app)
      .post(`/api/v1/applications/${applicationId}/submit`)
      .set(authHeader)
      .send({ submission_mode: 'user_confirmed_external', user_confirmed: true });
    expect(blockedSubmitRes.status).toBe(403);

    // 9. Review & approve application
    const approveAppRes = await request(app)
      .post(`/api/v1/applications/${applicationId}/approve`)
      .set(authHeader)
      .send({ confirm_answers_reviewed: true });
    expect(approveAppRes.status).toBe(200);
    expect(approveAppRes.body.application.review_approved).toBe(true);

    // 10. Submit with explicit user confirmation & verify duplicate submission is blocked
    const submitRes = await request(app)
      .post(`/api/v1/applications/${applicationId}/submit`)
      .set(authHeader)
      .send({
        submission_mode: 'user_confirmed_external',
        user_confirmed: true,
        follow_up_days: 7,
      });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.application.status).toBe('Applied');
    expect(submitRes.body.application.events.length).toBeGreaterThanOrEqual(4);

    const dupSubmitRes = await request(app)
      .post(`/api/v1/applications/${applicationId}/submit`)
      .set(authHeader)
      .send({ submission_mode: 'user_confirmed_external', user_confirmed: true });
    expect(dupSubmitRes.status).toBe(409);

    // 11. Check analytics & Excel export
    const analyticsRes = await request(app).get('/api/v1/analytics/overview').set(authHeader);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.kpis.applications_submitted).toBe(1);

    const xlsxRes = await request(app).get('/api/v1/export/jobs.xlsx').set(authHeader);
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers['content-type']).toContain('spreadsheetml.sheet');
  });
});
