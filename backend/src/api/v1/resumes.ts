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
  getResumeDownloadInfo,
  listResumes,
  replaceResumeFile,
  setPrimaryResume,
  updateAndApproveResumeProfile,
} from '../../services/resumeService';

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain',
};

async function storeUploadedResumeFile(file?: Express.Multer.File) {
  if (!file) {
    throw new ValidationError('Resume file is required (field name: "file").');
  }
  const ext = validateResumeFile(file.originalname, file.size);
  const env = getEnv();
  const resumesDir = path.join(env.storagePath, 'resumes');
  const safeName = `${uuidv4()}_${sanitizeFilename(file.originalname)}`;
  const storedPath = safeJoinPath(resumesDir, safeName);
  await fs.writeFile(storedPath, file.buffer);
  return {
    originalFilename: sanitizeFilename(file.originalname),
    storedPath,
    mimeType: file.mimetype || MIME_BY_EXT[ext] || 'application/octet-stream',
    fileSizeBytes: file.size,
  };
}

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
    const saved = await storeUploadedResumeFile(req.file);
    const versionLabel = typeof req.body?.version_label === 'string' ? req.body.version_label : '';
    const autoAnalyze = req.body?.auto_analyze !== 'false';
    const setPrimary = req.body?.set_primary === 'true' || req.body?.set_primary === true;

    const resume = await createResumeRecord({
      userId: req.userId,
      versionLabel,
      ...saved,
      autoAnalyze,
      setPrimary,
    });

    res.status(201).json({ resume });
  })
);

router.post(
  '/:id/replace',
  upload.single('file'),
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const saved = await storeUploadedResumeFile(req.file);
    const versionLabel = typeof req.body?.version_label === 'string' ? req.body.version_label : undefined;
    const autoAnalyze = req.body?.auto_analyze !== 'false';

    const resume = await replaceResumeFile(req.userId, String(req.params.id), {
      versionLabel,
      ...saved,
      autoAnalyze,
    });

    res.json({ resume });
  })
);

router.post(
  '/:id/set-primary',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const resume = await setPrimaryResume(req.userId, String(req.params.id));
    res.json({ resume });
  })
);

router.get(
  '/:id/download',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const info = await getResumeDownloadInfo(req.userId, String(req.params.id));
    const buf = await fs.readFile(info.filePath);
    res.setHeader('Content-Type', info.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${info.filename}"`);
    res.send(buf);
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
