export interface User {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  created_at: string;
}

export interface ParsedResumeData {
  candidate: {
    name: string;
    email: string;
    phone: string;
    location: string;
    headline: string;
    summary: string;
    portfolio_url: string;
    github_url: string;
    linkedin_url: string;
  };
  education: Array<{
    degree: string;
    institution: string;
    field_of_study: string;
    graduation_year: string;
    grade: string;
    duration: string;
    evidence?: string;
    confidence?: number;
  }>;
  skills: Record<string, string[]>;
  skill_evidence: Array<{ name: string; category: string; evidence: string; confidence: number }>;
  experience: Array<{
    title: string;
    company: string;
    duration: string;
    is_internship: boolean;
    highlights: string[];
    evidence?: string;
    confidence?: number;
  }>;
  projects: Array<{
    name: string;
    description: string;
    technologies: string[];
    responsibilities: string[];
    outcomes: string[];
    evidence?: string;
    confidence?: number;
  }>;
  certifications: string[];
  publications: string[];
  achievements: string[];
  total_experience_years: number;
}

export interface ResumeDto {
  id: string;
  version_label: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  raw_text: string;
  extracted_json: ParsedResumeData;
  analysis_meta: {
    completeness_score?: number;
    missing_or_ambiguous?: string[];
    repeated_or_outdated?: string[];
    confidence_levels?: Record<string, number>;
    model_provider?: string;
    model_name?: string;
  };
  parse_status: string;
  is_primary: boolean;
  is_approved: boolean;
  created_at: string;
  sections?: Array<{
    id: string;
    section_type: string;
    title: string;
    content: string;
    evidence_span: string;
    confidence: number;
  }>;
}

export interface CandidateSkill {
  id?: string;
  name: string;
  normalized_name?: string;
  category: string;
  proficiency: string;
  years_used?: number | null;
  evidence_text: string;
}

export interface CandidateProject {
  id?: string;
  name: string;
  description: string;
  technologies: string[];
  responsibilities: string[];
  outcomes: string[];
  evidence_text: string;
  project_url?: string;
}

export interface CandidateProfile {
  id: string;
  user_id: string;
  active_resume_id: string | null;
  full_name: string;
  email: string;
  phone: string;
  location: string;
  headline: string;
  summary: string;
  portfolio_url: string;
  github_url: string;
  linkedin_url: string;
  total_experience_years: number;
  education: Array<Record<string, unknown>>;
  experience: Array<Record<string, unknown>>;
  certifications: string[];
  publications: string[];
  achievements: string[];
  is_verified: boolean;
  completeness_score: number;
  skills: CandidateSkill[];
  projects: CandidateProject[];
}

export interface CandidatePreferences {
  id: string;
  preferred_titles: string[];
  target_industries: string[];
  technical_domains: string[];
  preferred_companies: string[];
  preferred_locations: string[];
  work_modes: string[];
  employment_types: string[];
  min_salary: number | null;
  salary_currency: string;
  open_to_relocation: boolean;
  notice_period_days: number | null;
  availability: string;
  excluded_companies: string[];
  excluded_keywords: string[];
  match_weights: {
    technical_skills: number;
    responsibilities_semantic: number;
    experience_eligibility: number;
    target_role_relevance: number;
    location_work_mode: number;
    job_freshness: number;
  };
}

export interface TargetRoleProfile {
  id: string;
  role_name: string;
  is_active: boolean;
  priority_skills: string[];
  target_titles: string[];
  preferred_locations: string[];
  work_modes: string[];
  min_salary: number | null;
  summary_override: string;
}

export interface JobDto {
  id: string;
  company_name: string;
  title: string;
  description: string;
  responsibilities: string[];
  required_skills: string[];
  preferred_skills: string[];
  experience_min_years: number | null;
  experience_requirement: string;
  education_requirement: string;
  employment_type: string;
  work_mode: string;
  location: string;
  country: string;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string;
  salary_text: string;
  published_at: string | null;
  discovered_at: string;
  last_verified_at: string | null;
  application_deadline: string | null;
  primary_source: string;
  source_url: string;
  application_url: string;
  contact_email?: string;
  status: string;
  triage_status: string;
  is_synthetic: boolean;
  notes: string;
  match_score: number | null;
  match_category: string | null;
  eligibility_status: string | null;
  matched_skills?: string[];
  missing_skills?: string[];
  application_status: string | null;
  source_references?: Array<{
    id: string;
    source_name: string;
    source_job_id: string;
    source_url: string;
    application_url: string;
  }>;
}

export interface JobMatchDto {
  id: string;
  job_id: string;
  match_score: number;
  manual_override_score: number | null;
  effective_score: number;
  match_category: string;
  eligibility_status: string;
  eligibility_reasons: string[];
  factor_scores: Record<string, { score: number; weight: number; maxWeight: number; note: string }>;
  matched_skills: string[];
  related_skills: Array<{ requiredSkill: string; candidateSkill: string; relationship: string }>;
  missing_skills: string[];
  unverified_skills: string[];
  relevant_projects: Array<{ name: string; reason: string; score: number }>;
  matching_responsibilities: Array<{ responsibility: string; matchedEvidence: string; similarity: number }>;
  location_compatibility: string;
  recommendations: string[];
  explanation: string;
  model_used: string;
  user_feedback: string;
  job_title?: string;
  company_name?: string;
  location?: string;
  work_mode?: string;
  application_url?: string;
  evidence?: Array<{
    id: string;
    evidence_type: string;
    requirement_text: string;
    candidate_evidence: string;
    confidence: number;
  }>;
}

