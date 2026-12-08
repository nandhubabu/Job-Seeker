import nodemailer from 'nodemailer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMPANY_CAREER_WATCHLIST } from '../../src/config/companyWatchlist';
import { stripHtml } from '../../src/connectors/base';
import { HimalayasConnector } from '../../src/connectors/himalayas';
import { InfoparkConnector } from '../../src/connectors/infopark';
import { JobicyConnector } from '../../src/connectors/jobicy';
import { RemoteOKConnector } from '../../src/connectors/remoteok';
import { SmartRecruitersConnector } from '../../src/connectors/smartrecruiters';
import { TechnoparkConnector } from '../../src/connectors/technopark';
import { WeWorkRemotelyConnector } from '../../src/connectors/weworkremotely';
import { WorkableConnector } from '../../src/connectors/workable';
import { createDatabaseClient, setDbForTesting } from '../../src/database/client';
import { approveApplicationForSubmission, createApplication } from '../../src/services/applicationService';
import { registerUser } from '../../src/services/authService';
import {
  ingestNormalizedJob,
  isEligibleGeographyAndRemote,
  isFresherJob,
  isSoftwareDeveloperJob,
} from '../../src/services/discoveryService';
import { buildApplicationEmailDraft, saveSmtpSettings, sendApplicationEmail } from '../../src/services/emailService';
import { createResumeRecord, replaceResumeFile } from '../../src/services/resumeService';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

