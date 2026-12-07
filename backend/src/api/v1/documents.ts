import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { NotFoundError } from '../../core/errors';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';
import {
  createCoverLetterDocument,
  createTailoredResumeDocument,
  getDocumentById,
  listDocuments,
  updateDocument,
} from '../../services/documentService';

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const jobId = typeof req.query.job_id === 'string' ? req.query.job_id : undefined;
    const items = await listDocuments(req.userId, jobId);
    res.json({ items });
  })
);

const createDocSchema = z.object({
  job_id: z.string().min(1),
  application_id: z.string().nullable().optional(),
});

router.post(
  '/resume',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = createDocSchema.parse(req.body);
    const document = await createTailoredResumeDocument(req.userId, body.job_id, body.application_id);
    res.status(201).json({ document });
  })
);

router.post(
  '/cover-letter',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = createDocSchema.parse(req.body);
    const document = await createCoverLetterDocument(req.userId, body.job_id, body.application_id);
    res.status(201).json({ document });
  })
);

router.get(
  '/:id',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const document = await getDocumentById(req.userId, String(req.params.id));
    res.json({ document });
  })
);

const updateDocSchema = z.object({
  title: z.string().min(1).optional(),
  content: z.string().min(1).optional(),
  is_approved: z.boolean().optional(),
});

router.put(
  '/:id',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = updateDocSchema.parse(req.body);
    const document = await updateDocument(req.userId, String(req.params.id), body);
    res.json({ document });
  })
);

router.get(
  '/:id/download',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const doc = await getDocumentById(req.userId, String(req.params.id));
    if (!doc.file_path) throw new NotFoundError('Document file', doc.id);
    const buf = await fs.readFile(doc.file_path);
    const fname = path.basename(doc.file_path);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.send(buf);
  })
);

export default router;
