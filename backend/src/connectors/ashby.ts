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

interface AshbyJobRaw {
  id: string;
  title: string;
  location?: string;
  isRemote?: boolean;
  employmentType?: string;
  publishedAt?: string;
  jobUrl?: string;
  applyUrl?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
  compensation?: {
    compensationTierSummary?: string;
  };
}

export class AshbyConnector implements JobConnector {
  public readonly connectorType = 'ashby';

  private getBoardName(config: Record<string, unknown>): string {
    const board = String(config.boardName || config.board_name || config.boardToken || '').trim();
    if (!board) {
      throw new ValidationError('Ashby source requires a boardName.');
    }
    return board;
  }

  normalize(raw: AshbyJobRaw, boardName: string, companyName: string): NormalizedJobPayload {
    const location = raw.location || '';
    const desc = raw.descriptionPlain || stripHtml(raw.descriptionHtml || '');
    const workMode = raw.isRemote ? 'remote' : inferWorkMode(`${location} ${raw.title} ${desc}`);

    return {
      externalId: raw.id,
      companyName,
      companyWebsite: '',
      companyLogoUrl: '',
      title: raw.title || 'Untitled Role',
      description: desc,
      location,
      country: '',
      workMode,
      employmentType: inferEmploymentType(`${raw.employmentType || ''} ${raw.title}`),
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: '',
      salaryText: raw.compensation?.compensationTierSummary || '',
      publishedAt: raw.publishedAt ? new Date(raw.publishedAt).toISOString() : null,
      applicationDeadline: null,
      sourceName: 'ashby',
      sourceUrl: raw.jobUrl || `https://jobs.ashbyhq.com/${boardName}/${raw.id}`,
      applicationUrl: raw.applyUrl || raw.jobUrl || `https://jobs.ashbyhq.com/${boardName}/${raw.id}/application`,
      careerPageUrl: `https://jobs.ashbyhq.com/${boardName}`,
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const boardName = this.getBoardName(sourceConfig);
    const companyName = String(sourceConfig.companyName || boardName).trim();
    const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(boardName)}?includeCompensation=true`;

    const res = await fetchWithRetry(url);
    if (!res.ok) {
      throw new Error(`Ashby API HTTP ${res.status} for '${boardName}'`);
    }
    const payload = (await res.json()) as { jobs?: AshbyJobRaw[] };
    const limit = params.limit ?? 50;

    return (payload.jobs || [])
      .map((j) => this.normalize(j, boardName, companyName))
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
      if (found) return { status: 'active', reason: 'Verified active in Ashby job board API' };
      return { status: 'expired', reason: 'Job no longer listed on Ashby job board' };
    } catch (err) {
      return { status: 'unavailable', reason: err instanceof Error ? err.message : 'Ashby check failed' };
    }
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
