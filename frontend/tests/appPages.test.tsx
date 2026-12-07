import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationTrackerPage } from '../src/pages/ApplicationTrackerPage';
import { DashboardPage } from '../src/pages/DashboardPage';
import { ExcelManagerPage } from '../src/pages/ExcelManagerPage';
import { JobDiscoveryPage } from '../src/pages/JobDiscoveryPage';
import { ResumeManagerPage } from '../src/pages/ResumeManagerPage';
import * as apiModule from '../src/services/api';

describe('Frontend Pages: Dashboard, Resume Manager, Job Discovery, Tracker & Excel Export', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Dashboard metrics from analytics API', async () => {
    vi.spyOn(apiModule.analyticsApi, 'overview').mockResolvedValue({
      kpis: {
        total_jobs: 12,
        new_jobs: 4,
        excellent_matches: 3,
        good_matches: 5,
        saved_jobs: 2,
        review_jobs: 1,
        needs_review_eligibility: 1,
        applications_submitted: 2,
        interviews: 1,
        offers: 0,
        assessments: 1,
        rejections: 0,
        expired_jobs: 1,
      },
      match_distribution: [
        { band: 'Excellent (85-100)', count: 3 },
        { band: 'Good (70-84)', count: 5 },
      ],
      source_breakdown: [],
      application_status_breakdown: [],
      ai_usage: { total_calls: 4, total_tokens: 1200, total_cost_usd: 0.002 },
    });
    vi.spyOn(apiModule.analyticsApi, 'notifications').mockResolvedValue([]);

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Job Search Overview')).toBeInTheDocument();
      expect(screen.getByText('12')).toBeInTheDocument();
      expect(screen.getAllByText('3').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('handles resume upload and profile approval in ResumeManagerPage', async () => {
    const sampleResume = {
      id: 'res-1',
      version_label: 'v1',
      original_filename: 'synthetic_resume.txt',
      mime_type: 'text/plain',
      file_size_bytes: 512,
      raw_text: 'Sample resume',
      extracted_json: {
        candidate: {
          name: 'Test Candidate',
          email: 'test@example.com',
          phone: '',
          location: 'Bengaluru',
          headline: 'Engineer',
          summary: '',
          portfolio_url: '',
          github_url: '',
          linkedin_url: '',
        },
        education: [],
        skills: { programming: ['TypeScript'], frameworks: ['React'] },
        skill_evidence: [],
        experience: [],
        projects: [
          {
            name: 'Demo Tracker',
            description: 'Built tracker UI',
            technologies: ['React'],
            responsibilities: [],
            outcomes: [],
          },
        ],
        certifications: [],
        publications: [],
        achievements: [],
        total_experience_years: 2,
      },
      analysis_meta: { completeness_score: 85, model_provider: 'heuristic', model_name: 'deterministic-resume-v1' },
      parse_status: 'completed',
      is_primary: true,
      is_approved: false,
      created_at: new Date().toISOString(),
    };

    vi.spyOn(apiModule.resumeApi, 'list').mockResolvedValue([sampleResume]);
    vi.spyOn(apiModule.resumeApi, 'get').mockResolvedValue(sampleResume);
    const approveSpy = vi
      .spyOn(apiModule.resumeApi, 'approveProfile')
      .mockResolvedValue({ ...sampleResume, is_approved: true });

    render(
      <MemoryRouter>
        <ResumeManagerPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Approve & Sync to Profile')).toBeInTheDocument());
    fireEvent.click(screen.getByText('Approve & Sync to Profile'));

    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('filters jobs and saves a vacancy in JobDiscoveryPage', async () => {
    const listSpy = vi.spyOn(apiModule.jobsApi, 'list').mockResolvedValue({
      total: 1,
      items: [
        {
          id: 'job-1',
          company_name: 'Synthetic Corp',
          title: 'TypeScript Engineer',
          description: 'React + Express',
          responsibilities: [],
          required_skills: ['TypeScript', 'React'],
          preferred_skills: [],
          experience_min_years: 1,
          experience_requirement: '1+ yrs',
          education_requirement: '',
          employment_type: 'full_time',
          work_mode: 'remote',
          location: 'Remote',
          country: 'IN',
          salary_min: null,
          salary_max: null,
          salary_currency: '',
          salary_text: '',
          published_at: null,
          discovered_at: new Date().toISOString(),
          last_verified_at: null,
          application_deadline: null,
          primary_source: 'greenhouse',
          source_url: 'https://example.com',
          application_url: 'https://example.com/apply',
          status: 'active',
          triage_status: 'new',
          is_synthetic: true,
          notes: '',
          match_score: 88,
          match_category: 'Excellent match',
          eligibility_status: 'Eligible',
          matched_skills: ['TypeScript', 'React'],
          missing_skills: [],
          application_status: null,
        },
      ],
    });
    const triageSpy = vi.spyOn(apiModule.jobsApi, 'triage').mockResolvedValue({} as never);

    render(
      <MemoryRouter>
        <JobDiscoveryPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('TypeScript Engineer')).toBeInTheDocument());
    expect(listSpy).toHaveBeenCalled();

    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => {
      expect(triageSpy).toHaveBeenCalledWith('job-1', { triage_status: 'saved' });
    });
  });

  it('supports approval and export workflows in ApplicationTrackerPage and ExcelManagerPage', async () => {
    const sampleApp = {
      id: 'app-1',
      job_id: 'job-1',
      status: 'Ready to Apply',
      submission_platform: 'greenhouse',
      application_url: 'https://example.com/apply',
      resume_version_id: 'doc-1',
      cover_letter_doc_id: 'doc-2',
      prepared_answers: [],
      review_approved: false,
      approved_at: null,
      applied_at: null,
      assessment_date: null,
      interview_date: null,
      follow_up_date: null,
      employer_response: '',
      final_outcome: '',
      interview_notes: '',
      notes: '',
      updated_at: new Date().toISOString(),
      company_name: 'Synthetic Corp',
      job_title: 'TypeScript Engineer',
      match_score: 88,
      events: [],
    };
    vi.spyOn(apiModule.applicationsApi, 'list').mockResolvedValue([sampleApp]);
    vi.spyOn(apiModule.applicationsApi, 'get').mockResolvedValue(sampleApp);
    const approveAppSpy = vi
      .spyOn(apiModule.applicationsApi, 'approve')
      .mockResolvedValue({ ...sampleApp, review_approved: true });

    render(
      <MemoryRouter>
        <ApplicationTrackerPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Review & Approve')).toBeInTheDocument());
    fireEvent.click(screen.getByText('Review & Approve'));
    await waitFor(() => expect(approveAppSpy).toHaveBeenCalledWith('app-1', true));

    const xlsxSpy = vi.spyOn(apiModule.exportsApi, 'downloadJobsXlsx').mockResolvedValue();
    render(
      <MemoryRouter>
        <ExcelManagerPage />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByText('Full 8-Sheet Tracker (.xlsx)'));
    await waitFor(() => expect(xlsxSpy).toHaveBeenCalled());
  });
});
