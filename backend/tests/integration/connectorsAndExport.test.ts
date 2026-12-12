import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GreenhouseConnector } from '../../src/connectors/greenhouse';
import { LeverConnector } from '../../src/connectors/lever';
import { WorkingNomadsConnector } from '../../src/connectors/workingnomads';
import { createDatabaseClient, setDbForTesting } from '../../src/database/client';
import { registerUser } from '../../src/services/authService';
import {
  createJobSource,
  ingestNormalizedJob,
  listJobs,
  listJobSources,
  syncJobSource,
} from '../../src/services/discoveryService';
import { generateJobsCsv, generateJobsWorkbookBuffer } from '../../src/services/exportService';
import { matchJobForUser } from '../../src/services/matchingService';

describe('Integration: Connectors, Duplicate Detection & 8-Sheet Excel Export', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes mocked Greenhouse & Lever jobs, detects duplicates across sources, and exports 8-sheet XLSX', async () => {
    const db = createDatabaseClient({ dialect: 'sqlite', sqlitePath: ':memory:' });
    await db.migrate();
    setDbForTesting(db);

    const { user } = await registerUser({
      email: 'export.tester@example.com',
      password: 'StrongPassword123!',
      fullName: 'Export Tester',
    });

    // Mock fetch for Greenhouse and Lever API responses (explicit synthetic test data)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('boards-api.greenhouse.io')) {
        return new Response(
          JSON.stringify({
            jobs: [
              {
                id: 1001,
                title: 'Full Stack Engineer (Synthetic Test)',
                absolute_url: 'https://boards.greenhouse.io/democorp/jobs/1001?utm_source=test',
                location: { name: 'Remote - India' },
                content: '<p>Build React, TypeScript, Express.js, and PostgreSQL applications.</p>',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('api.lever.co')) {
        return new Response(
          JSON.stringify([
            {
              id: 'lever-999',
              text: 'Full Stack Engineer (Synthetic Test)',
              hostedUrl: 'https://jobs.lever.co/democorp/lever-999',
              applyUrl: 'https://boards.greenhouse.io/democorp/jobs/1001', // Same normalized URL -> duplicate across sources!
              categories: { location: 'Remote - India', commitment: 'Full-time' },
              descriptionPlain: 'Build React, TypeScript, Express.js, and PostgreSQL applications.',
            },
            {
              id: 'lever-1000',
              text: 'Platform DevOps Engineer (Synthetic Test)',
              hostedUrl: 'https://jobs.lever.co/democorp/lever-1000',
              applyUrl: 'https://jobs.lever.co/democorp/lever-1000/apply',
              categories: { location: 'Bengaluru', commitment: 'Full-time' },
              descriptionPlain: 'Manage Docker, Kubernetes, Terraform, and AWS infrastructure.',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const gh = new GreenhouseConnector();
    const lv = new LeverConnector();
    const ghJobs = await gh.discoverJobs({}, { boardToken: 'democorp', companyName: 'DemoCorp (Test)' });
    const lvJobs = await lv.discoverJobs({}, { companySlug: 'democorp', companyName: 'DemoCorp (Test)' });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(ghJobs[0].publishedAt).toBeNull(); // Never fabricate publication date when omitted!

    const r1 = await ingestNormalizedJob(user.id, ghJobs[0], null, { isSynthetic: true });
    const r2 = await ingestNormalizedJob(user.id, lvJobs[0], null, { isSynthetic: true });
    const r3 = await ingestNormalizedJob(user.id, lvJobs[1], null, { isSynthetic: true });

    expect(r1.action).toBe('created');
    expect(r2.action).toBe('updated'); // Merged into canonical job with second source reference!
    expect(r3.action).toBe('created');
    expect(r2.job.id).toBe(r1.job.id);
    expect(r2.job.source_references?.length).toBe(2);

    const allJobs = await listJobs(user.id);
    expect(allJobs.total).toBe(2);

    await matchJobForUser(user.id, r1.job.id);
    await matchJobForUser(user.id, r3.job.id);

    // Generate and inspect 8-worksheet Excel workbook
    const xlsxBuffer = await generateJobsWorkbookBuffer(user.id);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuffer as unknown as ArrayBuffer);

    const sheetNames = wb.worksheets.map((ws) => ws.name);
    expect(sheetNames).toEqual([
      'Dashboard',
      'Job Tracker',
      'Application Log',
      'Candidate Profile',
      'Sources',
      'Match Analysis',
      'Scoring Guide',
      'Start Here',
    ]);

    const dashSheet = wb.getWorksheet('Dashboard')!;
    const totalFormulaCell = dashSheet.getCell('B5').value as { formula?: string };
    expect(totalFormulaCell.formula).toContain('COUNTA');

    const jtSheet = wb.getWorksheet('Job Tracker')!;
    expect(jtSheet.getCell('B2').value).toBe('DemoCorp (Test)');

    const csv = await generateJobsCsv(user.id);
    expect(csv).toContain('DemoCorp (Test)');
    expect(csv.split('\n').length).toBe(3);

    await db.close();
  });

  it('encrypts JSearch & Jooble source keys, normalizes LinkedIn/Indeed/Glassdoor/Jooble payloads, and redacts keys on errors', async () => {
    const db = createDatabaseClient({ dialect: 'sqlite', sqlitePath: ':memory:' });
    await db.migrate();
    setDbForTesting(db);

    const { user } = await registerUser({
      email: 'portal.tester@example.com',
      password: 'StrongPassword123!',
      fullName: 'Portal Tester',
    });

    const jsearchSrc = await createJobSource(user.id, {
      name: 'JSearch India Dev',
      connector_type: 'jsearch',
      config: { query: 'junior software developer', country: 'in', apiKey: 'rapid-secret-key-999' },
    });
    const joobleSrc = await createJobSource(user.id, {
      name: 'Jooble India',
      connector_type: 'jooble',
      config: { query: 'backend developer', location: 'Kochi', apiKey: 'jooble-secret-key-888' },
    });

    const listed = await listJobSources(user.id);
    expect(JSON.stringify(listed)).not.toContain('rapid-secret-key-999');
    expect(JSON.stringify(listed)).not.toContain('jooble-secret-key-888');
    const customPortalSources = listed.filter((s) => s.id === jsearchSrc.id || s.id === joobleSrc.id);
    expect(customPortalSources.length).toBe(2);
    expect(customPortalSources.every((s) => s.config.hasApiKey === true)).toBe(true);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('jsearch.p.rapidapi.com/search')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                job_id: 'js-1',
                employer_name: 'Kochi Tech Labs',
                job_publisher: 'LinkedIn',
                job_title: 'Junior TypeScript Developer',
                job_description: '<p>Build Node.js & React web apps. 0-1 yrs.</p>',
                job_city: 'Kochi',
                job_state: 'Kerala',
                job_country: 'IN',
                job_is_remote: false,
                job_employment_type: 'FULLTIME',
                job_apply_link: 'https://linkedin.com/jobs/view/js-1',
              },
              {
                job_id: 'js-2',
                employer_name: 'US Onsite Corp',
                job_publisher: 'Indeed',
                job_title: 'Junior Software Engineer',
                job_description: '<p>On-site in Austin, TX only.</p>',
                job_city: 'Austin',
                job_state: 'TX',
                job_country: 'US',
                job_is_remote: false,
                job_apply_link: 'https://indeed.com/viewjob?jk=js-2',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('jooble.org/api/jooble-secret-key-888')) {
        return new Response(
          JSON.stringify({
            jobs: [
              {
                id: 'jb-1',
                title: 'Associate Backend Developer',
                location: 'Bengaluru, India',
                snippet: '<b>Express.js</b> and SQL developer opening.',
                source: 'naukri.com',
                company: 'Blr SaaS Labs',
                link: 'https://jooble.org/desc/jb-1',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const jsSync = await syncJobSource(user.id, jsearchSrc.id);
    expect(jsSync.fetched).toBe(2);
    expect(jsSync.created).toBe(1); // Non-remote US job excluded cleanly!

    const jbSync = await syncJobSource(user.id, joobleSrc.id);
    expect(jbSync.fetched).toBe(1);
    expect(jbSync.created).toBe(1);

    const jobs = await listJobs(user.id);
    expect(jobs.total).toBe(2);
    expect(jobs.items.some((j) => j.title === 'Junior TypeScript Developer' && j.primary_source === 'jsearch')).toBe(true);
    expect(jobs.items.some((j) => j.title === 'Associate Backend Developer' && j.primary_source === 'jooble')).toBe(true);

    // Ensure secret key is redacted if external portal fetch throws containing the URL
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(
      new Error('request failed for https://jooble.org/api/jooble-secret-key-888')
    );
    await expect(syncJobSource(user.id, joobleSrc.id)).rejects.toThrow(/\*\*\*/);
    const updatedSources = await listJobSources(user.id);
    const errSrc = updatedSources.find((s) => s.id === joobleSrc.id)!;
    expect(errSrc.last_error).not.toContain('jooble-secret-key-888');
    expect(errSrc.linked_jobs_count).toBe(1);

    const wn = new WorkingNomadsConnector();
    const wnNorm = wn.normalize({
      url: 'https://www.workingnomads.com/job/go/123/',
      title: 'Full Stack TypeScript Developer',
      description: '<p>Remote-first global product engineering team.</p>',
      company_name: 'RemoteLabs',
      tags: 'typescript,react,nodejs',
      location: 'Worldwide',
      pub_date: '2026-12-10T08:00:00Z',
    });
    expect(wnNorm.sourceName).toBe('workingnomads');
    expect(wnNorm.workMode).toBe('remote');
    expect(wnNorm.description).toContain('Remote-first global product engineering team');

    await db.close();
  });
});
