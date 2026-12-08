import { Router } from 'express';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';
import { getAnalyticsOverview, getSkillGapsRoadmap } from '../../services/analyticsService';
import { listNotifications, markNotificationRead } from '../../services/notificationService';
import { getSchedulerStatus, runScheduledDiscoveryCycle } from '../../services/schedulerService';

const router = Router();
router.use(requireAuth);

router.get(
  '/overview',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const overview = await getAnalyticsOverview(req.userId);
    res.json(overview);
  })
);

router.get(
  '/skill-gaps-roadmap',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const limit = typeof req.query.limit === 'string' && req.query.limit ? Number(req.query.limit) : 15;
    const roadmap = await getSkillGapsRoadmap(req.userId, Math.min(30, Math.max(1, limit)));
    res.json(roadmap);
  })
);

router.get(
  '/notifications',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const unreadOnly = req.query.unread === 'true';
    const items = await listNotifications(req.userId, unreadOnly);
    res.json({ items });
  })
);

router.put(
  '/notifications/:id/read',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    await markNotificationRead(req.userId, String(req.params.id));
    res.json({ updated: true });
  })
);

router.get(
  '/scheduler/status',
  asyncHandler<AuthenticatedRequest>(async (_req, res) => {
    res.json(getSchedulerStatus());
  })
);

router.post(
  '/scheduler/run-now',
  asyncHandler<AuthenticatedRequest>(async (_req, res) => {
    const result = await runScheduledDiscoveryCycle();
    res.json(result);
  })
);

export default router;
