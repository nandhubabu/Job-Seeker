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

function parseCyberparkDate(raw: string): string | null {
  const clean = raw.replace(/closing date\s*:\s*/i, '').trim();
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(clean);
  if (match) {
    const iso = `${match[3]}-${match[2]}-${match[1]}T23:59:59.000Z`;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

function extractEmailFromHrefOrText(href: string, text: string): string {
  const fromHref = href
    .replace(/^mailto:/i, '')
    .replace(/^https?:\/\//i, '')
    .split('?')[0]
    .trim();
  if (/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(fromHref)) {
    return fromHref;
  }
  const match = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.exec(text);
  return match ? match[0] : '';
}

export class CyberparkConnector implements JobConnector {
  public readonly connectorType = 'cyberpark';

  private async fetchDetail(detailUrl: string): Promise<{ description: string; contactEmail: string }> {
    try {
      const res = await fetchWithRetry(
        detailUrl,
        { headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0' } },
        1
      );
      if (!res.ok) return { description: '', contactEmail: '' };
      const html = await res.text();
      const $ = cheerio.load(html);

      const mailHref = $('a[href^="mailto:"]').first().attr('href') || '';
      const rowText = $('.job_border').text() || $('main').text() || html;
      const contactEmail = extractEmailFromHrefOrText(mailHref, rowText);

      const descBlocks: string[] = [];
      $('.job_border ul.ul_type, .job_border .c2_left_padd').each((_i, el) => {
        const txt = stripHtml($(el).html() || $(el).text());
        if (txt) descBlocks.push(txt);
      });
      const fullText = (descBlocks.join('\n') || stripHtml($('.job_border').html() || '')).trim();
      return {
        description: fullText.slice(0, 6000),
        contactEmail,
      };
    } catch {
      return { description: '', contactEmail: '' };
    }
  }

  async discoverJobs(params: JobDiscoveryParams, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload[]> {
    const limit = Math.min(60, params.limit ?? Number(sourceConfig.limit || 30));
    const res = await fetchWithRetry('https://www.ulcyberpark.com/jobs', {
      headers: {
        Accept: 'text/html',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });
    if (!res.ok) {
      throw new Error(`UL CyberPark jobs HTTP ${res.status}`);
    }

    const html = await res.text();
    const $ = cheerio.load(html);
    const items: Array<{
      externalId: string;
      title: string;
      companyName: string;
      closingText: string;
      rowEmail: string;
      detailUrl: string;
    }> = [];
    const seen = new Set<string>();

    $('tr').each((_idx, tr) => {
      if (items.length >= limit) return;
      const cells = $(tr).find('td');
      if (cells.length < 3) return;
      const title = cells.eq(0).find('a').first().text().trim();
      const closingText = cells.eq(0).find('span').first().text().trim();
      const companyEl = cells.eq(1).find('a').first();
      const companyName = companyEl.text().trim();
      const companyHref = companyEl.attr('href') || '';
      const detailHref = cells.eq(2).find('a').first().attr('href') || '';
      if (!title || !detailHref) return;

      const idMatch = /job_id=(\d+)/.exec(detailHref);
      const externalId = idMatch ? idMatch[1] : detailHref;
      if (seen.has(externalId)) return;
      seen.add(externalId);

      const detailUrl = detailHref.startsWith('http')
        ? detailHref
        : `https://www.ulcyberpark.com/${detailHref.replace(/^\/+/, '')}`;
      const rowEmail = extractEmailFromHrefOrText(companyHref, companyHref);

      items.push({
        externalId,
        title,
        companyName: companyName || 'UL CyberPark Company',
        closingText,
        rowEmail,
        detailUrl,
      });
    });

    const enriched: NormalizedJobPayload[] = [];
    for (const item of items) {
      const detail = await this.fetchDetail(item.detailUrl);
      const contactEmail = detail.contactEmail || item.rowEmail;
      const description =
        detail.description ||
        `Role: ${item.title}\nCompany: ${item.companyName}\nPark: UL CyberPark, Kozhikode (Calicut), Kerala`;
      const payload: NormalizedJobPayload = {
        externalId: `cyberpark-${item.externalId}`,
        companyName: item.companyName,
        companyWebsite: '',
        companyLogoUrl: '',
        title: item.title,
        description,
        location: 'UL CyberPark, Kozhikode, Kerala',
        country: 'IN',
        workMode: inferWorkMode(`${item.title} ${description}`),
        employmentType: inferEmploymentType(`${item.title} ${description}`),
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: 'INR',
        salaryText: '',
        publishedAt: null,
        applicationDeadline: parseCyberparkDate(item.closingText),
        sourceName: 'cyberpark',
        sourceUrl: item.detailUrl,
        applicationUrl: item.detailUrl,
        careerPageUrl: 'https://www.ulcyberpark.com/jobs',
        contactEmail,
        rawPayload: {
          externalId: item.externalId,
          closingText: item.closingText,
          contactEmail,
        },
      };
      if (matchesDiscoveryFilters(payload, params)) {
        enriched.push(payload);
      }
    }

    return enriched;
  }

  async getJobDetails(externalId: string, sourceConfig: Record<string, unknown>): Promise<NormalizedJobPayload | null> {
    const jobs = await this.discoverJobs({ limit: 50 }, sourceConfig);
    return jobs.find((j) => j.externalId === externalId) || null;
  }

  async checkJobStatus(job: { externalId: string; sourceUrl: string }): Promise<JobStatusCheckResult> {
    try {
      const res = await fetchWithRetry(job.sourceUrl, { headers: { Accept: 'text/html' } }, 1);
      if (res.status === 404 || res.status === 410) {
        return { status: 'expired', reason: `UL CyberPark page returned HTTP ${res.status}` };
      }
      if (res.ok) return { status: 'active', reason: 'UL CyberPark vacancy page accessible' };
      return { status: 'unavailable', reason: `HTTP ${res.status}` };
    } catch (err) {
      return { status: 'unavailable', reason: err instanceof Error ? err.message : 'Status check failed' };
    }
  }

  getApplicationUrl(job: { applicationUrl: string; sourceUrl: string }): string {
    return job.applicationUrl || job.sourceUrl;
  }
}
