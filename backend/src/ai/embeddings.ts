import { getEnv } from '../config/env';
import { getDb, parseBoolColumn } from '../database/client';
import { getUserProviderCredentials, redactProviderSecrets } from '../services/aiProviderService';
import { extractSkillsFromText } from './skillsTaxonomy';

export const EMBEDDING_DIM = 384;

function fnv1aHash(token: string): number {
  let hash = 2166136261;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Generate a deterministic 384-dimensional L2-normalized semantic vector using
 * weighted word unigrams, bigrams, character trigrams, and normalized skills.
 * Runs completely offline without GPU or model downloads.
 */
export function generateDeterministicEmbedding(text: string, dim = EMBEDDING_DIM): number[] {
  const vec = new Float64Array(dim);
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return Array.from(vec);

  const tokens = cleaned.split(' ').filter((t) => t.length >= 2);
  const addFeature = (feature: string, weight: number) => {
    const h = fnv1aHash(feature);
    const idx = h % dim;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    addFeature(`w:${tok}`, 1.0);
    if (i + 1 < tokens.length) {
      addFeature(`b:${tok}_${tokens[i + 1]}`, 1.25);
    }
    if (tok.length >= 4) {
      for (let j = 0; j <= tok.length - 3; j++) {
        addFeature(`c:${tok.slice(j, j + 3)}`, 0.35);
      }
    }
  }

  // Boost canonical skill signals so semantically equivalent terms align strongly
  const skills = extractSkillsFromText(text);
  for (const sk of skills) {
    addFeature(`skill:${sk.normalizedKey}`, 2.5);
    addFeature(`cat:${sk.category}`, 1.0);
  }

  // L2 normalize
  let normSq = 0;
  for (let i = 0; i < dim; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return Array.from(vec);

  const out: number[] = new Array(dim);
  for (let i = 0; i < dim; i++) {
    out[i] = Number((vec[i] / norm).toFixed(6));
  }
  return out;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

function normalizeVector(vec: number[]): number[] {
  let normSq = 0;
  for (const v of vec) normSq += v * v;
  const norm = Math.sqrt(normSq);
  if (norm === 0) return vec;
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

/**
 * Generates semantic embeddings using a user-configured OpenAI-compatible or Ollama
 * embeddings endpoint when enabled in model_configurations, falling back seamlessly to
 * deterministic 384-d vectors if unconfigured or offline.
 */
export async function generateSemanticEmbeddingForUser(
  userId: string,
  text: string
): Promise<{ vector: number[]; provider: string; modelName: string; usedFallback: boolean }> {
  const cleanText = text.trim();
  if (!cleanText) {
    return {
      vector: generateDeterministicEmbedding(''),
      provider: 'heuristic',
      modelName: 'hashed-ngram-384d-v1',
      usedFallback: false,
    };
  }

  try {
    const db = getDb();
    const cfg = await db.queryOne<{ provider: string; model_name: string; is_enabled: unknown; timeout_ms: number }>(
      `SELECT provider, model_name, is_enabled, timeout_ms FROM model_configurations WHERE user_id = $1 AND task_name = $2`,
      [userId, 'embeddings']
    );

    if (
      cfg &&
      parseBoolColumn(cfg.is_enabled) &&
      (cfg.provider === 'openai' || cfg.provider === 'cloudflare' || cfg.provider === 'ollama')
    ) {
      const env = getEnv();
      const creds = await getUserProviderCredentials(userId, cfg.provider);
      const timeoutMs = Number(cfg.timeout_ms ?? 15000);

      if (cfg.provider === 'openai' || cfg.provider === 'cloudflare') {
        const apiKey = creds?.apiKey || (cfg.provider === 'openai' ? env.OPENAI_API_KEY : '');
        const baseUrl = (creds?.baseUrl || (cfg.provider === 'openai' ? env.OPENAI_BASE_URL : '')).replace(/\/+$/, '');
        const defaultEmbModel = cfg.provider === 'cloudflare' ? '@cf/baai/bge-large-en-v1.5' : 'text-embedding-3-small';
        if (apiKey && baseUrl) {
          const res = await fetch(`${baseUrl}/embeddings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({ model: cfg.model_name || defaultEmbModel, input: cleanText.slice(0, 6000) }),
            signal: AbortSignal.timeout(timeoutMs),
          });
          if (res.ok) {
            const payload = (await res.json()) as { data?: Array<{ embedding?: number[] }> };
            const emb = payload.data?.[0]?.embedding;
            if (Array.isArray(emb) && emb.length > 0) {
              return { vector: normalizeVector(emb), provider: cfg.provider, modelName: cfg.model_name, usedFallback: false };
            }
          } else {
            const msg = redactProviderSecrets(`Embeddings HTTP ${res.status}`, creds);
            throw new Error(msg);
          }
        }
      } else if (cfg.provider === 'ollama') {
        const baseUrl = (creds?.baseUrl || env.OLLAMA_BASE_URL).replace(/\/+$/, '');
        if (baseUrl && (env.ENABLE_OLLAMA || creds?.baseUrl)) {
          const res = await fetch(`${baseUrl}/api/embeddings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: cfg.model_name || 'nomic-embed-text', prompt: cleanText.slice(0, 6000) }),
            signal: AbortSignal.timeout(timeoutMs),
          });
          if (res.ok) {
            const payload = (await res.json()) as { embedding?: number[] };
            if (Array.isArray(payload.embedding) && payload.embedding.length > 0) {
              return {
                vector: normalizeVector(payload.embedding),
                provider: 'ollama',
                modelName: cfg.model_name,
                usedFallback: false,
              };
            }
          }
        }
      }
    }
  } catch {
    // Fall back safely to local deterministic embeddings
  }

  return {
    vector: generateDeterministicEmbedding(cleanText),
    provider: 'heuristic',
    modelName: 'hashed-ngram-384d-v1',
    usedFallback: true,
  };
}
