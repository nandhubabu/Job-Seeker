import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';
import {
  getMatchById,
  listMatches,
  overrideMatchScore,
  recalculateAllMatches,
} from '../../services/matchingService';

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const q = req.query;
    const items = await listMatches(req.userId, {
      min_score: typeof q.min_score === 'string' && q.min_score ? Number(q.min_score) : undefined,
      category: typeof q.category === 'string' ? q.category : undefined,
      eligibility: typeof q.eligibility === 'string' ? q.eligibility : undefined,
      fresher_only: q.fresher_only === 'true',
      dev_only: q.dev_only === 'true',
      exclude_applied: q.exclude_applied === 'true',
    });
    res.json({ items });
  })
);

router.post(
  '/recalculate',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const result = await recalculateAllMatches(req.userId);
    res.json(result);
  })
);

router.get(
  '/:id',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const match = await getMatchById(req.userId, String(req.params.id));
    res.json({ match });
  })
);

const overrideSchema = z.object({
  manual_override_score: z.number().min(0).max(100).nullable().optional(),
  user_feedback: z.string().max(2000).optional(),
});

router.put(
  '/:id/override',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = overrideSchema.parse(req.body);
    const match = await overrideMatchScore(req.userId, String(req.params.id), body);
    res.json({ match });
  })
);

export default router;
