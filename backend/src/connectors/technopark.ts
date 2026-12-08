import * as cheerio from 'cheerio';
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

interface TechnoparkPaginatedItem {
  id: number;
  job_listing_id?: string;
  job_title: string;
  posted_date?: string;
  closing_date?: string;
  is_walk_in?: number;
  company?: {
    id?: number;
    company?: string;
    logo?: string;
  };
}

interface TechnoparkJobDetailProps {
  jobListing?: {
    id: number;
    job_listing_id?: string;
    job_title?: string;
    contact_email?: string;
    job_description?: string;
    job_description_content?: string;
    preferred_skills?: string;
    posted_date?: string;
    closing_date?: string;
    experience?: string;
    location?: string;
  };
  isPublished?: boolean;
}

export class TechnoparkConnector implements JobConnector {
  public readonly connectorType = 'technopark';

  private async fetchDetail(id: number): Promise<TechnoparkJobDetailProps | null> {
    try {
      const res = await fetchWithRetry(
        `https://technopark.in/job-details/${id}`,
        { headers: { Accept: 'text/html', Referer: 'https://technopark.in/job-search' } },
        1
      );
      if (!res.ok) return null;
      const html = await res.text();
      const $ = cheerio.load(html);
      const dataPage = $('#app').attr('data-page');
      if (!dataPage) return null;
      const parsed = JSON.parse(dataPage) as { props?: TechnoparkJobDetailProps };
      return parsed.props ?? null;
    } catch {
      return null;
    }
  }

  normalize(raw: TechnoparkPaginatedItem, detail?: TechnoparkJobDetailProps | null): NormalizedJobPayload {
    const jl = detail?.jobListing;
    const descParts = [
      jl?.job_description ? stripHtml(jl.job_description) : jl?.job_description_content || '',
      jl?.preferred_skills ? `Preferred Skills:\n${stripHtml(jl.preferred_skills)}` : '',
      jl?.experience ? `Experience: ${jl.experience}` : '',
      jl?.contact_email ? `Contact Email: ${jl.contact_email}` : '',
    ].filter(Boolean);

    const title = raw.job_title || jl?.job_title || 'Untitled Role';
    const description = descParts.join('\n\n') || `${title} at ${raw.company?.company || 'Technopark Company'}`;
    const location = jl?.location || 'Technopark, Thiruvananthapuram, Kerala';
    const detailUrl = `https://technopark.in/job-details/${raw.id}`;

    return {
      externalId: String(raw.id),
      companyName: raw.company?.company || 'Technopark Company',
      companyWebsite: 'https://technopark.in/company-list',
      companyLogoUrl: raw.company?.logo ? `https://technopark.in${raw.company.logo}` : '',
      title,
      description,
      location,
      country: 'IN',
      workMode: inferWorkMode(`${title} ${location} ${description}`),
      employmentType: inferEmploymentType(`${title} ${description}`),
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: 'INR',
      salaryText: '',
      publishedAt: raw.posted_date ? new Date(raw.posted_date).toISOString() : null,
      applicationDeadline: raw.closing_date ? new Date(raw.closing_date).toISOString() : null,
      sourceName: 'technopark',
      sourceUrl: detailUrl,
      applicationUrl: detailUrl,
      careerPageUrl: 'https://technopark.in/job-search',
      contactEmail: jl?.contact_email?.trim() || '',
      rawPayload: { listItem: raw, detail: jl ?? null },
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const limit = Math.min(60, params.limit ?? Number(sourceConfig.limit || 25));
    const search = encodeURIComponent(params.keywords || params.title || String(sourceConfig.search || ''));
    const maxPages = Math.min(4, Math.ceil(limit / 10));
    const collected: TechnoparkPaginatedItem[] = [];

    for (let page = 1; page <= maxPages; page++) {
      const url = `https://technopark.in/api/paginated-jobs?page=${page}&search=${search}&type=`;
      const res = await fetchWithRetry(url, {
        headers: {
          Accept: 'application/json',
          Referer: 'https://technopark.in/job-search',
        },
      });
      if (!res.ok) {
        if (page === 1) throw new Error(`Technopark API HTTP ${res.status}`);
        break;
      }
      const payload = (await res.json()) as { data?: TechnoparkPaginatedItem[]; next_page_url?: string | null };
      const items = payload.data || [];
      collected.push(...items);
      if (!payload.next_page_url || collected.length >= limit) break;
    }

    const slice = collected.slice(0, limit);
    const out: NormalizedJobPayload[] = [];
    // Fetch details sequentially in small polite batches (never overloading the park server)
    for (const item of slice) {
      const detail = await this.fetchDetail(item.id);
      const norm = this.normalize(item, detail);
      if (matchesDiscoveryFilters(norm, params)) {
        out.push(norm);
      }
    }
    return out;
  }

  async getJobDetails(externalId: string): Promise<NormalizedJobPayload | null> {
    const idNum = Number(externalId);
    if (!Number.isFinite(idNum)) return null;
    const detail = await this.fetchDetail(idNum);
    if (!detail?.jobListing) return null;
    return this.normalize(
      {
        id: idNum,
        job_title: detail.jobListing.job_title || 'Technopark Role',
        posted_date: detail.jobListing.posted_date,
        closing_date: detail.jobListing.closing_date,
      },
      detail
    );
  }

  async checkJobStatus(job: { externalId: string; sourceUrl: string; applicationUrl: string }): Promise<JobStatusCheckResult> {
    const idNum = Number(job.externalId);
    if (!Number.isFinite(idNum)) return { status: 'unavailable', reason: 'Invalid Technopark ID' };
    const detail = await this.fetchDetail(idNum);
    if (!detail) return { status: 'expired', reason: 'Technopark job page unavailable' };
    if (detail.isPublished === false) return { status: 'expired', reason: 'Technopark posting marked unpublished' };
    return { status: 'active', reason: 'Verified active on Technopark portal' };
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
