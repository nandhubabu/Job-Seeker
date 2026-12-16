import axios from 'axios';
import type {
  AnalyticsOverview,
  ApplicationDto,
  ApplicationEmailDraft,
  AIProviderStatus,
  CandidatePreferences,
  CandidateProfile,
  FollowUpEmailDraft,
  GeneratedDocumentDto,
  HrEmailQueueItem,
  InterviewPrepItem,
  JobDto,
  JobMatchDto,
  JobSourceDto,
  ModelConfigDto,
  ParsedResumeData,
  ResumeDto,
  ResumeStudioDraftDto,
  ResumeTemplateId,
  ResumeTemplateMeta,
  SkillGapRoadmapItem,
  StudioResumeData,
  SmtpSettingsMasked,
  TargetRoleProfile,
  User,
} from '../types/api';

const TOKEN_KEY = 'job_seeker_token';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api/v1',
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function setAuthToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function extractErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const msg = (err.response?.data as { error?: { message?: string } } | undefined)?.error?.message;
    return msg || err.message || 'Request failed';
  }
  return err instanceof Error ? err.message : 'Unexpected error';
}

export const authApi = {
  register: (payload: { email: string; password: string; fullName: string }) =>
    api.post<{ user: User; token: string }>('/auth/register', payload).then((r) => r.data),
  login: (payload: { email: string; password: string }) =>
    api.post<{ user: User; token: string }>('/auth/login', payload).then((r) => r.data),
  forgotPassword: (email: string) =>
    api
      .post<{ ok: true; delivery: 'email'; expiresMinutes: number; message: string }>(
        '/auth/forgot-password',
        { email }
      )
      .then((r) => r.data),
  verifyResetCode: (payload: { email: string; code: string }) =>
    api.post<{ valid: true; expiresAt: string }>('/auth/verify-reset-code', payload).then((r) => r.data),
  resetPassword: (payload: { email: string; code: string; newPassword: string }) =>
    api.post<{ ok: true; message: string }>('/auth/reset-password', payload).then((r) => r.data),
  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    api.post<{ ok: true; message: string }>('/auth/change-password', payload).then((r) => r.data),
  emailAuthStatus: () =>
    api
      .get<{
        systemSmtpConfigured: boolean;
        userSmtpConfigured: boolean;
        passwordRecoveryReady: boolean;
        activeChannel: 'system_smtp' | 'user_smtp' | 'unconfigured';
      }>('/auth/email-auth-status')
      .then((r) => r.data),
  recoveryStatus: () =>
    api.get<{ universalEmailReady: boolean }>('/auth/recovery-status').then((r) => r.data),
  me: () => api.get<{ user: User }>('/auth/me').then((r) => r.data.user),
  exportData: () => api.get('/auth/export-data').then((r) => r.data),
  deleteAccount: () => api.delete('/auth/account').then((r) => r.data),
};

export const resumeApi = {
  list: () => api.get<{ items: ResumeDto[] }>('/resumes').then((r) => r.data.items),
  get: (id: string) => api.get<{ resume: ResumeDto }>(`/resumes/${id}`).then((r) => r.data.resume),
  upload: (file: File, versionLabel?: string, setPrimary = true) => {
    const form = new FormData();
    form.append('file', file);
    if (versionLabel) form.append('version_label', versionLabel);
    form.append('set_primary', String(setPrimary));
    return api.post<{ resume: ResumeDto }>('/resumes/upload', form).then((r) => r.data.resume);
  },
  replace: (id: string, file: File, versionLabel?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (versionLabel) form.append('version_label', versionLabel);
    return api.post<{ resume: ResumeDto }>(`/resumes/${id}/replace`, form).then((r) => r.data.resume);
  },
  setPrimary: (id: string) => api.post<{ resume: ResumeDto }>(`/resumes/${id}/set-primary`).then((r) => r.data.resume),
  download: async (id: string, filename: string) => {
    const res = await api.get(`/resumes/${id}/download`, { responseType: 'blob' });
    triggerBlobDownload(res.data, filename);
  },
  analyze: (id: string) => api.post<{ resume: ResumeDto }>(`/resumes/${id}/analyze`).then((r) => r.data.resume),
  approveProfile: (id: string, extracted_json: ParsedResumeData, approve = true, set_primary = true) =>
    api
      .put<{ resume: ResumeDto }>(`/resumes/${id}/profile`, { extracted_json, approve, set_primary })
      .then((r) => r.data.resume),
  delete: (id: string) => api.delete(`/resumes/${id}`).then((r) => r.data),
};

