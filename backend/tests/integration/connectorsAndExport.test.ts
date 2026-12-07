import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GreenhouseConnector } from '../../src/connectors/greenhouse';
import { LeverConnector } from '../../src/connectors/lever';
import { createDatabaseClient, setDbForTesting } from '../../src/database/client';
import { registerUser } from '../../src/services/authService';
import { ingestNormalizedJob, listJobs } from '../../src/services/discoveryService';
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
});
