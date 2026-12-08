import crypto from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import { getEnv } from '../config/env';
import { UnauthorizedError, ValidationError } from '../core/errors';
import { hashPassword, verifyPassword } from '../core/security';
import { getDb, parseBoolColumn } from '../database/client';
import { recordAuditLog } from './authService';
import {
  getEmailAuthDeliveryStatus,
  hasSystemSmtpConfig,
  sendPasswordResetOtpEmail,
} from './emailService';

const OTP_EXPIRY_MINUTES = 15;
const MAX_OTP_ATTEMPTS = 5;

function hashOtp(tokenId: string, code: string): string {
  return crypto
    .createHmac('sha256', getEnv().JWT_SECRET)
    .update(`${tokenId}:${code.trim()}`)
    .digest('hex');
}

function timingSafeHexEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

interface ResetTokenRow {
  id: string;
  user_id: string;
  email: string;
  otp_hash: string;
  attempts: number;
  max_attempts: number;
  expires_at: string;
  used_at: string | null;
}

interface ActiveUserRow {
  id: string;
  email: string;
  full_name: string;
  hashed_password: string;
  is_active: unknown;
}

async function getLatestValidTokenRow(email: string): Promise<{
  user: ActiveUserRow;
  token: ResetTokenRow;
}> {
  const db = getDb();
  const normalizedEmail = email.trim().toLowerCase();
  const user = await db.queryOne<ActiveUserRow>(
    `SELECT id, email, full_name, hashed_password, is_active FROM users WHERE email = $1 AND is_deleted = $2`,
    [normalizedEmail, false]
  );
  if (!user || !parseBoolColumn(user.is_active)) {
    throw new UnauthorizedError('Invalid or expired verification code.');
  }

  const token = await db.queryOne<ResetTokenRow>(
    `SELECT * FROM password_reset_tokens
     WHERE user_id = $1 AND used_at IS NULL
     ORDER BY created_at DESC
     LIMIT 1`,
    [user.id]
  );
  if (!token) {
    throw new UnauthorizedError('Invalid or expired verification code.');
  }

  if (new Date(token.expires_at).getTime() <= Date.now()) {
    throw new UnauthorizedError('Verification code has expired. Please request a new code.');
  }
  if (Number(token.attempts) >= Number(token.max_attempts)) {
    throw new UnauthorizedError('Too many failed attempts. Please request a new verification code.');
  }

  return { user, token };
}

async function assertOtpMatches(token: ResetTokenRow, code: string): Promise<void> {
  const expectedHash = hashOtp(token.id, code);
  if (timingSafeHexEquals(expectedHash, token.otp_hash)) {
    return;
  }

  const db = getDb();
  const nextAttempts = Number(token.attempts) + 1;
  await db.execute(`UPDATE password_reset_tokens SET attempts = $1 WHERE id = $2`, [
    nextAttempts,
    token.id,
  ]);
  if (nextAttempts >= Number(token.max_attempts)) {
    throw new UnauthorizedError('Too many failed attempts. Please request a new verification code.');
  }
  throw new UnauthorizedError('Invalid or expired verification code.');
}

/**
 * Generates a 6-digit single-use email OTP and emails it via system SMTP or
 * the user's configured encrypted SMTP settings.
 */
