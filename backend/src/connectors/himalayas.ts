import {
  type JobConnector,
  type JobDiscoveryParams,
  type JobStatusCheckResult,
  type NormalizedJobPayload,
  fetchWithRetry,
  inferEmploymentType,
  matchesDiscoveryFilters,
  stripHtml,
} from './base';

interface HimalayasJobRaw {
  guid?: string;
  title: string;
  excerpt?: string;
  companyName?: string;
  companyLogo?: string;
  employmentType?: string;
  minSalary?: number | null;
  maxSalary?: number | null;
  currency?: string;
  seniority?: string[];
  locationRestrictions?: string[];
  categories?: string[];
  description?: string;
  pubDate?: number | string;
  expiryDate?: number | string;
  applicationLink?: string;
}

export class HimalayasConnector implements JobConnector {
  public readonly connectorType = 'himalayas';

  normalize(raw: HimalayasJobRaw): NormalizedJobPayload {
    const locations = Array.isArray(raw.locationRestrictions) && raw.locationRestrictions.length
      ? `Remote (${raw.locationRestrictions.join(', ')})`
      : 'Remote (Worldwide)';
    const seniorityText = Array.isArray(raw.seniority) && raw.seniority.length ? `Seniority: ${raw.seniority.join(', ')}` : '';
    const desc = [
      stripHtml(raw.description || raw.excerpt || ''),
      seniorityText,
      Array.isArray(raw.categories) && raw.categories.length ? `Categories: ${raw.categories.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const pubMs = typeof raw.pubDate === 'number' ? (raw.pubDate < 1e12 ? raw.pubDate * 1000 : raw.pubDate) : Date.parse(String(raw.pubDate || ''));
    const expMs = typeof raw.expiryDate === 'number' ? (raw.expiryDate < 1e12 ? raw.expiryDate * 1000 : raw.expiryDate) : Date.parse(String(raw.expiryDate || ''));

    return {
      externalId: raw.guid || raw.applicationLink || raw.title,
      companyName: raw.companyName || 'Remote Startup',
      companyWebsite: '',
      companyLogoUrl: raw.companyLogo || '',
      title: raw.title || 'Untitled Role',
      description: desc,
      location: locations,
      country: '',
      workMode: 'remote',
      employmentType: inferEmploymentType(`${raw.employmentType || ''} ${raw.title} ${seniorityText}`),
      salaryMin: raw.minSalary ?? null,
      salaryMax: raw.maxSalary ?? null,
      salaryCurrency: raw.currency || '',
      salaryText: raw.minSalary || raw.maxSalary ? `${raw.currency || ''} ${raw.minSalary ?? ''}-${raw.maxSalary ?? ''}`.trim() : '',
      publishedAt: Number.isFinite(pubMs) && pubMs > 0 ? new Date(pubMs).toISOString() : null,
      applicationDeadline: Number.isFinite(expMs) && expMs > 0 ? new Date(expMs).toISOString() : null,
      sourceName: 'himalayas',
      sourceUrl: raw.guid || raw.applicationLink || '',
      applicationUrl: raw.applicationLink || raw.guid || '',
      careerPageUrl: 'https://himalayas.app/jobs',
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const limit = Math.min(50, params.limit ?? Number(sourceConfig.limit || 25));
    const url = `https://himalayas.app/jobs/api?limit=${limit}`;
    const res = await fetchWithRetry(url);
    if (!res.ok) throw new Error(`Himalayas API HTTP ${res.status}`);
    const payload = (await res.json()) as { jobs?: HimalayasJobRaw[] };
    return (payload.jobs || [])
      .map((j) => this.normalize(j))
      .filter((j) => matchesDiscoveryFilters(j, params))
      .slice(0, limit);
  }

  async getJobDetails(): Promise<NormalizedJobPayload | null> {
    return null;
  }

  async checkJobStatus(job: { externalId: string; sourceUrl: string; applicationUrl: string }): Promise<JobStatusCheckResult> {
    const target = job.applicationUrl || job.sourceUrl;
    if (!target) return { status: 'unavailable', reason: 'Missing URL' };
    try {
      const res = await fetchWithRetry(target, { method: 'HEAD' }, 0);
      if (res.status === 404 || res.status === 410) return { status: 'expired', reason: `HTTP ${res.status}` };
      return { status: 'active', reason: `Reachable (HTTP ${res.status})` };
    } catch {
      return { status: 'unavailable', reason: 'Unreachable' };
    }
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
