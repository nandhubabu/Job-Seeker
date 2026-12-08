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

interface JobicyJobRaw {
  id: number;
  url: string;
  jobTitle: string;
  companyName: string;
  companyLogo?: string;
  jobIndustry?: string[];
  jobType?: string[];
  jobGeo?: string;
  jobLevel?: string;
  jobExcerpt?: string;
  jobDescription?: string;
  pubDate?: string;
  salaryMin?: number | string;
  salaryMax?: number | string;
  salaryCurrency?: string;
}

export class JobicyConnector implements JobConnector {
  public readonly connectorType = 'jobicy';

  normalize(raw: JobicyJobRaw): NormalizedJobPayload {
    const level = raw.jobLevel && raw.jobLevel !== 'Any' ? `Level: ${raw.jobLevel}` : '';
    const desc = [
      stripHtml(raw.jobDescription || raw.jobExcerpt || ''),
      level,
    ]
      .filter(Boolean)
      .join('\n\n');

    const minSal = Number(raw.salaryMin);
    const maxSal = Number(raw.salaryMax);
    const pubDate = raw.pubDate ? new Date(raw.pubDate) : null;

    return {
      externalId: String(raw.id),
      companyName: raw.companyName || 'Remote Company',
      companyWebsite: '',
      companyLogoUrl: raw.companyLogo || '',
      title: stripHtml(raw.jobTitle || 'Untitled Role'),
      description: desc,
      location: raw.jobGeo ? `Remote (${raw.jobGeo})` : 'Remote (Worldwide)',
      country: '',
      workMode: 'remote',
      employmentType: inferEmploymentType(`${(raw.jobType || []).join(' ')} ${raw.jobTitle} ${raw.jobLevel || ''}`),
      salaryMin: Number.isFinite(minSal) && minSal > 0 ? Math.round(minSal) : null,
      salaryMax: Number.isFinite(maxSal) && maxSal > 0 ? Math.round(maxSal) : null,
      salaryCurrency: raw.salaryCurrency || '',
      salaryText: Number.isFinite(minSal) && minSal > 0 ? `${raw.salaryCurrency || ''} ${minSal}-${maxSal || ''}`.trim() : '',
      publishedAt: pubDate && !Number.isNaN(pubDate.getTime()) ? pubDate.toISOString() : null,
      applicationDeadline: null,
      sourceName: 'jobicy',
      sourceUrl: raw.url,
      applicationUrl: raw.url,
      careerPageUrl: 'https://jobicy.com',
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const count = Math.min(50, params.limit ?? Number(sourceConfig.limit || 25));
    const tag = encodeURIComponent(String(sourceConfig.tag || params.keywords || 'dev'));
    const url = `https://jobicy.com/api/v2/remote-jobs?count=${count}&tag=${tag}`;
    const res = await fetchWithRetry(url);
    if (!res.ok) throw new Error(`Jobicy API HTTP ${res.status}`);
    const payload = (await res.json()) as { jobs?: JobicyJobRaw[] };
    return (payload.jobs || [])
      .map((j) => this.normalize(j))
      .filter((j) => matchesDiscoveryFilters(j, params))
      .slice(0, count);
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
