import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';

interface FirebaseConfigFile {
  projectId: string;
}

interface JwkKey {
  kid: string;
  kty: string;
  alg?: string;
  n?: string;
  e?: string;
}

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

export interface FirebaseAuthedRequest extends Request {
  firebaseUser?: VerifiedFirebaseToken;
}

const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedProjectId: string | null = null;
let cachedKeys: Map<string, crypto.KeyObject> = new Map();
let cacheExpiresAt = 0;

function getProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as FirebaseConfigFile;
  cachedProjectId = parsed.projectId;
  return cachedProjectId;
}

async function getPublicKey(kid: string): Promise<crypto.KeyObject | null> {
  if (Date.now() < cacheExpiresAt && cachedKeys.has(kid)) {
    return cachedKeys.get(kid) || null;
  }

  const res = await fetch(JWKS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public keys (${res.status})`);
  }
  const body = (await res.json()) as { keys?: JwkKey[] };
  const nextKeys = new Map<string, crypto.KeyObject>();
  for (const jwk of body.keys || []) {
    if (jwk.kid && jwk.kty === 'RSA' && jwk.n && jwk.e) {
      const keyObj = crypto.createPublicKey({ key: jwk as unknown as crypto.JsonWebKey, format: 'jwk' });
      nextKeys.set(jwk.kid, keyObj);
    }
  }
  cachedKeys = nextKeys;
  cacheExpiresAt = Date.now() + 55 * 60 * 1000;
  return cachedKeys.get(kid) || null;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const buf = Buffer.from(padded, 'base64');
  return JSON.parse(buf.toString('utf-8')) as T;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseToken> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid authentication token format.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  }>(payloadB64);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token algorithm.');
  }

  const projectId = getProjectId();
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) {
    throw new Error('Token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Token issuer mismatch.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Token missing subject.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Session token has expired. Please sign in again.');
  }
  if (!payload.email) {
    throw new Error('An account with an email address is required.');
  }

  const publicKey = await getPublicKey(header.kid);
  if (!publicKey) {
    throw new Error('Unable to verify authentication key.');
  }

  const sigBuf = Buffer.from(sigB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  if (!verifier.verify(publicKey, sigBuf)) {
    throw new Error('Invalid authentication signature.');
  }

  return {
    uid: payload.sub,
    email: payload.email.toLowerCase(),
    emailVerified: payload.email_verified === true,
    name: payload.name,
  };
}

export async function requireFirebaseAuth(
  req: FirebaseAuthedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sign in to use this feature.' });
    return;
  }
  const token = header.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Sign in to use this feature.' });
    return;
  }
  try {
    req.firebaseUser = await verifyFirebaseIdToken(token);
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Authentication failed.',
    });
  }
}

export async function requireVerifiedFirebaseAuth(
  req: FirebaseAuthedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  await requireFirebaseAuth(req, res, () => {
    if (!req.firebaseUser?.emailVerified) {
      res.status(403).json({
        error: 'A verified email address is required for this staff action.',
      });
      return;
    }
    next();
  });
}
