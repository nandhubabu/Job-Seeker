export interface WatchlistCompany {
  id: string;
  name: string;
  region: 'India Startup' | 'Kerala IT Park' | 'Global Remote';
  connector_type:
    | 'greenhouse'
    | 'lever'
    | 'ashby'
    | 'infopark'
    | 'technopark'
    | 'himalayas'
    | 'jobicy'
    | 'remotive'
    | 'arbeitnow';
  careers_url: string;
  config: Record<string, unknown>;
}

/**
 * Curated internal watchlist of Indian startups, Kerala IT parks, and global remote-first companies
 * using verified official public ATS APIs or robots.txt-permitted public job portals.
 */
export const COMPANY_CAREER_WATCHLIST: WatchlistCompany[] = [
  // --- Indian Startups & Product Companies ---
  {
    id: 'razorpay',
    name: 'Razorpay',
    region: 'India Startup',
    connector_type: 'greenhouse',
    careers_url: 'https://boards.greenhouse.io/razorpaysoftwareprivatelimited',
    config: { boardToken: 'razorpaysoftwareprivatelimited', companyName: 'Razorpay', limit: 30 },
  },
  {
    id: 'groww',
    name: 'Groww',
    region: 'India Startup',
    connector_type: 'greenhouse',
    careers_url: 'https://boards.greenhouse.io/groww',
    config: { boardToken: 'groww', companyName: 'Groww', limit: 30 },
  },
  {
    id: 'cred',
    name: 'CRED',
    region: 'India Startup',
    connector_type: 'lever',
    careers_url: 'https://jobs.lever.co/cred',
    config: { companySlug: 'cred', companyName: 'CRED', limit: 30 },
  },
  {
    id: 'meesho',
    name: 'Meesho',
    region: 'India Startup',
    connector_type: 'lever',
    careers_url: 'https://jobs.lever.co/meesho',
    config: { companySlug: 'meesho', companyName: 'Meesho', limit: 30 },
  },

  // --- Kerala IT Parks ---
  {
    id: 'infopark-kerala',
    name: 'Infopark (Kochi / Thrissur / Cherthala)',
    region: 'Kerala IT Park',
    connector_type: 'infopark',
    careers_url: 'https://infopark.in/companies-job',
    config: { limit: 60 },
  },
  {
    id: 'technopark-tvm',
    name: 'Technopark (Trivandrum)',
    region: 'Kerala IT Park',
    connector_type: 'technopark',
    careers_url: 'https://technopark.in/job-search',
    config: { limit: 30 },
  },

  // --- Global Remote-First Engineering Startups & Companies ---
  {
    id: 'supabase',
    name: 'Supabase',
    region: 'Global Remote',
    connector_type: 'ashby',
    careers_url: 'https://jobs.ashbyhq.com/supabase',
    config: { boardName: 'supabase', companyName: 'Supabase', limit: 30 },
  },
  {
    id: 'posthog',
    name: 'PostHog',
    region: 'Global Remote',
    connector_type: 'ashby',
    careers_url: 'https://jobs.ashbyhq.com/posthog',
    config: { boardName: 'posthog', companyName: 'PostHog', limit: 30 },
  },
  {
    id: 'linear',
    name: 'Linear',
    region: 'Global Remote',
    connector_type: 'ashby',
    careers_url: 'https://jobs.ashbyhq.com/linear',
    config: { boardName: 'linear', companyName: 'Linear', limit: 30 },
  },
  {
    id: 'gitlab',
    name: 'GitLab',
    region: 'Global Remote',
    connector_type: 'greenhouse',
    careers_url: 'https://boards.greenhouse.io/gitlab',
    config: { boardToken: 'gitlab', companyName: 'GitLab', limit: 40 },
  },
  {
    id: 'grafana',
    name: 'Grafana Labs',
    region: 'Global Remote',
    connector_type: 'greenhouse',
    careers_url: 'https://boards.greenhouse.io/grafanalabs',
    config: { boardToken: 'grafanalabs', companyName: 'Grafana Labs', limit: 30 },
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    region: 'Global Remote',
    connector_type: 'greenhouse',
    careers_url: 'https://boards.greenhouse.io/cloudflare',
    config: { boardToken: 'cloudflare', companyName: 'Cloudflare', limit: 30 },
  },
  {
    id: 'figma',
    name: 'Figma',
    region: 'Global Remote',
    connector_type: 'greenhouse',
    careers_url: 'https://boards.greenhouse.io/figma',
    config: { boardToken: 'figma', companyName: 'Figma', limit: 30 },
  },

  // --- Global Remote Tech Job Feeds ---
  {
    id: 'remotive-dev',
    name: 'Remotive Remote Software Dev',
    region: 'Global Remote',
    connector_type: 'remotive',
    careers_url: 'https://remotive.com/remote-jobs/software-dev',
    config: { category: 'software-dev', limit: 30 },
  },
  {
    id: 'himalayas-remote',
    name: 'Himalayas Remote Tech',
    region: 'Global Remote',
    connector_type: 'himalayas',
    careers_url: 'https://himalayas.app/jobs',
    config: { limit: 30 },
  },
  {
    id: 'jobicy-dev',
    name: 'Jobicy Remote Dev',
    region: 'Global Remote',
    connector_type: 'jobicy',
    careers_url: 'https://jobicy.com',
    config: { tag: 'dev', limit: 30 },
  },
  {
    id: 'arbeitnow-tech',
    name: 'Arbeitnow Remote & Tech',
    region: 'Global Remote',
    connector_type: 'arbeitnow',
    careers_url: 'https://www.arbeitnow.com',
    config: { limit: 30 },
  },
];
