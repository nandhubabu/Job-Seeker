CREATE TABLE IF NOT EXISTS user_watchlist_companies (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  watchlist_key TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT 'Small Startup',
  state_hub TEXT NOT NULL DEFAULT '',
  connector_type TEXT NOT NULL,
  careers_url TEXT NOT NULL DEFAULT '',
  config TEXT NOT NULL DEFAULT '{}',
  is_enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_user_watchlist_user ON user_watchlist_companies(user_id);

CREATE TABLE IF NOT EXISTS resume_studio_drafts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL DEFAULT 'ats-minimal',
  title TEXT NOT NULL,
  target_role TEXT NOT NULL DEFAULT '',
  resume_data TEXT NOT NULL DEFAULT '{}',
  linked_resume_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_resume_studio_user ON resume_studio_drafts(user_id);

ALTER TABLE applications ADD COLUMN interview_prep TEXT NOT NULL DEFAULT '[]';
ALTER TABLE applications ADD COLUMN follow_up_draft TEXT NOT NULL DEFAULT '';
