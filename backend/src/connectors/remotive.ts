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

interface RemotiveJobRaw {
  id: number;
  url: string;
  title: string;
  company_name: string;
  company_logo?: string;
  category?: string;
  tags?: string[];
  job_type?: string;
  publication_date?: string;
  candidate_required_location?: string;
  salary?: string;
  description?: string;
}

export class RemotiveConnector implements JobConnector {
  public readonly connectorType = 'remotive';

  normalize(raw: RemotiveJobRaw): NormalizedJobPayload {
    const desc = stripHtml(raw.description || '');
    const tags = Array.isArray(raw.tags) && raw.tags.length > 0 ? `\nTags: ${raw.tags.join(', ')}` : '';
    return {
      externalId: String(raw.id),
      companyName: raw.company_name || 'Unknown Company',
      companyWebsite: '',
      companyLogoUrl: raw.company_logo || '',
      title: raw.title || 'Untitled Role',
      description: `${desc}${tags}`.trim(),
      location: raw.candidate_required_location || 'Remote',
      country: '',
      workMode: 'remote',
      employmentType: inferEmploymentType(`${raw.job_type || ''} ${raw.title}`),
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: '',
      salaryText: raw.salary || '',
      publishedAt: raw.publication_date ? new Date(raw.publication_date).toISOString() : null,
      applicationDeadline: null,
      sourceName: 'remotive',
      sourceUrl: raw.url,
      applicationUrl: raw.url,
      careerPageUrl: '',
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const limit = Math.min(50, params.limit ?? Number(sourceConfig.limit || 25));
    const qs = new URLSearchParams({ limit: String(limit) });
    if (params.keywords || params.title) {
      qs.set('search', [params.title, params.keywords].filter(Boolean).join(' '));
    }
    const category = typeof sourceConfig.category === 'string' && sourceConfig.category ? sourceConfig.category : 'software-dev';
    qs.set('category', category);

    const url = `https://remotive.com/api/remote-jobs?${qs.toString()}`;
    const res = await fetchWithRetry(url);
    if (!res.ok) {
      throw new Error(`Remotive API HTTP ${res.status}`);
    }
    const payload = (await res.json()) as { jobs?: RemotiveJobRaw[] };
    return (payload.jobs || [])
      .map((j) => this.normalize(j))
      .filter((j) => matchesDiscoveryFilters(j, params))
      .slice(0, limit);
  }

  async getJobDetails(): Promise<NormalizedJobPayload | null> {
    return null;
  }

  async checkJobStatus(job: { externalId: string; sourceUrl: string; applicationUrl: string }): Promise<JobStatusCheckResult> {
    if (!job.sourceUrl) return { status: 'unavailable', reason: 'Missing Remotive URL' };
    try {
      const res = await fetchWithRetry(job.sourceUrl, { method: 'HEAD' }, 0);
      if (res.status === 404 || res.status === 410) return { status: 'expired', reason: `HTTP ${res.status}` };
      return { status: 'active', reason: `URL reachable (HTTP ${res.status})` };
    } catch {
      return { status: 'unavailable', reason: 'Unable to reach Remotive URL' };
    }
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
