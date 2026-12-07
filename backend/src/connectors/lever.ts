import { ValidationError } from '../core/errors';
import {
  type JobConnector,
  type JobDiscoveryParams,
  type JobStatusCheckResult,
  type NormalizedJobPayload,
  fetchWithRetry,
  inferEmploymentType,
  inferWorkMode,
  matchesDiscoveryFilters,
  stripHtml,
} from './base';

interface LeverJobRaw {
  id: string;
  text: string;
  hostedUrl?: string;
  applyUrl?: string;
  createdAt?: number;
  workplaceType?: string;
  descriptionPlain?: string;
  description?: string;
  lists?: Array<{ text?: string; content?: string }>;
  categories?: {
    commitment?: string;
    department?: string;
    location?: string;
    team?: string;
  };
  salaryRange?: {
    min?: number;
    max?: number;
    currency?: string;
    interval?: string;
  };
}

export class LeverConnector implements JobConnector {
  public readonly connectorType = 'lever';

  private getCompanySlug(config: Record<string, unknown>): string {
    const slug = String(config.companySlug || config.company_slug || config.boardToken || '').trim();
    if (!slug) {
      throw new ValidationError('Lever source requires a companySlug.');
    }
    return slug;
  }

  normalize(raw: LeverJobRaw, companySlug: string, companyName: string): NormalizedJobPayload {
    const location = raw.categories?.location || '';
    const extraLists = (raw.lists || [])
      .map((l) => `${l.text || ''}\n${stripHtml(l.content || '')}`)
      .join('\n\n');
    const desc = [raw.descriptionPlain || stripHtml(raw.description || ''), extraLists].filter(Boolean).join('\n\n');
    const commitment = raw.categories?.commitment || '';
    const workplace = raw.workplaceType || '';

    return {
      externalId: raw.id,
      companyName,
      companyWebsite: '',
      companyLogoUrl: '',
      title: raw.text || 'Untitled Role',
      description: desc,
      location,
      country: '',
      workMode: inferWorkMode(`${workplace} ${location} ${raw.text}`),
      employmentType: inferEmploymentType(`${commitment} ${raw.text}`),
      salaryMin: raw.salaryRange?.min ?? null,
      salaryMax: raw.salaryRange?.max ?? null,
      salaryCurrency: raw.salaryRange?.currency || '',
      salaryText:
        raw.salaryRange?.min && raw.salaryRange?.max
          ? `${raw.salaryRange.currency || ''} ${raw.salaryRange.min} - ${raw.salaryRange.max}`.trim()
          : '',
      publishedAt: raw.createdAt ? new Date(raw.createdAt).toISOString() : null,
      applicationDeadline: null,
      sourceName: 'lever',
      sourceUrl: raw.hostedUrl || `https://jobs.lever.co/${companySlug}/${raw.id}`,
      applicationUrl: raw.applyUrl || raw.hostedUrl || `https://jobs.lever.co/${companySlug}/${raw.id}/apply`,
      careerPageUrl: `https://jobs.lever.co/${companySlug}`,
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const slug = this.getCompanySlug(sourceConfig);
    const companyName = String(sourceConfig.companyName || slug).trim();
    const url = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`;

    const res = await fetchWithRetry(url);
    if (!res.ok) {
      throw new Error(`Lever API HTTP ${res.status} for '${slug}'`);
    }
    const items = (await res.json()) as LeverJobRaw[];
    const limit = params.limit ?? 50;

    return (Array.isArray(items) ? items : [])
      .map((j) => this.normalize(j, slug, companyName))
      .filter((j) => matchesDiscoveryFilters(j, params))
      .slice(0, limit);
  }

  async getJobDetails(externalId: string, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload | null> {
    const slug = this.getCompanySlug(sourceConfig);
    const companyName = String(sourceConfig.companyName || slug).trim();
    const url = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}/${encodeURIComponent(externalId)}`;
    const res = await fetchWithRetry(url);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Lever detail HTTP ${res.status}`);
    const raw = (await res.json()) as LeverJobRaw;
    return this.normalize(raw, slug, companyName);
  }

  async checkJobStatus(
    job: { externalId: string; sourceUrl: string; applicationUrl: string },
    sourceConfig: Record<string, unknown>
  ): Promise<JobStatusCheckResult> {
    const slug = String(sourceConfig.companySlug || sourceConfig.company_slug || sourceConfig.boardToken || '').trim();
    if (!slug || !job.externalId) {
      return { status: 'unavailable', reason: 'Missing Lever companySlug or externalId' };
    }
    const url = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}/${encodeURIComponent(job.externalId)}`;
    const res = await fetchWithRetry(url, {}, 1);
    if (res.status === 404 || res.status === 410) {
      return { status: 'expired', reason: `Lever posting returned HTTP ${res.status}` };
    }
    if (res.ok) return { status: 'active', reason: 'Verified active on Lever API' };
    return { status: 'unavailable', reason: `Lever returned HTTP ${res.status}` };
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
