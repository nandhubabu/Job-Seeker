# Project Status — AI Job Seeker & Application Automation Platform

Last updated: 2026-12-09

## Tech Stack
- **Frontend:** React 18, Vite 6, TypeScript, Tailwind CSS 4, Lucide Icons, Axios, React Router 7, Recharts
- **Backend:** Express.js, TypeScript, Zod, PostgreSQL (`pg` + `pgvector`) + built-in `node:sqlite` standalone adapter, `node-cron`, `nodemailer`
- **Document & Data Processing:** `pdf-parse` (PDF read), pure TypeScript PDF 1.4 writer (`pdfGenerator.ts`), `mammoth` (DOCX read), `docx` (DOCX generate), `exceljs` (8-sheet `.xlsx` + CSV)

## Implemented Milestones

- [x] **Core Foundation & Security:** Dual-dialect SQLite/PostgreSQL migrations (`001`–`006`), JWT + bcrypt auth, AES-256-GCM write-only secret storage, SSRF/path-traversal protection, audit logs, data export/delete.
- [x] **Job Discovery & Watchlists:** Technopark, Infopark, Cyberpark, Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Remotive, Arbeitnow, Jobicy, Himalayas, RemoteOK, We Work Remotely, Adzuna, URL importer, `0–1 yr` / `0–2 yrs` & software-dev filtering, custom UI watchlist, automatic deadline expiry, and 30-minute scheduler.
- [x] **Resume Intelligence & Multi-Template Resume Studio:** PDF/DOCX/TXT parsing, editable verified profile, 4 Resume Studio templates with live HTML preview, PDF export, and 1-click Save as Active Resume.
- [x] **Multi-Model AI & Hybrid Matching:** Support for **Cloudflare Workers AI**, **OpenAI-compatible / Groq**, **Google Gemini**, **Anthropic Claude**, **Ollama**, and built-in **Heuristic** fallback; semantic vector embeddings; Top Missing Skills Roadmap.
- [x] **HR Email Automation & Tracker:** Batch HR Email Queue, Gmail App Password / SMTP delivery with uploaded resume attachment, 7-day follow-up email drafts, Interview Prep packs, and 8-sheet Excel workbook exports.
- [x] **Password Reset & Universal Email Auth:** Forgot password via 6-digit single-use email OTP (`password_reset_tokens`) and DB-backed encrypted Universal Email Sender (`system_smtp_settings`).

## Optional External Credentials

- `ADZUNA_APP_ID` / `ADZUNA_APP_KEY`: Optional for Adzuna job board discovery.
- Cloud AI Providers (Cloudflare Workers AI, Groq/OpenAI, Gemini, Anthropic) & Ollama: Configured encrypted via **Settings** / **AI Configuration** UI or `.env`.
- SMTP / Gmail App Password: Configured encrypted via **Settings** UI (**Universal Email Sender** & **Personal SMTP**) or `.env` `SMTP_*`.
- `DATABASE_URL`: PostgreSQL + `pgvector` for containerized/production deployments (`DB_DIALECT=sqlite` active for local development/testing).
r