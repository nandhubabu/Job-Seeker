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

export interface RemoteOKJobRaw {
  id?: string | number;
  slug?: string;
  date?: string;
  company?: string;
  company_logo?: string;
  position?: string;
  tags?: string[];
  location?: string;
  description?: string;
  salary_min?: number;
  salary_max?: number;
  url?: string;
  apply_url?: string;
}

export class RemoteOKConnector implements JobConnector {
  public readonly connectorType = 'remoteok';

  normalize(raw: RemoteOKJobRaw): NormalizedJobPayload {
    const tagLine = Array.isArray(raw.tags) && raw.tags.length ? `\nSkills/Tags: ${raw.tags.join(', ')}` : '';
    const desc = `${stripHtml(raw.description || '')}${tagLine}`.trim();
    const minSal = typeof raw.salary_min === 'number' && raw.salary_min > 0 ? Math.round(raw.salary_min) : null;
    const maxSal = typeof raw.salary_max === 'number' && raw.salary_max > 0 ? Math.round(raw.salary_max) : null;

    return {
      externalId: String(raw.id || raw.slug || raw.position || ''),
      companyName: raw.company || 'Remote Startup',
      companyWebsite: '',
      companyLogoUrl: raw.company_logo || '',
      title: raw.position || 'Remote Role',
      description: desc,
      location: raw.location || 'Remote (Worldwide)',
      country: '',
      workMode: 'remote',
      employmentType: inferEmploymentType(`${raw.position || ''} ${desc}`),
      salaryMin: minSal,
      salaryMax: maxSal,
      salaryCurrency: minSal || maxSal ? 'USD' : '',
      salaryText: minSal && maxSal ? `$${minSal}-$${maxSal}` : '',
      publishedAt: raw.date ? new Date(raw.date).toISOString() : null,
      applicationDeadline: null,
      sourceName: 'remoteok',
      sourceUrl: raw.url || 'https://remoteok.com',
      applicationUrl: raw.apply_url || raw.url || 'https://remoteok.com',
      careerPageUrl: 'https://remoteok.com',
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const res = await fetchWithRetry('https://remoteok.com/api', {
      headers: { Accept: 'application/json', 'User-Agent': 'AI-Job-Seeker/1.0' },
    });
    if (!res.ok) {
      throw new Error(`RemoteOK API HTTP ${res.status}`);
    }
    const payload = (await res.json()) as unknown[];
    const rows = (Array.isArray(payload) ? payload : []).filter(
      (item): item is RemoteOKJobRaw => Boolean(item && typeof item === 'object' && 'position' in item)
    );
    const limit = params.limit ?? Number(sourceConfig.limit || 40);

    return rows
      .map((r) => this.normalize(r))
      .filter((j) => matchesDiscoveryFilters(j, params))
      .slice(0, limit);
  }

  async getJobDetails(externalId: string, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload | null> {
    const jobs = await this.discoverJobs({ limit: 100 }, sourceConfig);
    return jobs.find((j) => j.externalId === externalId) || null;
  }

  async checkJobStatus(job: { externalId: string; sourceUrl: string; applicationUrl: string }): Promise<JobStatusCheckResult> {
    try {
      const jobs = await this.discoverJobs({ limit: 100 }, {});
      const found = jobs.find((j) => j.externalId === job.externalId);
      if (found) return { status: 'active', reason: 'Verified active on RemoteOK API' };
      return { status: 'unavailable', reason: 'Not in latest RemoteOK feed window' };
    } catch (err) {
      return { status: 'unavailable', reason: err instanceof Error ? err.message : 'Check failed' };
    }
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
