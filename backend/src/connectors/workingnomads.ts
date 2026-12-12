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

interface WorkingNomadsJobRaw {
  url: string;
  title: string;
  description?: string;
  company_name?: string;
  category_name?: string;
  tags?: string;
  location?: string;
  pub_date?: string;
}

/**
 * Official Working Nomads public remote jobs JSON API connector.
 */
export class WorkingNomadsConnector implements JobConnector {
  public readonly connectorType = 'workingnomads';

  normalize(raw: WorkingNomadsJobRaw): NormalizedJobPayload {
    const title = stripHtml(raw.title || 'Remote Developer');
    const cleanDesc = stripHtml(raw.description || '');
    const tagsNote = raw.tags ? `\nSkills/Tags: ${raw.tags}` : '';
    const location = stripHtml(raw.location || 'Remote') || 'Remote';
    const published = raw.pub_date ? new Date(raw.pub_date) : null;

    return {
      externalId: raw.url || `${raw.company_name || 'wn'}-${title}`,
      companyName: stripHtml(raw.company_name || 'Remote Company'),
      companyWebsite: '',
      companyLogoUrl: '',
      title,
      description: `${cleanDesc}${tagsNote}`.trim(),
      location,
      country: /\bindia\b/i.test(location) ? 'IN' : '',
      workMode: 'remote',
      employmentType: inferEmploymentType(`${title} ${cleanDesc}`),
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: '',
      salaryText: '',
      publishedAt: published && !Number.isNaN(published.getTime()) ? published.toISOString() : null,
      applicationDeadline: null,
      sourceName: 'workingnomads',
      sourceUrl: raw.url || 'https://www.workingnomads.com/jobs',
      applicationUrl: raw.url || 'https://www.workingnomads.com/jobs',
      careerPageUrl: 'https://www.workingnomads.com/jobs',
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const category = String(sourceConfig.category || 'development').trim();
    const limit = Math.min(80, Number(sourceConfig.limit ?? params.limit ?? 40));
    const url = `https://www.workingnomads.com/api/exposed_jobs/?category=${encodeURIComponent(category)}`;

    const res = await fetchWithRetry(url);
    if (!res.ok) {
      throw new Error(`Working Nomads API HTTP ${res.status}`);
    }
    const items = (await res.json()) as WorkingNomadsJobRaw[];
    return (Array.isArray(items) ? items : [])
      .map((item) => this.normalize(item))
      .filter((item) => matchesDiscoveryFilters(item, params))
      .slice(0, limit);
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
        return { status: 'expired', reason: `Listing returned HTTP ${res.status}` };
      }
      return { status: 'active', reason: `Listing reachable (HTTP ${res.status})` };
    } catch {
      return { status: 'unavailable', reason: 'Status check unreachable' };
    }
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
