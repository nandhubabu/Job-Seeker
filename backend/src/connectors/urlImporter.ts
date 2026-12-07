import * as cheerio from 'cheerio';
import { validatePublicHttpUrl } from '../core/security';
import { ExternalServiceError } from '../core/errors';
import {
  type JobConnector,
  type JobDiscoveryParams,
  type JobStatusCheckResult,
  type NormalizedJobPayload,
  fetchWithRetry,
  inferEmploymentType,
  inferWorkMode,
  stripHtml,
} from './base';

export class UrlImporterConnector implements JobConnector {
  public readonly connectorType = 'url_import';

  async importFromUrl(rawUrl: string): Promise<NormalizedJobPayload> {
    const safeUrl = validatePublicHttpUrl(rawUrl);
    const res = await fetchWithRetry(safeUrl, {}, 1);

    if (res.status === 401 || res.status === 403 || res.status === 429) {
      throw new ExternalServiceError(
        `Access restricted by target website (HTTP ${res.status}). Automated extraction aborted without bypassing controls.`
      );
    }
    if (!res.ok) {
      throw new ExternalServiceError(`Failed to fetch job URL (HTTP ${res.status}).`);
    }

    const html = await res.text();
    if (/captcha|cf-turnstile|verify you are human/i.test(html.slice(0, 4000))) {
      throw new ExternalServiceError(
        'Target page is gated by an anti-bot or CAPTCHA challenge. Please paste the job description manually instead.'
      );
    }

    const $ = cheerio.load(html);
    let title = $('meta[property="og:title"]').attr('content') || $('h1').first().text() || $('title').text() || 'Imported Job';
    let companyName = $('meta[property="og:site_name"]').attr('content') || new URL(safeUrl).hostname.replace(/^www\./, '');
    let description = $('meta[name="description"]').attr('content') || '';
    let location = '';
    let publishedAt: string | null = null;

    // Parse Schema.org JobPosting JSON-LD if present
    $('script[type="application/ld+json"]').each((_idx, el) => {
      try {
        const parsed = JSON.parse($(el).text()) as Record<string, unknown>;
        const items = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of items) {
          if (item && (item['@type'] === 'JobPosting' || String(item['@type']).includes('JobPosting'))) {
            if (typeof item.title === 'string') title = item.title;
            if (typeof item.description === 'string') description = stripHtml(item.description);
            if (typeof item.datePosted === 'string') {
              const dt = new Date(item.datePosted);
              if (!Number.isNaN(dt.getTime())) publishedAt = dt.toISOString();
            }
            const org = item.hiringOrganization as { name?: string } | undefined;
            if (org?.name) companyName = org.name;
            const loc = item.jobLocation as { address?: { addressLocality?: string; addressCountry?: string } } | undefined;
            if (loc?.address) {
              location = [loc.address.addressLocality, loc.address.addressCountry].filter(Boolean).join(', ');
            }
          }
        }
      } catch {
        // Ignore malformed JSON-LD blocks
      }
    });

    if (!description || description.length < 80) {
      $('script, style, nav, footer, header').remove();
      description = $('main').text() || $('article').text() || $('body').text();
      description = description.replace(/\s+/g, ' ').trim().slice(0, 12000);
    }

    return {
      externalId: safeUrl,
      companyName: companyName.trim().slice(0, 120),
      companyWebsite: new URL(safeUrl).origin,
      companyLogoUrl: '',
      title: title.trim().slice(0, 160),
      description,
      location,
      country: '',
      workMode: inferWorkMode(`${title} ${location} ${description}`),
      employmentType: inferEmploymentType(`${title} ${description}`),
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: '',
      salaryText: '',
      publishedAt,
      applicationDeadline: null,
      sourceName: 'url_import',
      sourceUrl: safeUrl,
      applicationUrl: safeUrl,
      careerPageUrl: new URL(safeUrl).origin,
      rawPayload: { importedUrl: safeUrl },
    };
  }

  async discoverJobs(_params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const urls = Array.isArray(sourceConfig.urls) ? sourceConfig.urls.map(String) : [];
    const results: NormalizedJobPayload[] = [];
    for (const u of urls) {
      results.push(await this.importFromUrl(u));
    }
    return results;
  }

  async getJobDetails(externalId: string): Promise<NormalizedJobPayload | null> {
    return this.importFromUrl(externalId);
  }

  async checkJobStatus(job: { externalId: string; sourceUrl: string; applicationUrl: string }): Promise<JobStatusCheckResult> {
    const target = job.applicationUrl || job.sourceUrl;
    if (!target) return { status: 'unavailable', reason: 'No URL stored' };
    try {
      const safeUrl = validatePublicHttpUrl(target);
      const res = await fetchWithRetry(safeUrl, { method: 'HEAD' }, 0);
      if (res.status === 404 || res.status === 410) {
        return { status: 'expired', reason: `Page returned HTTP ${res.status}` };
      }
      if (res.ok) return { status: 'active', reason: 'Job URL reachable' };
      return { status: 'unavailable', reason: `URL returned HTTP ${res.status}` };
    } catch (err) {
      return { status: 'unavailable', reason: err instanceof Error ? err.message : 'Check failed' };
    }
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
