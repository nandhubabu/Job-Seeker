import { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { getEnv } from '../../config/env';
import { getDb, parseBoolColumn, parseJsonColumn } from '../../database/client';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';
import {
  getJobById,
  importJobFromUrl,
  ingestNormalizedJob,
  listJobSources,
  listJobs,
  syncJobSource,
  updateJobTriage,
  verifyJobStatus,
} from '../../services/discoveryService';
import { matchJobForUser, recalculateAllMatches } from '../../services/matchingService';
import { markJobAlreadyApplied } from '../../services/applicationService';
import {
  importAnyLeadsFileForUser,
  syncCuratedStartupLeadsForUser,
} from '../../services/startupLeadsService';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: getEnv().maxUploadSizeBytes },
});

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const q = req.query;
    const result = await listJobs(req.userId, {
      search: typeof q.search === 'string' ? q.search : undefined,
      status: typeof q.status === 'string' ? q.status : undefined,
      triage_status: typeof q.triage_status === 'string' ? q.triage_status : undefined,
      work_mode: typeof q.work_mode === 'string' ? q.work_mode : undefined,
      source: typeof q.source === 'string' ? q.source : undefined,
      company: typeof q.company === 'string' ? q.company : undefined,
      location: typeof q.location === 'string' ? q.location : undefined,
      min_score: typeof q.min_score === 'string' && q.min_score ? Number(q.min_score) : undefined,
      eligibility: typeof q.eligibility === 'string' ? q.eligibility : undefined,
      fresher_only: q.fresher_only === 'true',
      dev_only: q.dev_only === 'true',
      exclude_applied: q.exclude_applied === 'true',
      sort_by: typeof q.sort_by === 'string' ? q.sort_by : undefined,
      limit: typeof q.limit === 'string' ? Number(q.limit) : undefined,
      offset: typeof q.offset === 'string' ? Number(q.offset) : undefined,
    });
    res.json(result);
  })
);

