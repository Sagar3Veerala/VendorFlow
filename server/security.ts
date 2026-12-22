import crypto from 'node:crypto';
import path from 'node:path';
import type { DatabaseState, SafeInternalUser, InternalUser } from './types.ts';

const PBKDF2_ITERATIONS = 100000;
const PBKDF2_KEYLEN = 32;
const PBKDF2_DIGEST = 'sha256';
const MAX_FAILED_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const LOCKOUT_MS = 5 * 60 * 1000;

export function passwordDigest(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto
    .pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, PBKDF2_KEYLEN, PBKDF2_DIGEST)
    .toString('hex');
  return { salt, hash: derived };
}

export function passwordMatches(
  password: string,
  salt: string | null,
  expectedHash: string | null,
): boolean {
  if (!salt || !expectedHash) return false;
  const candidate = crypto.pbkdf2Sync(
    password,
    salt,
    PBKDF2_ITERATIONS,
    PBKDF2_KEYLEN,
    PBKDF2_DIGEST,
  );
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (candidate.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(candidate, expectedBuf);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateRawToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function sanitizeInternalUser(user: InternalUser): SafeInternalUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
    lastLogin: user.lastLogin,
  };
}

export function formatActor(user: { email: string; role: string }): string {
  return `${user.email} (${user.role})`;
}

export function checkLoginLockout(
  state: DatabaseState,
  scope: 'internal' | 'vendor',
  email: string,
): number {
  const normalized = email.trim().toLowerCase();
  const entry = state.loginAttempts.find(
    (item) => item.scope === scope && item.email === normalized,
  );
  if (!entry || !entry.lockedUntil) return 0;
  const remainingMs = entry.lockedUntil - Date.now();
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

export function recordLoginAttempt(
  state: DatabaseState,
  scope: 'internal' | 'vendor',
  email: string,
  succeeded: boolean,
): void {
  const normalized = email.trim().toLowerCase();
  const now = Date.now();
  let entry = state.loginAttempts.find(
    (item) => item.scope === scope && item.email === normalized,
  );

  if (succeeded) {
    if (entry) {
      entry.failedTimestamps = [];
      entry.lockedUntil = null;
    }
    return;
  }

  if (!entry) {
    entry = { scope, email: normalized, failedTimestamps: [], lockedUntil: null };
    state.loginAttempts.push(entry);
  }

  entry.failedTimestamps = entry.failedTimestamps.filter(
    (ts) => now - ts < ATTEMPT_WINDOW_MS,
  );
  entry.failedTimestamps.push(now);

  if (entry.failedTimestamps.length >= MAX_FAILED_ATTEMPTS) {
    entry.lockedUntil = now + LOCKOUT_MS;
    entry.failedTimestamps = [];
  }
}

export function resolveStoredDocument(
  uploadsDir: string,
  storedAs: string | null | undefined,
): string | null {
  if (!storedAs || typeof storedAs !== 'string') return null;
  if (storedAs.includes('\0')) return null;
  const base = path.resolve(uploadsDir);
  const resolved = path.resolve(base, storedAs);
  if (!resolved.startsWith(base + path.sep)) return null;
  return resolved;
}

export function sanitizeFilename(filename: string): string {
  const base = path.basename(filename || 'document');
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return cleaned.slice(0, 120) || 'document';
}

export function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}
