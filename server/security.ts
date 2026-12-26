import crypto from 'node:crypto';
import path from 'node:path';
import type { DatabaseState } from './types.ts';

const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const LOCKOUT_THRESHOLD = 5;

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function passwordDigest(password: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { salt: actualSalt, hash: derived };
}

export function passwordMatches(password: string, salt: string, expectedHash: string): boolean {
  const { hash } = passwordDigest(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function resolveStoredDocument(baseDir: string, storedAs: string): string | null {
  if (!storedAs || storedAs.includes('\0')) return null;
  const resolvedBase = path.resolve(baseDir);
  const candidate = path.resolve(resolvedBase, storedAs);
  if (candidate === resolvedBase || !candidate.startsWith(`${resolvedBase}${path.sep}`)) {
    return null;
  }
  return candidate;
}

export function checkLoginLockout(
  state: DatabaseState,
  scope: 'internal' | 'vendor',
  email: string,
): number {
  const norm = email.trim().toLowerCase();
  const now = Date.now();
  const entry = state.loginAttempts.find((a) => a.scope === scope && a.email === norm);
  if (!entry || !entry.lockedUntil || entry.lockedUntil <= now) return 0;
  return Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000));
}

export function recordLoginAttempt(
  state: DatabaseState,
  scope: 'internal' | 'vendor',
  email: string,
  success: boolean,
): void {
  const norm = email.trim().toLowerCase();
  const now = Date.now();
  const cutoff = now - LOCKOUT_WINDOW_MS;
  let entry = state.loginAttempts.find((a) => a.scope === scope && a.email === norm);
  if (!entry) {
    entry = { scope, email: norm, failedTimestamps: [], lockedUntil: null };
    state.loginAttempts.push(entry);
  }
  if (success) {
    entry.failedTimestamps = [];
    entry.lockedUntil = null;
    return;
  }
  entry.failedTimestamps = entry.failedTimestamps.filter((ts) => ts >= cutoff);
  entry.failedTimestamps.push(now);
  if (entry.failedTimestamps.length >= LOCKOUT_THRESHOLD) {
    entry.lockedUntil = now + LOCKOUT_WINDOW_MS;
  }
}
