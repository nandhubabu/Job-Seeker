# System Architecture — Multi-Model AI Job Seeker Platform

## Overview

The platform is built as a modular full-stack TypeScript monorepo:

- **Frontend (`frontend/`)**: React 18, Vite, TypeScript, Tailwind CSS, React Router, Recharts, Axios, Lucide Icons.
- **Backend (`backend/`)**: Express.js, TypeScript, Zod validation, dual-dialect SQL client supporting **PostgreSQL + pgvector** (`pg`) and standalone **SQLite** (`node:sqlite`), ExcelJS, Mammoth, `pdf-parse`, `docx`, Cheerio, and `node-cron`.

## Major Service Modules (`backend/src/`)

1. **Core & Security (`core/`, `config/`)**:
   - Environment validation via Zod (`config/env.ts`).
   - Structured JSON logging (`core/logger.ts`).
   - JWT authentication, bcrypt password hashing, path traversal protection (`safeJoinPath`), upload validation, and SSRF protection (`validatePublicHttpUrl`) (`core/security.ts`).
2. **Database Layer (`database/`, `migrations/`)**:
   - 24 normalized tables (`001_initial_postgres.sql` and `001_initial_sqlite.sql`) covering users, candidate profiles, preferences, target-role profiles, resumes, resume sections, skills, projects, job sources, sync logs, jobs, source references, snapshots, job skills, job matches, match evidence, applications, application events, generated documents, model configurations, model execution logs, saved searches, notifications, and audit logs.
3. **Resume Intelligence Engine (`ai/resumeParser.ts`)**:
   - Parses PDF, DOCX, and TXT files into structured sections with evidence snippets, confidence scores, completeness scoring, and missing/outdated content detection.
4. **Multi-Model AI Orchestrator (`ai/modelRouter.ts`, `ai/providers.ts`)**:
   - Routes 7 specialist tasks (`resume_parser`, `job_parser`, `embeddings`, `reranker`, `match_explainer`, `resume_generator`, `application_assistant`) across OpenAI-compatible APIs, Google Gemini, Anthropic Claude, local Ollama, or built-in deterministic offline engines with automatic fallback, retries, and token/cost logging.
5. **Hybrid Matching Engine (`ai/skillsTaxonomy.ts`, `ai/embeddings.ts`, `ai/reranker.ts`, `ai/matcher.ts`)**:
   - Distinguishes exact/alias skill matches from related skills (e.g., `Flask` vs `FastAPI` keeps `FastAPI` marked unverified).
   - Combines 384-dimensional semantic vectors, responsibility-to-project reranking, and configurable 6-factor scoring (40/25/15/10/5/5) alongside an independent Eligibility Gate (`Eligible`, `Needs Review`, `Ineligible`).
6. **Job Discovery & Normalization (`connectors/`, `services/discoveryService.ts`)**:
   - Common `JobConnector` interface with implementations for Greenhouse, Lever, Ashby, Adzuna, and SSRF-safe URL import.
   - Multi-signal duplicate detection (source job ID, normalized URL, canonical hash + description similarity) preserving all `job_source_references`.
7. **Application Assistant & Controlled Automation (`ai/generator.ts`, `services/documentService.ts`, `services/applicationService.ts`)**:
   - Generates versioned tailored resumes (Markdown + `.docx`), cover letters, and screening Q&A strictly from verified candidate facts.
   - Enforces a human-in-the-loop approval gate before recording any application submission, blocking expired or duplicate submissions.
8. **Excel & CSV Export Engine (`services/exportService.ts`)**:
   - Generates an 8-worksheet Excel workbook (`Dashboard`, `Job Tracker`, `Application Log`, `Candidate Profile`, `Sources`, `Match Analysis`, `Scoring Guide`, `Start Here`) with Excel tables, filters, freeze panes, formulas, conditional formatting, dropdown validations, and hyperlinks.
