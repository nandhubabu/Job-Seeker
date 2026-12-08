<div align="center">

# AI Job Seeker & Application Automation Platform

**End-to-end job discovery, explainable AI matching, multi-template resume building, human-approved HR outreach, and Excel-powered pipeline tracking.**

[![CI](https://github.com/nandhubabu/Job-Seeker/actions/workflows/ci.yml/badge.svg)](https://github.com/nandhubabu/Job-Seeker/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=111827)
![Express](https://img.shields.io/badge/Express.js-4.21-000000?logo=express&logoColor=white)
![SQLite & PostgreSQL](https://img.shields.io/badge/DB-SQLite%20%7C%20PostgreSQL%20pgvector-336791?logo=postgresql&logoColor=white)

[Overview](#overview) &bull;
[Architecture](#architecture) &bull;
[Features](#core-features) &bull;
[AI Providers](#multi-model-ai-orchestration) &bull;
[Quick Start](#quick-start) &bull;
[Configuration](#configuration) &bull;
[Testing & CI](#testing--verification) &bull;
[Documentation](#documentation)

</div>

---

## Overview

**AI Job Seeker Platform** is a full-stack career automation workspace designed for software developers and early-career candidates (`0–1 yr` fresher and `0–2 yrs` entry-level roles). It aggregates opportunities across Indian IT parks, startup career pages, public ATS boards, and global remote feeds, scores each role transparently against verified candidate evidence, drafts truthful outreach without fabricating credentials, and keeps every external submission gated behind explicit user approval.

It runs standalone with zero external infrastructure via Node's built-in **`node:sqlite`**, or scales into containerized **PostgreSQL (`pgvector`) + Redis** via Docker Compose.

---

## Architecture

```mermaid
flowchart LR
    UI["React + Vite + Tailwind UI<br/>(Port 5173 / 8080)"] -->|REST API /api/v1 + JWT| API["Express + Zod API<br/>(Port 4000)"]

    API --> AUTH["Auth, Email OTP &<br/>AES-256-GCM Secrets"]
    API --> DISC["Discovery & 30m Cron<br/>(IT Parks, ATS, Remote)"]
    API --> MATCH["Hybrid 6-Factor Matcher<br/>& Eligibility Gate"]
    API --> STUDIO["Resume Studio<br/>(HTML & PDF 1.4 Writer)"]
    API --> OUT["HR Email Queue, Follow-Ups<br/>& 8-Sheet XLSX Exporter"]

    MATCH --> ROUTER["Multi-Model AI Router"]
    OUT --> ROUTER

    ROUTER -->|Cloud / Local LLM| LLM["Cloudflare Workers AI &bull; Groq<br/>Gemini &bull; Anthropic &bull; Ollama"]
    ROUTER -->|Offline Fallback| HEUR["Deterministic Heuristic Engine"]

    API --> DB[("SQLite (Dev) /<br/>PostgreSQL pgvector (Prod)")]
    OUT -->|Nodemailer TLS| SMTP["Universal / Personal SMTP"]
```

---

## Core Features

| Module | Highlights |
|---|---|
| **Job Discovery & Watchlists** | Public connectors for **Technopark**, **Infopark**, **Cyberpark**, **Greenhouse**, **Lever**, **Ashby**, **Workable**, **SmartRecruiters**, **Remotive**, **Arbeitnow**, **Jobicy**, **Himalayas**, **RemoteOK**, **We Work Remotely**, optional **Adzuna**, and SSRF-guarded **URL Import**. Includes `0–1 yr` / `0–2 yrs` filters, developer-role filtering, remote-only non-India filtering, HTML cleanup, custom UI watchlists, and automatic deadline expiry. |
| **Resume Intelligence & Studio** | Parses uploaded `.pdf`, `.docx`, and `.txt` resumes into structured, user-verified profile facts with evidence spans. **Resume Studio** renders 4 templates (`ats-minimal`, `modern-developer`, `fresher-projects`, `compact-onepage`) with live HTML preview, PDF download, and 1-click **Save as Active Resume**. |
| **Hybrid Matching & Analytics** | Weighted 6-factor scoring (`40/25/15/10/5/5` configurable) combining dense embeddings, skill taxonomy normalization, and an explicit **Eligibility Gate** (`Eligible`, `Needs Review`, `Ineligible`), plus a **Top Missing Skills Roadmap** aggregating high-demand gaps across matched roles. |
| **Human-Approved HR Outreach** | **Batch HR Email Queue** for developer vacancies with HR emails, truthful AI cover-letter drafting backed by your uploaded resume attachment, SMTP or 1-click Gmail/`mailto:` compose, **7-Day Follow-Up** drafter/sender, and **Interview Prep Pack** generation. |
| **8-Sheet Excel & CSV Export** | Generates a styled `.xlsx` workbook (`Dashboard`, `Job Tracker`, `Application Log`, `Candidate Profile`, `Sources`, `Match Analysis`, `Scoring Guide`, `Start Here`) with formulas, conditional formatting, dropdown validation, and hyperlinks. |
| **Security & Universal Email Auth** | JWT + bcrypt auth, audit logs, JSON data export/delete, write-only AES-256-GCM credential vault, HMAC-SHA256 6-digit single-use **Forgot Password** email OTP (15-min expiry, 5-attempt lockout), and UI-configurable **Universal Email Sender (`system_smtp_settings`)**. |

---

## Multi-Model AI Orchestration

Task-level routing (`resume_parser`, `job_parser`, `embeddings`, `reranker`, `match_explainer`, `application_assistant`) lets you mix providers cleanly and fall back automatically to the built-in **Heuristic** engine when offline:

| Provider Slot | Backend Adapter / Use Case | Example Verified Models | Credential Storage |
|---|---|---|---|
| `cloudflare` | Cloudflare Workers AI (Chat & Embeddings) | `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, `@cf/baai/bge-large-en-v1.5` | AES-256-GCM write-only UI / upload |
| `openai` | OpenAI, Groq, OpenRouter, or compatible `/v1` APIs | `qwen/qwen3.8-27b`, `openai/gpt-oss-120b`, `gpt-4o-mini` | AES-256-GCM write-only UI / `.env` |
| `gemini` | Google Gemini REST API (`v1beta`) | `gemini-3-flash-preview` | AES-256-GCM write-only UI / `.env` |
| `anthropic` | Anthropic Messages API | `claude-3-5-haiku-latest` | AES-256-GCM write-only UI / `.env` |
| `ollama` | Local or self-hosted Ollama HTTP API | `llama3.2`, `nomic-embed-text` | AES-256-GCM write-only UI / `.env` |
| `heuristic` | Built-in deterministic NLP, n-gram embeddings & scoring | `deterministic-*` (offline default) | No external key required |

> **Privacy Guarantee:** Saved API URLs, API keys, and SMTP passwords are write-only — encrypted at rest (`aes-256-gcm`), masked or omitted in API responses, and never required to start or test the application.

---

## Quick Start

### Option A: Local Development (Standalone SQLite — Recommended for Dev)

**Prerequisites:** Node.js **22+** (tested on Node v26.4.0; uses built-in `node:sqlite`)

```bash
# 1. Copy environment template
cp .env.example .env

# 2. Install dependencies, migrate SQLite & start backend (http://localhost:4000)
cd backend
npm install
npm run migrate
npm run dev

# 3. In a second terminal, start the frontend (http://127.0.0.1:5173)
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

### Option B: Docker Compose (PostgreSQL `pgvector` + Redis + Nginx)

```bash
cp .env.example .env
# Update JWT_SECRET and DB/provider settings in .env as needed
docker compose up --build
```

- Frontend: `http://localhost:8080`
- Backend API: `http://localhost:4000/api/v1`

---

## Configuration

| Variable Group | Keys | Purpose |
|---|---|---|
| **Server & Auth** | `PORT`, `FRONTEND_URL`, `CORS_ORIGINS`, `JWT_SECRET`, `JWT_EXPIRES_IN` | API port, CORS allowlist, reset-link base URL, and token/encryption secret |
| **Database** | `DB_DIALECT` (`sqlite` \| `postgres`), `SQLITE_PATH`, `DATABASE_URL` | Selects standalone SQLite or PostgreSQL + `pgvector` |
| **Universal Email (SMTP)** | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_NAME`, `SMTP_FROM_EMAIL` | Optional `.env` fallback for Password Reset OTP emails (can also be saved encrypted in **Settings &rarr; Universal Email Sender**) |
| **Job Boards** | `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `ADZUNA_DEFAULT_COUNTRY` | Optional credentials for Adzuna job board discovery |
| **AI Providers** | `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OLLAMA_BASE_URL`, `ENABLE_OLLAMA` | Optional `.env` defaults (UI write-only uploads take precedence per user) |

---

## Repository Structure

```text
Job-Seeker/
├── backend/
│   ├── migrations/              # Dual SQLite & PostgreSQL schemas (001–006)
│   ├── src/
│   │   ├── ai/                  # Router, providers, semantic embeddings, matcher, parsers
│   │   ├── api/v1/              # Modular REST routes (auth, jobs, resumes, studio, settings, etc.)
│   │   ├── config/              # Env validation & curated India IT park / startup watchlist
│   │   ├── connectors/          # Technopark, Infopark, Cyberpark, ATS boards & remote feeds
│   │   ├── core/                # Encryption, JWT, bcrypt, SSRF & path-traversal guards
│   │   ├── database/            # Dual SQLite / Postgres query adapter & migrator
│   │   └── services/            # Discovery, Resume Studio, PDF 1.4 writer, email, XLSX export
│   └── tests/                   # Unit, integration & 14-step E2E test suites
├── frontend/
│   ├── src/
│   │   ├── components/          # Layout, AI Credentials card, Password & Universal Email card
│   │   ├── contexts/            # AuthProvider state
│   │   ├── pages/               # Dashboard, Discovery, Sources, Resume Manager/Studio, Tracker, Settings
│   │   └── services/            # Typed Axios API client
│   └── tests/                   # React Testing Library & Vitest suites
├── scripts/                     # Watchlist sync & demo seed utilities
├── docs/                        # Detailed Architecture, API, Deployment & User guides
├── docker-compose.yml           # Full PostgreSQL (pgvector) + Redis + App stack
└── .github/workflows/ci.yml     # Automated TypeScript, build & test CI pipeline
```

---

## Testing & Verification

Run the same checks enforced by `.github/workflows/ci.yml`:

```bash
# Backend: Typecheck, TypeScript compile, and 7 Vitest suites (14 tests)
cd backend && npm run typecheck && npm run build && npm test

# Frontend: Typecheck, Vitest UI tests (7 tests), and Vite production bundle
cd frontend && npm run typecheck && npm test && npm run build
```

| Suite | Coverage Highlights |
|---|---|
| `backend/tests/unit/` | Security encryption & write-only secret redaction, AI model-router fallback, skills taxonomy, India IT park & developer/fresher filtering, HR email approval gate |
| `backend/tests/integration/` | ATS & remote connectors, duplicate detection, 8-sheet XLSX workbook parsing, Resume Studio PDF generation & re-ingestion, batch HR queue, 7-day follow-ups, interview prep, Forgot Password email OTP & Universal SMTP |
| `backend/tests/e2e/` | Full 14-step user workflow from registration, resume analysis, profile approval, discovery, hybrid matching, cover letter generation, and reviewed submission to Excel export |
| `frontend/tests/` | Dashboard analytics, Resume Manager upload/approval, Discovery filtering, Application Tracker, write-only AI credential updates, Resume Studio & Roadmap views, Forgot Password OTP & Universal Email UI |

---

## Documentation

- [Architecture Guide](docs/ARCHITECTURE.md) &mdash; System design, scoring formula, and database schema
- [API Reference](docs/API.md) &mdash; v1 REST endpoints and request/response contracts
- [Deployment Guide](docs/DEPLOYMENT.md) &mdash; Production Docker, PostgreSQL `pgvector`, and environment hardening
- [User Guide](docs/USER_GUIDE.md) &mdash; Step-by-step workspace walkthrough
- [Project Status](PROJECT_STATUS.md) &mdash; Completed milestones and runtime capabilities
