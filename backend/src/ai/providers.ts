import { getEnv } from '../config/env';

export type AIProviderName = 'openai' | 'cloudflare' | 'gemini' | 'anthropic' | 'ollama' | 'heuristic';

export interface LLMCallInput {
  systemPrompt: string;
  userPrompt: string;
  modelName: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  expectJson?: boolean;
  apiKey?: string;
  baseUrl?: string;
}

export interface LLMCallResult {
  content: string;
  provider: AIProviderName;
  modelName: string;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
}

const COST_PER_1K_TOKENS_USD: Record<string, { input: number; output: number }> = {
  'gpt-4o-mini': { input: 0.00015, output: 0.0006 },
  'gpt-4o': { input: 0.0025, output: 0.01 },
  'gemini-3-flash-preview': { input: 0.0001, output: 0.0004 },
  'gemini-2.0-flash': { input: 0.0001, output: 0.0004 },
  'gemini-1.5-pro': { input: 0.00125, output: 0.005 },
  'claude-3-5-haiku-latest': { input: 0.0008, output: 0.004 },
  'claude-3-5-sonnet-latest': { input: 0.003, output: 0.015 },
};

export function estimateCostUsd(modelName: string, promptTokens: number, completionTokens: number): number {
  const rate = COST_PER_1K_TOKENS_USD[modelName];
  if (!rate) return 0;
  return Number(((promptTokens / 1000) * rate.input + (completionTokens / 1000) * rate.output).toFixed(6));
}

export interface LLMProviderAdapter {
  readonly providerName: AIProviderName;
  isConfigured(): boolean;
  complete(input: LLMCallInput): Promise<LLMCallResult>;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export class OpenAICompatibleAdapter implements LLMProviderAdapter {
  public readonly providerName: 'openai' | 'cloudflare';
  private readonly defaultModel: string;

  constructor(providerName: 'openai' | 'cloudflare' = 'openai', defaultModel = 'gpt-4o-mini') {
    this.providerName = providerName;
    this.defaultModel = defaultModel;
  }

  isConfigured(): boolean {
    return this.providerName === 'openai' && Boolean(getEnv().OPENAI_API_KEY);
  }

  async complete(input: LLMCallInput): Promise<LLMCallResult> {
    const env = getEnv();
    const apiKey = input.apiKey || (this.providerName === 'openai' ? env.OPENAI_API_KEY : '');
    if (!apiKey) {
      throw new Error(`${this.providerName.toUpperCase()} API key is not configured`);
    }
    const baseUrl = (input.baseUrl || (this.providerName === 'openai' ? env.OPENAI_BASE_URL : '')).replace(
      /\/+$/,
      ''
    );
    if (!baseUrl) {
      throw new Error(`${this.providerName.toUpperCase()} base URL is not configured`);
    }
    const modelName = input.modelName || this.defaultModel;
    const body: Record<string, unknown> = {
      model: modelName,
      messages: [
        { role: 'system', content: input.systemPrompt },
        { role: 'user', content: input.userPrompt },
      ],
      temperature: input.temperature ?? 0.2,
      max_tokens: input.maxTokens ?? 2048,
    };
    if (input.expectJson) {
      body.response_format = { type: 'json_object' };
    }

    const res = await fetchWithTimeout(
      `${baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
      },
      input.timeoutMs ?? env.AI_REQUEST_TIMEOUT_MS
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`${this.providerName} API HTTP ${res.status}: ${errText.slice(0, 300)}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const content = json.choices?.[0]?.message?.content ?? '';
    const promptTokens = json.usage?.prompt_tokens ?? 0;
    const completionTokens = json.usage?.completion_tokens ?? 0;
    return {
      content,
      provider: this.providerName,
      modelName,
      promptTokens,
      completionTokens,
      estimatedCostUsd: estimateCostUsd(modelName, promptTokens, completionTokens),
    };
  }
}

export class GeminiAdapter implements LLMProviderAdapter {
  public readonly providerName = 'gemini' as const;

  isConfigured(): boolean {
    return Boolean(getEnv().GEMINI_API_KEY);
  }

  async complete(input: LLMCallInput): Promise<LLMCallResult> {
    const env = getEnv();
    const apiKey = input.apiKey || env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }
    const model = input.modelName || 'gemini-3-flash-preview';
    const rawBase = (input.baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
    const versionBase = rawBase.endsWith('/v1beta') || rawBase.endsWith('/v1') ? rawBase : `${rawBase}/v1beta`;
    const url = `${versionBase}/models/${encodeURIComponent(model)}:generateContent`;

    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: input.systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: input.userPrompt }] }],
          generationConfig: {
            temperature: input.temperature ?? 0.2,
            maxOutputTokens: input.maxTokens ?? 2048,
            ...(input.expectJson ? { responseMimeType: 'application/json' } : {}),
          },
        }),
      },
      input.timeoutMs ?? env.AI_REQUEST_TIMEOUT_MS
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API HTTP ${res.status}: ${errText.slice(0, 300)}`);
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const content = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const promptTokens = json.usageMetadata?.promptTokenCount ?? 0;
    const completionTokens = json.usageMetadata?.candidatesTokenCount ?? 0;
    return {
      content,
      provider: 'gemini',
      modelName: model,
      promptTokens,
      completionTokens,
      estimatedCostUsd: estimateCostUsd(model, promptTokens, completionTokens),
    };
  }
}

export class AnthropicAdapter implements LLMProviderAdapter {
  public readonly providerName = 'anthropic' as const;

  isConfigured(): boolean {
    return Boolean(getEnv().ANTHROPIC_API_KEY);
  }

  async complete(input: LLMCallInput): Promise<LLMCallResult> {
    const env = getEnv();
    const apiKey = input.apiKey || env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error('ANTHROPIC_API_KEY is not configured');
    }
    const model = input.modelName || 'claude-3-5-haiku-latest';
    const rawBase = (input.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
    const messagesUrl = rawBase.endsWith('/messages')
      ? rawBase
      : rawBase.endsWith('/v1')
        ? `${rawBase}/messages`
        : `${rawBase}/v1/messages`;

    const res = await fetchWithTimeout(
      messagesUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          system: input.systemPrompt,
          max_tokens: input.maxTokens ?? 2048,
          temperature: input.temperature ?? 0.2,
          messages: [{ role: 'user', content: input.userPrompt }],
        }),
      },
      input.timeoutMs ?? env.AI_REQUEST_TIMEOUT_MS
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Anthropic API HTTP ${res.status}: ${errText.slice(0, 300)}`);
    }

    const json = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const content = json.content?.find((c) => c.type === 'text')?.text ?? '';
    const promptTokens = json.usage?.input_tokens ?? 0;
    const completionTokens = json.usage?.output_tokens ?? 0;
    return {
      content,
      provider: 'anthropic',
      modelName: model,
      promptTokens,
      completionTokens,
      estimatedCostUsd: estimateCostUsd(model, promptTokens, completionTokens),
    };
  }
}

