import { getEnv } from '../config/env';
import { ExternalServiceError } from '../core/errors';

export interface JobDiscoveryParams {
  keywords?: string;
  title?: string;
  skills?: string[];
  location?: string;
  country?: string;
  workMode?: string;
  employmentType?: string;
  company?: string;
  datePostedDays?: number;
  page?: number;
  limit?: number;
}

export interface NormalizedJobPayload {
  externalId: string;
  companyName: string;
  companyWebsite: string;
  companyLogoUrl: string;
  title: string;
  description: string;
  location: string;
  country: string;
  workMode: 'remote' | 'hybrid' | 'onsite' | 'unknown';
  employmentType: 'full_time' | 'internship' | 'trainee' | 'contract' | 'part_time';
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string;
  salaryText: string;
  publishedAt: string | null; // Never fabricate if source does not provide
  applicationDeadline: string | null;
  sourceName: string;
  sourceUrl: string;
  applicationUrl: string;
  careerPageUrl: string;
  contactEmail?: string;
  rawPayload: Record<string, unknown>;
}

export interface JobStatusCheckResult {
  status: 'active' | 'expired' | 'unavailable';
  reason: string;
}

export interface JobConnector {
  readonly connectorType: string;
  discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]>;
  getJobDetails(externalId: string, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload | null>;
  checkJobStatus(job: { externalId: string; sourceUrl: string; applicationUrl: string }, sourceConfig: Record<string, unknown>): Promise<JobStatusCheckResult>;
  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

export function stripHtml(html: string): string {
  if (!html) return '';
  let text = html;
  // Two passes handle double-escaped HTML entities from Greenhouse/ATS feeds
  for (let pass = 0; pass < 2; pass++) {
    text = decodeHtmlEntities(text);
    text = text
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|h1|h2|h3|h4|h5|h6|tr|section|article)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '- ')
      .replace(/<[^>]+>/g, ' ');
  }
  return text
    .replace(/\{\{[^}]+\}\}/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function inferWorkMode(text: string): 'remote' | 'hybrid' | 'onsite' | 'unknown' {
  const lower = text.toLowerCase();
  if (/\bremote\b/.test(lower)) return 'remote';
  if (/\bhybrid\b/.test(lower)) return 'hybrid';
  if (/\b(on-site|onsite|in-office|in office)\b/.test(lower)) return 'onsite';
  return 'unknown';
}

export function inferEmploymentType(text: string): NormalizedJobPayload['employmentType'] {
  const lower = text.toLowerCase();
  if (/\bintern(?:ship)?\b/.test(lower)) return 'internship';
  if (/\btrainee\b/.test(lower)) return 'trainee';
  if (/\bcontract\b/.test(lower)) return 'contract';
  if (/\bpart[- ]time\b/.test(lower)) return 'part_time';
  return 'full_time';
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  maxRetries = 2
): Promise<Response> {
  const env = getEnv();
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), env.HTTP_REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          'User-Agent': 'AI-Job-Seeker-Assistant/1.0 (+https://github.com/nandhubabu/Job-Seeker)',
          Accept: 'application/json, text/html;q=0.9',
          ...(init.headers || {}),
        },
      });
      clearTimeout(timer);

      if (res.status === 429 && attempt < maxRetries) {
        const retryAfterSec = Number(res.headers.get('retry-after') || '1');
        await new Promise((r) => setTimeout(r, Math.min(5000, Math.max(300, retryAfterSec * 1000))));
        continue;
      }
      if (res.status >= 500 && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
    }
  }

  throw new ExternalServiceError(
    `HTTP request failed for ${url}: ${lastError instanceof Error ? lastError.message : String(lastError)}`
  );
}

export function matchesDiscoveryFilters(job: NormalizedJobPayload, params: JobDiscoveryParams): boolean {
  if (params.keywords) {
    const tokens = params.keywords
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    const haystack = `${job.title} ${job.description} ${job.companyName}`.toLowerCase();
    if (tokens.length > 0 && !tokens.some((t) => haystack.includes(t))) return false;
  }
  if (params.title) {
    if (!job.title.toLowerCase().includes(params.title.toLowerCase())) return false;
  }
  if (params.location) {
    if (!job.location.toLowerCase().includes(params.location.toLowerCase())) return false;
  }
  if (params.workMode && params.workMode !== 'all' && job.workMode !== 'unknown') {
    if (job.workMode !== params.workMode) return false;
  }
  if (params.company) {
    if (!job.companyName.toLowerCase().includes(params.company.toLowerCase())) return false;
  }
  return true;
}
