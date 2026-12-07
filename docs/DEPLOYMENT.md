# Deployment Guide

## 1. Local Standalone Development (No Docker Required)

1. Copy `.env.example` to `.env` and set a secure `JWT_SECRET`.
2. Backend:
   ```bash
   cd backend
   npm install
   npm run migrate
   npm run dev
   ```
3. Frontend (in a second terminal):
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
4. Open `http://localhost:5173`.
5. Optional synthetic demo data:
   ```bash
   cd backend
   npm run seed
   ```

## 2. Docker Compose Production Stack (PostgreSQL + pgvector + Redis)

1. Ensure Docker Desktop / Docker Engine is running.
2. Copy `.env.example` to `.env` and update `JWT_SECRET`, `POSTGRES_PASSWORD`, and any optional API keys (`ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`).
3. Build and start all services:
   ```bash
   docker compose up --build -d
   ```
4. Access the application at `http://localhost:8080` (API proxied at `/api/v1`, PostgreSQL `pgvector` on port `5432`, Redis on port `6379`).

## 3. Backups

- **PostgreSQL**:
  ```bash
  docker exec jobseeker-postgres pg_dump -U jobseeker jobseeker > backup_$(date +%F).sql
  ```
- **Uploaded Resumes & Exports**: Back up `./storage` and `./exports`.
