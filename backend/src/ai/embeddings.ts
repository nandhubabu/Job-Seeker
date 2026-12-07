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
