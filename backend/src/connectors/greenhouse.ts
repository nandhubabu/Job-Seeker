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

interface GreenhouseJobRaw {
  id: number;
  title: string;
  absolute_url: string;
  location?: { name?: string };
  updated_at?: string;
  content?: string;
  departments?: Array<{ name?: string }>;
}

export class GreenhouseConnector implements JobConnector {
  public readonly connectorType = 'greenhouse';

  private getBoardToken(config: Record<string, unknown>): string {
    const token = String(config.boardToken || config.board_token || '').trim();
    if (!token) {
      throw new ValidationError('Greenhouse source requires a boardToken (e.g., "stripe", "figma").');
    }
    return token;
  }

  private getCompanyName(config: Record<string, unknown>, boardToken: string): string {
    return String(config.companyName || config.company_name || boardToken).trim();
  }

  normalize(raw: GreenhouseJobRaw, boardToken: string, companyName: string): NormalizedJobPayload {
    const location = raw.location?.name || '';
    const desc = stripHtml(raw.content || '');
    return {
      externalId: String(raw.id),
      companyName,
      companyWebsite: '',
      companyLogoUrl: '',
      title: raw.title || 'Untitled Role',
      description: desc,
      location,
      country: '',
      workMode: inferWorkMode(`${raw.title} ${location} ${desc}`),
      employmentType: inferEmploymentType(`${raw.title} ${desc}`),
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: '',
      salaryText: '',
      publishedAt: raw.updated_at ? new Date(raw.updated_at).toISOString() : null,
      applicationDeadline: null,
      sourceName: 'greenhouse',
      sourceUrl: raw.absolute_url || `https://boards.greenhouse.io/${boardToken}/jobs/${raw.id}`,
      applicationUrl: raw.absolute_url || `https://boards.greenhouse.io/${boardToken}/jobs/${raw.id}`,
      careerPageUrl: `https://boards.greenhouse.io/${boardToken}`,
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const boardToken = this.getBoardToken(sourceConfig);
    const companyName = this.getCompanyName(sourceConfig, boardToken);
    const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs?content=true`;

    const res = await fetchWithRetry(url);
    if (!res.ok) {
      throw new Error(`Greenhouse API HTTP ${res.status} for board '${boardToken}'`);
    }
    const payload = (await res.json()) as { jobs?: GreenhouseJobRaw[] };
    const limit = params.limit ?? 50;

    return (payload.jobs || [])
      .map((j) => this.normalize(j, boardToken, companyName))
      .filter((j) => matchesDiscoveryFilters(j, params))
      .slice(0, limit);
  }

  async getJobDetails(externalId: string, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload | null> {
    const boardToken = this.getBoardToken(sourceConfig);
    const companyName = this.getCompanyName(sourceConfig, boardToken);
    const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs/${encodeURIComponent(externalId)}`;
    const res = await fetchWithRetry(url);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Greenhouse job detail HTTP ${res.status}`);
    const raw = (await res.json()) as GreenhouseJobRaw;
    return this.normalize(raw, boardToken, companyName);
  }

  async checkJobStatus(
    job: { externalId: string; sourceUrl: string; applicationUrl: string },
    sourceConfig: Record<string, unknown>
  ): Promise<JobStatusCheckResult> {
    const boardToken = String(sourceConfig.boardToken || sourceConfig.board_token || '').trim();
    if (!boardToken || !job.externalId) {
      return { status: 'unavailable', reason: 'Missing Greenhouse boardToken or externalId' };
    }
    const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs/${encodeURIComponent(job.externalId)}`;
    const res = await fetchWithRetry(url, {}, 1);
    if (res.status === 404 || res.status === 410) {
      return { status: 'expired', reason: `Greenhouse posting returned HTTP ${res.status}` };
    }
    if (res.ok) {
      return { status: 'active', reason: 'Posting verified active on Greenhouse API' };
    }
    return { status: 'unavailable', reason: `Greenhouse returned HTTP ${res.status}` };
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
