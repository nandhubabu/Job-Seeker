import { describe, expect, it } from 'vitest';
import { InfoparkConnector } from '../../src/connectors/infopark';
import { TechnoparkConnector } from '../../src/connectors/technopark';
import { isFresherJob } from '../../src/services/discoveryService';

describe('Unit: Kerala IT Park Connectors (Technopark, Infopark) & Fresher Filter', () => {
  it('filters strictly for fresher / entry-level roles and excludes senior roles', () => {
    expect(
      isFresherJob({
        title: 'Python Developer Trainee',
        description: 'Open to freshers and 2025/2026 graduates',
        experience_min_years: 0,
        experience_requirement: 'Freshers',
        employment_type: 'trainee',
      })
    ).toBe(true);

    expect(
      isFresherJob({
        title: 'Junior React Developer',
        description: '0-1 years experience in React and TypeScript',
        experience_min_years: 0,
        experience_requirement: '0-1 years',
        employment_type: 'full_time',
      })
    ).toBe(true);

    expect(
      isFresherJob({
        title: 'Senior Backend Engineer',
        description: 'Requires 4+ years of Python experience',
        experience_min_years: 4,
        experience_requirement: '4+ years',
        employment_type: 'full_time',
      })
    ).toBe(false);

    expect(
      isFresherJob({
        title: 'Engineering Lead',
        description: 'Lead a platform team',
        experience_min_years: null,
        experience_requirement: '',
        employment_type: 'full_time',
      })
    ).toBe(false);
  });

  it('normalizes Technopark job payload accurately without fabricating missing fields', () => {
    const tp = new TechnoparkConnector();
    const norm = tp.normalize(
      {
        id: 34691,
        job_title: 'python developer trainee',
        posted_date: '2026-12-07',
        closing_date: '2026-12-20',
        company: { company: 'Foxdale Systems (Test)', logo: '/storage/images/logo.png' },
      },
      {
        jobListing: {
          id: 34691,
          job_title: 'python developer trainee',
          job_description: '<p>Entry level Python trainee role.</p>',
          preferred_skills: '<ul><li>Python</li><li>SQL</li></ul>',
          contact_email: 'hr@example.com',
        },
      }
    );
    expect(norm.sourceName).toBe('technopark');
    expect(norm.employmentType).toBe('trainee');
    expect(norm.applicationUrl).toBe('https://technopark.in/job-details/34691');
    expect(norm.companyName).toBe('Foxdale Systems (Test)');
  });

  it('instantiates Infopark connector with expected type', () => {
    const ip = new InfoparkConnector();
    expect(ip.connectorType).toBe('infopark');
  });
});
