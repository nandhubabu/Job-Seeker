import { v4 as uuidv4 } from 'uuid';
import { getDb, parseBoolColumn, parseJsonColumn } from '../database/client';
import { createLogger } from '../core/logger';
import { getUserProviderCredentialsMap, redactProviderSecrets } from '../services/aiProviderService';
import { AI_TASK_COMMANDS } from './prompts';
import {
  type AIProviderName,
  type LLMCallInput,
  getProviderRegistry,
} from './providers';

const log = createLogger('model-router');

export type AITaskName =
  | 'resume_parser'
  | 'job_parser'
  | 'embeddings'
  | 'reranker'
  | 'match_explainer'
  | 'application_assistant';

export interface ModelConfigRecord {
  id: string;
  user_id: string;
  task_name: AITaskName;
  provider: AIProviderName;
  model_name: string;
  fallback_provider: AIProviderName;
  fallback_model: string;
  is_enabled: boolean;
  temperature: number;
  max_tokens: number;
  timeout_ms: number;
  extra_config: Record<string, unknown>;
}

export const DEFAULT_TASK_CONFIGS: Array<{
  task_name: AITaskName;
  provider: AIProviderName;
  model_name: string;
  fallback_provider: AIProviderName;
  fallback_model: string;
  temperature: number;
  max_tokens: number;
  description: string;
}> = [
  {
    task_name: 'resume_parser',
    provider: 'heuristic',
    model_name: 'deterministic-resume-v1',
    fallback_provider: 'heuristic',
    fallback_model: 'deterministic-resume-v1',
    temperature: 0.1,
    max_tokens: 2048,
    description: 'Extracts contact details, education, skills, experience, and projects with evidence.',
  },
  {
    task_name: 'job_parser',
    provider: 'heuristic',
    model_name: 'deterministic-jd-v1',
    fallback_provider: 'heuristic',
    fallback_model: 'deterministic-jd-v1',
    temperature: 0.1,
    max_tokens: 1536,
    description: 'Extracts required/preferred skills, experience bounds, and responsibilities from job descriptions.',
  },
  {
    task_name: 'embeddings',
    provider: 'heuristic',
    model_name: 'hashed-ngram-384d-v1',
    fallback_provider: 'heuristic',
    fallback_model: 'hashed-ngram-384d-v1',
    temperature: 0.0,
    max_tokens: 512,
    description: 'Generates 384-dimensional semantic vectors for pgvector cosine similarity.',
  },
  {
    task_name: 'reranker',
    provider: 'heuristic',
    model_name: 'cross-overlap-reranker-v1',
    fallback_provider: 'heuristic',
    fallback_model: 'cross-overlap-reranker-v1',
    temperature: 0.1,
    max_tokens: 1024,
    description: 'Reranks shortlisted vacancies by comparing job responsibilities with candidate evidence.',
  },
  {
    task_name: 'match_explainer',
    provider: 'heuristic',
    model_name: 'explainable-scorer-v1',
    fallback_provider: 'heuristic',
    fallback_model: 'explainable-scorer-v1',
    temperature: 0.2,
    max_tokens: 1536,
    description: 'Produces clear explanations of score factors, matched evidence, and eligibility gaps.',
  },
  {
    task_name: 'application_assistant',
    provider: 'heuristic',
    model_name: 'truthful-assistant-v1',
    fallback_provider: 'heuristic',
    fallback_model: 'truthful-assistant-v1',
    temperature: 0.3,
    max_tokens: 2048,
    description: 'Drafts tailored cover letters and answers to application screening questions.',
  },
];

export interface RoutedTaskResult<T> {
  data: T;
  provider: AIProviderName;
  modelName: string;
  usedFallback: boolean;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
}

