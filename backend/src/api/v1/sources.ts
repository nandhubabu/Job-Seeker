import { Router } from 'express';
import { z } from 'zod';
import { COMPANY_CAREER_WATCHLIST } from '../../config/companyWatchlist';
import { listSupportedConnectorTypes } from '../../connectors/registry';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';
import {
  createJobSource,
  getSourceSyncLogs,
  listJobSources,
  seedDefaultJobSources,
  syncCompanyWatchlist,
  syncJobSource,
  updateJobSource,
} from '../../services/discoveryService';
import { recalculateAllMatches } from '../../services/matchingService';

const router = Router();
router.use(requireAuth);

router.get(
  '/types',
  asyncHandler<AuthenticatedRequest>(async (_req, res) => {
    res.json({ items: listSupportedConnectorTypes() });
  })
);

router.get(
  '/',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const items = await listJobSources(req.userId);
    res.json({ items });
  })
);

router.post(
  '/seed-defaults',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const items = await seedDefaultJobSources(req.userId);
    res.json({ items });
  })
);

router.get(
  '/watchlist',
  asyncHandler<AuthenticatedRequest>(async (_req, res) => {
    res.json({ items: COMPANY_CAREER_WATCHLIST });
  })
);

const watchlistSyncSchema = z.object({
  entry_level_only: z.boolean().optional(),
  dev_only: z.boolean().optional(),
});

router.post(
  '/sync-watchlist',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = watchlistSyncSchema.parse(req.body ?? {});
    const result = await syncCompanyWatchlist(req.userId, {
      entryLevelOnly: body.entry_level_only ?? true,
      devOnly: body.dev_only ?? true,
    });
    if (result.newJobsCreated > 0) {
      await recalculateAllMatches(req.userId);
    }
    res.json(result);
  })
);

const createSourceSchema = z.object({
  name: z.string().min(1).max(120),
  connector_type: z.enum([
    'greenhouse',
    'lever',
    'ashby',
    'adzuna',
    'remotive',
    'arbeitnow',
    'himalayas',
    'jobicy',
    'technopark',
    'infopark',
    'url_import',
  ]),
  base_url: z.string().optional(),
  config: z.record(z.unknown()).optional(),
  schedule_interval: z.enum(['manual', '6h', '12h', 'daily', 'weekly']).optional(),
  is_enabled: z.boolean().optional(),
});

router.post(
  '/',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = createSourceSchema.parse(req.body);
    const source = await createJobSource(req.userId, body);
    res.status(201).json({ source });
  })
);

const updateSourceSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  config: z.record(z.unknown()).optional(),
  schedule_interval: z.enum(['manual', '6h', '12h', 'daily', 'weekly']).optional(),
  is_enabled: z.boolean().optional(),
});

router.put(
  '/:id',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = updateSourceSchema.parse(req.body);
    const source = await updateJobSource(req.userId, String(req.params.id), body);
    res.json({ source });
  })
);

router.post(
  '/:id/sync',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const syncResult = await syncJobSource(req.userId, String(req.params.id), req.body || {});
    if (syncResult.created > 0) {
      await recalculateAllMatches(req.userId);
    }
    res.json({ sync: syncResult });
  })
);

router.get(
  '/:id/logs',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const items = await getSourceSyncLogs(req.userId, String(req.params.id));
    res.json({ items });
  })
);

export default router;
