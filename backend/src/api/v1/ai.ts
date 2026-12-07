import { Router } from 'express';
import { z } from 'zod';
import { ensureDefaultModelConfigs, type AITaskName } from '../../ai/modelRouter';
import { getProviderRegistry } from '../../ai/providers';
import { getEnv } from '../../config/env';
import { getDb, parseBoolColumn } from '../../database/client';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';

const router = Router();
router.use(requireAuth);

router.get(
  '/models',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const items = await ensureDefaultModelConfigs(req.userId);
    res.json({ items });
  })
);

router.get(
  '/providers-status',
  asyncHandler<AuthenticatedRequest>(async (_req, res) => {
    const env = getEnv();
    const reg = getProviderRegistry();
    res.json({
      providers: [
        { name: 'heuristic', configured: true, note: 'Built-in deterministic local NLP & scoring engine (always available)' },
        { name: 'openai', configured: reg.openai.isConfigured(), baseUrl: env.OPENAI_BASE_URL },
        { name: 'gemini', configured: reg.gemini.isConfigured() },
        { name: 'anthropic', configured: reg.anthropic.isConfigured() },
        { name: 'ollama', configured: reg.ollama.isConfigured(), baseUrl: env.OLLAMA_BASE_URL },
      ],
    });
  })
);

const updateConfigSchema = z.object({
  task_name: z.enum([
    'resume_parser',
    'job_parser',
    'embeddings',
    'reranker',
    'match_explainer',
    'resume_generator',
    'application_assistant',
  ]),
  provider: z.enum(['openai', 'gemini', 'anthropic', 'ollama', 'heuristic']),
  model_name: z.string().min(1).max(120),
  fallback_provider: z.enum(['openai', 'gemini', 'anthropic', 'ollama', 'heuristic']).optional(),
  fallback_model: z.string().max(120).optional(),
  is_enabled: z.boolean().optional(),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().min(128).max(16000).optional(),
});

router.put(
  '/configuration',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = updateConfigSchema.parse(req.body);
    const configs = await ensureDefaultModelConfigs(req.userId);
    const existing = configs.find((c) => c.task_name === (body.task_name as AITaskName));
    const db = getDb();

    if (existing) {
      await db.execute(
        `UPDATE model_configurations
         SET provider=$1, model_name=$2, fallback_provider=$3, fallback_model=$4,
             is_enabled=$5, temperature=$6, max_tokens=$7, updated_at=$8
         WHERE user_id=$9 AND task_name=$10`,
        [
          body.provider,
          body.model_name,
          body.fallback_provider ?? existing.fallback_provider,
          body.fallback_model ?? existing.fallback_model,
          body.is_enabled ?? existing.is_enabled,
          body.temperature ?? existing.temperature,
          body.max_tokens ?? existing.max_tokens,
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
