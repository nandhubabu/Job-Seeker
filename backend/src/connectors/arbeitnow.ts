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

interface ArbeitnowJobRaw {
  slug: string;
  company_name: string;
  title: string;
  description: string;
  remote: boolean;
  url: string;
  tags?: string[];
  job_types?: string[];
  location?: string;
  created_at?: number;
}

export class ArbeitnowConnector implements JobConnector {
  public readonly connectorType = 'arbeitnow';

  normalize(raw: ArbeitnowJobRaw): NormalizedJobPayload {
    const desc = stripHtml(raw.description || '');
    const tags = Array.isArray(raw.tags) && raw.tags.length > 0 ? `\nTags: ${raw.tags.join(', ')}` : '';
    const location = raw.location || (raw.remote ? 'Remote' : '');
    return {
      externalId: raw.slug,
      companyName: raw.company_name || 'Unknown Company',
      companyWebsite: '',
      companyLogoUrl: '',
      title: raw.title || 'Untitled Role',
      description: `${desc}${tags}`.trim(),
      location,
      country: '',
      workMode: raw.remote ? 'remote' : inferWorkMode(`${location} ${desc}`),
      employmentType: inferEmploymentType(`${(raw.job_types || []).join(' ')} ${raw.title}`),
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: '',
      salaryText: '',
      publishedAt: raw.created_at ? new Date(raw.created_at * 1000).toISOString() : null,
      applicationDeadline: null,
      sourceName: 'arbeitnow',
      sourceUrl: raw.url,
      applicationUrl: raw.url,
      careerPageUrl: '',
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams): Promise<NormalizedJobPayload[]> {
    const res = await fetchWithRetry('https://www.arbeitnow.com/api/job-board-api');
    if (!res.ok) {
      throw new Error(`Arbeitnow API HTTP ${res.status}`);
    }
    const payload = (await res.json()) as { data?: ArbeitnowJobRaw[] };
    const limit = params.limit ?? 25;
    return (payload.data || [])
      .map((j) => this.normalize(j))
      .filter((j) => matchesDiscoveryFilters(j, params))
      .slice(0, limit);
  }

  async getJobDetails(): Promise<NormalizedJobPayload | null> {
    return null;
  }

  async checkJobStatus(job: { externalId: string; sourceUrl: string; applicationUrl: string }): Promise<JobStatusCheckResult> {
    if (!job.sourceUrl) return { status: 'unavailable', reason: 'Missing URL' };
    try {
      const res = await fetchWithRetry(job.sourceUrl, { method: 'HEAD' }, 0);
      if (res.status === 404 || res.status === 410) return { status: 'expired', reason: `HTTP ${res.status}` };
      return { status: 'active', reason: `URL reachable (HTTP ${res.status})` };
    } catch {
      return { status: 'unavailable', reason: 'Unable to reach URL' };
    }
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
