import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { ensureDefaultModelConfigs, type AITaskName } from '../../ai/modelRouter';
import { getProviderRegistry } from '../../ai/providers';
import { getEnv } from '../../config/env';
import { decryptSecret, encryptSecret, maskSecret } from '../../core/security';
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
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const env = getEnv();
    const reg = getProviderRegistry();
    const db = getDb();
    const saved = await db.query<{ provider: string; encrypted_api_key: string; base_url: string; is_enabled: unknown }>(
      `SELECT provider, encrypted_api_key, base_url, is_enabled FROM user_ai_providers WHERE user_id = $1`,
      [req.userId]
    );
    const savedMap = new Map(saved.map((r) => [r.provider, r]));

    const buildInfo = (
      name: 'openai' | 'gemini' | 'anthropic' | 'ollama',
      envConfigured: boolean,
      defaultBaseUrl?: string
    ) => {
      const row = savedMap.get(name);
      const userKey = row?.encrypted_api_key ? decryptSecret(row.encrypted_api_key) : '';
      const userBaseUrl = row?.base_url || '';
      const configured = envConfigured || Boolean(row && parseBoolColumn(row.is_enabled) && (userKey || userBaseUrl));
      return {
        name,
        configured,
        maskedKey: userKey ? maskSecret(userKey) : envConfigured ? 'Configured via .env' : '',
        baseUrl: userBaseUrl || defaultBaseUrl || '',
      };
    };

    res.json({
      providers: [
        {
          name: 'heuristic',
          configured: true,
          maskedKey: 'Built-in',
          note: 'Built-in deterministic local NLP & scoring engine (always available)',
        },
        buildInfo('openai', reg.openai.isConfigured(), env.OPENAI_BASE_URL),
        buildInfo('gemini', reg.gemini.isConfigured()),
        buildInfo('anthropic', reg.anthropic.isConfigured()),
        buildInfo('ollama', reg.ollama.isConfigured(), env.OLLAMA_BASE_URL),
      ],
    });
  })
);

const providerSaveSchema = z.object({
  provider: z.enum(['openai', 'gemini', 'anthropic', 'ollama']),
  api_key: z.string().optional(),
  base_url: z.string().optional(),
  is_enabled: z.boolean().optional(),
});

router.put(
  '/providers',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = providerSaveSchema.parse(req.body);
    const db = getDb();
    const existing = await db.queryOne<{ id: string; encrypted_api_key: string; base_url: string }>(
      `SELECT id, encrypted_api_key, base_url FROM user_ai_providers WHERE user_id = $1 AND provider = $2`,
      [req.userId, body.provider]
    );

    const encKey = body.api_key !== undefined ? encryptSecret(body.api_key.trim()) : existing?.encrypted_api_key ?? '';
    const baseUrl = body.base_url !== undefined ? body.base_url.trim() : existing?.base_url ?? '';
    const nowIso = new Date().toISOString();

    if (existing) {
      await db.execute(
        `UPDATE user_ai_providers SET encrypted_api_key=$1, base_url=$2, is_enabled=$3, updated_at=$4 WHERE id=$5`,
        [encKey, baseUrl, body.is_enabled ?? true, nowIso, existing.id]
      );
    } else {
      await db.execute(
        `INSERT INTO user_ai_providers (id, user_id, provider, encrypted_api_key, base_url, is_enabled)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [uuidv4(), req.userId, body.provider, encKey, baseUrl, body.is_enabled ?? true]
      );
    }

    res.json({ saved: true, provider: body.provider });
  })
);

const testProviderSchema = z.object({
  provider: z.enum(['openai', 'gemini', 'anthropic', 'ollama', 'heuristic']),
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
    const db = getDb();
    const row = await db.queryOne<{ encrypted_api_key: string; base_url: string }>(
      `SELECT encrypted_api_key, base_url FROM user_ai_providers WHERE user_id = $1 AND provider = $2`,
      [req.userId, body.provider]
    );
    const apiKey = row?.encrypted_api_key ? decryptSecret(row.encrypted_api_key) : undefined;
    const baseUrl = row?.base_url || undefined;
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
      res.status(400).json({
        ok: false,
        provider: body.provider,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : String(err),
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
