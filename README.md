# AI Job Seeker & Application Automation Platform

A full-stack job discovery, explainable semantic matching, multi-template resume building, HR email outreach, and Excel-powered application tracking platform built with **React + TypeScript + Tailwind CSS** and **Express.js + TypeScript + SQLite / PostgreSQL (`pgvector`)**.

---

## Key Capabilities

### 1. Job Discovery & Automated Watchlists
- **India IT Park & Startup Connectors:** Built-in connectors for **Technopark**, **Infopark**, and **Cyberpark** alongside public ATS boards (**Greenhouse**, **Lever**, **Ashby**, **Workable**, **SmartRecruiters**) and global remote job feeds (**Remotive**, **Arbeitnow**, **Jobicy**, **Himalayas**, **RemoteOK**, **We Work Remotely**, plus optional **Adzuna** API).
- **Fresher & Entry-Level Precision:** Dedicated `0–1 yr` (Fresher) and `0–2 yrs` (Entry-Level) filters, software-developer role detection (excluding sales/business-development noise), HTML template stripping, and remote-only filtering for jobs outside India.
- **Custom Company Watchlist & Scheduler:** Manage custom watchlist companies directly in the UI, run periodic 30-minute background scans, prune non-remote foreign jobs, and automatically mark past-deadline vacancies expired.
- **Direct URL Import:** SSRF-guarded importer for individual job postings.

### 2. Resume Intelligence & Multi-Template Resume Studio
- **Multi-Format Upload & Verification:** Upload `.pdf`, `.docx`, or `.txt` resumes (replace/update anytime while keeping full user ownership of uploaded files). Extracts structured contact details, education, skills, experience, and projects with evidence spans for review and approval.
- **Resume Studio:** Build tailored resumes from your verified profile using four templates (`ats-minimal`, `modern-developer`, `fresher-projects`, `compact-onepage`) with live HTML preview, print-to-PDF, downloadable PDF generation, and 1-click **Save PDF as Active Resume**.

### 3. Multi-Model AI Orchestration & Hybrid Matching
- **Flexible Provider Routing:** Configure task-level primary and fallback models across:
  - **Cloudflare Workers AI** (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, `@cf/baai/bge-large-en-v1.5` embeddings)
  - **OpenAI-Compatible / Groq / OpenRouter** (`qwen/qwen3.8-27b`, `gpt-4o-mini`, custom base URLs)
  - **Google Gemini** (`gemini-3-flash-preview`)
  - **Anthropic Claude** (`claude-3-5-haiku-latest`)
  - **Local Ollama** (`llama3.2`)
  - **Built-in Heuristic Engine** (always available offline with zero external API calls)
- **Write-Only Encrypted Credentials:** API keys and custom base URLs uploaded or entered in **Settings** or **AI Configuration** are encrypted at rest with AES-256-GCM and never returned in plaintext on reads or updates.
- **Explainable Matching & Analytics:** 6-factor weighted scoring (`40/25/15/10/5/5` configurable), semantic vector embeddings, Eligibility Gate (`Eligible`, `Needs Review`, `Ineligible`), and a **Top Missing Skills Roadmap** highlighting high-ROI skills across matched jobs.

### 4. Human-in-the-Loop HR Outreach & Tracking
- **Batch HR Email Queue:** Identifies developer jobs with HR contact emails, drafts tailored cover letters strictly from verified candidate facts, and lets the candidate review and confirm before sending.
- **Direct SMTP or 1-Click Compose:** Send emails with your active uploaded resume attached via encrypted SMTP/App Password settings, or open pre-filled Gmail / `mailto:` compose links.
- **7-Day Follow-Up & Interview Prep:** Auto-generates 7-day follow-up email drafts and role-specific Interview Prep packs inside the Application Tracker.
- **8-Sheet Excel (`.xlsx`) & CSV Export:** Generates a structured workbook (`Dashboard`, `Job Tracker`, `Application Log`, `Candidate Profile`, `Sources`, `Match Analysis`, `Scoring Guide`, `Start Here`) with formulas, conditional formatting, dropdowns, and hyperlinks.

