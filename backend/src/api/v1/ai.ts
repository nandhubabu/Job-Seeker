import { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { ensureDefaultModelConfigs, type AITaskName } from '../../ai/modelRouter';
import {
  AI_TASK_COMMANDS,
  COVER_LETTER_COMMAND,
  FOLLOW_UP_EMAIL_COMMAND,
  HR_AUTO_MAIL_COMMAND,
  INTERVIEW_PREP_COMMAND,
} from '../../ai/prompts';
import { getProviderRegistry } from '../../ai/providers';
import { getEnv } from '../../config/env';
import { ValidationError } from '../../core/errors';
import { getDb, parseBoolColumn, parseJsonColumn } from '../../database/client';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';
import {
  clearUserAiProvider,
  getProviderStatusesWriteOnly,
  getUserProviderCredentials,
  isConfigurableProvider,
  redactProviderSecrets,
  saveUserAiProvider,
  uploadUserAiProviderConfig,
  type ConfigurableAIProvider,
} from '../../services/aiProviderService';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: getEnv().maxUploadSizeBytes },
});
router.use(requireAuth);

router.get(
  '/models',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const items = await ensureDefaultModelConfigs(req.userId);
    res.json({ items });
  })
);

router.get(
  '/commands',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const configs = await ensureDefaultModelConfigs(req.userId);
    res.json({
      commands: AI_TASK_COMMANDS,
      subCommands: {
        cover_letter: COVER_LETTER_COMMAND,
        hr_auto_mail: HR_AUTO_MAIL_COMMAND,
        follow_up_email: FOLLOW_UP_EMAIL_COMMAND,
        interview_prep: INTERVIEW_PREP_COMMAND,
      },
      configs,
    });
  })
);

router.get(
  '/providers-status',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const providers = await getProviderStatusesWriteOnly(req.userId);
    res.json({ providers });
  })
);

const providerSaveSchema = z.object({
  provider: z.enum(['openai', 'cloudflare', 'gemini', 'anthropic', 'ollama']),
  api_key: z.string().optional(),
  base_url: z.string().optional(),
  is_enabled: z.boolean().optional(),
});

router.put(
  '/providers',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = providerSaveSchema.parse(req.body);
    const status = await saveUserAiProvider(req.userId, body);
    res.json({ saved: true, provider: body.provider, status });
  })
);

router.post(
  '/providers/upload',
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
  '/providers/:provider',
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

const testProviderSchema = z.object({
  provider: z.enum(['openai', 'cloudflare', 'gemini', 'anthropic', 'ollama', 'heuristic']),
  model_name: z.string().min(1),
});

router.post(
  '/test-provider',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = testProviderSchema.parse(req.body);
    const start = Date.now();
    if (body.provider === 'heuristic') {
      res.json({ ok: true, provider: 'heuristic', latencyMs: Date.now() - start, message: 'Built-in engine ready.' });
      return;
    }
    const creds = await getUserProviderCredentials(req.userId, body.provider);
    const apiKey = creds?.apiKey || undefined;
    const baseUrl = creds?.baseUrl || undefined;
    const reg = getProviderRegistry();
    const adapter = reg[body.provider];
    try {
      const out = await adapter.complete({
        systemPrompt: 'Reply with JSON {"ok": true}.',
        userPrompt: 'Ping',
        modelName: body.model_name,
        maxTokens: 40,
        timeoutMs: 15000,
        expectJson: true,
        apiKey,
        baseUrl,
      });
      res.json({
        ok: true,
        provider: out.provider,
        modelName: out.modelName,
        latencyMs: Date.now() - start,
        message: 'Connected successfully.',
      });
    } catch (err) {
      const rawErr = err instanceof Error ? err.message : String(err);
      res.status(400).json({
        ok: false,
        provider: body.provider,
        latencyMs: Date.now() - start,
        message: redactProviderSecrets(rawErr, creds),
      });
    }
  })
);

const updateConfigSchema = z.object({
  task_name: z.enum([
    'resume_parser',
    'job_parser',
    'embeddings',
    'reranker',
    'match_explainer',
    'application_assistant',
  ]),
  provider: z.enum(['openai', 'cloudflare', 'gemini', 'anthropic', 'ollama', 'heuristic']),
  model_name: z.string().min(1).max(120),
  fallback_provider: z.enum(['openai', 'cloudflare', 'gemini', 'anthropic', 'ollama', 'heuristic']).optional(),
  fallback_model: z.string().max(120).optional(),
  is_enabled: z.boolean().optional(),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().min(128).max(16000).optional(),
  extra_config: z.record(z.unknown()).optional(),
});

router.put(
  '/configuration',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = updateConfigSchema.parse(req.body);
    const configs = await ensureDefaultModelConfigs(req.userId);
    const existing = configs.find((c) => c.task_name === (body.task_name as AITaskName));
    const db = getDb();

    if (existing) {
      const mergedExtraConfig = body.extra_config
        ? { ...existing.extra_config, ...body.extra_config }
        : existing.extra_config;

      await db.execute(
        `UPDATE model_configurations
         SET provider=$1, model_name=$2, fallback_provider=$3, fallback_model=$4,
             is_enabled=$5, temperature=$6, max_tokens=$7, extra_config=$8, updated_at=$9
         WHERE user_id=$10 AND task_name=$11`,
        [
          body.provider,
          body.model_name,
          body.fallback_provider ?? existing.fallback_provider,
          body.fallback_model ?? existing.fallback_model,
          body.is_enabled ?? existing.is_enabled,
          body.temperature ?? existing.temperature,
          body.max_tokens ?? existing.max_tokens,
          mergedExtraConfig,
          new Date().toISOString(),
          req.userId,
          body.task_name,
        ]
      );
    }
    const updated = await ensureDefaultModelConfigs(req.userId);
    res.json({ items: updated });
  })
);

router.get(
  '/execution-logs',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const db = getDb();
    const rows = await db.query<Record<string, unknown>>(
      `SELECT * FROM model_execution_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [req.userId]
    );
    res.json({
      items: rows.map((r) => ({
        ...r,
        used_fallback: parseBoolColumn(r.used_fallback),
      })),
    });
  })
);

export default router;
