-- SQLite (node:sqlite) Initial Schema Migration mirroring PostgreSQL schema
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  hashed_password TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  details TEXT NOT NULL DEFAULT '{}',
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id);

CREATE TABLE IF NOT EXISTS candidate_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  active_resume_id TEXT,
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  headline TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  portfolio_url TEXT NOT NULL DEFAULT '',
  github_url TEXT NOT NULL DEFAULT '',
  linkedin_url TEXT NOT NULL DEFAULT '',
  total_experience_years REAL NOT NULL DEFAULT 0,
  education TEXT NOT NULL DEFAULT '[]',
  experience TEXT NOT NULL DEFAULT '[]',
  certifications TEXT NOT NULL DEFAULT '[]',
  publications TEXT NOT NULL DEFAULT '[]',
  achievements TEXT NOT NULL DEFAULT '[]',
  is_verified INTEGER NOT NULL DEFAULT 0,
  completeness_score REAL NOT NULL DEFAULT 0,
  profile_embedding TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS candidate_preferences (
  id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL UNIQUE REFERENCES candidate_profiles(id) ON DELETE CASCADE,
  preferred_titles TEXT NOT NULL DEFAULT '[]',
  target_industries TEXT NOT NULL DEFAULT '[]',
  technical_domains TEXT NOT NULL DEFAULT '[]',
  preferred_companies TEXT NOT NULL DEFAULT '[]',
  preferred_locations TEXT NOT NULL DEFAULT '[]',
  work_modes TEXT NOT NULL DEFAULT '["remote","hybrid","onsite"]',
  employment_types TEXT NOT NULL DEFAULT '["full_time"]',
  experience_levels TEXT NOT NULL DEFAULT '[]',
  min_salary INTEGER,
  salary_currency TEXT NOT NULL DEFAULT 'INR',
  max_commute_km INTEGER,
  open_to_relocation INTEGER NOT NULL DEFAULT 1,
  notice_period_days INTEGER,
  availability TEXT NOT NULL DEFAULT 'Immediate',
  excluded_companies TEXT NOT NULL DEFAULT '[]',
  excluded_keywords TEXT NOT NULL DEFAULT '[]',
  mandatory_constraints TEXT NOT NULL DEFAULT '{}',
  match_weights TEXT NOT NULL DEFAULT '{"technical_skills":40,"responsibilities_semantic":25,"experience_eligibility":15,"target_role_relevance":10,"location_work_mode":5,"job_freshness":5}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS target_role_profiles (
  id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL REFERENCES candidate_profiles(id) ON DELETE CASCADE,
  role_name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  resume_id TEXT,
  priority_skills TEXT NOT NULL DEFAULT '[]',
  target_titles TEXT NOT NULL DEFAULT '[]',
  preferred_locations TEXT NOT NULL DEFAULT '[]',
  work_modes TEXT NOT NULL DEFAULT '[]',
  min_salary INTEGER,
  summary_override TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_target_roles_candidate ON target_role_profiles(candidate_id);

CREATE TABLE IF NOT EXISTS resumes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version_label TEXT NOT NULL DEFAULT 'v1',
  original_filename TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL,
  raw_text TEXT NOT NULL DEFAULT '',
  extracted_json TEXT NOT NULL DEFAULT '{}',
  analysis_meta TEXT NOT NULL DEFAULT '{}',
  parse_status TEXT NOT NULL DEFAULT 'pending',
  is_primary INTEGER NOT NULL DEFAULT 0,
  is_approved INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_resumes_user ON resumes(user_id);

CREATE TABLE IF NOT EXISTS resume_sections (
  id TEXT PRIMARY KEY,
  resume_id TEXT NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
  section_type TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  structured_data TEXT NOT NULL DEFAULT '{}',
  evidence_span TEXT NOT NULL DEFAULT '',
  confidence REAL NOT NULL DEFAULT 1.0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_resume_sections_resume ON resume_sections(resume_id);

CREATE TABLE IF NOT EXISTS candidate_skills (
  id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL REFERENCES candidate_profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  proficiency TEXT NOT NULL DEFAULT 'intermediate',
  years_used REAL,
  is_verified INTEGER NOT NULL DEFAULT 1,
  confidence REAL NOT NULL DEFAULT 1.0,
  evidence_text TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (candidate_id, normalized_name)
);
CREATE INDEX IF NOT EXISTS idx_candidate_skills_norm ON candidate_skills(normalized_name);

CREATE TABLE IF NOT EXISTS candidate_projects (
  id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL REFERENCES candidate_profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  technologies TEXT NOT NULL DEFAULT '[]',
  responsibilities TEXT NOT NULL DEFAULT '[]',
  outcomes TEXT NOT NULL DEFAULT '[]',
  evidence_text TEXT NOT NULL DEFAULT '',
  project_url TEXT NOT NULL DEFAULT '',
  confidence REAL NOT NULL DEFAULT 1.0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_candidate_projects_candidate ON candidate_projects(candidate_id);

CREATE TABLE IF NOT EXISTS job_sources (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  connector_type TEXT NOT NULL,
  base_url TEXT NOT NULL DEFAULT '',
  config TEXT NOT NULL DEFAULT '{}',
  schedule_interval TEXT NOT NULL DEFAULT 'manual',
  is_enabled INTEGER NOT NULL DEFAULT 1,
  last_synced_at TEXT,
  last_status TEXT NOT NULL DEFAULT 'never',
  last_error TEXT NOT NULL DEFAULT '',
  jobs_discovered_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_job_sources_user ON job_sources(user_id);

CREATE TABLE IF NOT EXISTS job_sync_logs (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES job_sources(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  jobs_fetched INTEGER NOT NULL DEFAULT 0,
  jobs_created INTEGER NOT NULL DEFAULT 0,
  jobs_updated INTEGER NOT NULL DEFAULT 0,
  duplicates_skipped INTEGER NOT NULL DEFAULT 0,
  error_message TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_job_sync_logs_source ON job_sync_logs(source_id);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  canonical_hash TEXT NOT NULL,
  external_id TEXT NOT NULL DEFAULT '',
  company_name TEXT NOT NULL,
  company_website TEXT NOT NULL DEFAULT '',
  company_logo_url TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  responsibilities TEXT NOT NULL DEFAULT '[]',
  required_skills TEXT NOT NULL DEFAULT '[]',
  preferred_skills TEXT NOT NULL DEFAULT '[]',
  experience_min_years REAL,
  experience_max_years REAL,
  experience_requirement TEXT NOT NULL DEFAULT '',
  education_requirement TEXT NOT NULL DEFAULT '',
  employment_type TEXT NOT NULL DEFAULT 'full_time',
  work_mode TEXT NOT NULL DEFAULT 'unknown',
  location TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  salary_min INTEGER,
  salary_max INTEGER,
  salary_currency TEXT NOT NULL DEFAULT '',
  salary_text TEXT NOT NULL DEFAULT '',
  published_at TEXT,
  discovered_at TEXT NOT NULL DEFAULT (datetime('now')),
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_verified_at TEXT,
  application_deadline TEXT,
  primary_source TEXT NOT NULL,
  source_url TEXT NOT NULL DEFAULT '',
  application_url TEXT NOT NULL DEFAULT '',
  career_page_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  triage_status TEXT NOT NULL DEFAULT 'new',
  is_synthetic INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  description_embedding TEXT,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, canonical_hash)
);
CREATE INDEX IF NOT EXISTS idx_jobs_user_status ON jobs(user_id, status);
CREATE INDEX IF NOT EXISTS idx_jobs_company ON jobs(company_name);

CREATE TABLE IF NOT EXISTS job_source_references (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  source_id TEXT REFERENCES job_sources(id) ON DELETE SET NULL,
  source_name TEXT NOT NULL,
  source_job_id TEXT NOT NULL,
  source_url TEXT NOT NULL DEFAULT '',
  application_url TEXT NOT NULL DEFAULT '',
  raw_payload TEXT NOT NULL DEFAULT '{}',
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (source_name, source_job_id, job_id)
);
CREATE INDEX IF NOT EXISTS idx_job_refs_job ON job_source_references(job_id);

CREATE TABLE IF NOT EXISTS job_snapshots (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  snapshot_hash TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL,
  raw_data TEXT NOT NULL DEFAULT '{}',
  captured_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_job_snapshots_job ON job_snapshots(job_id);

CREATE TABLE IF NOT EXISTS job_skills (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  requirement_level TEXT NOT NULL DEFAULT 'required',
  category TEXT NOT NULL DEFAULT 'general',
  UNIQUE (job_id, normalized_name, requirement_level)
);
CREATE INDEX IF NOT EXISTS idx_job_skills_job ON job_skills(job_id);

CREATE TABLE IF NOT EXISTS job_matches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  candidate_id TEXT NOT NULL REFERENCES candidate_profiles(id) ON DELETE CASCADE,
  target_role_id TEXT,
  match_score REAL NOT NULL,
  manual_override_score REAL,
  match_category TEXT NOT NULL,
  eligibility_status TEXT NOT NULL,
  eligibility_reasons TEXT NOT NULL DEFAULT '[]',
  factor_scores TEXT NOT NULL DEFAULT '{}',
  matched_skills TEXT NOT NULL DEFAULT '[]',
  related_skills TEXT NOT NULL DEFAULT '[]',
  missing_skills TEXT NOT NULL DEFAULT '[]',
  unverified_skills TEXT NOT NULL DEFAULT '[]',
  relevant_projects TEXT NOT NULL DEFAULT '[]',
  matching_responsibilities TEXT NOT NULL DEFAULT '[]',
  location_compatibility TEXT NOT NULL DEFAULT 'unknown',
  recommendations TEXT NOT NULL DEFAULT '[]',
  explanation TEXT NOT NULL DEFAULT '',
  model_used TEXT NOT NULL DEFAULT 'hybrid-heuristic-v1',
  user_feedback TEXT NOT NULL DEFAULT '',
  computed_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (job_id, candidate_id)
);
CREATE INDEX IF NOT EXISTS idx_job_matches_user_score ON job_matches(user_id, match_score DESC);

CREATE TABLE IF NOT EXISTS match_evidence (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES job_matches(id) ON DELETE CASCADE,
  evidence_type TEXT NOT NULL,
  requirement_text TEXT NOT NULL,
  candidate_evidence TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 1.0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_match_evidence_match ON match_evidence(match_id);

CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'New',
  submission_platform TEXT NOT NULL DEFAULT '',
  application_url TEXT NOT NULL DEFAULT '',
  resume_version_id TEXT,
  cover_letter_doc_id TEXT,
  prepared_answers TEXT NOT NULL DEFAULT '[]',
  review_approved INTEGER NOT NULL DEFAULT 0,
  approved_at TEXT,
  date_shortlisted TEXT,
  applied_at TEXT,
  assessment_date TEXT,
  interview_date TEXT,
  follow_up_date TEXT,
  response_date TEXT,
  employer_response TEXT NOT NULL DEFAULT '',
  final_outcome TEXT NOT NULL DEFAULT '',
  interview_notes TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, job_id)
);
CREATE INDEX IF NOT EXISTS idx_applications_user_status ON applications(user_id, status);

CREATE TABLE IF NOT EXISTS application_events (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  from_status TEXT NOT NULL DEFAULT '',
  to_status TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_app_events_app ON application_events(application_id);

CREATE TABLE IF NOT EXISTS generated_documents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id TEXT REFERENCES jobs(id) ON DELETE SET NULL,
  application_id TEXT REFERENCES applications(id) ON DELETE SET NULL,
  doc_type TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  structured_content TEXT NOT NULL DEFAULT '{}',
  file_path TEXT NOT NULL DEFAULT '',
  is_approved INTEGER NOT NULL DEFAULT 0,
  model_used TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_generated_docs_user ON generated_documents(user_id);

CREATE TABLE IF NOT EXISTS model_configurations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_name TEXT NOT NULL,
  provider TEXT NOT NULL,
  model_name TEXT NOT NULL,
  fallback_provider TEXT NOT NULL DEFAULT 'heuristic',
  fallback_model TEXT NOT NULL DEFAULT 'deterministic-v1',
  is_enabled INTEGER NOT NULL DEFAULT 1,
  temperature REAL NOT NULL DEFAULT 0.2,
  max_tokens INTEGER NOT NULL DEFAULT 2048,
  timeout_ms INTEGER NOT NULL DEFAULT 45000,
  extra_config TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, task_name)
);

CREATE TABLE IF NOT EXISTS model_execution_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_name TEXT NOT NULL,
  provider TEXT NOT NULL,
  model_name TEXT NOT NULL,
  status TEXT NOT NULL,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd REAL NOT NULL DEFAULT 0,
  used_fallback INTEGER NOT NULL DEFAULT 0,
  error_message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_model_logs_user ON model_execution_logs(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS saved_searches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  query_params TEXT NOT NULL DEFAULT '{}',
  schedule_interval TEXT NOT NULL DEFAULT 'manual',
  is_active INTEGER NOT NULL DEFAULT 1,
  last_run_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_saved_searches_user ON saved_searches(user_id);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