export async function ensureDefaultModelConfigs(userId: string): Promise<ModelConfigRecord[]> {
  const db = getDb();
  const existing = await db.query<Record<string, unknown>>(
    `SELECT * FROM model_configurations WHERE user_id = $1`,
    [userId]
  );

  const existingByTask = new Map(existing.map((r) => [String(r.task_name), r]));
  for (const def of DEFAULT_TASK_CONFIGS) {
    if (!existingByTask.has(def.task_name)) {
      await db.execute(
        `INSERT INTO model_configurations (
          id, user_id, task_name, provider, model_name, fallback_provider, fallback_model,
          is_enabled, temperature, max_tokens, timeout_ms, extra_config
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          uuidv4(),
          userId,
          def.task_name,
          def.provider,
          def.model_name,
          def.fallback_provider,
          def.fallback_model,
          true,
          def.temperature,
          def.max_tokens,
          45000,
          { description: def.description, default_command: AI_TASK_COMMANDS[def.task_name] },
        ]
      );
    }
  }

  const rows = await db.query<Record<string, unknown>>(
    `SELECT * FROM model_configurations WHERE user_id = $1 AND task_name != $2 ORDER BY task_name ASC`,
    [userId, 'resume_generator']
  );
  return rows.map((row) => {
    const mapped = mapModelConfig(row);
    if (!mapped.extra_config.default_command) {
      mapped.extra_config = {
        ...mapped.extra_config,
        default_command: AI_TASK_COMMANDS[mapped.task_name] || '',
      };
    }
    return mapped;
  });
}

function mapModelConfig(row: Record<string, unknown>): ModelConfigRecord {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    task_name: String(row.task_name) as AITaskName,
    provider: String(row.provider) as AIProviderName,
    model_name: String(row.model_name),
    fallback_provider: String(row.fallback_provider) as AIProviderName,
    fallback_model: String(row.fallback_model),
    is_enabled: parseBoolColumn(row.is_enabled),
    temperature: Number(row.temperature ?? 0.2),
    max_tokens: Number(row.max_tokens ?? 2048),
    timeout_ms: Number(row.timeout_ms ?? 45000),
    extra_config: parseJsonColumn<Record<string, unknown>>(row.extra_config, {}),
  };
}

async function logModelExecution(params: {
  userId: string;
  taskName: AITaskName;
  provider: AIProviderName;
  modelName: string;
  status: 'success' | 'fallback' | 'error';
  latencyMs: number;
  promptTokens?: number;
  completionTokens?: number;
  estimatedCostUsd?: number;
  usedFallback?: boolean;
  errorMessage?: string;
}): Promise<void> {
  const db = getDb();
  await db.execute(
    `INSERT INTO model_execution_logs (
      id, user_id, task_name, provider, model_name, status, latency_ms,
      prompt_tokens, completion_tokens, estimated_cost_usd, used_fallback, error_message
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      uuidv4(),
      params.userId,
      params.taskName,
      params.provider,
      params.modelName,
      params.status,
      params.latencyMs,
      params.promptTokens ?? 0,
      params.completionTokens ?? 0,
      params.estimatedCostUsd ?? 0,
      params.usedFallback ?? false,
      params.errorMessage ?? '',
    ]
  );
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
    if (fenced) {
      return JSON.parse(fenced[1].trim());
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Model response did not contain valid JSON');
  }
}

/**
 * Execute an AI task through the configured model router with retries, JSON validation,
 * provider fallback, and full execution logging.
 */
export async function runRoutedTask<T>(options: {
  userId: string;
  taskName: AITaskName;
  prompt?: { systemPrompt: string; userPrompt: string; expectJson?: boolean };
  promptOverrideKey?: 'custom_command' | 'mail_command';
  validate?: (raw: unknown) => T;
  heuristicFallback: () => Promise<T> | T;
  maxRetries?: number;
}): Promise<RoutedTaskResult<T>> {
  const configs = await ensureDefaultModelConfigs(options.userId);
  const cfg = configs.find((c) => c.task_name === options.taskName);
  const start = Date.now();

  if (!cfg || !cfg.is_enabled || cfg.provider === 'heuristic' || !options.prompt) {
    const data = await options.heuristicFallback();
    const latencyMs = Date.now() - start;
    const modelName = cfg?.fallback_model || cfg?.model_name || 'deterministic-v1';
    await logModelExecution({
      userId: options.userId,
      taskName: options.taskName,
      provider: 'heuristic',
      modelName,
      status: 'success',
      latencyMs,
      usedFallback: false,
    });
    return {
      data,
      provider: 'heuristic',
      modelName,
      usedFallback: false,
      latencyMs,
      promptTokens: 0,
      completionTokens: 0,
      estimatedCostUsd: 0,
    };
  }

  const registry = getProviderRegistry();
  const savedCreds = await getUserProviderCredentialsMap(options.userId);

  const attemptProviders: Array<{ provider: AIProviderName; modelName: string }> = [
    { provider: cfg.provider, modelName: cfg.model_name },
  ];
  if (cfg.fallback_provider !== 'heuristic' && cfg.fallback_provider !== cfg.provider) {
    attemptProviders.push({ provider: cfg.fallback_provider, modelName: cfg.fallback_model });
  }

  let lastError = '';
  const retries = options.maxRetries ?? 1;

  for (let pIdx = 0; pIdx < attemptProviders.length; pIdx++) {
    const target = attemptProviders[pIdx];
    if (target.provider === 'heuristic') break;
    const adapter = registry[target.provider];
    const credRow = savedCreds.get(target.provider);
    const userApiKey = credRow?.apiKey || '';
    const userBaseUrl = credRow?.baseUrl || '';
    const hasUserCred = Boolean(credRow && credRow.isEnabled && (userApiKey || userBaseUrl));

    if (!adapter || (!adapter.isConfigured() && !hasUserCred)) {
      lastError = `Provider '${target.provider}' is not configured with credentials`;
      continue;
    }

    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const customCmd =
          typeof cfg.extra_config?.custom_command === 'string' ? cfg.extra_config.custom_command.trim() : '';
        const mailCmd =
          options.promptOverrideKey === 'mail_command' && typeof cfg.extra_config?.mail_command === 'string'
            ? cfg.extra_config.mail_command.trim()
            : '';
        const combinedSystemPrompt = [
          options.prompt.systemPrompt,
          customCmd ? `Additional User Command for ${options.taskName}:\n${customCmd}` : '',
          mailCmd ? `Additional User Auto-Mail Formatting Command:\n${mailCmd}` : '',
        ]
          .filter(Boolean)
          .join('\n\n');

        const callInput: LLMCallInput = {
          systemPrompt: combinedSystemPrompt,
          userPrompt: options.prompt.userPrompt,
          modelName: target.modelName,
          temperature: cfg.temperature,
          maxTokens: cfg.max_tokens,
          timeoutMs: cfg.timeout_ms,
          expectJson: options.prompt.expectJson,
          apiKey: userApiKey || undefined,
          baseUrl: userBaseUrl || undefined,
        };
        const res = await adapter.complete(callInput);
        const parsed = options.prompt.expectJson ? extractJsonObject(res.content) : res.content;
        const validated = options.validate ? options.validate(parsed) : (parsed as T);
        const latencyMs = Date.now() - start;
        const usedFallback = pIdx > 0;

        await logModelExecution({
          userId: options.userId,
          taskName: options.taskName,
          provider: res.provider,
          modelName: res.modelName,
          status: usedFallback ? 'fallback' : 'success',
          latencyMs,
          promptTokens: res.promptTokens,
          completionTokens: res.completionTokens,
          estimatedCostUsd: res.estimatedCostUsd,
          usedFallback,
        });

        return {
          data: validated,
          provider: res.provider,
          modelName: res.modelName,
          usedFallback,
          latencyMs,
          promptTokens: res.promptTokens,
          completionTokens: res.completionTokens,
          estimatedCostUsd: res.estimatedCostUsd,
        };
      } catch (err) {
        const rawErr = err instanceof Error ? err.message : String(err);
        lastError = redactProviderSecrets(rawErr, credRow);
        log.warn('AI provider attempt failed', {
          taskName: options.taskName,
          provider: target.provider,
          attempt,
          error: lastError,
        });
      }
    }
  }

  // Fallback to deterministic local heuristic
  const data = await options.heuristicFallback();
  const latencyMs = Date.now() - start;
  const fallbackModel = cfg.fallback_model || 'deterministic-v1';
  await logModelExecution({
    userId: options.userId,
    taskName: options.taskName,
    provider: 'heuristic',
    modelName: fallbackModel,
    status: 'fallback',
    latencyMs,
    usedFallback: true,
    errorMessage: lastError,
  });

  return {
    data,
    provider: 'heuristic',
    modelName: fallbackModel,
    usedFallback: true,
    latencyMs,
    promptTokens: 0,
    completionTokens: 0,
    estimatedCostUsd: 0,
  };
}
