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

interface AdzunaJobRaw {
  id: string;
  title: string;
  description?: string;
  created?: string;
  redirect_url?: string;
  salary_min?: number;
  salary_max?: number;
  contract_type?: string;
  contract_time?: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
}

export class AdzunaConnector implements JobConnector {
  public readonly connectorType = 'adzuna';

  private getCredentials(sourceConfig: Record<string, unknown>): { appId: string; appKey: string; country: string } {
    const env = getEnv();
    const appId = String(sourceConfig.appId || env.ADZUNA_APP_ID || '').trim();
    const appKey = String(sourceConfig.appKey || env.ADZUNA_APP_KEY || '').trim();
    const country = String(sourceConfig.country || env.ADZUNA_DEFAULT_COUNTRY || 'in').trim().toLowerCase();
    if (!appId || !appKey) {
      throw new ValidationError(
        'Adzuna connector requires ADZUNA_APP_ID and ADZUNA_APP_KEY environment credentials.'
      );
    }
    return { appId, appKey, country };
  }

  normalize(raw: AdzunaJobRaw, country: string): NormalizedJobPayload {
    const location = raw.location?.display_name || '';
    const desc = stripHtml(raw.description || '');
    const title = stripHtml(raw.title || 'Untitled Role');
    const currency = country === 'in' ? 'INR' : country === 'gb' ? 'GBP' : country === 'us' ? 'USD' : '';

    return {
      externalId: String(raw.id),
      companyName: raw.company?.display_name || 'Unknown Company',
      companyWebsite: '',
      companyLogoUrl: '',
      title,
      description: desc,
      location,
      country: country.toUpperCase(),
      workMode: inferWorkMode(`${title} ${location} ${desc}`),
      employmentType: inferEmploymentType(`${title} ${raw.contract_type || ''} ${raw.contract_time || ''}`),
      salaryMin: raw.salary_min ? Math.round(raw.salary_min) : null,
      salaryMax: raw.salary_max ? Math.round(raw.salary_max) : null,
      salaryCurrency: currency,
      salaryText:
        raw.salary_min || raw.salary_max
          ? `${currency} ${raw.salary_min ?? ''} - ${raw.salary_max ?? ''}`.trim()
          : '',
      publishedAt: raw.created ? new Date(raw.created).toISOString() : null,
      applicationDeadline: null,
      sourceName: 'adzuna',
      sourceUrl: raw.redirect_url || '',
      applicationUrl: raw.redirect_url || '',
      careerPageUrl: '',
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const creds = this.getCredentials(sourceConfig);
    const country = (params.country || creds.country).toLowerCase();
    const page = params.page ?? 1;
    const limit = Math.min(50, params.limit ?? 25);

    const qs = new URLSearchParams({
      app_id: creds.appId,
      app_key: creds.appKey,
      results_per_page: String(limit),
    });
    if (params.keywords || params.title) {
      qs.set('what', [params.title, params.keywords].filter(Boolean).join(' '));
    }
    if (params.location) {
      qs.set('where', params.location);
    }
    if (params.datePostedDays) {
      qs.set('max_days_old', String(params.datePostedDays));
    }

    const url = `https://api.adzuna.com/v1/api/jobs/${encodeURIComponent(country)}/search/${page}?${qs.toString()}`;
    const res = await fetchWithRetry(url);
    if (!res.ok) {
      throw new Error(`Adzuna API HTTP ${res.status}`);
    }
    const payload = (await res.json()) as { results?: AdzunaJobRaw[] };
    return (payload.results || []).map((r) => this.normalize(r, country));
  }

  async getJobDetails(): Promise<NormalizedJobPayload | null> {
    return null;
  }

  async checkJobStatus(job: { externalId: string; sourceUrl: string; applicationUrl: string }): Promise<JobStatusCheckResult> {
    if (!job.sourceUrl) return { status: 'unavailable', reason: 'No Adzuna redirect URL stored' };
    try {
      const res = await fetchWithRetry(job.sourceUrl, { method: 'HEAD' }, 0);
      if (res.status === 404 || res.status === 410) {
        return { status: 'expired', reason: `Adzuna URL returned HTTP ${res.status}` };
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
