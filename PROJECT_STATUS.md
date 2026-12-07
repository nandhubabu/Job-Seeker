# Project Status — Multi-Model AI Job Seeker Platform

Last updated: 2026-12-07

## Tech Stack
- **Frontend:** React 19, Vite, TypeScript, Tailwind CSS, Lucide Icons, Axios, React Router, Recharts
- **Backend:** Express.js, TypeScript, Zod, PostgreSQL (`pg` + `pgvector`) with built-in `node:sqlite` standalone dev/test adapter, Redis (optional queue) + `node-cron` scheduler
- **File Processing:** `pdf-parse` (PDF), `mammoth` (DOCX read), `docx` (DOCX generate), `exceljs` (XLSX 8-sheet workbook + CSV)

## Milestones

- [ ] **Milestone 1:** Foundation, Database Schema & Migrations, Auth, Resume Intelligence (PDF/DOCX/TXT), Candidate Profile & Target-Role Profiles, Frontend Shell & Auth/Resume/Profile Pages
- [ ] **Milestone 2:** Multi-Source Job Discovery (Connector Interface, Adzuna, Greenhouse, Lever, Ashby, URL Importer), Normalization, Duplicate Detection, Expiration Checks, Sync Logs, Scheduler
- [ ] **Milestone 3:** Multi-Model AI Orchestrator (Router, OpenAI-compatible, Gemini, Anthropic, Ollama, Heuristic Fallback, Token/Cost Logs), Skill Taxonomy, Embeddings, Reranking, Hybrid 6-Factor Matching & Eligibility
- [ ] **Milestone 4:** Job Tracker, Application Tracker, 8-Sheet Excel Workbook (XLSX with tables/filters/formulas/charts/formatting) & CSV Exports, Analytics
- [ ] **Milestone 5:** Application Assistant (Truthful Tailored Resume, Cover Letter, Q&A with confirmation flags, Document Versioning)
- [ ] **Milestone 6:** Controlled Application Automation (Pre-submission review & approval gate, Auditable application events, Follow-up reminders)
- [ ] **Milestone 7:** Security Audit, Docker Compose, GitHub Actions CI, Documentation, Full E2E Verification

## Required External Credentials (Optional / Configurable)

- `ADZUNA_APP_ID` / `ADZUNA_APP_KEY`: Needed only for Adzuna job discovery. (Greenhouse, Lever, and Ashby public boards require only board tokens.)
- `OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`: Optional cloud LLM providers; user-controlled and never sent without explicit provider activation.
- `OLLAMA_BASE_URL`: Optional local LLM server.
- `DATABASE_URL`: PostgreSQL + pgvector in Docker/production; `node:sqlite` supported for standalone local dev/tests.

## Current Task

Scaffolding Express + TypeScript backend and installing dependencies.
