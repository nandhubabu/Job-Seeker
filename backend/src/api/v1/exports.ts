import { Router } from 'express';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';
import {
  generateApplicationsWorkbookBuffer,
  generateJobsCsv,
  generateJobsWorkbookBuffer,
  saveExportSnapshot,
} from '../../services/exportService';

const router = Router();
router.use(requireAuth);

router.get(
  '/jobs.xlsx',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const q = req.query;
    const shortlistedOnly = q.shortlisted === 'true';
    const buf = await generateJobsWorkbookBuffer(req.userId, {
      shortlistedOnly,
      search: typeof q.search === 'string' ? q.search : undefined,
      minScore: typeof q.min_score === 'string' && q.min_score ? Number(q.min_score) : undefined,
      status: typeof q.status === 'string' ? q.status : undefined,
    });
    const filename = shortlistedOnly ? 'shortlisted_jobs_tracker.xlsx' : 'ai_job_seeker_tracker.xlsx';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buf);
  })
);

router.get(
  '/jobs.csv',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const shortlistedOnly = req.query.shortlisted === 'true';
    const csv = await generateJobsCsv(req.userId, { shortlistedOnly });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${shortlistedOnly ? 'shortlisted_jobs.csv' : 'jobs_export.csv'}"`
    );
    res.send(csv);
  })
);

router.get(
  '/applications.xlsx',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const buf = await generateApplicationsWorkbookBuffer(req.userId);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="applications_tracker.xlsx"');
    res.send(buf);
  })
);

router.post(
  '/snapshot',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const filename = await saveExportSnapshot(req.userId);
    res.status(201).json({ filename });
  })
);

export default router;
