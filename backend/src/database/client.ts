import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync as DatabaseSyncType, SQLInputValue } from 'node:sqlite';
import { Pool, type PoolClient } from 'pg';
import { getEnv } from '../config/env';
import { createLogger } from '../core/logger';

// Dynamic require keeps Vitest/Vite from attempting to bundle the Node built-in `node:sqlite` module
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');

const log = createLogger('database');

export interface DatabaseClient {
  dialect: 'sqlite' | 'postgres';
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  execute(sql: string, params?: unknown[]): Promise<{ rowCount: number }>;
  execScript(sql: string): Promise<void>;
  transaction<T>(fn: (tx: DatabaseClient) => Promise<T>): Promise<T>;
  migrate(): Promise<void>;
  close(): Promise<void>;
}

function normalizeSqliteParam(val: unknown): SQLInputValue {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object') return JSON.stringify(val);
  return val as SQLInputValue;
}

function convertPostgresPlaceholdersToSqlite(sql: string, params: unknown[]): { sql: string; params: SQLInputValue[] } {
  const expanded: SQLInputValue[] = [];
  let result = '';
  let inSingleQuote = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        result += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      result += ch;
      continue;
    }
    if (!inSingleQuote && ch === '$') {
      const match = /^\$(\d+)/.exec(sql.slice(i));
      if (match) {
        const index = Number(match[1]) - 1;
        expanded.push(normalizeSqliteParam(params[index]));
        result += '?';
        i += match[0].length - 1;
        continue;
      }
    }
    result += ch;
  }

  return { sql: result, params: expanded };
}

class SqliteClient implements DatabaseClient {
  public readonly dialect = 'sqlite' as const;
  private db: DatabaseSyncType;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(path.resolve(dbPath));
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const converted = convertPostgresPlaceholdersToSqlite(sql, params);
    const stmt = this.db.prepare(converted.sql);
    return stmt.all(...converted.params) as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const converted = convertPostgresPlaceholdersToSqlite(sql, params);
    const stmt = this.db.prepare(converted.sql);
    const row = stmt.get(...converted.params) as T | undefined;
    return row ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ rowCount: number }> {
    const converted = convertPostgresPlaceholdersToSqlite(sql, params);
    const stmt = this.db.prepare(converted.sql);
    const res = stmt.run(...converted.params);
    return { rowCount: Number(res.changes ?? 0) };
  }

  async execScript(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  async transaction<T>(fn: (tx: DatabaseClient) => Promise<T>): Promise<T> {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = await fn(this);
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async migrate(): Promise<void> {
    await this.execScript(
      `CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));`
    );
    const appliedRows = await this.query<{ version: string }>(`SELECT version FROM schema_migrations`);
    const applied = new Set(appliedRows.map((r) => r.version));

    const migDir = path.resolve(__dirname, '../../migrations');
    const files = fs
      .readdirSync(migDir)
      .filter((f) => f.endsWith('_sqlite.sql'))
      .sort();
    for (const file of files) {
      const version = file.replace(/_sqlite\.sql$/, '');
      if (applied.has(version)) continue;
      const sql = fs.readFileSync(path.join(migDir, file), 'utf-8');
      await this.execScript(sql);
      await this.execute(
        `INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`,
        [version]
      );
    }
    log.info('SQLite migrations applied');
  }

  async close(): Promise<void> {
    this.db.close();
  }
}

class PostgresQueryWrapper implements DatabaseClient {
  public readonly dialect = 'postgres' as const;
  constructor(private readonly runner: Pool | PoolClient) {}

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.runner.query(sql, params);
    return res.rows as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const res = await this.runner.query(sql, params);
    return (res.rows[0] as T | undefined) ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ rowCount: number }> {
    const res = await this.runner.query(sql, params);
    return { rowCount: res.rowCount ?? 0 };
  }

  async execScript(sql: string): Promise<void> {
    await this.runner.query(sql);
  }

  async transaction<T>(fn: (tx: DatabaseClient) => Promise<T>): Promise<T> {
    if (this.runner instanceof Pool) {
      const client = await this.runner.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(new PostgresQueryWrapper(client));
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }
    return fn(this);
  }

  async migrate(): Promise<void> {
    await this.execScript(
      `CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`
    );
    const appliedRows = await this.query<{ version: string }>(`SELECT version FROM schema_migrations`);
    const applied = new Set(appliedRows.map((r) => r.version));

    const migDir = path.resolve(__dirname, '../../migrations');
    const files = fs
      .readdirSync(migDir)
      .filter((f) => f.endsWith('_postgres.sql'))
      .sort();
    for (const file of files) {
      const version = file.replace(/_postgres\.sql$/, '');
      if (applied.has(version)) continue;
      const sql = fs.readFileSync(path.join(migDir, file), 'utf-8');
      await this.execScript(sql);
      await this.execute(
        `INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`,
        [version]
      );
    }
    log.info('PostgreSQL migrations applied');
  }

  async close(): Promise<void> {
    if ('end' in this.runner) {
      await this.runner.end();
    }
  }
}

let activeDb: DatabaseClient | null = null;

export function createDatabaseClient(override?: { dialect: 'sqlite' | 'postgres'; sqlitePath?: string; databaseUrl?: string }): DatabaseClient {
  const env = getEnv();
  const dialect = override?.dialect ?? env.DB_DIALECT;
  if (dialect === 'postgres') {
    const pool = new Pool({ connectionString: override?.databaseUrl ?? env.DATABASE_URL });
    return new PostgresQueryWrapper(pool);
  }
  return new SqliteClient(override?.sqlitePath ?? env.SQLITE_PATH);
}

export function getDb(): DatabaseClient {
  if (!activeDb) {
    activeDb = createDatabaseClient();
  }
  return activeDb;
}

export function setDbForTesting(db: DatabaseClient): void {
  activeDb = db;
}

export function parseJsonColumn<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

export function parseBoolColumn(val: unknown): boolean {
  return val === true || val === 1 || val === '1' || val === 'true';
}
