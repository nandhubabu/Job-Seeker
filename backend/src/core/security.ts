import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { getEnv } from '../config/env';
import { UnauthorizedError, ValidationError } from './errors';

export const ALLOWED_RESUME_EXTENSIONS = new Set(['.pdf', '.docx', '.txt']);

export interface JwtPayload {
  sub: string;
  email: string;
}

export async function hashPassword(password: string): Promise<string> {
  if (password.length < 8) {
    throw new ValidationError('Password must be at least 8 characters long.');
  }
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(plain: string, hashed: string): Promise<boolean> {
  return bcrypt.compare(plain, hashed);
}

export function signAccessToken(payload: JwtPayload): string {
  const env = getEnv();
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export function verifyAccessToken(token: string): JwtPayload {
  const env = getEnv();
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
    if (!decoded.sub || typeof decoded.sub !== 'string') {
      throw new UnauthorizedError('Invalid authentication token subject');
    }
    return {
      sub: decoded.sub,
      email: typeof decoded.email === 'string' ? decoded.email : '',
    };
  } catch {
    throw new UnauthorizedError('Invalid or expired authentication token');
  }
}

export function sanitizeFilename(filename: string): string {
  const base = path.basename(filename);
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^[._]+/, '');
  return (cleaned || 'upload').slice(0, 180);
}

export function validateResumeFile(filename: string, sizeBytes: number): string {
  const env = getEnv();
  const ext = path.extname(filename).toLowerCase();
  if (!ALLOWED_RESUME_EXTENSIONS.has(ext)) {
    throw new ValidationError(`Unsupported file type '${ext}'. Allowed: PDF, DOCX, TXT.`);
  }
  if (sizeBytes <= 0) {
    throw new ValidationError('Uploaded file is empty.');
  }
  if (sizeBytes > env.maxUploadSizeBytes) {
    throw new ValidationError(`File exceeds maximum allowed size of ${env.MAX_UPLOAD_SIZE_MB} MB.`);
  }
  return ext;
}

export function safeJoinPath(baseDir: string, ...parts: string[]): string {
  const resolvedBase = path.resolve(baseDir);
  const candidate = path.resolve(resolvedBase, ...parts);
  if (candidate !== resolvedBase && !candidate.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new ValidationError('Invalid file path (path traversal blocked).');
  }
  return candidate;
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
  }
  return false;
}

export function validatePublicHttpUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ValidationError('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('Only http and https URLs are allowed.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname === '0.0.0.0' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    isPrivateIp(hostname)
  ) {
    throw new ValidationError('Localhost and private network URLs are not permitted.');
  }

  return parsed.toString();
}

export function maskSecret(secret: string): string {
  if (!secret) return '';
  if (secret.length <= 8) return '****';
  return `${secret.slice(0, 4)}...${secret.slice(-4)}`;
}

function getCipherKey(): Buffer {
  return crypto.createHash('sha256').update(getEnv().JWT_SECRET).digest();
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getCipherKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

export function decryptSecret(payload: string): string {
  if (!payload) return '';
  const parts = payload.split(':');
  if (parts.length !== 3) return '';
  const iv = Buffer.from(parts[0], 'base64');
  const tag = Buffer.from(parts[1], 'base64');
  const enc = Buffer.from(parts[2], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getCipherKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}
