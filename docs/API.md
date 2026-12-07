# REST API Reference (`/api/v1`)

All endpoints except `/health`, `/api/v1/auth/register`, and `/api/v1/auth/login` require a `Bearer <JWT>` header.

## Authentication (`/api/v1/auth`)
- `POST /register` — Register user & initialize candidate profile and default AI router configs.
- `POST /login` — Authenticate and receive JWT token.
- `GET /me` — Current authenticated user.
- `GET /export-data` — Export all personal candidate data as JSON.
- `DELETE /account` — Permanently delete user account, uploaded files, and records.

## Resumes (`/api/v1/resumes`)
- `POST /upload` — Multipart upload (`file`, `version_label`) for PDF/DOCX/TXT; extracts & analyzes automatically.
- `GET /` — List uploaded resume versions.
- `GET /:id` — Retrieve resume details, extracted JSON, sections, and quality metadata.
- `POST /:id/analyze` — Re-run resume extraction.
- `PUT /:id/profile` — Save manual edits and approve extracted data into `candidate_profiles`.
- `DELETE /:id` — Delete resume file and record.

## Candidate (`/api/v1/candidate`)
- `GET /profile`, `PUT /profile` — View and update candidate profile, skills, and projects.
- `GET /preferences`, `PUT /preferences` — View and update search constraints and match weights.
- `GET /target-roles`, `POST /target-roles`, `DELETE /target-roles/:id` — Manage multiple target-role profiles.

## Jobs & Matching (`/api/v1/jobs`, `/api/v1/matches`)
- `GET /jobs` — Filter (`search`, `status`, `work_mode`, `source`, `min_score`, `eligibility`) and sort (`highest_match`, `newest`, `company`, `salary`).
- `GET /jobs/:id` — Detailed vacancy view with source references.
- `POST /jobs/discover` — Sync enabled sources and recalculate matches.
- `POST /jobs/import-url` — Import a public job link.
- `POST /jobs/manual` — Add a manual vacancy and score it.
- `PUT /jobs/:id/triage` — Update `triage_status` (`new`, `saved`, `shortlisted`, `review`, `rejected`) or notes.
- `POST /jobs/:id/verify` — Verify whether a posting is still active or expired.
- `POST /jobs/:id/match` — Calculate/refresh match score for a vacancy.
- `GET /matches`, `GET /matches/:id`, `POST /matches/recalculate`, `PUT /matches/:id/override`.

## Applications, Documents & Exports
- `GET /applications`, `POST /applications`, `GET /applications/:id`, `PUT /applications/:id`.
- `POST /applications/:id/prepare` — Generate tailored resume, cover letter, and Q&A.
- `POST /applications/:id/approve` — Mandatory pre-submission approval step.
- `POST /applications/:id/submit` — Record confirmed submission (blocks unapproved, duplicate, or expired jobs).
- `GET /documents`, `POST /documents/resume`, `POST /documents/cover-letter`, `PUT /documents/:id`, `GET /documents/:id/download`.
- `GET /export/jobs.xlsx`, `GET /export/jobs.csv`, `GET /export/applications.xlsx`, `POST /export/snapshot`.

## Sources, AI & Analytics
- `GET /sources/types`, `GET /sources`, `POST /sources`, `PUT /sources/:id`, `POST /sources/:id/sync`, `GET /sources/:id/logs`.
- `GET /ai/models`, `PUT /ai/configuration`, `GET /ai/execution-logs`, `GET /ai/providers-status`.
- `GET /analytics/overview`, `GET /analytics/notifications`, `PUT /analytics/notifications/:id/read`, `GET /analytics/scheduler/status`, `POST /analytics/scheduler/run-now`.