export const candidateApi = {
  getProfile: () => api.get<{ profile: CandidateProfile }>('/candidate/profile').then((r) => r.data.profile),
  updateProfile: (patch: Partial<CandidateProfile>) =>
    api.put<{ profile: CandidateProfile }>('/candidate/profile', patch).then((r) => r.data.profile),
  getPreferences: () =>
    api.get<{ preferences: CandidatePreferences }>('/candidate/preferences').then((r) => r.data.preferences),
  updatePreferences: (patch: Partial<CandidatePreferences>) =>
    api.put<{ preferences: CandidatePreferences }>('/candidate/preferences', patch).then((r) => r.data.preferences),
  listTargetRoles: () => api.get<{ items: TargetRoleProfile[] }>('/candidate/target-roles').then((r) => r.data.items),
  createTargetRole: (payload: Partial<TargetRoleProfile> & { role_name: string }) =>
    api.post<{ role: TargetRoleProfile }>('/candidate/target-roles', payload).then((r) => r.data.role),
  deleteTargetRole: (id: string) => api.delete(`/candidate/target-roles/${id}`).then((r) => r.data),
};

export const jobsApi = {
  list: (params?: Record<string, string | number | undefined>) =>
    api.get<{ items: JobDto[]; total: number }>('/jobs', { params }).then((r) => r.data),
  get: (id: string) => api.get<{ job: JobDto }>(`/jobs/${id}`).then((r) => r.data.job),
  discover: (payload: Record<string, unknown>) => api.post('/jobs/discover', payload).then((r) => r.data),
  importUrl: (url: string) => api.post<{ job: JobDto; match: JobMatchDto }>('/jobs/import-url', { url }).then((r) => r.data),
  syncStartupLeads: () =>
    api
      .post<{ totalLeads: number; created: number; updated: number; duplicates: number }>('/jobs/sync-startup-leads')
      .then((r) => r.data),
  importStartupLeads: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api
      .post<{ totalLeads: number; created: number; updated: number; duplicates: number }>('/jobs/import-leads', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then((r) => r.data);
  },
  addManual: (payload: Record<string, unknown>) =>
    api.post<{ job: JobDto; match: JobMatchDto }>('/jobs/manual', payload).then((r) => r.data),
  triage: (id: string, patch: { triage_status?: string; status?: string; notes?: string }) =>
    api.put<{ job: JobDto }>(`/jobs/${id}/triage`, patch).then((r) => r.data.job),
  markApplied: (id: string, notes?: string) =>
    api
      .post<{ application: ApplicationDto; job: JobDto }>(`/jobs/${id}/mark-applied`, { notes })
      .then((r) => r.data),
  verify: (id: string) => api.post(`/jobs/${id}/verify`).then((r) => r.data),
  match: (id: string) => api.post<{ match: JobMatchDto }>(`/jobs/${id}/match`).then((r) => r.data.match),
  listSavedSearches: () => api.get('/jobs/saved-searches').then((r) => r.data.items),
  createSavedSearch: (payload: { name: string; query_params: Record<string, unknown>; schedule_interval?: string }) =>
    api.post('/jobs/saved-searches', payload).then((r) => r.data),
};

export const matchesApi = {
  list: (params?: Record<string, string | number | undefined>) =>
    api.get<{ items: JobMatchDto[] }>('/matches', { params }).then((r) => r.data.items),
  get: (id: string) => api.get<{ match: JobMatchDto }>(`/matches/${id}`).then((r) => r.data.match),
  recalculate: () => api.post('/matches/recalculate').then((r) => r.data),
  override: (id: string, payload: { manual_override_score?: number | null; user_feedback?: string }) =>
    api.put<{ match: JobMatchDto }>(`/matches/${id}/override`, payload).then((r) => r.data.match),
};

