# Multi-Model AI Job Seeker & Application Automation Platform

A modular, production-oriented personal job-search, semantic matching, application preparation, and Excel-powered tracking platform built with **React + TypeScript + Tailwind CSS** and **Express.js + TypeScript + PostgreSQL (pgvector) / SQLite**.

## Core Capabilities

- **Resume Intelligence Engine**: Upload PDF, DOCX, or TXT resumes; extract contact info, education, categorized skills, experience, and projects with evidence spans, confidence levels, and completeness checks before user approval.
- **Candidate Profile & Multi-Role Preferences**: Edit verified facts independently of resumes and manage multiple target-role profiles.
- **Multi-Source Job Discovery**: Official connector interfaces for **Greenhouse**, **Lever**, **Ashby**, **Adzuna** (requires API credentials), and SSRF-guarded **User-Provided Job URLs**, with cross-source duplicate detection and expiration checks.
- **Multi-Model AI Orchestration**: Task-based router (`resume_parser`, `job_parser`, `embeddings`, `reranker`, `match_explainer`, `resume_generator`, `application_assistant`) supporting OpenAI-compatible APIs, Google Gemini, Anthropic Claude, optional local Ollama, and built-in deterministic offline engines with token/cost logging and automatic fallback.
- **Hybrid Explainable Matching**: 6-factor weighted scoring (`40/25/15/10/5/5` configurable) with 384-d embeddings, skill taxonomy (keeping related skills like Flask vs. FastAPI marked unverified), and a separate Eligibility Gate (`Eligible`, `Needs Review`, `Ineligible`).
- **Application Assistant & Controlled Automation**: Truthful tailored resume (`.docx` + Markdown), cover letter, and Q&A preparation; enforces explicit user review/approval and confirmation before recording submissions.
- **8-Worksheet Excel Workbook & CSV Export**: Generates a formatted `.xlsx` tracker (`Dashboard`, `Job Tracker`, `Application Log`, `Candidate Profile`, `Sources`, `Match Analysis`, `Scoring Guide`, `Start Here`) with Excel tables, filters, freeze panes, formulas, conditional formatting, data validation dropdowns, and hyperlinks.
- **Privacy & Security**: JWT auth, bcrypt hashing, path-traversal and SSRF guards, rate limiting, audit logs, full JSON data export, and complete account/data deletion.

## Quick Start (Local Development)

### Prerequisites
- Node.js 22+ (tested on Node v26.4.0; uses built-in `node:sqlite` for standalone local mode)
- Optional for production mode: Docker + PostgreSQL (`pgvector`) + Redis

### 1. Configure Environment
```bash
cp .env.example .env
```

### 2. Start Backend (`http://localhost:4000`)
```bash
cd backend
npm install
npm run migrate
npm run dev
```

### 3. Start Frontend (`http://localhost:5173`)
```bash
cd frontend
npm install
npm run dev
```

### 4. Run Tests
```bash
# Backend unit, integration & 14-step E2E tests
cd backend && npm test

# Frontend component & workflow tests
cd frontend && npm test
```

## Integration & Readiness Status

| Component | Status | Notes |
|---|---|---|
| Auth, Security, Audit & Privacy Export/Delete | Working | Verified via unit & E2E tests |
| Resume Intelligence (PDF / DOCX / TXT) | Working | Verified with synthetic DOCX & TXT fixtures |
| Multi-Model AI Router (OpenAI, Gemini, Anthropic, Ollama, Heuristic) | Working | Cloud providers require user keys in `.env`; heuristic offline mode active by default |
| Job Connectors: Greenhouse, Lever, Ashby, URL Import | Working | Verified with mocked HTTP responses; live board calls use public APIs without scraping |
| Job Connector: Adzuna | Implemented (Credentials Required) | Requires `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` in `.env` |
| Hybrid 6-Factor Matching & Eligibility Engine | Working | Verified via unit & E2E tests |
| 8-Worksheet Excel (.xlsx) & CSV Export | Working | Verified by parsing generated `.xlsx` workbook in integration tests |
| Application Assistant & Controlled Submission Gate | Working | Enforces human approval; does not auto-submit to third-party portals without authorized APIs |
| PostgreSQL + pgvector & Docker Compose | Configured | `001_initial_postgres.sql` + `docker-compose.yml` ready; not executed locally as Docker daemon was stopped |

## Documentation
- [Architecture](docs/ARCHITECTURE.md)
- [API Reference](docs/API.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [User Guide](docs/USER_GUIDE.md)
- [Project Status](PROJECT_STATUS.md)
