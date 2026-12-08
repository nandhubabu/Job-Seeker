import * as cheerio from 'cheerio';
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

export interface WeWorkRemotelyRawItem {
  guid: string;
  rawTitle: string;
  region?: string;
  country?: string;
  category?: string;
  type?: string;
  pubDate?: string;
  link: string;
  description: string;
}

export class WeWorkRemotelyConnector implements JobConnector {
  public readonly connectorType = 'weworkremotely';

  normalize(raw: WeWorkRemotelyRawItem): NormalizedJobPayload {
    const colonIdx = raw.rawTitle.indexOf(':');
    const companyName = colonIdx > 0 ? raw.rawTitle.slice(0, colonIdx).trim() : 'Remote Company';
    const title = colonIdx > 0 ? raw.rawTitle.slice(colonIdx + 1).trim() : raw.rawTitle.trim();
    const regionStr = [raw.region, raw.country].filter(Boolean).join(', ');
    const location = regionStr || 'Remote (Worldwide)';

    return {
      externalId: raw.guid || raw.link,
      companyName: companyName || 'Remote Company',
      companyWebsite: '',
      companyLogoUrl: '',
      title: title || 'Remote Developer',
      description: stripHtml(raw.description || ''),
      location,
      country: raw.country || '',
      workMode: 'remote',
      employmentType: inferEmploymentType(`${raw.type || ''} ${title}`),
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: '',
      salaryText: '',
      publishedAt: raw.pubDate ? new Date(raw.pubDate).toISOString() : null,
      applicationDeadline: null,
      sourceName: 'weworkremotely',
      sourceUrl: raw.link,
      applicationUrl: raw.link,
      careerPageUrl: 'https://weworkremotely.com/categories/remote-programming-jobs',
      rawPayload: raw as unknown as Record<string, unknown>,
    };
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const feedUrl = String(
      sourceConfig.feedUrl || 'https://weworkremotely.com/categories/remote-programming-jobs.rss'
    ).trim();
    const res = await fetchWithRetry(feedUrl, {
      headers: { Accept: 'application/rss+xml, application/xml, text/xml', 'User-Agent': 'AI-Job-Seeker/1.0' },
    });
    if (!res.ok) {
      throw new Error(`WeWorkRemotely RSS HTTP ${res.status}`);
    }

    const xml = await res.text();
    const $ = cheerio.load(xml, { xmlMode: true });
    const limit = params.limit ?? Number(sourceConfig.limit || 40);
    const items: NormalizedJobPayload[] = [];

    $('item').each((_i, el) => {
      if (items.length >= limit) return;
      const item = $(el);
      const rawTitle = item.find('title').first().text().trim();
      const link = item.find('link').first().text().trim();
      const guid = item.find('guid').first().text().trim() || link;
      if (!rawTitle || !link) return;

      const normalized = this.normalize({
        guid,
        rawTitle,
        region: item.find('region').first().text().trim(),
        country: item.find('country').first().text().trim(),
        category: item.find('category').first().text().trim(),
        type: item.find('type').first().text().trim(),
        pubDate: item.find('pubDate').first().text().trim(),
        link,
        description: item.find('description').first().text().trim(),
      });
      if (matchesDiscoveryFilters(normalized, params)) {
        items.push(normalized);
      }
    });

    return items;
  }

  async getJobDetails(externalId: string, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload | null> {
    const jobs = await this.discoverJobs({ limit: 80 }, sourceConfig);
    return jobs.find((j) => j.externalId === externalId) || null;
  }

  async checkJobStatus(job: { externalId: string; sourceUrl: string }): Promise<JobStatusCheckResult> {
    try {
      const res = await fetchWithRetry(job.sourceUrl, { headers: { Accept: 'text/html' } }, 1);
      if (res.status === 404 || res.status === 410) {
        return { status: 'expired', reason: `WeWorkRemotely returned HTTP ${res.status}` };
      }
      if (res.ok) return { status: 'active', reason: 'WeWorkRemotely listing reachable' };
      return { status: 'unavailable', reason: `HTTP ${res.status}` };
    } catch (err) {
      return { status: 'unavailable', reason: err instanceof Error ? err.message : 'Status check failed' };
    }
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
