import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { getEnv } from '../../config/env';
import { ValidationError } from '../../core/errors';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';
import {
  clearUserAiProvider,
  getProviderStatusesWriteOnly,
  isConfigurableProvider,
  saveUserAiProvider,
  uploadUserAiProviderConfig,
  type ConfigurableAIProvider,
} from '../../services/aiProviderService';
import {
  clearUniversalSmtpSettings,
  getSmtpSettingsMasked,
  getUniversalSmtpMasked,
  saveSmtpSettings,
  saveUniversalSmtpSettings,
  testSmtpConnection,
  testUniversalSmtpConnection,
} from '../../services/emailService';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: getEnv().maxUploadSizeBytes },
});
router.use(requireAuth);

router.get(
  '/smtp',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const smtp = await getSmtpSettingsMasked(req.userId);
    res.json({ smtp });
  })
);

const smtpSchema = z.object({
  smtp_host: z.string().min(1).max(200),
  smtp_port: z.coerce.number().int().min(1).max(65535),
  smtp_secure: z.boolean(),
  smtp_user: z.string().email(),
  smtp_pass: z.string().optional(),
  from_name: z.string().max(160).optional(),
  from_email: z.string().email().optional(),
});

router.put(
  '/smtp',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = smtpSchema.parse(req.body);
    const smtp = await saveSmtpSettings(req.userId, body);
    res.json({ smtp });
  })
);

router.post(
  '/smtp/test',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const result = await testSmtpConnection(req.userId);
    res.json(result);
  })
);

router.get(
  '/universal-email',
  asyncHandler<AuthenticatedRequest>(async (_req, res) => {
    const smtp = await getUniversalSmtpMasked();
    res.json({ smtp });
  })
);

router.put(
  '/universal-email',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = smtpSchema.parse(req.body);
    const smtp = await saveUniversalSmtpSettings(req.userId, body);
    res.json({ smtp });
  })
);

router.post(
  '/universal-email/test',
  asyncHandler<AuthenticatedRequest>(async (_req, res) => {
    const result = await testUniversalSmtpConnection();
    res.json(result);
  })
);

router.delete(
  '/universal-email',
  asyncHandler<AuthenticatedRequest>(async (_req, res) => {
    await clearUniversalSmtpSettings();
    const smtp = await getUniversalSmtpMasked();
    res.json({ cleared: true, smtp });
  })
);

router.get(
  '/ai-providers',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const providers = await getProviderStatusesWriteOnly(req.userId);
    res.json({ providers });
  })
);

const aiProviderSchema = z.object({
  provider: z.enum(['openai', 'cloudflare', 'gemini', 'anthropic', 'ollama']),
  api_key: z.string().optional(),
  base_url: z.string().optional(),
  is_enabled: z.boolean().optional(),
});

router.put(
  '/ai-providers',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = aiProviderSchema.parse(req.body);
    const status = await saveUserAiProvider(req.userId, body);
    res.json({ saved: true, provider: body.provider, status });
  })
);

router.post(
  '/ai-providers/upload',
  upload.single('file'),
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    if (!req.file) {
      throw new ValidationError('Config file is required (field name: "file").');
    }
    const rawDefault = typeof req.body?.provider === 'string' ? req.body.provider.trim().toLowerCase() : 'openai';
    const defaultProvider: ConfigurableAIProvider = isConfigurableProvider(rawDefault) ? rawDefault : 'openai';
    const out = await uploadUserAiProviderConfig(req.userId, req.file.buffer, req.file.originalname, defaultProvider);
    const providers = await getProviderStatusesWriteOnly(req.userId);
    res.json({ ...out, providers });
  })
);

router.delete(
  '/ai-providers/:provider',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const raw = String(req.params.provider || '').toLowerCase();
    if (!isConfigurableProvider(raw)) {
      throw new ValidationError(`Unsupported provider '${raw}'.`);
    }
    await clearUserAiProvider(req.userId, raw);
    const providers = await getProviderStatusesWriteOnly(req.userId);
    res.json({ cleared: true, provider: raw, providers });
  })
);

export default router;