export interface ApplicationQuestionAnswer {
  question: string;
  answer: string;
  needsUserConfirmation: boolean;
  confirmationReason?: string;
}

export interface ApplicationDto {
  id: string;
  job_id: string;
  status: string;
  submission_platform: string;
  application_url: string;
  resume_version_id: string | null;
  cover_letter_doc_id: string | null;
  prepared_answers: ApplicationQuestionAnswer[];
  interview_prep?: InterviewPrepItem[];
  follow_up_draft?: string;
  review_approved: boolean;
  approved_at: string | null;
  applied_at: string | null;
  assessment_date: string | null;
  interview_date: string | null;
  follow_up_date: string | null;
  employer_response: string;
  final_outcome: string;
  interview_notes: string;
  notes: string;
  updated_at: string;
  company_name?: string;
  job_title?: string;
  job_status?: string;
  match_score?: number | null;
  events?: Array<{
    id: string;
    event_type: string;
    from_status: string;
    to_status: string;
    details: Record<string, unknown>;
    created_at: string;
  }>;
}

export interface GeneratedDocumentDto {
  id: string;
  job_id: string | null;
  application_id: string | null;
  doc_type: 'cover_letter';
  version: number;
  title: string;
  content: string;
  is_approved: boolean;
  model_used: string;
  created_at: string;
}

export interface JobSourceDto {
  id: string;
  name: string;
  connector_type: string;
  base_url: string;
  config: Record<string, unknown>;
  schedule_interval: string;
  is_enabled: boolean;
  last_synced_at: string | null;
  last_status: string;
  last_error: string;
  jobs_discovered_count: number;
  linked_jobs_count?: number;
  last_sync_fetched?: number;
  last_sync_duplicates?: number;
}

export interface ModelConfigDto {
  id: string;
  task_name: string;
  provider: string;
  model_name: string;
  fallback_provider: string;
  fallback_model: string;
  is_enabled: boolean;
  temperature: number;
  max_tokens: number;
  extra_config?: Record<string, unknown>;
}

export interface AnalyticsOverview {
  kpis: Record<string, number>;
  match_distribution: Array<{ band: string; count: number }>;
  source_breakdown: Array<{ source: string; total_jobs: number; avg_score: number }>;
  application_status_breakdown: Array<{ status: string; count: number }>;
  ai_usage: { total_calls: number; total_tokens: number; total_cost_usd: number };
}

export interface SmtpSettingsMasked {
  configured: boolean;
  smtp_host: string;
  smtp_port: number;
  smtp_secure: boolean;
  smtp_user: string;
  masked_pass: string;
  from_name: string;
  from_email: string;
}

export interface AIProviderStatus {
  name: string;
  configured: boolean;
  hasApiKey: boolean;
  hasBaseUrl: boolean;
  source: 'user' | 'env' | 'built_in' | 'none';
  updatedAt: string | null;
  note?: string;
}

export type ResumeTemplateId = 'ats-minimal' | 'modern-developer' | 'fresher-projects' | 'compact-onepage';

export interface ResumeTemplateMeta {
  id: ResumeTemplateId;
  name: string;
  description: string;
  bestFor: string;
}

export interface StudioResumeData {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  githubUrl: string;
  linkedinUrl: string;
  portfolioUrl: string;
  summary: string;
  skills: string[];
  projects: Array<{ name: string; description: string; technologies: string[]; highlights: string[] }>;
  experience: Array<{ title: string; company: string; duration: string; highlights: string[] }>;
  education: Array<{ degree: string; institution: string; graduation_year: string; grade: string }>;
  certifications: string[];
  achievements: string[];
}

export interface ResumeStudioDraftDto {
  id: string;
  template_id: ResumeTemplateId;
  title: string;
  target_role: string;
  resume_data: StudioResumeData;
  html_preview: string;
  linked_resume_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface HrEmailQueueItem {
  jobId: string;
  applicationId: string | null;
  applicationStatus: string | null;
  reviewApproved: boolean;
  companyName: string;
  jobTitle: string;
  location: string;
  contactEmail: string;
  primarySource: string;
  matchScore: number | null;
}

export interface FollowUpEmailDraft {
  applicationId: string;
  companyName: string;
  jobTitle: string;
  to: string;
  subject: string;
  body: string;
  appliedDate: string;
  mailtoUrl: string;
  gmailComposeUrl: string;
}

export interface InterviewPrepItem {
  category: 'Technical' | 'Project Deep Dive' | 'Behavioral';
  question: string;
  focusArea: string;
  preparationTip: string;
}

export interface SkillGapRoadmapItem {
  skill: string;
  demandCount: number;
  demandPercent: number;
  avgJobScore: number;
  sampleJobs: Array<{ jobId: string; title: string; companyName: string; score: number }>;
}

export interface ApplicationEmailDraft {
  applicationId: string;
  jobId: string;
  companyName: string;
  jobTitle: string;
  to: string;
  subject: string;
  body: string;
  attachmentFilename: string;
  attachmentResumeId?: string | null;
  attachmentType: 'uploaded_resume';
  attachmentAvailable: boolean;
  mailtoUrl: string;
  gmailComposeUrl: string;
}