### 5. Security, Password Reset & Universal Email Authentication
- **JWT + bcrypt Authentication** with audit logging, path-traversal/SSRF guards, rate limiting, JSON personal data export, and full account deletion.
- **Forgot Password via Email OTP:** Single-use HMAC-SHA256 hashed 6-digit codes with 15-minute expiration, 5-attempt lockout, URL reset support, logged-in password changes, and **Universal Email Sender (`system_smtp_settings` / `.env`)** configurable in Settings so password recovery works across all accounts.

---

## Tech Stack & Repository Layout

- **Frontend:** React 18, TypeScript, Vite 6, Tailwind CSS 4, React Router 7, Axios, Recharts, Lucide Icons
- **Backend:** Express.js, TypeScript, Zod, `node:sqlite` (standalone dev) / PostgreSQL + `pgvector` (Docker/prod), `node-cron`, `nodemailer`, `pdf-parse`, `mammoth`, `docx`, `exceljs`

```text
Job-Seeker/
├── backend/
│   ├── migrations/              # Dual SQLite & PostgreSQL migrations (001–006)
│   ├── src/
│   │   ├── ai/                  # Router, providers, embeddings, matcher, resume/JD parsers
│   │   ├── api/v1/              # Express v1 REST routes (auth, jobs, resumes, studio, settings, etc.)
│   │   ├── config/              # Environment parsing & built-in company watchlist
│   │   ├── connectors/          # Technopark, Infopark, Cyberpark, ATS boards & remote feeds
│   │   ├── core/                # Security (AES-256-GCM, bcrypt, JWT, SSRF), logger, errors
│   │   ├── database/            # Dual SQLite / PostgreSQL client & migration runner
│   │   └── services/            # Discovery, matching, PDF writer, Resume Studio, email, export
│   └── tests/                   # Unit, integration & 14-step E2E tests (Vitest + Supertest)
├── frontend/
│   ├── src/
│   │   ├── components/          # Layout, badges, AI provider & password security cards
│   │   ├── contexts/            # AuthContext
│   │   ├── pages/               # Dashboard, Discovery, Sources, Resume Manager/Studio, Tracker, Settings
│   │   └── services/            # Typed Axios API client
│   └── tests/                   # Vitest + React Testing Library UI tests
├── scripts/                     # Seed demo & watchlist sync CLI scripts
├── docs/                        # Architecture, API, Deployment, and User Guide docs
├── docker-compose.yml           # PostgreSQL (pgvector) + Redis + Backend + Frontend
└── .github/workflows/ci.yml     # GitHub Actions CI (typecheck, build, test)
```

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js 22+** (uses built-in `node:sqlite` — no external database required for local mode)
- Optional for containerized production mode: Docker + PostgreSQL (`pgvector`) + Redis

### 1. Environment Setup
```bash
cp .env.example .env
```

### 2. Backend (`http://localhost:4000`)
```bash
cd backend
npm install
npm run migrate
npm run dev
```

### 3. Frontend (`http://127.0.0.1:5173`)
```bash
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

---

## Configuration Notes

- **AI Providers:** Configure encrypted API URLs and keys in the UI under **Settings** or **AI Configuration** (or upload a JSON/`.env` file). The platform runs offline on the built-in **Heuristic** engine by default until cloud providers or local **Ollama** are enabled.
- **Universal Email & SMTP:** Configure **Universal Email Sender** inside **Settings → Password & Email Authentication Settings** (or set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` in `.env`) to send 6-digit password-reset verification emails and direct HR job applications.
- **Optional Adzuna Jobs:** Set `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` in `.env` if you enable the Adzuna connector.

---

## Testing & Verification

```bash
# Backend typecheck, production compile & unit/integration/E2E suite
cd backend && npm run typecheck && npm run build && npm test

# Frontend typecheck, Vitest UI tests & Vite build
cd frontend && npm run typecheck && npm test && npm run build
```

---

## Documentation

- [Architecture Guide](docs/ARCHITECTURE.md)
- [API Reference](docs/API.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [User Guide](docs/USER_GUIDE.md)
- [Project Status](PROJECT_STATUS.md)
