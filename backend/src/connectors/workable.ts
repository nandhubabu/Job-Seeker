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

export interface WorkableJobRaw {
  shortcode: string;
  title: string;
  employment_type?: string;
  telecommuting?: boolean;
  department?: string | null;
  url?: string;
  shortlink?: string;
  application_url?: string;
  published_on?: string;
  created_at?: string;
  country?: string;
  city?: string;
  state?: string;
  experience?: string;
  locations?: Array<{
    country?: string;
    countryCode?: string;
    city?: string;
    region?: string;
  }>;
  description?: string;
}

export class WorkableConnector implements JobConnector {
  public readonly connectorType = 'workable';

  private getAccountSlug(config: Record<string, unknown>): string {
    const slug = String(config.accountSlug || config.companySlug || config.boardToken || '').trim();
    if (!slug) {
      throw new ValidationError('Workable source requires an accountSlug.');
    }
    return slug;
  }

  normalize(raw: WorkableJobRaw, accountSlug: string, companyName: string): NormalizedJobPayload {
    const locObj = raw.locations?.[0];
    const locParts = [locObj?.city || raw.city, locObj?.region || raw.state, locObj?.country || raw.country].filter(
      Boolean
    );
    const location = locParts.join(', ');
    const desc = stripHtml(raw.description || '');
    const workMode = raw.telecommuting ? 'remote' : inferWorkMode(`${location} ${raw.title} ${desc}`);
    const published = raw.published_on || raw.created_at;

    return {
      externalId: raw.shortcode || raw.url || raw.title,
      companyName,
      companyWebsite: '',
      companyLogoUrl: '',
      title: raw.title || 'Untitled Role',
      description: desc,
      location,
      country: locObj?.countryCode || locObj?.country || raw.country || '',
      workMode,
      employmentType: inferEmploymentType(`${raw.employment_type || ''} ${raw.title} ${raw.experience || ''}`),
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: '',
      salaryText: '',
      publishedAt: published ? new Date(published).toISOString() : null,
      applicationDeadline: null,
      sourceName: 'workable',
      sourceUrl: raw.url || raw.shortlink || `https://apply.workable.com/${accountSlug}/`,
      applicationUrl: raw.application_url || raw.url || `https://apply.workable.com/${accountSlug}/`,
      careerPageUrl: `https://apply.workable.com/${accountSlug}/`,
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const accountSlug = this.getAccountSlug(sourceConfig);
    const companyName = String(sourceConfig.companyName || accountSlug).trim();
    const url = `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(accountSlug)}?details=true`;

    const res = await fetchWithRetry(url);
    if (!res.ok) {
      throw new Error(`Workable API HTTP ${res.status} for '${accountSlug}'`);
    }
    const payload = (await res.json()) as { name?: string; jobs?: WorkableJobRaw[] };
    const resolvedCompany = String(sourceConfig.companyName || payload.name || accountSlug).trim();
    const limit = params.limit ?? Number(sourceConfig.limit || 50);

    return (payload.jobs || [])
      .map((j) => this.normalize(j, accountSlug, resolvedCompany))
      .filter((j) => matchesDiscoveryFilters(j, params))
      .slice(0, limit);
  }

  async getJobDetails(externalId: string, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload | null> {
    const jobs = await this.discoverJobs({ limit: 200 }, sourceConfig);
    return jobs.find((j) => j.externalId === externalId) || null;
  }

  async checkJobStatus(
    job: { externalId: string; sourceUrl: string; applicationUrl: string },
    sourceConfig: Record<string, unknown>
  ): Promise<JobStatusCheckResult> {
    try {
      const found = await this.getJobDetails(job.externalId, sourceConfig);
      if (found) return { status: 'active', reason: 'Verified active in Workable public widget API' };
      return { status: 'expired', reason: 'Posting no longer listed in Workable account feed' };
    } catch (err) {
      return { status: 'unavailable', reason: err instanceof Error ? err.message : 'Status check failed' };
    }
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
