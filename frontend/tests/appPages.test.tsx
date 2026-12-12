import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../src/contexts/AuthContext';
import { AnalyticsPage } from '../src/pages/AnalyticsPage';
import { ApplicationTrackerPage } from '../src/pages/ApplicationTrackerPage';
import { AuthPage } from '../src/pages/AuthPage';
import { DashboardPage } from '../src/pages/DashboardPage';
import { ExcelManagerPage } from '../src/pages/ExcelManagerPage';
import { JobDiscoveryPage } from '../src/pages/JobDiscoveryPage';
import { ResumeManagerPage } from '../src/pages/ResumeManagerPage';
import { ResumeStudioPage } from '../src/pages/ResumeStudioPage';
import { SettingsPage } from '../src/pages/SettingsPage';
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
    const markAppliedSpy = vi.spyOn(apiModule.jobsApi, 'markApplied').mockResolvedValue({
      application: { id: 'app-applied-1', status: 'Applied' } as never,
      job: { id: 'job-1', application_status: 'Applied' } as never,
    });

    render(
      <MemoryRouter>
        <JobDiscoveryPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('TypeScript Engineer')).toBeInTheDocument());
    expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ exclude_applied: 'true' }));

    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => {
      expect(triageSpy).toHaveBeenCalledWith('job-1', { triage_status: 'saved' });
    });

    fireEvent.click(screen.getByRole('button', { name: /Already Applied/i }));
    await waitFor(() => expect(markAppliedSpy).toHaveBeenCalledWith('job-1'));
    await waitFor(() => expect(screen.queryByText('TypeScript Engineer')).not.toBeInTheDocument());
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
    vi.spyOn(apiModule.resumeApi, 'list').mockResolvedValue([
      {
        id: 'res-1',
        version_label: 'v1',
        original_filename: 'Candidate_Resume.pdf',
        mime_type: 'application/pdf',
        file_size_bytes: 1024,
        raw_text: 'TypeScript',
        extracted_json: {} as never,
        analysis_meta: {},
        parse_status: 'completed',
        is_primary: true,
        is_approved: true,
        created_at: new Date().toISOString(),
      },
    ]);
    vi.spyOn(apiModule.applicationsApi, 'buildEmailDraft').mockResolvedValue({
      applicationId: 'app-1',
      jobId: 'job-1',
      companyName: 'Synthetic Corp',
      jobTitle: 'TypeScript Engineer',
      to: 'hr@synthetic.example.com',
      subject: 'Application for TypeScript Engineer',
      body: 'Cover letter body',
      attachmentFilename: 'Candidate_Resume.pdf',
      attachmentResumeId: 'res-1',
      attachmentType: 'uploaded_resume',
      attachmentAvailable: true,
      mailtoUrl: 'mailto:hr@synthetic.example.com',
      gmailComposeUrl: 'https://mail.google.com',
    });
    vi.spyOn(apiModule.applicationsApi, 'hrEmailQueue').mockResolvedValue([]);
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
    fireEvent.click(screen.getByText('Draft HR Email'));
    await waitFor(() => expect(screen.getByText('Upload Updated Resume')).toBeInTheDocument());
    expect(screen.queryByText(/Tailored Role Resume/i)).not.toBeInTheDocument();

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

  it('allows write-only AI API URL upload & update in SettingsPage without displaying saved values', async () => {
    vi.spyOn(apiModule, 'getAuthToken').mockReturnValue(null);
    vi.spyOn(apiModule.analyticsApi, 'schedulerStatus').mockResolvedValue({ active: true, isRunningCycle: false });
    vi.spyOn(apiModule.settingsApi, 'getSmtp').mockResolvedValue({
      configured: false,
      smtp_host: 'smtp.gmail.com',
      smtp_port: 465,
      smtp_secure: true,
      smtp_user: '',
      masked_pass: '',
      from_name: '',
      from_email: '',
    });
    vi.spyOn(apiModule.settingsApi, 'getAiProviders').mockResolvedValue([
      {
        name: 'openai',
        configured: true,
        hasApiKey: true,
        hasBaseUrl: true,
        source: 'user',
        updatedAt: new Date().toISOString(),
      },
    ]);
    const saveAiSpy = vi.spyOn(apiModule.settingsApi, 'saveAiProvider').mockResolvedValue({
      saved: true,
      provider: 'openai',
      status: {
        name: 'openai',
        configured: true,
        hasApiKey: true,
        hasBaseUrl: true,
        source: 'user',
        updatedAt: new Date().toISOString(),
      },
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <SettingsPage />
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText(/API URL \(Configured — Hidden\)/i)).toBeInTheDocument());
    const urlInput = screen.getByPlaceholderText(/Saved & hidden — enter new URL to update/i) as HTMLInputElement;
    expect(urlInput.type).toBe('password');
    expect(urlInput.value).toBe('');

    fireEvent.change(urlInput, { target: { value: 'https://new-private-api.example.com/v1' } });
    fireEvent.click(screen.getByText(/Update \/ Overwrite API Settings/i));

    await waitFor(() =>
      expect(saveAiSpy).toHaveBeenCalledWith({
        provider: 'openai',
        base_url: 'https://new-private-api.example.com/v1',
        api_key: undefined,
        is_enabled: true,
      })
    );
    await waitFor(() => expect(urlInput.value).toBe(''));
  });

  it('renders Multi-Template Resume Studio and Analytics Skills-Gap Roadmap', async () => {
    vi.spyOn(apiModule.resumeStudioApi, 'templates').mockResolvedValue([
      {
        id: 'fresher-projects',
        name: 'Fresher Project-Showcase',
        description: 'Highlights projects & skills first.',
        bestFor: 'Freshers & Interns',
      },
    ]);
    vi.spyOn(apiModule.resumeStudioApi, 'listDrafts').mockResolvedValue([]);
    vi.spyOn(apiModule.jobsApi, 'list').mockResolvedValue({ items: [], total: 0 });
    const createSpy = vi.spyOn(apiModule.resumeStudioApi, 'createDraft').mockResolvedValue({
      id: 'draft-1',
      template_id: 'fresher-projects',
      title: 'Test Resume',
      target_role: 'Developer',
      resume_data: {
        fullName: 'Nandhu',
        headline: 'Full Stack Developer',
        email: 'nandhu@example.com',
        phone: '',
        location: 'Kerala',
        githubUrl: '',
        linkedinUrl: '',
        portfolioUrl: '',
        summary: 'Developer summary',
        skills: ['TypeScript', 'React'],
        projects: [],
        experience: [],
        education: [],
        certifications: [],
        achievements: [],
      },
      html_preview: '<html><body>Preview</body></html>',
      linked_resume_id: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    render(
      <MemoryRouter>
        <ResumeStudioPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Fresher Project-Showcase')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Create Resume from Verified Profile/i }));
    await waitFor(() => expect(createSpy).toHaveBeenCalled());

    vi.spyOn(apiModule.analyticsApi, 'overview').mockResolvedValue({
      kpis: { avg_match_score: 78, interview_conversion_rate: 12, offer_rate: 5 },
      match_distribution: [],
      source_breakdown: [],
      application_status_breakdown: [],
      ai_usage: { total_calls: 2, total_tokens: 400, total_cost_usd: 0.001 },
    });
    vi.spyOn(apiModule.analyticsApi, 'skillGapsRoadmap').mockResolvedValue({
      totalMatchedJobs: 20,
      gaps: [
        {
          skill: 'Docker',
          demandCount: 11,
          demandPercent: 55,
          avgJobScore: 81.2,
          sampleJobs: [{ jobId: 'j1', title: 'SDE Intern', companyName: 'Plane', score: 84 }],
        },
      ],
    });

    render(
      <MemoryRouter>
        <AnalyticsPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Docker')).toBeInTheDocument());
    expect(screen.getByText(/Plane: SDE Intern/i)).toBeInTheDocument();
  });

  it('supports Forgot Password email OTP flow in AuthPage and password security settings in SettingsPage', async () => {
    vi.spyOn(apiModule, 'getAuthToken').mockReturnValue(null);
    vi.spyOn(apiModule.authApi, 'recoveryStatus').mockResolvedValue({ universalEmailReady: true });
    vi.spyOn(apiModule.settingsApi, 'getUniversalEmail').mockResolvedValue({
      configured: false,
      source: 'none',
      smtp_host: 'smtp.gmail.com',
      smtp_port: 465,
      smtp_secure: true,
      smtp_user: '',
      masked_pass: '',
      from_name: 'AI Job Seeker Platform',
      from_email: '',
    });
    const saveUnivSpy = vi.spyOn(apiModule.settingsApi, 'saveUniversalEmail').mockResolvedValue({
      configured: true,
      source: 'db',
      smtp_host: 'smtp.gmail.com',
      smtp_port: 465,
      smtp_secure: true,
      smtp_user: 'universal@example.com',
      masked_pass: 'abcd...mnop',
      from_name: 'AI Job Seeker Platform',
      from_email: 'universal@example.com',
    });
    const forgotSpy = vi.spyOn(apiModule.authApi, 'forgotPassword').mockResolvedValue({
      ok: true,
      delivery: 'email',
      expiresMinutes: 15,
      message: 'Verification code emailed.',
    });
    const resetSpy = vi.spyOn(apiModule.authApi, 'resetPassword').mockResolvedValue({
      ok: true,
      message: 'Password updated successfully.',
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <AuthPage />
        </AuthProvider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Forgot password\?/i }));
    const emailInput = screen.getByPlaceholderText('candidate@example.com');
    fireEvent.change(emailInput, { target: { value: 'meera@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /Send Email Verification Code/i }));

    await waitFor(() => expect(forgotSpy).toHaveBeenCalledWith('meera@example.com'));
    await waitFor(() =>
      expect(screen.getByPlaceholderText(/Enter 6-digit code from your email/i)).toBeInTheDocument()
    );

    fireEvent.change(screen.getByPlaceholderText(/Enter 6-digit code from your email/i), {
      target: { value: '482910' },
    });
    fireEvent.change(screen.getByPlaceholderText('Minimum 8 characters'), {
      target: { value: 'NewSecret123!' },
    });
    fireEvent.change(screen.getByPlaceholderText('Repeat new password'), {
      target: { value: 'NewSecret123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verify Code & Reset Password/i }));

    await waitFor(() =>
      expect(resetSpy).toHaveBeenCalledWith({
        email: 'meera@example.com',
        code: '482910',
        newPassword: 'NewSecret123!',
      })
    );

    vi.spyOn(apiModule.analyticsApi, 'schedulerStatus').mockResolvedValue({ active: false, isRunningCycle: false });
    vi.spyOn(apiModule.settingsApi, 'getSmtp').mockResolvedValue({
      configured: true,
      smtp_host: 'smtp.gmail.com',
      smtp_port: 465,
      smtp_secure: true,
      smtp_user: 'meera@example.com',
      masked_pass: 'abcd...mnop',
      from_name: 'Meera',
      from_email: 'meera@example.com',
    });
    vi.spyOn(apiModule.settingsApi, 'getAiProviders').mockResolvedValue([]);
    const statusSpy = vi.spyOn(apiModule.authApi, 'emailAuthStatus').mockResolvedValue({
      systemSmtpConfigured: false,
      userSmtpConfigured: true,
      passwordRecoveryReady: true,
      activeChannel: 'user_smtp',
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <SettingsPage />
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(statusSpy).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText(/Ready via Your Saved SMTP/i)).toBeInTheDocument());

    const univEmailInput = screen.getByPlaceholderText('noreply-auth@gmail.com');
    const univPassInput = screen.getAllByPlaceholderText('16-char Gmail App Password')[0];
    fireEvent.change(univEmailInput, { target: { value: 'universal@example.com' } });
    fireEvent.change(univPassInput, { target: { value: 'univ-pass-1234' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Universal Email/i }));
    await waitFor(() => expect(saveUnivSpy).toHaveBeenCalled());
  });
});