export class OllamaAdapter implements LLMProviderAdapter {
  public readonly providerName = 'ollama' as const;

  isConfigured(): boolean {
    const env = getEnv();
    return env.ENABLE_OLLAMA && Boolean(env.OLLAMA_BASE_URL);
  }

  async complete(input: LLMCallInput): Promise<LLMCallResult> {
    const env = getEnv();
    if (!env.ENABLE_OLLAMA && !input.baseUrl) {
      throw new Error('Ollama is disabled');
    }
    const baseUrl = (input.baseUrl || env.OLLAMA_BASE_URL).replace(/\/+$/, '');
    const model = input.modelName || 'llama3.2';

    const res = await fetchWithTimeout(
      `${baseUrl}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: false,
          ...(input.expectJson ? { format: 'json' } : {}),
          options: { temperature: input.temperature ?? 0.2 },
          messages: [
            { role: 'system', content: input.systemPrompt },
            { role: 'user', content: input.userPrompt },
          ],
        }),
      },
      input.timeoutMs ?? env.AI_REQUEST_TIMEOUT_MS
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Ollama API HTTP ${res.status}: ${errText.slice(0, 300)}`);
    }

    const json = (await res.json()) as {
      message?: { content?: string };
      prompt_eval_count?: number;
      eval_count?: number;
    };
    return {
      content: json.message?.content ?? '',
      provider: 'ollama',
      modelName: model,
      promptTokens: json.prompt_eval_count ?? 0,
      completionTokens: json.eval_count ?? 0,
      estimatedCostUsd: 0,
    };
  }
}

export function getProviderRegistry(): Record<Exclude<AIProviderName, 'heuristic'>, LLMProviderAdapter> {
  return {
    openai: new OpenAICompatibleAdapter('openai', 'gpt-4o-mini'),
    cloudflare: new OpenAICompatibleAdapter('cloudflare', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'),
    gemini: new GeminiAdapter(),
    anthropic: new AnthropicAdapter(),
    ollama: new OllamaAdapter(),
  };
}
