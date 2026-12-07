import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { parsedResumeSchema } from '../../ai/resumeParser';
import { getEnv } from '../../config/env';
import { ValidationError } from '../../core/errors';
import { safeJoinPath, sanitizeFilename, validateResumeFile } from '../../core/security';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';
import {
  analyzeResumeById,
  createResumeRecord,
  deleteResume,
  getResumeById,
  listResumes,
  updateAndApproveResumeProfile,
} from '../../services/resumeService';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: getEnv().maxUploadSizeBytes },
});

router.use(requireAuth);

router.post(
  '/upload',
  upload.single('file'),
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    if (!req.file) {
      throw new ValidationError('Resume file is required (field name: "file").');
    }
    const ext = validateResumeFile(req.file.originalname, req.file.size);
    const env = getEnv();
    const resumesDir = path.join(env.storagePath, 'resumes');
    const safeName = `${uuidv4()}_${sanitizeFilename(req.file.originalname)}`;
    const storedPath = safeJoinPath(resumesDir, safeName);
    await fs.writeFile(storedPath, req.file.buffer);

    const versionLabel = typeof req.body?.version_label === 'string' ? req.body.version_label : '';
    const autoAnalyze = req.body?.auto_analyze !== 'false';
    const mimeByExt: Record<string, string> = {
      '.pdf': 'application/pdf',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.txt': 'text/plain',
    };

    const resume = await createResumeRecord({
      userId: req.userId,
      versionLabel,
      originalFilename: sanitizeFilename(req.file.originalname),
      storedPath,
      mimeType: req.file.mimetype || mimeByExt[ext] || 'application/octet-stream',
      fileSizeBytes: req.file.size,
      autoAnalyze,
    });

    res.status(201).json({ resume });
  })
);

router.get(
  '/',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const resumes = await listResumes(req.userId);
    res.json({ items: resumes });
  })
);

router.get(
  '/:id',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const resume = await getResumeById(req.userId, String(req.params.id));
    res.json({ resume });
  })
);

router.post(
  '/:id/analyze',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const resume = await analyzeResumeById(req.userId, String(req.params.id));
    res.json({ resume });
  })
);

const approveSchema = z.object({
  extracted_json: parsedResumeSchema,
  approve: z.boolean().optional(),
  set_primary: z.boolean().optional(),
});

router.put(
  '/:id/profile',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = approveSchema.parse(req.body);
    const resume = await updateAndApproveResumeProfile(req.userId, String(req.params.id), body);
    res.json({ resume });
  })
);

router.delete(
  '/:id',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    await deleteResume(req.userId, String(req.params.id));
    res.json({ deleted: true });
  })
);

export default router;
