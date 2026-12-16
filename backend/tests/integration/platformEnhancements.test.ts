import nodemailer from 'nodemailer';
import pdfParse from 'pdf-parse';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { generateSemanticEmbeddingForUser } from '../../src/ai/embeddings';
import { createDatabaseClient, setDbForTesting } from '../../src/database/client';
import { expirePastDeadlineJobs, isEntryLevel0To2YearsJob, isFresherJob } from '../../src/services/discoveryService';

describe('Integration: Watchlist UI, Resume Studio, HR Queue, Follow-ups, Embeddings, Roadmap & Interview Prep', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('supports custom watchlist, 0-2yr filter, deadline expiry, multi-template PDF Resume Studio, HR queue, follow-ups, embeddings, roadmap, and interview prep', async () => {
    const db = createDatabaseClient({ dialect: 'sqlite', sqlitePath: ':memory:' });
    await db.migrate();
    setDbForTesting(db);
    const app = createApp();

    const regRes = await request(app).post('/api/v1/auth/register').send({
      email: 'enhancements.test@example.com',
      password: 'StrongPassword123!',
      fullName: 'Arjun Menon',
    });
    expect(regRes.status).toBe(201);
    const authHeader = { Authorization: `Bearer ${regRes.body.token}` };
    const userId = regRes.body.user.id as string;

    // Seed verified candidate profile with skills + project
    await request(app)
      .put('/api/v1/candidate/profile')
      .set(authHeader)
      .send({
        full_name: 'Arjun Menon',
        email: 'arjun.test@example.com',
        headline: 'Full Stack Developer',
        summary: 'Developer building TypeScript, React, and Node.js apps.',
        total_experience_years: 0.5,
        is_verified: true,
        skills: [
          { name: 'TypeScript', category: 'programming', evidence_text: 'Built REST API' },
          { name: 'React', category: 'frameworks', evidence_text: 'Built SPA' },
        ],
        projects: [
          {
            name: 'Campus Tracker',
            description: 'Job board aggregator in React and TypeScript',
            technologies: ['React', 'TypeScript', 'SQLite'],
            responsibilities: ['Built frontend UI'],
            outcomes: ['Used by 120 students'],
          },
        ],
      });

    // 1. Watchlist custom add, toggle & delete + 0-2 yr filter + deadline expiry
    const wlAddRes = await request(app)
      .post('/api/v1/sources/watchlist')
      .set(authHeader)
      .send({
        name: 'Kochi Small Labs',
        region: 'Small Startup',
        state_hub: 'Kerala - Kochi',
        connector_type: 'workable',
        config: { accountSlug: 'kochi-small-labs', companyName: 'Kochi Small Labs' },
      });
    expect(wlAddRes.status).toBe(201);
    const customId = wlAddRes.body.item.id;

    const toggleRes = await request(app)
      .put(`/api/v1/sources/watchlist/${customId}/toggle`)
      .set(authHeader)
      .send({ is_enabled: false });
    expect(toggleRes.status).toBe(200);
    expect(toggleRes.body.item.is_enabled).toBe(false);

    const delWlRes = await request(app).delete(`/api/v1/sources/watchlist/${customId}`).set(authHeader);
    expect(delWlRes.status).toBe(200);

    const job02 = {
      title: 'Software Engineer I',
      description: 'Looking for 1-2 years experience in TypeScript and Docker.',
      experience_min_years: 1.5,
      experience_requirement: '1-2 years',
      employment_type: 'full_time',
    };
    expect(isFresherJob(job02)).toBe(false);
    expect(isEntryLevel0To2YearsJob(job02)).toBe(true);

    // 2. Multi-template Resume Studio -> PDF export + save into Resume Manager
    const tplRes = await request(app).get('/api/v1/resume-studio/templates').set(authHeader);
    expect(tplRes.status).toBe(200);
    expect(tplRes.body.templates.length).toBe(4);

    const draftRes = await request(app)
      .post('/api/v1/resume-studio/drafts')
      .set(authHeader)
      .send({ template_id: 'fresher-projects', title: 'Arjun Fresher Resume' });
    expect(draftRes.status).toBe(201);
    expect(draftRes.body.draft.html_preview).toContain('Campus Tracker');
    const draftId = draftRes.body.draft.id as string;

    const pdfRes = await request(app)
      .get(`/api/v1/resume-studio/drafts/${draftId}/pdf`)
      .set(authHeader)
      .buffer(true)
      .parse((res, callback) => {
        res.setEncoding('binary');
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => callback(null, Buffer.from(raw, 'binary')));
      });
    expect(pdfRes.status).toBe(200);
    const parsedPdf = await pdfParse(Uint8Array.from(pdfRes.body as Buffer) as unknown as Buffer);
    expect(parsedPdf.text).toContain('Arjun Menon');
    expect(parsedPdf.text).toContain('Campus Tracker');

    const saveAsResumeRes = await request(app)
      .post(`/api/v1/resume-studio/drafts/${draftId}/save-as-resume`)
      .set(authHeader)
      .send({ set_primary: true });
    expect(saveAsResumeRes.status).toBe(200);
    expect(saveAsResumeRes.body.resume.original_filename).toMatch(/\.pdf$/);
    expect(saveAsResumeRes.body.resume.is_primary).toBe(true);
    expect(saveAsResumeRes.body.resume.raw_text).toContain('Arjun Menon');

    // 3. Create jobs (one with HR email & missing skills Docker/Redis; one past deadline)
    const hrJobRes = await request(app)
      .post('/api/v1/jobs/manual')
      .set(authHeader)
      .send({
        company_name: 'Infopark Startups Pvt Ltd',
        title: 'Junior Full Stack Developer',
        location: 'Infopark Kochi, Kerala',
        description: 'Require TypeScript, React, Docker, and Redis for web application development.',
      });
    expect(hrJobRes.status).toBe(201);
    const hrJobId = hrJobRes.body.job.id as string;
    await db.execute(`UPDATE jobs SET contact_email = $1 WHERE id = $2`, ['hr@infoparkstartups.example.com', hrJobId]);

    const pastJobRes = await request(app)
      .post('/api/v1/jobs/manual')
      .set(authHeader)
      .send({
        company_name: 'Closed Park Co',
        title: 'Python Trainee',
        location: 'Technopark Trivandrum',
        description: 'Python and SQL developer role.',
      });
    await db.execute(`UPDATE jobs SET application_deadline = $1 WHERE id = $2`, [
      '2020-01-01T00:00:00.000Z',
      pastJobRes.body.job.id,
    ]);
    const expiredCount = await expirePastDeadlineJobs(userId);
    expect(expiredCount).toBe(1);

    // 4. Analytics Skill-Gaps Roadmap
    const roadmapRes = await request(app).get('/api/v1/analytics/skill-gaps-roadmap').set(authHeader);
    expect(roadmapRes.status).toBe(200);
    expect(roadmapRes.body.gaps.some((g: { skill: string }) => /docker/i.test(g.skill))).toBe(true);

    // 5. HR Email Queue + Batch Prepare + Interview Prep + Follow-Up Draft & SMTP Send
    const queueRes = await request(app).get('/api/v1/applications/hr-email-queue').set(authHeader);
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.items.length).toBe(1);
    expect(queueRes.body.items[0].contactEmail).toBe('hr@infoparkstartups.example.com');

    const batchRes = await request(app)
      .post('/api/v1/applications/batch-prepare-emails')
      .set(authHeader)
      .send({ job_ids: [hrJobId] });
    expect(batchRes.status).toBe(200);
    expect(batchRes.body.preparedCount).toBe(1);
    const appId = batchRes.body.items[0].applicationId as string;

    const prepRes = await request(app).post(`/api/v1/applications/${appId}/interview-prep`).set(authHeader);
    expect(prepRes.status).toBe(200);
    expect(prepRes.body.items.length).toBeGreaterThanOrEqual(3);
    expect(prepRes.body.items.some((q: { category: string }) => q.category === 'Project Deep Dive')).toBe(true);

    // Approve & mark applied so follow-up works end-to-end
    await request(app).post(`/api/v1/applications/${appId}/approve`).set(authHeader).send({ confirm_answers_reviewed: true });
    await request(app)
      .post(`/api/v1/applications/${appId}/submit`)
      .set(authHeader)
      .send({ submission_mode: 'user_confirmed_external', user_confirmed: true });

    const followUpRes = await request(app).post(`/api/v1/applications/${appId}/follow-up-draft`).set(authHeader);
    expect(followUpRes.status).toBe(200);
    expect(followUpRes.body.draft.to).toBe('hr@infoparkstartups.example.com');
    expect(followUpRes.body.draft.body).toContain('Infopark Startups Pvt Ltd');

    await request(app)
      .put('/api/v1/settings/smtp')
      .set(authHeader)
      .send({
        smtp_host: 'smtp.gmail.com',
        smtp_port: 465,
        smtp_secure: true,
        smtp_user: 'arjun.test@example.com',
        smtp_pass: 'abcd efgh ijkl mnop',
      });

    const sendMailMock = vi.fn().mockResolvedValue({ messageId: '<fu-1@example.com>' });
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: sendMailMock,
      verify: vi.fn().mockResolvedValue(true),
    } as never);

    const sentFollowUp = await request(app)
      .post(`/api/v1/applications/${appId}/send-follow-up`)
      .set(authHeader)
      .send({
        to: 'hr@infoparkstartups.example.com',
        subject: followUpRes.body.draft.subject,
        body: followUpRes.body.draft.body,
        user_confirmed: true,
      });
    expect(sentFollowUp.status).toBe(200);
    expect(sendMailMock).toHaveBeenCalledTimes(1);

    // 6. Semantic Embeddings external provider path + fallback verification
    await request(app)
      .put('/api/v1/settings/ai-providers')
      .set(authHeader)
      .send({ provider: 'openai', base_url: 'https://emb-proxy.example.com/v1', api_key: 'sk-emb-test' });
    await request(app)
      .put('/api/v1/ai/configuration')
      .set(authHeader)
      .send({ task_name: 'embeddings', provider: 'openai', model_name: 'text-embedding-3-small', is_enabled: true });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ data: [{ embedding: [3, 4, 0, 0] }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const embOut = await generateSemanticEmbeddingForUser(userId, 'React TypeScript Developer');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(embOut.provider).toBe('openai');
    expect(embOut.usedFallback).toBe(false);
    expect(embOut.vector).toEqual([0.6, 0.8, 0, 0]);

    // 7. Mark a new job post as Already Applied and verify exclude_applied hides it from discovery & matches
    const extraJobRes = await request(app)
      .post('/api/v1/jobs/manual')
      .set(authHeader)
      .send({
        company_name: 'Kochi AI Labs',
        title: 'Associate Backend Developer',
        location: 'Kochi, Kerala',
        description: 'Build TypeScript and Node.js APIs.',
      });
    expect(extraJobRes.status).toBe(201);
    const extraJobId = extraJobRes.body.job.id as string;

    const markAppliedRes = await request(app)
      .post(`/api/v1/jobs/${extraJobId}/mark-applied`)
      .set(authHeader)
      .send({ notes: 'Applied directly on company site' });
    expect(markAppliedRes.status).toBe(200);
    expect(markAppliedRes.body.application.status).toBe('Applied');

    const hiddenJobsRes = await request(app).get('/api/v1/jobs?exclude_applied=true').set(authHeader);
    expect(hiddenJobsRes.status).toBe(200);
    expect(hiddenJobsRes.body.items.some((j: { id: string }) => j.id === extraJobId)).toBe(false);

    const hiddenMatchesRes = await request(app).get('/api/v1/matches?exclude_applied=true').set(authHeader);
    expect(hiddenMatchesRes.status).toBe(200);
    expect(hiddenMatchesRes.body.items.some((m: { job_id: string }) => m.job_id === extraJobId)).toBe(false);

    const allJobsRes = await request(app).get('/api/v1/jobs').set(authHeader);
    expect(allJobsRes.body.items.some((j: { id: string }) => j.id === extraJobId)).toBe(true);

    // 8. Parse, sync, and upload Startup Launch Leads into Discovery & Batch HR Email Queue
    const { parseStartupLeadsText } = await import('../../src/services/startupLeadsService');
    const parsedLeads = parseStartupLeadsText(`
      AlphaDevAI alphadevai.io hello@alphadevai.io General AI coding assistant platform for engineering teams
      BlockedPrivacy blocked.io privacy@blocked.io Privacy / legal Privacy compliance software tool for enterprise teams
    `);
    expect(parsedLeads).toHaveLength(1);
    expect(parsedLeads[0]?.startup).toBe('AlphaDevAI');
    expect(parsedLeads[0]?.contactEmail).toBe('hello@alphadevai.io');

    const syncLeadsRes = await request(app).post('/api/v1/jobs/sync-startup-leads').set(authHeader);
    expect(syncLeadsRes.status).toBe(200);
    expect(syncLeadsRes.body.totalLeads).toBeGreaterThanOrEqual(30);
    expect(syncLeadsRes.body.created).toBeGreaterThanOrEqual(30);

    const csvLeads = [
      'Date,Company,Category,Description,Website,Contact Email,Email Type',
      '12/11/2026,BetaCloud Labs,AI,Developer cloud APIs,https://betacloud.dev,founders@betacloud.dev,Founder',
      '12/11/2026,SkipLegal Co,SaaS,Skip legal email,https://skiplegal.dev,legal@skiplegal.dev,Privacy / legal',
    ].join('\n');

    const uploadLeadsRes = await request(app)
      .post('/api/v1/jobs/import-leads')
      .set(authHeader)
      .attach('file', Buffer.from(csvLeads, 'utf8'), 'leads.csv');
    expect(uploadLeadsRes.status).toBe(201);
    expect(uploadLeadsRes.body.totalLeads).toBe(1);
    expect(uploadLeadsRes.body.created).toBe(1);

    const leadsFilterRes = await request(app).get('/api/v1/jobs?source=startup_leads').set(authHeader);
    expect(leadsFilterRes.status).toBe(200);
    expect(leadsFilterRes.body.items.some((j: { company_name: string }) => j.company_name === 'BetaCloud Labs')).toBe(
      true
    );

    const hrQueueRes = await request(app).get('/api/v1/applications/hr-email-queue?limit=100').set(authHeader);
    expect(hrQueueRes.status).toBe(200);
    expect(
      hrQueueRes.body.items.some(
        (item: { companyName: string; contactEmail: string | null }) =>
          item.companyName === 'BetaCloud Labs' && item.contactEmail === 'founders@betacloud.dev'
      )
    ).toBe(true);

    // 9. Parse & sync Hyderabad Job Sheet PDF rows + verify job_sheet source filter
    const { parseJobSheetRows } = await import('../../src/services/startupLeadsService');
    const parsedSheet = parseJobSheetRows(
      [
        'FiniteHRConsultingWeb DeveloperSoftware engineeringEntry levelApply →17 Nov 2026',
        'HighRadiusSenior Web DeveloperSoftware engineeringSeniorApply →1 Dec 2026',
      ].join('\n'),
      [
        'https://irisjobs.live/job/F-web-developer-svevnt?utm_campaign=hyderabad-sheet',
        'https://irisjobs.live/job/H-senior-web-developer-xyz?utm_campaign=hyderabad-sheet',
      ]
    );
    expect(parsedSheet).toHaveLength(1);
    expect(parsedSheet[0]?.company).toBe('FiniteHRConsulting');
    expect(parsedSheet[0]?.title).toBe('Web Developer');

    const sheetFilterRes = await request(app).get('/api/v1/jobs?source=job_sheet').set(authHeader);
    expect(sheetFilterRes.status).toBe(200);
    expect(sheetFilterRes.body.items.some((j: { company_name: string }) => j.company_name === 'FiniteHRConsulting')).toBe(
      true
    );

    // 10. Easy Apply Copilot screening answers generation with confirmation guardrails
    const sheetJobId = sheetFilterRes.body.items[0].id as string;
    const appCreateRes = await request(app).post('/api/v1/applications').set(authHeader).send({ job_id: sheetJobId });
    expect(appCreateRes.status).toBe(201);
    const createdAppId = appCreateRes.body.application.id as string;

    const easyApplyRes = await request(app)
      .post(`/api/v1/applications/${createdAppId}/prepare`)
      .set(authHeader)
      .send({
        custom_questions: [
          'What is your expected CTC in INR?',
          'Briefly explain why you want this engineering role.',
        ],
      });
    expect(easyApplyRes.status).toBe(200);
    expect(Array.isArray(easyApplyRes.body.answers)).toBe(true);
    const ctcAnswer = (easyApplyRes.body.answers as Array<{ question: string; needsUserConfirmation: boolean }>).find(
      (a) => a.question.includes('CTC')
    );
    expect(ctcAnswer?.needsUserConfirmation).toBe(true);

    await db.close();
  });
});
