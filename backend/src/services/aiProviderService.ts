import { v4 as uuidv4 } from 'uuid';
import { getProviderRegistry, type AIProviderName } from '../ai/providers';
import { getEnv } from '../config/env';
import { ValidationError } from '../core/errors';
import { decryptSecret, encryptSecret } from '../core/security';
import { getDb, parseBoolColumn } from '../database/client';
import { recordAuditLog } from './authService';

export type ConfigurableAIProvider = 'openai' | 'cloudflare' | 'gemini' | 'anthropic' | 'ollama';

const CONFIGURABLE_PROVIDERS: ConfigurableAIProvider[] = ['openai', 'cloudflare', 'gemini', 'anthropic', 'ollama'];
const ENC_PREFIX = 'enc:v1:';

export interface WriteOnlyProviderStatus {
  name: AIProviderName;
  configured: boolean;
  hasApiKey: boolean;
  hasBaseUrl: boolean;
  source: 'user' | 'env' | 'built_in' | 'none';
  updatedAt: string | null;
  note?: string;
}

export interface DecryptedProviderCreds {
  provider: ConfigurableAIProvider;
  apiKey: string;
  baseUrl: string;
  isEnabled: boolean;
}

function validateHttpUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ValidationError('Invalid API URL format. Must be a valid http:// or https:// URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('Invalid API URL protocol. Only http:// and https:// URLs are allowed.');
  }
  return trimmed.replace(/\/+$/, '');
}

function encryptUrl(url: string): string {
  const clean = validateHttpUrl(url);
  return `${ENC_PREFIX}${encryptSecret(clean)}`;
}

function decryptUrl(stored: string | null | undefined): string {
  const val = String(stored ?? '').trim();
  if (!val) return '';
  if (val.startsWith(ENC_PREFIX)) {
    try {
      return decryptSecret(val.slice(ENC_PREFIX.length));
    } catch {
      return '';
    }
  }
  // Legacy unencrypted row fallback
  return val;
}

function safeDecryptKey(stored: string | null | undefined): string {
  const val = String(stored ?? '').trim();
  if (!val) return '';
  try {
    return decryptSecret(val);
  } catch {
    return '';
  }
}

export function isConfigurableProvider(value: string): value is ConfigurableAIProvider {
  return (CONFIGURABLE_PROVIDERS as string[]).includes(value);
}

export async function getUserProviderCredentialsMap(
  userId: string
): Promise<Map<string, DecryptedProviderCreds>> {
  const db = getDb();
  const rows = await db
    .query<{ provider: string; encrypted_api_key: string; base_url: string; is_enabled: unknown }>(
      `SELECT provider, encrypted_api_key, base_url, is_enabled FROM user_ai_providers WHERE user_id = $1`,
      [userId]
    )
    .catch(() => []);

  const map = new Map<string, DecryptedProviderCreds>();
  for (const r of rows) {
    if (!isConfigurableProvider(r.provider)) continue;
    map.set(r.provider, {
      provider: r.provider,
      apiKey: safeDecryptKey(r.encrypted_api_key),
      baseUrl: decryptUrl(r.base_url),
      isEnabled: parseBoolColumn(r.is_enabled),
    });
  }
  return map;
}

export async function getUserProviderCredentials(
  userId: string,
  provider: ConfigurableAIProvider
): Promise<DecryptedProviderCreds | null> {
  const db = getDb();
  const row = await db.queryOne<{ provider: string; encrypted_api_key: string; base_url: string; is_enabled: unknown }>(
    `SELECT provider, encrypted_api_key, base_url, is_enabled FROM user_ai_providers WHERE user_id = $1 AND provider = $2`,
    [userId, provider]
  );
  if (!row) return null;
  return {
    provider,
    apiKey: safeDecryptKey(row.encrypted_api_key),
    baseUrl: decryptUrl(row.base_url),
    isEnabled: parseBoolColumn(row.is_enabled),
  };
}

/**
 * Returns strictly write-only status flags. Never returns stored API URLs or API keys.
 */
