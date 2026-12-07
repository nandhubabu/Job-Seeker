# Project Status — Multi-Model AI Job Seeker Platform

Last updated: 2026-12-07

## Tech Stack
- **Frontend:** React 18, Vite, TypeScript, Tailwind CSS, Lucide Icons, Axios, React Router, Recharts
- **Backend:** Express.js, TypeScript, Zod, PostgreSQL (`pg` + `pgvector`) + built-in `node:sqlite` standalone adapter, `node-cron` scheduler
- **File Processing:** `pdf-parse` (PDF), `mammoth` (DOCX read), `docx` (DOCX generate), `exceljs` (XLSX 8-sheet workbook + CSV)

## Milestones

- [x] **Milestone 1:** Foundation, Dual-Dialect Database Schema & Migrations, Auth, Resume Intelligence (PDF/DOCX/TXT), Candidate Profile & Target-Role Profiles, Frontend Shell & Auth/Resume/Profile Pages
- [x] **Milestone 2:** Multi-Source Job Discovery (Connector Interface, Adzuna, Greenhouse, Lever, Ashby, URL Importer), Normalization, Multi-Signal Duplicate Detection, Expiration Checks, Sync Logs, Scheduler
- [x] **Milestone 3:** Multi-Model AI Orchestrator (Router, OpenAI-compatible, Gemini, Anthropic, Ollama, Heuristic Fallback, Token/Cost Logs), Skill Taxonomy, Embeddings, Reranking, Hybrid 6-Factor Matching & Eligibility
- [x] **Milestone 4:** Job Tracker, Application Tracker, 8-Sheet Excel Workbook (XLSX with tables/filters/formulas/conditional formatting/dropdowns) & CSV Exports, Analytics
- [x] **Milestone 5:** Application Assistant (Truthful Tailored Resume, Cover Letter, Q&A with confirmation flags, Document Versioning, DOCX Download)
- [x] **Milestone 6:** Controlled Application Automation (Pre-submission review & approval gate, Auditable application events, Follow-up reminders)
- [x] **Milestone 7:** Security Audit, Docker Compose, GitHub Actions CI, Documentation, Full Unit/Integration/E2E Verification

## Required External Credentials (Optional / Configurable)

- `ADZUNA_APP_ID` / `ADZUNA_APP_KEY`: Needed only for Adzuna job discovery. (Greenhouse, Lever, and Ashby public boards require only board tokens.)
- `OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`: Optional cloud LLM providers; user-controlled and never sent without explicit provider activation.
- `OLLAMA_BASE_URL`: Optional local LLM server (`ENABLE_OLLAMA=true`).
- `DATABASE_URL`: PostgreSQL + pgvector in Docker/production (`DB_DIALECT=postgres`); `node:sqlite` (`DB_DIALECT=sqlite`) active for standalone local dev/tests.

## Known Limitations / Notes

- Docker Compose (`pgvector/pgvector:pg16` + Redis + backend + frontend) is configured and ready, but was not booted locally because the local Docker daemon was not running during verification.
- Third-party automated ATS submission is intentionally restricted to explicit user confirmation (`user_confirmed_external`) unless an authorized employer submission API is configured.
