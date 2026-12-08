CREATE TABLE IF NOT EXISTS system_smtp_settings (
  id TEXT PRIMARY KEY,
  smtp_host TEXT NOT NULL DEFAULT 'smtp.gmail.com',
  smtp_port INTEGER NOT NULL DEFAULT 465,
  smtp_secure BOOLEAN NOT NULL DEFAULT TRUE,
  smtp_user TEXT NOT NULL DEFAULT '',
  encrypted_smtp_pass TEXT NOT NULL DEFAULT '',
  from_name TEXT NOT NULL DEFAULT 'AI Job Seeker Platform',
  from_email TEXT NOT NULL DEFAULT '',
  updated_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