export async function getProviderStatusesWriteOnly(userId: string): Promise<WriteOnlyProviderStatus[]> {
  const reg = getProviderRegistry();
  const db = getDb();
  const rows = await db.query<{
    provider: string;
    encrypted_api_key: string;
    base_url: string;
    is_enabled: unknown;
    updated_at: string;
  }>(
    `SELECT provider, encrypted_api_key, base_url, is_enabled, updated_at FROM user_ai_providers WHERE user_id = $1`,
    [userId]
  );
  const rowMap = new Map(rows.map((r) => [r.provider, r]));

  const buildStatus = (name: ConfigurableAIProvider, envConfigured: boolean): WriteOnlyProviderStatus => {
    const row = rowMap.get(name);
    const hasApiKey = Boolean(row?.encrypted_api_key && safeDecryptKey(row.encrypted_api_key));
    const hasBaseUrl = Boolean(row?.base_url && decryptUrl(row.base_url));
    const userReady = Boolean(row && parseBoolColumn(row.is_enabled) && (hasApiKey || hasBaseUrl));
    const configured = envConfigured || userReady;
    return {
      name,
      configured,
      hasApiKey,
      hasBaseUrl,
      source: userReady ? 'user' : envConfigured ? 'env' : 'none',
      updatedAt: row?.updated_at ? String(row.updated_at) : null,
    };
  };

  return [
    {
      name: 'heuristic',
      configured: true,
      hasApiKey: false,
      hasBaseUrl: false,
      source: 'built_in',
      updatedAt: null,
      note: 'Built-in deterministic local NLP & scoring engine (always available)',
    },
    buildStatus('openai', reg.openai.isConfigured()),
    buildStatus('cloudflare', reg.cloudflare.isConfigured()),
    buildStatus('gemini', reg.gemini.isConfigured()),
    buildStatus('anthropic', reg.anthropic.isConfigured()),
    buildStatus('ollama', reg.ollama.isConfigured()),
  ];
}

