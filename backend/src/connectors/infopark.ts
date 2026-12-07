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
} from './base';

function parseInfoparkDate(raw: string): string | null {
  const clean = raw.replace(/(?:Created Date|End Date)\s*:\s*/i, '').trim();
  if (!clean) return null;
  const d = new Date(clean);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export class InfoparkConnector implements JobConnector {
  public readonly connectorType = 'infopark';

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const limit = Math.min(80, params.limit ?? Number(sourceConfig.limit || 40));
    const maxPages = Math.min(5, Math.max(2, Math.ceil(limit / 20)));
    const results: NormalizedJobPayload[] = [];
    const seenIds = new Set<string>();

    for (let page = 1; page <= maxPages; page++) {
      const url = `https://infopark.in/companies/job-listing?page=${page}`;
      const res = await fetchWithRetry(url, { headers: { Accept: 'text/html' } });
      if (!res.ok) {
        if (page === 1) throw new Error(`Infopark job listing HTTP ${res.status}`);
        break;
      }

      const html = await res.text();
      const $ = cheerio.load(html);
      const cards = $('div.job-area');
      if (cards.length === 0) break;

      cards.each((_idx, el) => {
        if (results.length >= limit) return;
        const card = $(el);
        const title = (card.find('p.comp-name').attr('title') || card.find('p.comp-name').text()).trim();
        const companyName = (card.find('p.job-comp-name').attr('title') || card.find('p.job-comp-name').text()).trim();
        const applyHref = card.find('a.job-apply').attr('href') || '';
        if (!title || !applyHref) return;

        const idMatch = /\/details\/(\d+\/\d+)/.exec(applyHref);
        const externalId = idMatch ? idMatch[1] : applyHref;
        if (seenIds.has(externalId)) return;
        seenIds.add(externalId);

        const campus = card.find('ul.job-dtl span.text-truncate').first().text().trim() || 'Infopark Kochi, Kerala';
        const metaItems = card
          .find('ul.job-meta-row li span')
          .map((_, s) => $(s).text().trim())
          .get();
        const expText = metaItems[0] || '';
        const modeText = metaItems[1] || '';

        const dateTexts = card
          .find('.job-des span')
          .map((_, s) => $(s).text().trim())
          .get();
        const createdLine = dateTexts.find((t) => /Created Date/i.test(t)) || '';
        const endLine = dateTexts.find((t) => /End Date/i.test(t)) || '';
        const snippet = card.find('.job-desc-clamp').text().replace(/\s+/g, ' ').trim();
        const logoSrc = card.find('.job-comp-logo img').attr('src') || '';

        const description = [
          snippet,
          expText ? `Experience Requirement: ${expText}` : '',
          modeText ? `Work Mode: ${modeText}` : '',
          `Campus: ${campus}`,
        ]
          .filter(Boolean)
          .join('\n\n');

        const normalized: NormalizedJobPayload = {
          externalId,
          companyName: companyName || 'Infopark Company',
          companyWebsite: 'https://infopark.in',
          companyLogoUrl: logoSrc,
          title,
          description,
          location: campus,
          country: 'IN',
          workMode: inferWorkMode(`${modeText} ${campus} ${title}`),
          employmentType: inferEmploymentType(`${title} ${expText}`),
          salaryMin: null,
          salaryMax: null,
          salaryCurrency: 'INR',
          salaryText: '',
          publishedAt: parseInfoparkDate(createdLine),
          applicationDeadline: parseInfoparkDate(endLine),
          sourceName: 'infopark',
          sourceUrl: applyHref,
          applicationUrl: applyHref,
          careerPageUrl: 'https://infopark.in/companies/job-listing',
          rawPayload: { externalId, campus, expText, modeText, createdLine, endLine },
        };

        if (matchesDiscoveryFilters(normalized, params)) {
          results.push(normalized);
        }
      });

      if (results.length >= limit) break;
    }

    return results;
  }

  async getJobDetails(): Promise<NormalizedJobPayload | null> {
    return null;
  }

  async checkJobStatus(job: { externalId: string; sourceUrl: string; applicationUrl: string }): Promise<JobStatusCheckResult> {
    const target = job.applicationUrl || job.sourceUrl;
    if (!target) return { status: 'unavailable', reason: 'Missing Infopark URL' };
    try {
      const res = await fetchWithRetry(target, { method: 'HEAD' }, 0);
      if (res.status === 404 || res.status === 410) return { status: 'expired', reason: `HTTP ${res.status}` };
      return { status: 'active', reason: `Infopark posting reachable (HTTP ${res.status})` };
    } catch {
      return { status: 'unavailable', reason: 'Unable to reach Infopark detail URL' };
    }
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
