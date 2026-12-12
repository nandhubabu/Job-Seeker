import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';
import { z } from 'zod';

const rootEnv = path.resolve(process.cwd(), '../.env');
const localEnv = path.resolve(process.cwd(), '.env');
if (fs.existsSync(rootEnv)) dotenv.config({ path: rootEnv });
if (fs.existsSync(localEnv)) dotenv.config({ path: localEnv });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  FRONTEND_URL: z.string().default('http://localhost:5173'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  JWT_SECRET: z.string().min(16).default('dev-insecure-change-me-in-production-32chars'),
  JWT_EXPIRES_IN: z.string().default('24h'),

  DB_DIALECT: z.enum(['sqlite', 'postgres']).default('sqlite'),
  SQLITE_PATH: z.string().default('./jobseeker_dev.db'),
  DATABASE_URL: z.string().default('postgresql://jobseeker:jobseeker@localhost:5432/jobseeker'),

  REDIS_URL: z.string().default('redis://localhost:6379'),
  ENABLE_REDIS_QUEUE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  ENABLE_SCHEDULER: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),

  STORAGE_DIR: z.string().default('../storage'),
  EXPORTS_DIR: z.string().default('../exports'),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().positive().default(10),

  ADZUNA_APP_ID: z.string().default(''),
  ADZUNA_APP_KEY: z.string().default(''),
  ADZUNA_DEFAULT_COUNTRY: z.string().default('in'),
  JSEARCH_API_KEY: z.string().default(''),
  JSEARCH_HOST: z.string().default('jsearch.p.rapidapi.com'),
  JOOBLE_API_KEY: z.string().default(''),

  OPENAI_API_KEY: z.string().default(''),
  OPENAI_BASE_URL: z.string().default('https://api.openai.com/v1'),
  GEMINI_API_KEY: z.string().default(''),
  ANTHROPIC_API_KEY: z.string().default(''),
  OLLAMA_BASE_URL: z.string().default('http://localhost:11434'),
  ENABLE_OLLAMA: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  HTTP_REQUEST_TIMEOUT_MS: z.coerce.number().positive().default(20000),
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().positive().default(45000),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().positive().default(120),

  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
  SMTP_SECURE: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  SMTP_FROM_NAME: z.string().default('AI Job Seeker Platform'),
  SMTP_FROM_EMAIL: z.string().default(''),
});

export type AppEnv = z.infer<typeof envSchema> & {
  corsOriginList: string[];
  storagePath: string;
  exportsPath: string;
  maxUploadSizeBytes: number;
};

let cachedEnv: AppEnv | null = null;

export function getEnv(forceReload = false): AppEnv {
  if (cachedEnv && !forceReload) return cachedEnv;
  const parsed = envSchema.parse(process.env);
  const storagePath = path.resolve(process.cwd(), parsed.STORAGE_DIR);
  const exportsPath = path.resolve(process.cwd(), parsed.EXPORTS_DIR);
  fs.mkdirSync(path.join(storagePath, 'resumes'), { recursive: true });
  fs.mkdirSync(path.join(storagePath, 'documents'), { recursive: true });
  fs.mkdirSync(exportsPath, { recursive: true });

  cachedEnv = {
    ...parsed,
    corsOriginList: parsed.CORS_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    storagePath,
    exportsPath,
    maxUploadSizeBytes: parsed.MAX_UPLOAD_SIZE_MB * 1024 * 1024,
  };
  return cachedEnv;
}
