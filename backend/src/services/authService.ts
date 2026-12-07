import fs from 'node:fs/promises';
import { v4 as uuidv4 } from 'uuid';
import { ConflictError, NotFoundError, UnauthorizedError } from '../core/errors';
import { hashPassword, signAccessToken, verifyPassword } from '../core/security';
import { getDb, parseBoolColumn, parseJsonColumn } from '../database/client';
import { ensureDefaultModelConfigs } from '../ai/modelRouter';
import { seedDefaultJobSources } from './discoveryService';

export interface PublicUser {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  created_at: string;
}

export async function recordAuditLog(params: {
  userId: string | null;
  action: string;
  resourceType: string;
  resourceId?: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
}): Promise<void> {
  const db = getDb();
  await db.execute(
    `INSERT INTO audit_logs (id, user_id, action, resource_type, resource_id, details, ip_address, user_agent)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      uuidv4(),
      params.userId,
      params.action,
      params.resourceType,
      params.resourceId ?? null,
      params.details ?? {},
      params.ipAddress ?? null,
      params.userAgent ?? null,
    ]
  );
}

export async function registerUser(input: {
  email: string;
  password: string;
  fullName: string;
}): Promise<{ user: PublicUser; token: string }> {
  const db = getDb();
  const normalizedEmail = input.email.trim().toLowerCase();

  const existing = await db.queryOne<Record<string, unknown>>(
    `SELECT id FROM users WHERE email = $1 AND is_deleted = $2`,
    [normalizedEmail, false]
  );
  if (existing) {
    throw new ConflictError('An account with this email already exists.');
  }

  const userId = uuidv4();
  const candidateId = uuidv4();
  const hashed = await hashPassword(input.password);

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO users (id, email, full_name, hashed_password) VALUES ($1,$2,$3,$4)`,
      [userId, normalizedEmail, input.fullName.trim(), hashed]
    );
    await tx.execute(
      `INSERT INTO candidate_profiles (id, user_id, full_name, email) VALUES ($1,$2,$3,$4)`,
      [candidateId, userId, input.fullName.trim(), normalizedEmail]
    );
    await tx.execute(
      `INSERT INTO candidate_preferences (id, candidate_id) VALUES ($1,$2)`,
      [uuidv4(), candidateId]
    );
  });

  await ensureDefaultModelConfigs(userId);
  await seedDefaultJobSources(userId);
  await recordAuditLog({
    userId,
    action: 'user.register',
    resourceType: 'user',
    resourceId: userId,
  });

  const row = await db.queryOne<Record<string, unknown>>(`SELECT * FROM users WHERE id = $1`, [userId]);
  const user: PublicUser = {
    id: String(row!.id),
    email: String(row!.email),
    full_name: String(row!.full_name),
    is_active: parseBoolColumn(row!.is_active),
    created_at: String(row!.created_at),
  };
  const token = signAccessToken({ sub: user.id, email: user.email });
  return { user, token };
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<{ user: PublicUser; token: string }> {
  const db = getDb();
  const normalizedEmail = input.email.trim().toLowerCase();
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM users WHERE email = $1 AND is_deleted = $2`,
    [normalizedEmail, false]
  );
  if (!row || !parseBoolColumn(row.is_active)) {
    throw new UnauthorizedError('Invalid email or password.');
  }

  const valid = await verifyPassword(input.password, String(row.hashed_password));
  if (!valid) {
    throw new UnauthorizedError('Invalid email or password.');
  }

  const user: PublicUser = {
    id: String(row.id),
    email: String(row.email),
    full_name: String(row.full_name),
    is_active: true,
    created_at: String(row.created_at),
  };
  await recordAuditLog({
    userId: user.id,
    action: 'user.login',
    resourceType: 'user',
    resourceId: user.id,
  });

  const token = signAccessToken({ sub: user.id, email: user.email });
  return { user, token };
}

export async function getUserById(userId: string): Promise<PublicUser> {
  const db = getDb();
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM users WHERE id = $1 AND is_deleted = $2`,
    [userId, false]
  );
  if (!row) throw new NotFoundError('User', userId);
  return {
    id: String(row.id),
    email: String(row.email),
    full_name: String(row.full_name),
    is_active: parseBoolColumn(row.is_active),
    created_at: String(row.created_at),
  };
}

export async function exportAllUserData(userId: string): Promise<Record<string, unknown>> {
  const db = getDb();
  const user = await getUserById(userId);
  const profile = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM candidate_profiles WHERE user_id = $1`,
    [userId]
  );
  const candidateId = profile ? String(profile.id) : null;
  const preferences = candidateId
    ? await db.queryOne<Record<string, unknown>>(`SELECT * FROM candidate_preferences WHERE candidate_id = $1`, [candidateId])
    : null;
  const skills = candidateId
    ? await db.query<Record<string, unknown>>(`SELECT * FROM candidate_skills WHERE candidate_id = $1`, [candidateId])
    : [];
  const projects = candidateId
    ? await db.query<Record<string, unknown>>(`SELECT * FROM candidate_projects WHERE candidate_id = $1`, [candidateId])
    : [];
  const resumes = await db.query<Record<string, unknown>>(
    `SELECT id, version_label, original_filename, mime_type, parse_status, is_primary, is_approved, extracted_json, created_at FROM resumes WHERE user_id = $1 AND is_deleted = $2`,
    [userId, false]
  );
  const applications = await db.query<Record<string, unknown>>(
    `SELECT * FROM applications WHERE user_id = $1`,
    [userId]
  );

  await recordAuditLog({
    userId,
    action: 'user.data_export',
    resourceType: 'user',
    resourceId: userId,
  });

  return {
    exportedAt: new Date().toISOString(),
    user,
    profile: profile
      ? {
          ...profile,
          education: parseJsonColumn(profile.education, []),
          experience: parseJsonColumn(profile.experience, []),
          certifications: parseJsonColumn(profile.certifications, []),
          publications: parseJsonColumn(profile.publications, []),
          achievements: parseJsonColumn(profile.achievements, []),
        }
      : null,
    preferences,
    skills,
    projects,
    resumes: resumes.map((r) => ({ ...r, extracted_json: parseJsonColumn(r.extracted_json, {}) })),
    applications,
  };
}

export async function deleteUserAccount(userId: string): Promise<void> {
  const db = getDb();
  const resumes = await db.query<{ stored_path: string }>(
    `SELECT stored_path FROM resumes WHERE user_id = $1`,
    [userId]
  );
  const docs = await db.query<{ file_path: string }>(
    `SELECT file_path FROM generated_documents WHERE user_id = $1`,
    [userId]
  );

  for (const r of resumes) {
    if (r.stored_path) await fs.unlink(r.stored_path).catch(() => undefined);
  }
  for (const d of docs) {
    if (d.file_path) await fs.unlink(d.file_path).catch(() => undefined);
  }

  await db.execute(`DELETE FROM users WHERE id = $1`, [userId]);
}
