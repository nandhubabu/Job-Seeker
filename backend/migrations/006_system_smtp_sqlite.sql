CREATE TABLE IF NOT EXISTS system_smtp_settings (
  id TEXT PRIMARY KEY,
  smtp_host TEXT NOT NULL DEFAULT 'smtp.gmail.com',
  smtp_port INTEGER NOT NULL DEFAULT 465,
  smtp_secure INTEGER NOT NULL DEFAULT 1,
  smtp_user TEXT NOT NULL DEFAULT '',
  encrypted_smtp_pass TEXT NOT NULL DEFAULT '',
  from_name TEXT NOT NULL DEFAULT 'AI Job Seeker Platform',
  from_email TEXT NOT NULL DEFAULT '',
  updated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