export const applicationsApi = {
  list: (status?: string) =>
    api.get<{ items: ApplicationDto[] }>('/applications', { params: status ? { status } : undefined }).then((r) => r.data.items),
  get: (id: string) => api.get<{ application: ApplicationDto }>(`/applications/${id}`).then((r) => r.data.application),
  create: (payload: { job_id: string; status?: string; notes?: string }) =>
    api.post<{ application: ApplicationDto }>('/applications', payload).then((r) => r.data.application),
  update: (id: string, patch: Partial<ApplicationDto>) =>
    api.put<{ application: ApplicationDto }>(`/applications/${id}`, patch).then((r) => r.data.application),
  prepare: (id: string, custom_questions?: string[], resume_id?: string) =>
    api
      .post<{
        application: ApplicationDto;
        uploadedResume: {
          id: string;
          original_filename: string;
          version_label: string;
          is_primary: boolean;
        } | null;
        coverLetterDocument: unknown;
        answers: Array<{
          question: string;
          answer: string;
          needsUserConfirmation: boolean;
          confirmationReason?: string;
        }>;
        modelUsed?: string;
      }>(`/applications/${id}/prepare`, { custom_questions, resume_id })
      .then((r) => r.data),
  approve: (id: string, confirm_answers_reviewed = true) =>
    api.post<{ application: ApplicationDto }>(`/applications/${id}/approve`, { confirm_answers_reviewed }).then((r) => r.data.application),
  submit: (id: string, payload: { submission_mode: 'user_confirmed_external' | 'authorized_api'; user_confirmed: boolean; follow_up_days?: number; notes?: string }) =>
    api.post<{ application: ApplicationDto }>(`/applications/${id}/submit`, payload).then((r) => r.data.application),
  buildEmailDraft: (id: string, payload?: { attachment_type?: 'uploaded_resume'; resume_id?: string }) =>
    api.post<{ draft: ApplicationEmailDraft }>(`/applications/${id}/email-draft`, payload || {}).then((r) => r.data.draft),
  sendEmail: (
    id: string,
    payload: {
      to: string;
      subject: string;
      body: string;
      attachment_type?: 'uploaded_resume';
      resume_id?: string;
      user_confirmed: boolean;
      follow_up_days?: number;
    }
  ) => api.post<{ application: ApplicationDto; sentTo: string; attachmentFilename: string }>(`/applications/${id}/send-email`, payload).then((r) => r.data),
  hrEmailQueue: (min_score = 0, limit = 40) =>
    api
      .get<{ items: HrEmailQueueItem[] }>('/applications/hr-email-queue', { params: { min_score, limit } })
      .then((r) => r.data.items),
  batchPrepareEmails: (job_ids: string[]) =>
    api
      .post<{ preparedCount: number; items: Array<{ jobId: string; applicationId: string; draft: ApplicationEmailDraft }> }>(
        '/applications/batch-prepare-emails',
        { job_ids }
      )
      .then((r) => r.data),
  buildFollowUpDraft: (id: string) =>
    api.post<{ draft: FollowUpEmailDraft }>(`/applications/${id}/follow-up-draft`, {}).then((r) => r.data.draft),
  sendFollowUpEmail: (id: string, payload: { to: string; subject: string; body: string; user_confirmed: boolean }) =>
    api.post<{ application: ApplicationDto; sentTo: string }>(`/applications/${id}/send-follow-up`, payload).then((r) => r.data),
  generateInterviewPrep: (id: string) =>
    api
      .post<{ application: ApplicationDto; items: InterviewPrepItem[]; modelUsed: string }>(`/applications/${id}/interview-prep`, {})
      .then((r) => r.data),
};

export const settingsApi = {
  getSmtp: () => api.get<{ smtp: SmtpSettingsMasked }>('/settings/smtp').then((r) => r.data.smtp),
  saveSmtp: (payload: {
    smtp_host: string;
    smtp_port: number;
    smtp_secure: boolean;
    smtp_user: string;
    smtp_pass?: string;
    from_name?: string;
    from_email?: string;
  }) => api.put<{ smtp: SmtpSettingsMasked }>('/settings/smtp', payload).then((r) => r.data.smtp),
  testSmtp: () => api.post<{ ok: boolean; message: string }>('/settings/smtp/test').then((r) => r.data),
  getUniversalEmail: () =>
    api
      .get<{ smtp: SmtpSettingsMasked & { source: 'db' | 'env' | 'none' } }>('/settings/universal-email')
      .then((r) => r.data.smtp),
  saveUniversalEmail: (payload: {
    smtp_host: string;
    smtp_port: number;
    smtp_secure: boolean;
    smtp_user: string;
    smtp_pass?: string;
    from_name?: string;
    from_email?: string;
  }) =>
    api
      .put<{ smtp: SmtpSettingsMasked & { source: 'db' | 'env' | 'none' } }>('/settings/universal-email', payload)
      .then((r) => r.data.smtp),
  testUniversalEmail: () => api.post<{ ok: boolean; message: string }>('/settings/universal-email/test').then((r) => r.data),
  clearUniversalEmail: () =>
    api
      .delete<{ cleared: boolean; smtp: SmtpSettingsMasked & { source: 'db' | 'env' | 'none' } }>(
        '/settings/universal-email'
      )
      .then((r) => r.data),
  getAiProviders: () => api.get<{ providers: AIProviderStatus[] }>('/settings/ai-providers').then((r) => r.data.providers),
  saveAiProvider: (payload: { provider: string; api_key?: string; base_url?: string; is_enabled?: boolean }) =>
    api.put<{ saved: boolean; provider: string; status: AIProviderStatus }>('/settings/ai-providers', payload).then((r) => r.data),
  uploadAiProviderConfig: (file: File, provider?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (provider) form.append('provider', provider);
    return api
      .post<{ savedProviders: string[]; providers: AIProviderStatus[] }>('/settings/ai-providers/upload', form)
      .then((r) => r.data);
  },
  clearAiProvider: (provider: string) =>
    api.delete<{ cleared: boolean; provider: string; providers: AIProviderStatus[] }>(`/settings/ai-providers/${provider}`).then((r) => r.data),
};

