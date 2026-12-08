import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';
import {
  RESUME_TEMPLATES,
  RESUME_TEMPLATE_IDS,
  createStudioDraft,
  deleteStudioDraft,
  exportStudioDraftPdf,
  getStudioDraftById,
  listStudioDrafts,
  saveStudioDraftAsUploadedResume,
  studioResumeDataSchema,
  updateStudioDraft,
} from '../../services/resumeStudioService';

const router = Router();
router.use(requireAuth);

router.get(
  '/templates',
  asyncHandler<AuthenticatedRequest>(async (_req, res) => {
    res.json({ templates: RESUME_TEMPLATES });
  })
);

router.get(
  '/drafts',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const items = await listStudioDrafts(req.userId);
    res.json({ items });
  })
);

const createSchema = z.object({
  template_id: z.enum(RESUME_TEMPLATE_IDS).default('ats-minimal'),
  title: z.string().max(180).optional(),
  target_job_id: z.string().nullable().optional(),
});

router.post(
  '/drafts',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = createSchema.parse(req.body ?? {});
    const draft = await createStudioDraft(req.userId, body);
    res.status(201).json({ draft });
  })
);

router.get(
  '/drafts/:id',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const draft = await getStudioDraftById(req.userId, String(req.params.id));
    res.json({ draft });
  })
);

const updateSchema = z.object({
  template_id: z.enum(RESUME_TEMPLATE_IDS).optional(),
  title: z.string().min(1).max(180).optional(),
  target_role: z.string().max(180).optional(),
  resume_data: studioResumeDataSchema.optional(),
});

router.put(
  '/drafts/:id',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = updateSchema.parse(req.body ?? {});
    const draft = await updateStudioDraft(req.userId, String(req.params.id), body);
    res.json({ draft });
  })
);

router.delete(
  '/drafts/:id',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    await deleteStudioDraft(req.userId, String(req.params.id));
    res.json({ deleted: true });
  })
);

router.get(
  '/drafts/:id/pdf',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const { filename, buffer } = await exportStudioDraftPdf(req.userId, String(req.params.id));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  })
);

router.post(
  '/drafts/:id/save-as-resume',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const setPrimary = req.body?.set_primary !== false;
    const out = await saveStudioDraftAsUploadedResume(req.userId, String(req.params.id), setPrimary);
    res.json(out);
  })
);

export default router;
