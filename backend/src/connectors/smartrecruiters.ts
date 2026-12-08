import { ValidationError } from '../core/errors';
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

export interface SmartRecruitersPostingRaw {
  id: string;
  name: string;
  refNumber?: string;
  company?: { identifier?: string; name?: string };
  releasedDate?: string;
  location?: {
    city?: string;
    region?: string;
    country?: string;
    remote?: boolean;
    hybrid?: boolean;
    fullLocation?: string;
  };
  department?: { label?: string };
  function?: { label?: string };
  typeOfEmployment?: { id?: string; label?: string };
  experienceLevel?: { id?: string; label?: string };
  jobAd?: {
    sections?: {
      companyDescription?: { text?: string };
      jobDescription?: { text?: string };
      qualifications?: { text?: string };
      additionalInformation?: { text?: string };
    };
  };
}

export class SmartRecruitersConnector implements JobConnector {
  public readonly connectorType = 'smartrecruiters';

  private getCompanyIdentifier(config: Record<string, unknown>): string {
    const id = String(config.companyIdentifier || config.companySlug || config.boardToken || '').trim();
    if (!id) {
      throw new ValidationError('SmartRecruiters source requires a companyIdentifier.');
    }
    return id;
  }

  private async fetchDetailDescription(companyId: string, postingId: string): Promise<string> {
    try {
      const url = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(companyId)}/postings/${encodeURIComponent(postingId)}`;
      const res = await fetchWithRetry(url, { headers: { Accept: 'application/json' } }, 1);
      if (!res.ok) return '';
      const detail = (await res.json()) as SmartRecruitersPostingRaw;
      const s = detail.jobAd?.sections;
      const parts = [s?.jobDescription?.text, s?.qualifications?.text, s?.additionalInformation?.text]
        .filter(Boolean)
        .map((t) => stripHtml(String(t)));
      return parts.join('\n\n').trim().slice(0, 8000);
    } catch {
      return '';
    }
  }

  normalize(raw: SmartRecruitersPostingRaw, companyId: string, companyName: string, detailDesc = ''): NormalizedJobPayload {
    const loc = raw.location;
    const location = loc?.fullLocation || [loc?.city, loc?.region, loc?.country?.toUpperCase()].filter(Boolean).join(', ');
    const country = (loc?.country || '').toUpperCase();
    const workMode: NormalizedJobPayload['workMode'] = loc?.remote
      ? 'remote'
      : loc?.hybrid
        ? 'hybrid'
        : location
          ? 'onsite'
          : 'unknown';

    const expLabel = raw.experienceLevel?.label || '';
    const empLabel = raw.typeOfEmployment?.label || '';
    const fnLabel = raw.function?.label || '';
    const fallbackDesc = [
      companyName ? `Company: ${companyName}` : '',
      fnLabel ? `Department: ${fnLabel}` : '',
      expLabel ? `Experience Level: ${expLabel}` : '',
      location ? `Location: ${location}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    return {
      externalId: raw.id,
      companyName: raw.company?.name || companyName,
      companyWebsite: '',
      companyLogoUrl: '',
      title: raw.name || 'Untitled Role',
      description: detailDesc || fallbackDesc,
      location,
      country,
      workMode,
      employmentType: inferEmploymentType(`${empLabel} ${expLabel} ${raw.name}`),
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: '',
      salaryText: '',
      publishedAt: raw.releasedDate ? new Date(raw.releasedDate).toISOString() : null,
      applicationDeadline: null,
      sourceName: 'smartrecruiters',
      sourceUrl: `https://jobs.smartrecruiters.com/${encodeURIComponent(companyId)}/${encodeURIComponent(raw.id)}`,
      applicationUrl: `https://jobs.smartrecruiters.com/${encodeURIComponent(companyId)}/${encodeURIComponent(raw.id)}`,
      careerPageUrl: `https://careers.smartrecruiters.com/${encodeURIComponent(companyId)}`,
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const companyId = this.getCompanyIdentifier(sourceConfig);
    const companyName = String(sourceConfig.companyName || companyId).trim();
    const limit = Math.min(100, params.limit ?? Number(sourceConfig.limit || 50));
    const url = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(companyId)}/postings?limit=${limit}`;

    const res = await fetchWithRetry(url);
    if (!res.ok) {
      throw new Error(`SmartRecruiters API HTTP ${res.status} for '${companyId}'`);
    }
    const payload = (await res.json()) as { content?: SmartRecruitersPostingRaw[] };
    const list = payload.content || [];

    // Pre-filter before fetching detail payloads to avoid unnecessary HTTP calls
    const results: NormalizedJobPayload[] = [];
    let detailFetches = 0;
    for (const raw of list) {
      if (results.length >= limit) break;
      const base = this.normalize(raw, companyId, companyName);
      if (!matchesDiscoveryFilters(base, params)) continue;
      let detailDesc = '';
      if (detailFetches < 20) {
        detailDesc = await this.fetchDetailDescription(companyId, raw.id);
        detailFetches++;
      }
      results.push(detailDesc ? this.normalize(raw, companyId, companyName, detailDesc) : base);
    }

    return results;
  }

  async getJobDetails(externalId: string, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload | null> {
    const companyId = this.getCompanyIdentifier(sourceConfig);
    const companyName = String(sourceConfig.companyName || companyId).trim();
    const url = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(companyId)}/postings/${encodeURIComponent(externalId)}`;
    const res = await fetchWithRetry(url, {}, 1);
    if (!res.ok) return null;
    const raw = (await res.json()) as SmartRecruitersPostingRaw;
    const s = raw.jobAd?.sections;
    const parts = [s?.jobDescription?.text, s?.qualifications?.text, s?.additionalInformation?.text]
      .filter(Boolean)
      .map((t) => stripHtml(String(t)));
    return this.normalize(raw, companyId, companyName, parts.join('\n\n').trim());
  }

  async checkJobStatus(
    job: { externalId: string; sourceUrl: string; applicationUrl: string },
    sourceConfig: Record<string, unknown>
  ): Promise<JobStatusCheckResult> {
    try {
      const found = await this.getJobDetails(job.externalId, sourceConfig);
      if (found) return { status: 'active', reason: 'Verified active in SmartRecruiters API' };
      return { status: 'expired', reason: 'Posting no longer returned by SmartRecruiters API' };
    } catch (err) {
      return { status: 'unavailable', reason: err instanceof Error ? err.message : 'Status check failed' };
    }
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
