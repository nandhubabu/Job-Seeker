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

  private async fetchInfoparkDetail(detailUrl: string): Promise<{ fullDescription: string; contactEmail: string }> {
    try {
      const res = await fetchWithRetry(
        detailUrl,
        { headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0' } },
        1
      );
      if (!res.ok) return { fullDescription: '', contactEmail: '' };
      const html = await res.text();
      const $ = cheerio.load(html);

      const emails: string[] = [];
      $('a[href^="mailto:"]').each((_i, el) => {
        const href = ($(el).attr('href') || '').replace(/^mailto:/i, '').split('?')[0].trim();
        if (href && !/@infopark\.in$/i.test(href)) {
          emails.push(href);
        }
      });

      if (emails.length === 0) {
        const bodyMatches = html.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
        for (const em of bodyMatches) {
          if (!/@infopark\.in$/i.test(em)) {
            emails.push(em);
            break;
          }
        }
      }

      const mailEl = $('a[href^="mailto:"]').first();
      const detailBlock = mailEl.length
        ? mailEl.closest('.row')
        : $('section').filter((_i, s) => $(s).text().includes('Job Summary')).first();
      const fullDescription = detailBlock.text().replace(/\s+/g, ' ').trim();

      return {
        fullDescription: fullDescription.slice(0, 6000),
        contactEmail: emails[0] || '',
      };
    } catch {
      return { fullDescription: '', contactEmail: '' };
    }
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const limit = Math.min(80, params.limit ?? Number(sourceConfig.limit || 40));
    const maxPages = Math.min(5, Math.max(2, Math.ceil(limit / 20)));
    const rawCards: Array<{
      externalId: string;
      companyName: string;
      companyLogoUrl: string;
      title: string;
      campus: string;
      expText: string;
      modeText: string;
      createdLine: string;
      endLine: string;
      snippet: string;
      applyHref: string;
    }> = [];
    const seenIds = new Set<string>();

    for (let page = 1; page <= maxPages; page++) {
      const url = page === 1
        ? 'https://infopark.in/companies/job-listing'
        : `https://infopark.in/companies/job-listing?page=${page}`;
      const res = await fetchWithRetry(url, {
        headers: {
          Accept: 'text/html',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
      });
      if (!res.ok) {
        if (page === 1) throw new Error(`Infopark job listing HTTP ${res.status}`);
        break;
      }

      const html = await res.text();
      const $ = cheerio.load(html);
      const cards = $('div.job-area');
      if (cards.length === 0) break;

      cards.each((_idx, el) => {
        if (rawCards.length >= limit) return;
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

        rawCards.push({
          externalId,
          companyName: companyName || 'Infopark Company',
          companyLogoUrl: logoSrc,
          title,
          campus,
          expText,
          modeText,
          createdLine,
          endLine,
          snippet,
          applyHref,
        });
      });

      if (rawCards.length >= limit) break;
    }

    const results: NormalizedJobPayload[] = [];
    let detailFetched = 0;
    for (const c of rawCards) {
      // Enrich detail page for HR contact email & full qualifications (polite rate limit)
      const isCandidateRelevant =
        /fresher|intern|trainee|dev|software|python|react|node|java|ai|ml|qa|engineer|0\s*-/i.test(
          `${c.title} ${c.expText}`
        );
      let detail = { fullDescription: '', contactEmail: '' };
      if (isCandidateRelevant && detailFetched < 25) {
        if (detailFetched > 0) await new Promise((r) => setTimeout(r, 250));
        detail = await this.fetchInfoparkDetail(c.applyHref);
        detailFetched++;
      }
      const description = [
        detail.fullDescription || c.snippet,
        c.expText ? `Experience Requirement: ${c.expText}` : '',
        c.modeText ? `Work Mode: ${c.modeText}` : '',
        `Campus: ${c.campus}`,
        detail.contactEmail ? `HR Contact Email: ${detail.contactEmail}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const normalized: NormalizedJobPayload = {
        externalId: c.externalId,
        companyName: c.companyName,
        companyWebsite: 'https://infopark.in',
        companyLogoUrl: c.companyLogoUrl,
        title: c.title,
        description,
        location: c.campus,
        country: 'IN',
        workMode: inferWorkMode(`${c.modeText} ${c.campus} ${c.title}`),
        employmentType: inferEmploymentType(`${c.title} ${c.expText}`),
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: 'INR',
        salaryText: '',
        publishedAt: parseInfoparkDate(c.createdLine),
        applicationDeadline: parseInfoparkDate(c.endLine),
        sourceName: 'infopark',
        sourceUrl: c.applyHref,
        applicationUrl: c.applyHref,
        careerPageUrl: 'https://infopark.in/companies/job-listing',
        contactEmail: detail.contactEmail,
        rawPayload: { ...c, contactEmail: detail.contactEmail },
      };

      if (matchesDiscoveryFilters(normalized, params)) {
        results.push(normalized);
      }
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