export async function requestPasswordReset(input: {
  email: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<{ ok: true; delivery: 'email'; expiresMinutes: number; message: string }> {
  const db = getDb();
  const normalizedEmail = input.email.trim().toLowerCase();
  const genericResponse = {
    ok: true as const,
    delivery: 'email' as const,
    expiresMinutes: OTP_EXPIRY_MINUTES,
    message:
      'If an account matches this email, a 6-digit email verification code has been sent.',
  };

  const user = await db.queryOne<ActiveUserRow>(
    `SELECT id, email, full_name, hashed_password, is_active FROM users WHERE email = $1 AND is_deleted = $2`,
    [normalizedEmail, false]
  );

  const systemSmtp = await hasSystemSmtpConfig();
  if (!user || !parseBoolColumn(user.is_active)) {
    if (!systemSmtp) {
      throw new ValidationError(
        'Universal Email authentication is not configured yet. Sign in and set up Universal Email in Settings -> Password & Email Authentication (or set SMTP_USER & SMTP_PASS in .env).'
      );
    }
    return genericResponse;
  }

  const deliveryStatus = await getEmailAuthDeliveryStatus(user.id);
  if (!deliveryStatus.passwordRecoveryReady) {
    throw new ValidationError(
      'Email authentication is not configured for this account. Configure Universal Email in Settings -> Password & Email Authentication (or set SMTP_USER & SMTP_PASS in .env).'
    );
  }

  const otpCode = String(crypto.randomInt(100000, 1000000));
  const tokenId = uuidv4();
  const otpHash = hashOtp(tokenId, otpCode);
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60_000).toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE password_reset_tokens SET used_at = $1 WHERE user_id = $2 AND used_at IS NULL`,
      [nowIso, user.id]
    );
    await tx.execute(
      `INSERT INTO password_reset_tokens (id, user_id, email, otp_hash, attempts, max_attempts, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [tokenId, user.id, normalizedEmail, otpHash, 0, MAX_OTP_ATTEMPTS, expiresIso]
    );
  });

  const env = getEnv();
  const resetUrl = `${env.FRONTEND_URL.replace(/\/$/, '')}/?mode=reset&email=${encodeURIComponent(normalizedEmail)}&code=${encodeURIComponent(otpCode)}`;

  try {
    const sent = await sendPasswordResetOtpEmail({
      userId: user.id,
      toEmail: normalizedEmail,
      fullName: user.full_name,
      otpCode,
      expiresMinutes: OTP_EXPIRY_MINUTES,
      resetUrl,
    });

    await recordAuditLog({
      userId: user.id,
      action: 'user.password_reset_requested',
      resourceType: 'user',
      resourceId: user.id,
      details: { channel: sent.channel, expiresAt: expiresIso },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    });
  } catch (err) {
    // Invalidate the unsent token so stale codes cannot accumulate
    await db.execute(`UPDATE password_reset_tokens SET used_at = $1 WHERE id = $2`, [
      new Date().toISOString(),
      tokenId,
    ]);
    throw err;
  }

  return genericResponse;
}

export async function verifyPasswordResetCode(input: {
  email: string;
  code: string;
}): Promise<{ valid: true; expiresAt: string }> {
  const { token } = await getLatestValidTokenRow(input.email);
  await assertOtpMatches(token, input.code);
  return { valid: true, expiresAt: token.expires_at };
}

export async function resetPasswordWithCode(input: {
  email: string;
  code: string;
  newPassword: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<{ ok: true; message: string }> {
  const db = getDb();
  const { user, token } = await getLatestValidTokenRow(input.email);
  await assertOtpMatches(token, input.code);

  const newHash = await hashPassword(input.newPassword);
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(`UPDATE users SET hashed_password = $1, updated_at = $2 WHERE id = $3`, [
      newHash,
      nowIso,
      user.id,
    ]);
    await tx.execute(
      `UPDATE password_reset_tokens SET used_at = $1 WHERE user_id = $2 AND used_at IS NULL`,
      [nowIso, user.id]
    );
  });

  await recordAuditLog({
    userId: user.id,
    action: 'user.password_reset_completed',
    resourceType: 'user',
    resourceId: user.id,
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
  });

  return {
    ok: true,
    message: 'Password updated successfully. You can now sign in with your new password.',
  };
}

export async function changeUserPassword(input: {
  userId: string;
  currentPassword: string;
  newPassword: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<{ ok: true; message: string }> {
  if (input.currentPassword === input.newPassword) {
    throw new ValidationError('New password must be different from your current password.');
  }

  const db = getDb();
  const user = await db.queryOne<ActiveUserRow>(
    `SELECT id, email, full_name, hashed_password, is_active FROM users WHERE id = $1 AND is_deleted = $2`,
    [input.userId, false]
  );
  if (!user || !parseBoolColumn(user.is_active)) {
    throw new UnauthorizedError('User account is unavailable.');
  }

  const valid = await verifyPassword(input.currentPassword, String(user.hashed_password));
  if (!valid) {
    throw new UnauthorizedError('Current password is incorrect.');
  }

  const newHash = await hashPassword(input.newPassword);
  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(`UPDATE users SET hashed_password = $1, updated_at = $2 WHERE id = $3`, [
      newHash,
      nowIso,
      user.id,
    ]);
    await tx.execute(
      `UPDATE password_reset_tokens SET used_at = $1 WHERE user_id = $2 AND used_at IS NULL`,
      [nowIso, user.id]
    );
  });

  await recordAuditLog({
    userId: user.id,
    action: 'user.password_changed',
    resourceType: 'user',
    resourceId: user.id,
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
  });

  return { ok: true, message: 'Your password has been updated.' };
}
