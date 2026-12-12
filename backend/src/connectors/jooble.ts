import { getEnv } from '../config/env';
import { ValidationError } from '../core/errors';
import {
  type JobConnector,
  type JobDiscoveryParams,
  type JobStatusCheckResult,
  type NormalizedJobPayload,
  fetchWithRetry,
  inferEmploymentType,
  inferWorkMode,
  stripHtml,
} from './base';

interface JoobleJobRaw {
  id: string | number;
  title?: string;
  location?: string;
  snippet?: string;
  salary?: string;
  source?: string;
  type?: string;
  link?: string;
  company?: string;
  updated?: string;
}

/**
 * Official Jooble REST API connector aggregating job postings across partner
 * job boards and regional portals using a free Jooble API key.
 */
export class JoobleConnector implements JobConnector {
  public readonly connectorType = 'jooble';

  private getApiKey(sourceConfig: Record<string, unknown>): string {
    const env = getEnv();
    const apiKey = String(sourceConfig.apiKey || env.JOOBLE_API_KEY || '').trim();
    if (!apiKey) {
      throw new ValidationError(
        'Jooble connector requires an API key (save it in this source config or set JOOBLE_API_KEY in .env).'
      );
    }
    return apiKey;
  }

  normalize(raw: JoobleJobRaw): NormalizedJobPayload {
    const title = stripHtml(raw.title || 'Software Developer');
    const desc = stripHtml(raw.snippet || '');
    const location = stripHtml(raw.location || '');
    const publisherNote = raw.source ? `Source portal: ${raw.source}.\n\n` : '';
    const isIndia = /\b(?:india|bengaluru|bangalore|kochi|trivandrum|chennai|hyderabad|pune|mumbai|noida|gurgaon)\b/i.test(
      location
    );

    return {
      externalId: String(raw.id),
      companyName: stripHtml(raw.company || 'Employer'),
      companyWebsite: '',
      companyLogoUrl: '',
      title,
      description: `${publisherNote}${desc}`.trim(),
      location,
      country: isIndia ? 'IN' : '',
      workMode: inferWorkMode(`${title} ${location} ${desc}`),
      employmentType: inferEmploymentType(`${title} ${raw.type || ''}`),
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: isIndia ? 'INR' : '',
      salaryText: stripHtml(raw.salary || ''),
      publishedAt: raw.updated ? new Date(raw.updated).toISOString() : null,
      applicationDeadline: null,
      sourceName: 'jooble',
      sourceUrl: raw.link || '',
      applicationUrl: raw.link || '',
      careerPageUrl: '',
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const apiKey = this.getApiKey(sourceConfig);
    const keywords = String(sourceConfig.query || params.keywords || params.title || 'software developer').trim();
    const location = String(sourceConfig.location || params.location || 'India').trim();
    const page = String(params.page ?? 1);
    const limit = Math.min(50, Number(sourceConfig.limit ?? params.limit ?? 25));

    const res = await fetchWithRetry(`https://jooble.org/api/${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keywords, location, page }),
    });
    if (!res.ok) {
      throw new Error(`Jooble API HTTP ${res.status}`);
    }
    const payload = (await res.json()) as { jobs?: JoobleJobRaw[] };
    return (payload.jobs || []).slice(0, limit).map((r) => this.normalize(r));
  }

  async getJobDetails(): Promise<NormalizedJobPayload | null> {
    return null;
  }

  async checkJobStatus(job: { externalId: string; sourceUrl: string; applicationUrl: string }): Promise<JobStatusCheckResult> {
    const target = job.applicationUrl || job.sourceUrl;
    if (!target) return { status: 'unavailable', reason: 'No listing URL stored' };
    try {
      const res = await fetchWithRetry(target, { method: 'HEAD' }, 0);
      if (res.status === 404 || res.status === 410) {
        return { status: 'expired', reason: `Portal URL returned HTTP ${res.status}` };
      }
      return { status: 'active', reason: `URL reachable (HTTP ${res.status})` };
    } catch {
      return { status: 'unavailable', reason: 'Unable to reach job URL' };
    }
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