router.get(
  '/saved-searches',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const db = getDb();
    const rows = await db.query<Record<string, unknown>>(
      `SELECT * FROM saved_searches WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.userId]
    );
    res.json({
      items: rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        query_params: parseJsonColumn(r.query_params, {}),
        schedule_interval: String(r.schedule_interval),
        is_active: parseBoolColumn(r.is_active),
        last_run_at: r.last_run_at ? String(r.last_run_at) : null,
      })),
    });
  })
);

const savedSearchSchema = z.object({
  name: z.string().min(1).max(160),
  query_params: z.record(z.unknown()),
  schedule_interval: z.enum(['manual', '6h', '12h', 'daily', 'weekly']).optional(),
});

router.post(
  '/saved-searches',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = savedSearchSchema.parse(req.body);
    const db = getDb();
    const id = uuidv4();
    await db.execute(
      `INSERT INTO saved_searches (id, user_id, name, query_params, schedule_interval) VALUES ($1,$2,$3,$4,$5)`,
      [id, req.userId, body.name, body.query_params, body.schedule_interval ?? 'manual']
    );
    res.status(201).json({ id, ...body });
  })
);

router.delete(
  '/saved-searches/:id',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const db = getDb();
    await db.execute(`DELETE FROM saved_searches WHERE id = $1 AND user_id = $2`, [
      String(req.params.id),
      req.userId,
    ]);
    res.json({ deleted: true });
  })
);

router.get(
  '/:id',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const job = await getJobById(req.userId, String(req.params.id));
    res.json({ job });
  })
);

const searchSchema = z.object({
  search: z.string().optional(),
  location: z.string().optional(),
  work_mode: z.string().optional(),
  min_score: z.number().optional(),
  eligibility: z.string().optional(),
  fresher_only: z.boolean().optional(),
  dev_only: z.boolean().optional(),
  exclude_applied: z.boolean().optional(),
  sort_by: z.string().optional(),
});

router.post(
  '/search',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = searchSchema.parse(req.body);
    const result = await listJobs(req.userId, body);
    res.json(result);
  })
);

const discoverSchema = z.object({
  source_id: z.string().optional(),
  keywords: z.string().optional(),
  title: z.string().optional(),
  location: z.string().optional(),
  country: z.string().optional(),
  workMode: z.string().optional(),
  limit: z.number().int().positive().max(100).optional(),
  auto_match: z.boolean().optional(),
});

router.post(
  '/discover',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = discoverSchema.parse(req.body);
    const sources = await listJobSources(req.userId);
    const targets = body.source_id
      ? sources.filter((s) => s.id === body.source_id)
      : sources.filter((s) => s.is_enabled);

    const results: Array<{ sourceId: string; sourceName: string; status: string; fetched?: number; created?: number; error?: string }> = [];
    for (const src of targets) {
      try {
        const syncRes = await syncJobSource(req.userId, src.id, {
          keywords: body.keywords,
          title: body.title,
          location: body.location,
          country: body.country,
          workMode: body.workMode,
          limit: body.limit,
        });
        results.push({
          sourceId: src.id,
          sourceName: src.name,
          status: 'success',
          fetched: syncRes.fetched,
          created: syncRes.created,
        });
      } catch (err) {
        results.push({
          sourceId: src.id,
          sourceName: src.name,
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (body.auto_match !== false) {
      await recalculateAllMatches(req.userId);
    }

    res.json({ sourcesProcessed: results.length, results });
  })
);

const importUrlSchema = z.object({
  url: z.string().url(),
});

router.post(
  '/import-url',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = importUrlSchema.parse(req.body);
    const job = await importJobFromUrl(req.userId, body.url);
    const match = await matchJobForUser(req.userId, job.id);
    res.status(201).json({ job, match });
  })
);

router.post(
  '/sync-startup-leads',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const result = await syncCuratedStartupLeadsForUser(req.userId);
    res.json(result);
  })
);

router.post(
  '/import-leads',
  upload.single('file'),
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Startup leads file (.pdf, .csv, or .txt) is required' });
      return;
    }
    const result = await importAnyLeadsFileForUser(req.userId, req.file.buffer, req.file.originalname);
    res.status(201).json(result);
  })
);

const manualJobSchema = z.object({
  company_name: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(10),
  location: z.string().optional(),
  work_mode: z.enum(['remote', 'hybrid', 'onsite', 'unknown']).optional(),
  employment_type: z.enum(['full_time', 'internship', 'trainee', 'contract', 'part_time']).optional(),
  application_url: z.string().optional(),
  salary_text: z.string().optional(),
});

router.post(
  '/manual',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = manualJobSchema.parse(req.body);
    const ingested = await ingestNormalizedJob(req.userId, {
      externalId: `manual_${Date.now()}`,
      companyName: body.company_name,
      companyWebsite: '',
      companyLogoUrl: '',
      title: body.title,
      description: body.description,
      location: body.location || '',
      country: '',
      workMode: body.work_mode || 'unknown',
      employmentType: body.employment_type || 'full_time',
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: '',
      salaryText: body.salary_text || '',
      publishedAt: null,
      applicationDeadline: null,
      sourceName: 'manual',
      sourceUrl: body.application_url || '',
      applicationUrl: body.application_url || '',
      careerPageUrl: '',
      rawPayload: body,
    });
    const match = await matchJobForUser(req.userId, ingested.job.id);
    res.status(201).json({ job: ingested.job, match });
  })
);

const triageSchema = z.object({
  triage_status: z.enum(['new', 'saved', 'shortlisted', 'review', 'rejected']).optional(),
  status: z.enum(['active', 'expired', 'closed']).optional(),
  notes: z.string().optional(),
});

router.put(
  '/:id/triage',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = triageSchema.parse(req.body);
    const job = await updateJobTriage(req.userId, String(req.params.id), body);
    res.json({ job });
  })
);

router.post(
  '/:id/verify',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const result = await verifyJobStatus(req.userId, String(req.params.id));
    res.json(result);
  })
);

router.post(
  '/:id/match',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const match = await matchJobForUser(req.userId, String(req.params.id));
    res.json({ match });
  })
);

const markAppliedSchema = z.object({
  notes: z.string().max(1000).optional(),
});

router.post(
  '/:id/mark-applied',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = markAppliedSchema.parse(req.body ?? {});
    const result = await markJobAlreadyApplied(req.userId, String(req.params.id), body.notes);
    res.json(result);
  })
);

export default router;