describe('Unit: Kerala IT Park Connectors, Fresher/Dev Filters & Email Application Workflow', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('filters strictly for fresher software developer roles and excludes business development / HR / sales', () => {
    expect(
      isFresherJob({
        title: 'Python Developer Trainee',
        description: 'Open to freshers and 2025/2026 graduates',
        experience_min_years: 0,
        experience_requirement: 'Freshers',
        employment_type: 'trainee',
      })
    ).toBe(true);

    expect(
      isSoftwareDeveloperJob({
        title: 'Python Developer Trainee',
        description: 'Build Python APIs and SQL databases',
        required_skills: ['Python', 'SQL'],
      })
    ).toBe(true);

    expect(
      isSoftwareDeveloperJob({
        title: 'Business Development Associate',
        description: 'Lead generation and B2B client outreach',
        required_skills: [],
      })
    ).toBe(false);

    expect(
      isSoftwareDeveloperJob({
        title: 'Digital Marketing Intern',
        description: 'Social media & SEO',
        required_skills: [],
      })
    ).toBe(false);

    expect(
      isFresherJob({
        title: 'Senior Backend Engineer',
        description: 'Requires 4+ years of Python experience',
        experience_min_years: 4,
        experience_requirement: '4+ years',
        employment_type: 'full_time',
      })
    ).toBe(false);
  });

  it('normalizes Technopark job payload with HR contactEmail', () => {
    const tp = new TechnoparkConnector();
    const norm = tp.normalize(
      {
        id: 34691,
        job_title: 'python developer trainee',
        posted_date: '2026-12-07',
        closing_date: '2026-12-20',
        company: { company: 'Foxdale Systems (Test)', logo: '/storage/images/logo.png' },
      },
      {
        jobListing: {
          id: 34691,
          job_title: 'python developer trainee',
          job_description: '<p>Entry level Python trainee role.</p>',
          preferred_skills: '<ul><li>Python</li><li>SQL</li></ul>',
          contact_email: 'hr@foxdale.example.com',
        },
      }
    );
    expect(norm.sourceName).toBe('technopark');
    expect(norm.employmentType).toBe('trainee');
    expect(norm.contactEmail).toBe('hr@foxdale.example.com');
    expect(new InfoparkConnector().connectorType).toBe('infopark');
  });

  it('builds HR email draft with uploaded resume attachment and enforces approval gate before SMTP send', async () => {
    const db = createDatabaseClient({ dialect: 'sqlite', sqlitePath: ':memory:' });
    await db.migrate();
    setDbForTesting(db);

    const { user } = await registerUser({
      email: 'mailer.test@example.com',
      password: 'StrongPassword123!',
      fullName: 'Mailer Candidate',
    });

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mail-resume-'));
    const resumePath = path.join(tmpDir, 'Mailer_Resume.txt');
    await fs.writeFile(resumePath, 'Mailer Candidate\nPython, React, PostgreSQL\nmailer.test@example.com', 'utf-8');
    const resumeRecord = await createResumeRecord({
      userId: user.id,
      versionLabel: 'v1',
      originalFilename: 'Mailer_Resume.txt',
      storedPath: resumePath,
      mimeType: 'text/plain',
      fileSizeBytes: 64,
    });

    const ingested = await ingestNormalizedJob(
      user.id,
      {
        externalId: 'tp-99',
        companyName: 'TestPark Software',
        companyWebsite: '',
        companyLogoUrl: '',
        title: 'Python Developer Trainee',
        description: 'Looking for fresher Python developers.',
        location: 'Technopark, Trivandrum',
        country: 'IN',
        workMode: 'onsite',
        employmentType: 'trainee',
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: 'INR',
        salaryText: '',
        publishedAt: null,
        applicationDeadline: null,
        sourceName: 'technopark',
        sourceUrl: 'https://technopark.in/job-details/99',
        applicationUrl: 'https://technopark.in/job-details/99',
        careerPageUrl: 'https://technopark.in/job-search',
        contactEmail: 'hr@testpark.example.com',
        rawPayload: {},
      },
      null,
      { isSynthetic: true }
    );

    const app = await createApplication(user.id, { job_id: ingested.job.id, status: 'Saved' });
    const draft = await buildApplicationEmailDraft(user.id, app.id, { attachmentType: 'uploaded_resume' });
    expect(draft.to).toBe('hr@testpark.example.com');
    expect(draft.attachmentFilename).toBe('Mailer_Resume.txt');
    expect(draft.mailtoUrl).toContain('mailto:hr%40testpark.example.com');

    await saveSmtpSettings(user.id, {
      smtp_host: 'smtp.gmail.com',
      smtp_port: 465,
      smtp_secure: true,
      smtp_user: 'mailer.test@example.com',
      smtp_pass: 'abcd efgh ijkl mnop',
    });

    // Must block before review_approved
    await expect(
      sendApplicationEmail(user.id, app.id, {
        to: draft.to,
        subject: draft.subject,
        body: draft.body,
        user_confirmed: true,
      })
    ).rejects.toThrow(/review and approve/i);

    const updatedResumePath = path.join(tmpDir, 'Mailer_Resume_v2.txt');
    await fs.writeFile(updatedResumePath, 'Mailer Candidate\nPython, React, FastAPI\nmailer.test@example.com', 'utf-8');
    await replaceResumeFile(user.id, resumeRecord.id, {
      versionLabel: 'v2-updated',
      originalFilename: 'Mailer_Resume_v2.txt',
      storedPath: updatedResumePath,
      mimeType: 'text/plain',
      fileSizeBytes: 72,
    });

    const refreshedDraft = await buildApplicationEmailDraft(user.id, app.id, { attachmentType: 'uploaded_resume' });
    expect(refreshedDraft.attachmentFilename).toBe('Mailer_Resume_v2.txt');

    await approveApplicationForSubmission(user.id, app.id, true);

    const sendMailMock = vi.fn().mockResolvedValue({ messageId: '<msg-123@example.com>' });
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: sendMailMock,
      verify: vi.fn().mockResolvedValue(true),
    } as never);

    const sent = await sendApplicationEmail(user.id, app.id, {
      to: refreshedDraft.to,
      subject: refreshedDraft.subject,
      body: refreshedDraft.body,
      attachment_type: 'uploaded_resume',
      user_confirmed: true,
    });

    expect(sendMailMock).toHaveBeenCalledTimes(1);
    expect(sent.application.status).toBe('Applied');
    expect(sent.attachmentFilename).toBe('Mailer_Resume_v2.txt');
    expect(sent.application.events?.some((e) => e.event_type === 'email_sent')).toBe(true);

    await fs.rm(tmpDir, { recursive: true, force: true });
    await db.close();
  });

  it('strips double-escaped HTML templates and normalizes Himalayas, Jobicy, and Company Watchlist', () => {
    const doubleEscaped =
      '&amp;lt;div class=&quot;content-intro&quot;&amp;gt;&amp;lt;p&amp;gt;Build APIs &amp;amp; UI&amp;lt;/p&amp;gt;&amp;lt;ul&amp;gt;&amp;lt;li&amp;gt;Python&amp;lt;/li&amp;gt;&amp;lt;/ul&amp;gt;&amp;lt;/div&amp;gt; {{template_var}}';
    const cleaned = stripHtml(doubleEscaped);
    expect(cleaned).not.toContain('<div');
    expect(cleaned).not.toContain('<p>');
    expect(cleaned).not.toContain('{{template_var}}');
    expect(cleaned).toContain('Build APIs & UI');
    expect(cleaned).toContain('- Python');

    const him = new HimalayasConnector().normalize({
      guid: 'him-1',
      title: 'Junior Backend Developer',
      companyName: 'RemoteTech',
      description: '<p>Entry level Node.js role</p>',
      seniority: ['Entry-level'],
      locationRestrictions: ['Worldwide'],
      applicationLink: 'https://example.com/him-1',
    });
    expect(him.workMode).toBe('remote');
    expect(him.sourceName).toBe('himalayas');

    const jobicy = new JobicyConnector().normalize({
      id: 22,
      url: 'https://example.com/j-22',
      jobTitle: 'Junior Python Engineer',
      companyName: 'GlobalCo',
      jobGeo: 'Anywhere',
      jobLevel: 'Junior',
      jobDescription: '<p>Python &amp; React</p>',
    });
    expect(jobicy.workMode).toBe('remote');
    expect(jobicy.sourceName).toBe('jobicy');

    expect(COMPANY_CAREER_WATCHLIST.length).toBeGreaterThanOrEqual(60);
    expect(COMPANY_CAREER_WATCHLIST.some((c) => c.region === 'Small Startup')).toBe(true);
    expect(COMPANY_CAREER_WATCHLIST.some((c) => c.region === 'India Tech Parks')).toBe(true);
    expect(COMPANY_CAREER_WATCHLIST.some((c) => c.region === 'India Startup')).toBe(true);
    expect(COMPANY_CAREER_WATCHLIST.some((c) => c.region === 'Global Remote')).toBe(true);
    expect(COMPANY_CAREER_WATCHLIST.some((c) => c.region === 'Kerala IT Park')).toBe(true);
    expect(COMPANY_CAREER_WATCHLIST.some((c) => c.connector_type === 'workable')).toBe(true);
    expect(COMPANY_CAREER_WATCHLIST.some((c) => c.connector_type === 'cyberpark')).toBe(true);
    expect(COMPANY_CAREER_WATCHLIST.some((c) => c.connector_type === 'remoteok')).toBe(true);
    expect(COMPANY_CAREER_WATCHLIST.some((c) => c.connector_type === 'smartrecruiters')).toBe(true);
    expect(COMPANY_CAREER_WATCHLIST.some((c) => c.connector_type === 'weworkremotely')).toBe(true);

    const sr = new SmartRecruitersConnector().normalize(
      {
        id: 'sr-1',
        name: 'Junior Backend Developer',
        location: { city: 'Chennai', region: 'TN', country: 'in', remote: false, hybrid: true, fullLocation: 'Chennai, TN, India' },
      },
      'Sutherland',
      'Sutherland'
    );
    expect(sr.country).toBe('IN');
    expect(sr.workMode).toBe('hybrid');

    const wwr = new WeWorkRemotelyConnector().normalize({
      guid: 'wwr-1',
      rawTitle: 'RemoteCorp: Junior Node.js Engineer',
      region: 'Anywhere',
      link: 'https://weworkremotely.com/remote-jobs/1',
      description: '<p>TypeScript backend</p>',
    });
    expect(wwr.companyName).toBe('RemoteCorp');
    expect(wwr.title).toBe('Junior Node.js Engineer');
    expect(wwr.workMode).toBe('remote');

    // Out-of-India jobs allowed ONLY if fully remote and not locked to a foreign country
    expect(isEligibleGeographyAndRemote({ location: 'Pune, Maharashtra, India', workMode: 'onsite' })).toBe(true);
    expect(isEligibleGeographyAndRemote({ location: 'Chennai, India', country: 'IN', workMode: 'hybrid' })).toBe(true);
    expect(isEligibleGeographyAndRemote({ location: 'San Francisco, CA', country: 'US', workMode: 'onsite' })).toBe(false);
    expect(isEligibleGeographyAndRemote({ location: 'London, UK', country: 'GB', workMode: 'hybrid' })).toBe(false);
    expect(isEligibleGeographyAndRemote({ location: 'US Only', country: 'US', workMode: 'remote' })).toBe(false);
    expect(isEligibleGeographyAndRemote({ location: 'Remote (Worldwide)', workMode: 'remote' })).toBe(true);
    expect(isEligibleGeographyAndRemote({ location: 'Anywhere', workMode: 'remote' })).toBe(true);

    const workable = new WorkableConnector().normalize(
      {
        shortcode: 'WK-101',
        title: 'Junior Full Stack Engineer',
        telecommuting: false,
        city: 'Bengaluru',
        state: 'Karnataka',
        country: 'India',
        description: '<p>Build Node.js &amp; React web apps</p>',
        url: 'https://apply.workable.com/j/WK-101',
        application_url: 'https://apply.workable.com/j/WK-101/apply',
      },
      'virallens',
      'Virallens'
    );
    expect(workable.companyName).toBe('Virallens');
    expect(workable.location).toContain('Bengaluru');
    expect(workable.description).toContain('Build Node.js & React web apps');

    const rok = new RemoteOKConnector().normalize({
      id: 'rok-42',
      company: 'SmallCloud AI',
      position: 'Junior Python Engineer',
      tags: ['python', 'fastapi'],
      description: '<p>Entry-level API development</p>',
      salary_min: 45000,
      salary_max: 65000,
      apply_url: 'https://remoteok.com/l/rok-42',
    });
    expect(rok.sourceName).toBe('remoteok');
    expect(rok.workMode).toBe('remote');
    expect(rok.salaryText).toBe('$45000-$65000');
  });
});