export async function saveUserAiProvider(
  userId: string,
  input: {
    provider: ConfigurableAIProvider;
    api_key?: string;
    base_url?: string;
    is_enabled?: boolean;
  }
): Promise<WriteOnlyProviderStatus> {
  const db = getDb();
  const existing = await db.queryOne<{ id: string; encrypted_api_key: string; base_url: string; is_enabled: unknown }>(
    `SELECT id, encrypted_api_key, base_url, is_enabled FROM user_ai_providers WHERE user_id = $1 AND provider = $2`,
    [userId, input.provider]
  );

  const trimmedKey = input.api_key !== undefined ? input.api_key.trim() : '';
  const trimmedUrl = input.base_url !== undefined ? input.base_url.trim() : '';

  const nextEncKey = trimmedKey ? encryptSecret(trimmedKey) : existing?.encrypted_api_key ?? '';
  const nextEncUrl = trimmedUrl
    ? encryptUrl(trimmedUrl)
    : existing?.base_url && !String(existing.base_url).startsWith(ENC_PREFIX)
      ? encryptUrl(String(existing.base_url))
      : existing?.base_url ?? '';
  const nextEnabled = input.is_enabled ?? (existing ? parseBoolColumn(existing.is_enabled) : true);
  const nowIso = new Date().toISOString();

  if (existing) {
    await db.execute(
      `UPDATE user_ai_providers SET encrypted_api_key=$1, base_url=$2, is_enabled=$3, updated_at=$4 WHERE id=$5`,
      [nextEncKey, nextEncUrl, nextEnabled, nowIso, existing.id]
    );
  } else {
    if (!nextEncKey && !nextEncUrl) {
      throw new ValidationError('Provide an API URL or API Key to save.');
    }
    await db.execute(
      `INSERT INTO user_ai_providers (id, user_id, provider, encrypted_api_key, base_url, is_enabled)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [uuidv4(), userId, input.provider, nextEncKey, nextEncUrl, nextEnabled]
    );
  }

  await recordAuditLog({
    userId,
    action: 'ai.provider.update',
    resourceType: 'user_ai_provider',
    resourceId: input.provider,
    details: {
      provider: input.provider,
      updatedUrl: Boolean(trimmedUrl),
      updatedKey: Boolean(trimmedKey),
    },
  });

  const statuses = await getProviderStatusesWriteOnly(userId);
  return statuses.find((s) => s.name === input.provider)!;
}

export async function clearUserAiProvider(userId: string, provider: ConfigurableAIProvider): Promise<void> {
  const db = getDb();
  await db.execute(`DELETE FROM user_ai_providers WHERE user_id = $1 AND provider = $2`, [userId, provider]);
  await recordAuditLog({
    userId,
    action: 'ai.provider.clear',
    resourceType: 'user_ai_provider',
    resourceId: provider,
  });
}

function parseDotEnvText(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim().replace(/^export\s+/i, '');
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && val) out[key] = val;
  }
  return out;
}

export async function uploadUserAiProviderConfig(
  userId: string,
  buffer: Buffer,
  filename: string,
  defaultProvider: ConfigurableAIProvider = 'openai'
): Promise<{ savedProviders: ConfigurableAIProvider[] }> {
  const env = getEnv();
  if (buffer.length <= 0) {
    throw new ValidationError('Uploaded config file is empty.');
  }
  if (buffer.length > env.maxUploadSizeBytes) {
    throw new ValidationError('Uploaded config file is too large.');
  }

  const rawText = buffer.toString('utf-8').trim();
  const isJson = filename.toLowerCase().endsWith('.json') || rawText.startsWith('{') || rawText.startsWith('[');
  const updates = new Map<ConfigurableAIProvider, { api_key?: string; base_url?: string }>();

  const setField = (provider: ConfigurableAIProvider, field: 'api_key' | 'base_url', value: unknown) => {
    if (typeof value !== 'string' || !value.trim()) return;
    const cur = updates.get(provider) ?? {};
    cur[field] = value.trim();
    updates.set(provider, cur);
  };

  const absorbFlatMap = (obj: Record<string, unknown>, fallbackProvider: ConfigurableAIProvider) => {
    const targetRaw = typeof obj.provider === 'string' ? obj.provider.trim().toLowerCase() : '';
    const target = isConfigurableProvider(targetRaw) ? targetRaw : fallbackProvider;

    for (const [rawK, rawV] of Object.entries(obj)) {
      if (typeof rawV !== 'string' || !rawV.trim()) continue;
      const k = rawK.trim().toUpperCase();
      if (k === 'OPENAI_BASE_URL' || k === 'OPENAI_API_URL') setField('openai', 'base_url', rawV);
      else if (k === 'OPENAI_API_KEY') setField('openai', 'api_key', rawV);
      else if (k === 'CLOUDFLARE_BASE_URL' || k === 'CLOUDFLARE_API_URL') setField('cloudflare', 'base_url', rawV);
      else if (k === 'CLOUDFLARE_API_KEY' || k === 'CLOUDFLARE_API_TOKEN') setField('cloudflare', 'api_key', rawV);
      else if (k === 'GEMINI_BASE_URL' || k === 'GEMINI_API_URL') setField('gemini', 'base_url', rawV);
      else if (k === 'GEMINI_API_KEY') setField('gemini', 'api_key', rawV);
      else if (k === 'ANTHROPIC_BASE_URL' || k === 'ANTHROPIC_API_URL') setField('anthropic', 'base_url', rawV);
      else if (k === 'ANTHROPIC_API_KEY') setField('anthropic', 'api_key', rawV);
      else if (k === 'OLLAMA_BASE_URL' || k === 'OLLAMA_API_URL') setField('ollama', 'base_url', rawV);
      else if (k === 'API_URL' || k === 'BASE_URL' || k === 'URL' || k === 'APIURL' || k === 'BASEURL') {
        setField(target, 'base_url', rawV);
      } else if (k === 'API_KEY' || k === 'KEY' || k === 'APIKEY' || k === 'TOKEN') {
        setField(target, 'api_key', rawV);
      }
    }
  };

  if (isJson) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new ValidationError('Invalid JSON format in uploaded config file.');
    }
    const items = Array.isArray(parsed) ? parsed : [parsed];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      absorbFlatMap(record, defaultProvider);
      for (const p of CONFIGURABLE_PROVIDERS) {
        const nested = record[p];
        if (nested && typeof nested === 'object') {
          absorbFlatMap({ ...(nested as Record<string, unknown>), provider: p }, p);
        }
      }
    }
  } else {
    const kv = parseDotEnvText(rawText);
    absorbFlatMap(kv, defaultProvider);
  }

  if (updates.size === 0) {
    throw new ValidationError(
      'No API URL or API key found in file. Use keys like API_URL / BASE_URL / API_KEY or OPENAI_BASE_URL / OPENAI_API_KEY.'
    );
  }

  const savedProviders: ConfigurableAIProvider[] = [];
  for (const [provider, payload] of updates.entries()) {
    await saveUserAiProvider(userId, { provider, ...payload, is_enabled: true });
    savedProviders.push(provider);
  }
  return { savedProviders };
}

export function redactProviderSecrets(
  text: string,
  creds?: { apiKey?: string; baseUrl?: string } | null
): string {
  let out = text || '';
  if (creds?.apiKey) {
    out = out.split(creds.apiKey).join('[REDACTED_API_KEY]');
  }
  if (creds?.baseUrl) {
    out = out.split(creds.baseUrl).join('[REDACTED_API_URL]');
    try {
      const host = new URL(creds.baseUrl).host;
      if (host) out = out.split(host).join('[REDACTED_HOST]');
    } catch {
      // ignore invalid URL
    }
  }
  return out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
}