export const documentsApi = {
  list: (job_id?: string) =>
    api.get<{ items: GeneratedDocumentDto[] }>('/documents', { params: job_id ? { job_id } : undefined }).then((r) => r.data.items),
  generateCoverLetter: (job_id: string, application_id?: string) =>
    api.post<{ document: GeneratedDocumentDto }>('/documents/cover-letter', { job_id, application_id }).then((r) => r.data.document),
  update: (id: string, patch: { title?: string; content?: string; is_approved?: boolean }) =>
    api.put<{ document: GeneratedDocumentDto }>(`/documents/${id}`, patch).then((r) => r.data.document),
  downloadDocx: async (id: string, filename: string) => {
    const res = await api.get(`/documents/${id}/download`, { responseType: 'blob' });
    triggerBlobDownload(res.data, filename);
  },
};

export const exportsApi = {
  downloadJobsXlsx: async (params?: { shortlisted?: boolean; search?: string; min_score?: number; status?: string }) => {
    const res = await api.get('/export/jobs.xlsx', { params, responseType: 'blob' });
    triggerBlobDownload(res.data, params?.shortlisted ? 'shortlisted_jobs_tracker.xlsx' : 'ai_job_seeker_tracker.xlsx');
  },
  downloadJobsCsv: async (shortlisted?: boolean) => {
    const res = await api.get('/export/jobs.csv', { params: shortlisted ? { shortlisted: 'true' } : undefined, responseType: 'blob' });
    triggerBlobDownload(res.data, shortlisted ? 'shortlisted_jobs.csv' : 'jobs_export.csv');
  },
  downloadApplicationsXlsx: async () => {
    const res = await api.get('/export/applications.xlsx', { responseType: 'blob' });
    triggerBlobDownload(res.data, 'applications_tracker.xlsx');
  },
  saveSnapshot: () => api.post<{ filename: string }>('/export/snapshot').then((r) => r.data),
};

export const sourcesApi = {
  types: () => api.get('/sources/types').then((r) => r.data.items),
  list: () => api.get<{ items: JobSourceDto[] }>('/sources').then((r) => r.data.items),
  seedDefaults: () => api.post<{ items: JobSourceDto[] }>('/sources/seed-defaults').then((r) => r.data.items),
  watchlist: () =>
    api
      .get<{
        items: Array<{
          id: string;
          watchlist_key?: string;
          name: string;
          region: string;
          state_hub?: string;
          connector_type: string;
          careers_url: string;
          is_enabled: boolean;
          is_custom: boolean;
        }>;
      }>('/sources/watchlist')
      .then((r) => r.data.items),
  addWatchlist: (payload: {
    name: string;
    region?: string;
    state_hub?: string;
    connector_type: string;
    careers_url?: string;
    config?: Record<string, unknown>;
  }) => api.post('/sources/watchlist', payload).then((r) => r.data.item),
  toggleWatchlist: (id: string, is_enabled: boolean) =>
    api.put(`/sources/watchlist/${id}/toggle`, { is_enabled }).then((r) => r.data.item),
  deleteWatchlist: (id: string) => api.delete(`/sources/watchlist/${id}`).then((r) => r.data),
  syncWatchlist: (entry_level_only = true, dev_only = true, max_experience_years: 1 | 2 = 1) =>
    api
      .post<{ companiesChecked: number; totalFetched: number; newJobsCreated: number; errors: Array<{ company: string; error: string }> }>(
        '/sources/sync-watchlist',
        { entry_level_only, dev_only, max_experience_years }
      )
      .then((r) => r.data),
  create: (payload: Partial<JobSourceDto>) => api.post<{ source: JobSourceDto }>('/sources', payload).then((r) => r.data.source),
  update: (id: string, patch: Partial<JobSourceDto>) =>
    api.put<{ source: JobSourceDto }>(`/sources/${id}`, patch).then((r) => r.data.source),
  sync: (id: string, params?: Record<string, unknown>) => api.post(`/sources/${id}/sync`, params).then((r) => r.data),
  logs: (id: string) => api.get(`/sources/${id}/logs`).then((r) => r.data.items),
};

