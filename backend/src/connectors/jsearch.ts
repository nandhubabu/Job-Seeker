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

interface JSearchJobRaw {
  job_id: string;
  employer_name?: string;
  employer_website?: string;
  employer_logo?: string;
  job_publisher?: string;
  job_title?: string;
  job_description?: string;
  job_city?: string;
  job_state?: string;
  job_country?: string;
  job_is_remote?: boolean;
  job_employment_type?: string;
  job_min_salary?: number | null;
  job_max_salary?: number | null;
  job_salary_currency?: string | null;
  job_posted_at_datetime_utc?: string | null;
  job_offer_expiration_datetime_utc?: string | null;
  job_apply_link?: string;
  job_google_link?: string;
}

/**
 * Official RapidAPI JSearch connector (Google for Jobs aggregator covering LinkedIn,
 * Indeed, Glassdoor, ZipRecruiter, and regional boards using authorized API keys).
 */
export class JSearchConnector implements JobConnector {
  public readonly connectorType = 'jsearch';

  private getCredentials(sourceConfig: Record<string, unknown>): { apiKey: string; host: string; country: string } {
    const env = getEnv();
    const apiKey = String(sourceConfig.apiKey || env.JSEARCH_API_KEY || '').trim();
    const host = String(sourceConfig.host || env.JSEARCH_HOST || 'jsearch.p.rapidapi.com').trim();
    const country = String(sourceConfig.country || env.ADZUNA_DEFAULT_COUNTRY || 'in').trim().toLowerCase();
    if (!apiKey) {
      throw new ValidationError(
        'JSearch connector requires a RapidAPI Key (save it in this source config or set JSEARCH_API_KEY in .env).'
      );
    }
    return { apiKey, host, country };
  }

  normalize(raw: JSearchJobRaw, fallbackCountry: string): NormalizedJobPayload {
    const title = stripHtml(raw.job_title || 'Software Developer');
    const desc = stripHtml(raw.job_description || '');
    const locParts = [raw.job_city, raw.job_state, raw.job_country].filter(Boolean);
    const location = raw.job_is_remote && locParts.length === 0 ? 'Remote' : locParts.join(', ');
    const country = (raw.job_country || fallbackCountry || 'IN').toUpperCase();
    const publisher = raw.job_publisher ? ` [${raw.job_publisher}]` : '';
    const fullDesc = publisher ? `Indexed via ${raw.job_publisher}.\n\n${desc}` : desc;

    let workMode = inferWorkMode(`${title} ${location} ${desc}`);
    if (raw.job_is_remote) {
      workMode = 'remote';
    }

    const currency = raw.job_salary_currency || (country === 'IN' ? 'INR' : 'USD');
    const salaryMin = raw.job_min_salary ? Math.round(raw.job_min_salary) : null;
    const salaryMax = raw.job_max_salary ? Math.round(raw.job_max_salary) : null;

    return {
      externalId: String(raw.job_id),
      companyName: raw.employer_name || 'Unknown Company',
      companyWebsite: raw.employer_website || '',
      companyLogoUrl: raw.employer_logo || '',
      title,
      description: fullDesc,
      location: raw.job_is_remote && location && !/remote/i.test(location) ? `${location} (Remote)` : location,
      country,
      workMode,
      employmentType: inferEmploymentType(`${title} ${raw.job_employment_type || ''}`),
      salaryMin,
      salaryMax,
      salaryCurrency: currency,
      salaryText: salaryMin || salaryMax ? `${currency} ${salaryMin ?? ''} - ${salaryMax ?? ''}`.trim() : '',
      publishedAt: raw.job_posted_at_datetime_utc ? new Date(raw.job_posted_at_datetime_utc).toISOString() : null,
      applicationDeadline: raw.job_offer_expiration_datetime_utc
        ? new Date(raw.job_offer_expiration_datetime_utc).toISOString()
        : null,
      sourceName: 'jsearch',
      sourceUrl: raw.job_google_link || raw.job_apply_link || '',
      applicationUrl: raw.job_apply_link || raw.job_google_link || '',
      careerPageUrl: raw.employer_website || '',
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const creds = this.getCredentials(sourceConfig);
    const country = (params.country || creds.country || 'in').toLowerCase();
    const baseQuery = String(sourceConfig.query || params.keywords || params.title || 'fresher software developer').trim();
    const loc = params.location || (country === 'in' ? 'India' : '');
    const query = loc && !baseQuery.toLowerCase().includes(loc.toLowerCase()) ? `${baseQuery} in ${loc}` : baseQuery;

    const qs = new URLSearchParams({
      query,
      page: String(params.page ?? 1),
      num_pages: '1',
      country,
    });
    if (params.workMode === 'remote' || sourceConfig.remoteOnly === true) {
      qs.set('remote_jobs_only', 'true');
    }
    if (params.datePostedDays && params.datePostedDays <= 3) {
      qs.set('date_posted', '3days');
    } else if (params.datePostedDays && params.datePostedDays <= 7) {
      qs.set('date_posted', 'week');
    }

    const url = `https://${creds.host}/search?${qs.toString()}`;
    const res = await fetchWithRetry(url, {
      headers: {
        'X-RapidAPI-Key': creds.apiKey,
        'X-RapidAPI-Host': creds.host,
      },
    });
    if (!res.ok) {
      throw new Error(`JSearch API HTTP ${res.status}`);
    }
    const payload = (await res.json()) as { data?: JSearchJobRaw[] };
    const limit = Math.min(50, Number(sourceConfig.limit ?? params.limit ?? 25));
    return (payload.data || []).slice(0, limit).map((r) => this.normalize(r, country));
  }

  async getJobDetails(): Promise<NormalizedJobPayload | null> {
    return null;
  }

  async checkJobStatus(job: { externalId: string; sourceUrl: string; applicationUrl: string }): Promise<JobStatusCheckResult> {
    const target = job.applicationUrl || job.sourceUrl;
    if (!target) return { status: 'unavailable', reason: 'No application URL stored' };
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