export const aiApi = {
  models: () => api.get<{ items: ModelConfigDto[] }>('/ai/models').then((r) => r.data.items),
  providersStatus: () => api.get<{ providers: AIProviderStatus[] }>('/ai/providers-status').then((r) => r.data.providers),
  saveProvider: (payload: { provider: string; api_key?: string; base_url?: string; is_enabled?: boolean }) =>
    api.put<{ saved: boolean; provider: string; status: AIProviderStatus }>('/ai/providers', payload).then((r) => r.data),
  uploadProviderConfig: (file: File, provider?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (provider) form.append('provider', provider);
    return api
      .post<{ savedProviders: string[]; providers: AIProviderStatus[] }>('/ai/providers/upload', form)
      .then((r) => r.data);
  },
  clearProvider: (provider: string) =>
    api.delete<{ cleared: boolean; provider: string; providers: AIProviderStatus[] }>(`/ai/providers/${provider}`).then((r) => r.data),
  testProvider: (payload: { provider: string; model_name: string }) =>
    api.post<{ ok: boolean; latencyMs: number; message: string }>('/ai/test-provider', payload).then((r) => r.data),
  updateConfig: (payload: Partial<ModelConfigDto> & { task_name: string }) =>
    api.put<{ items: ModelConfigDto[] }>('/ai/configuration', payload).then((r) => r.data.items),
  executionLogs: () => api.get('/ai/execution-logs').then((r) => r.data.items),
};

export const resumeStudioApi = {
  templates: () => api.get<{ templates: ResumeTemplateMeta[] }>('/resume-studio/templates').then((r) => r.data.templates),
  listDrafts: () => api.get<{ items: ResumeStudioDraftDto[] }>('/resume-studio/drafts').then((r) => r.data.items),
  createDraft: (payload: { template_id: ResumeTemplateId; title?: string; target_job_id?: string | null }) =>
    api.post<{ draft: ResumeStudioDraftDto }>('/resume-studio/drafts', payload).then((r) => r.data.draft),
  updateDraft: (
    id: string,
    patch: { template_id?: ResumeTemplateId; title?: string; target_role?: string; resume_data?: StudioResumeData }
  ) => api.put<{ draft: ResumeStudioDraftDto }>(`/resume-studio/drafts/${id}`, patch).then((r) => r.data.draft),
  deleteDraft: (id: string) => api.delete(`/resume-studio/drafts/${id}`).then((r) => r.data),
  downloadPdf: async (id: string, filename: string) => {
    const res = await api.get(`/resume-studio/drafts/${id}/pdf`, { responseType: 'blob' });
    triggerBlobDownload(res.data, filename);
  },
  saveAsResume: (id: string, set_primary = true) =>
    api
      .post<{ draft: ResumeStudioDraftDto; resume: ResumeDto }>(`/resume-studio/drafts/${id}/save-as-resume`, {
        set_primary,
      })
      .then((r) => r.data),
};

export const analyticsApi = {
  overview: () => api.get<AnalyticsOverview>('/analytics/overview').then((r) => r.data),
  skillGapsRoadmap: (limit = 15) =>
    api
      .get<{ totalMatchedJobs: number; gaps: SkillGapRoadmapItem[] }>('/analytics/skill-gaps-roadmap', {
        params: { limit },
      })
      .then((r) => r.data),
  notifications: (unreadOnly = false) =>
    api.get('/analytics/notifications', { params: unreadOnly ? { unread: 'true' } : undefined }).then((r) => r.data.items),
  markRead: (id: string) => api.put(`/analytics/notifications/${id}/read`).then((r) => r.data),
  schedulerStatus: () => api.get('/analytics/scheduler/status').then((r) => r.data),
  runSchedulerNow: () => api.post('/analytics/scheduler/run-now').then((r) => r.data),
};

function triggerBlobDownload(blobData: BlobPart, filename: string): void {
  const url = URL.createObjectURL(new Blob([blobData]));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
