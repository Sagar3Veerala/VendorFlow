import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  UPLOADS_DIR,
  addAudit,
  createSession,
  deleteSession,
  getDb,
  getSession,
  hasActiveAdmin,
  saveDb,
} from './server/store.ts';
import {
  checkLoginLockout,
  formatActor,
  generateRawToken,
  hashToken,
  makeId,
  passwordDigest,
  passwordMatches,
  recordLoginAttempt,
  resolveStoredDocument,
  sanitizeFilename,
  sanitizeInternalUser,
} from './server/security.ts';
import {
  clean,
  compareDocumentsAgainstForm,
  isValidEmail,
  isValidGstin,
  gstinChecksumValid,
  isValidIfsc,
  isValidPan,
  namesMatch,
  routeRole,
  validateVendor,
} from './server/validation.ts';
import {
  buildInvitationTemplate,
  buildRegistrationTemplate,
  parseInvitationWorkbook,
  parseRegistrationPrefill,
} from './server/excel.ts';
import { extractDocumentFields, generateReviewBrief } from './server/gemini.ts';
import { sendEmail } from './server/mailer.ts';
import { extractDocumentOffline } from './server/pdfFallback.ts';
import type {
  InternalRole,
  InternalUser,
  Invitation,
  VendorDocument,
  VendorFormInput,
  VendorRecord,
} from './server/types.ts';

const PORT = Number(process.env.PORT || 3000);
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_DOC_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/jpg']);

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
});

interface AuthedRequest extends Request {
  sessionToken?: string;
  internalUser?: InternalUser;
  vendorAccountId?: string;
  vendorInvitation?: Invitation;
}

function getBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

function requireInternal(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = getBearerToken(req);
  const session = getSession(token);
  if (!session || session.kind !== 'internal') {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const state = getDb();
  const user = state.internalUsers.find((u) => u.id === session.userId && u.status === 'Active');
  if (!user) {
    deleteSession(token);
    res.status(401).json({ error: 'Session expired or account inactive.' });
    return;
  }
  req.sessionToken = token;
  req.internalUser = user;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.internalUser || req.internalUser.role !== 'Admin') {
    res.status(403).json({ error: 'Admin access is required for this action.' });
    return;
  }
  next();
}

function findActiveInvitationByToken(rawToken: string): Invitation | null {
  if (!rawToken) return null;
  const state = getDb();
  const tokenHash = hashToken(rawToken);
  const invite = state.invitations.find((inv) => inv.tokenHash === tokenHash);
  if (!invite) return null;
  if (invite.status === 'Revoked') return null;
  if (invite.status !== 'Submitted' && new Date(invite.expiresAt).getTime() < Date.now()) {
    return null;
  }
  return invite;
}

function resolveVendorContext(req: AuthedRequest): {
  invitation: Invitation | null;
  vendorEmail: string;
  isAccount: boolean;
} {
  const state = getDb();
  const token = getBearerToken(req);
  const session = getSession(token);
  if (session && session.kind === 'vendor') {
    const account = state.vendorAccounts.find((a) => a.id === session.userId);
    if (account) {
      const inv = state.invitations.find(
        (i) => i.id === account.invitationId && i.status !== 'Revoked',
      );
      if (inv) {
        return { invitation: inv, vendorEmail: account.email, isAccount: true };
      }
    }
  }
  const rawInvite =
    String(req.headers['x-invite-token'] || req.query.token || '').trim();
  if (rawInvite) {
    const inv = findActiveInvitationByToken(rawInvite);
    if (inv) {
      return { invitation: inv, vendorEmail: inv.contactEmail, isAccount: false };
    }
  }
  return { invitation: null, vendorEmail: '', isAccount: false };
}

function requireVendorAccess(req: AuthedRequest, res: Response, next: NextFunction): void {
  const ctx = resolveVendorContext(req);
  if (!ctx.invitation) {
    res.status(401).json({ error: 'Valid vendor session or invitation link is required.' });
    return;
  }
  req.vendorInvitation = ctx.invitation;
  next();
}

function baseUrlFromReq(req: Request): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && configured.startsWith('http')) return configured;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
  return `${proto}://${host}`;
}

function isAllowedUpload(file: Express.Multer.File): boolean {
  const mime = (file.mimetype || '').toLowerCase();
  const ext = path.extname(file.originalname || '').toLowerCase();
  return ALLOWED_DOC_MIMES.has(mime) || ['.pdf', '.png', '.jpg', '.jpeg'].includes(ext);
}

function sanitizeVendorForVendorView(vendor: VendorRecord | undefined) {
  if (!vendor) return null;
  const publicStatus =
    vendor.status === 'Approved'
      ? 'Approved'
      : vendor.status === 'Pending'
        ? 'Under review'
        : 'Not approved';
  return {
    id: vendor.id,
    createdAt: vendor.createdAt,
    updatedAt: vendor.updatedAt,
    companyName: vendor.companyName,
    contactName: vendor.contactName,
    email: vendor.email,
    country: vendor.country,
    taxId: vendor.taxId,
    pan: vendor.pan,
    bankName: vendor.bankName,
    accountName: vendor.accountName,
    accountNumber: vendor.accountNumber,
    ifsc: vendor.ifsc,
    address: vendor.address,
    publicStatus,
    documents: vendor.documents.map((d) => ({
      id: d.id,
      category: d.category,
      type: d.type,
      filename: d.filename,
      size: d.size,
      hasFile: Boolean(d.storedAs),
    })),
  };
}

function findActiveInvitationByEmail(email: string): Invitation | null {
  const normalized = email.trim().toLowerCase();
  const state = getDb();
  return (
    state.invitations.find(
      (i) =>
        i.contactEmail.toLowerCase() === normalized &&
        i.status !== 'Revoked' &&
        (i.status === 'Submitted' || new Date(i.expiresAt).getTime() > Date.now()),
    ) || null
  );
}

async function createVendorInviteRecord(
  req: Request,
  company: string,
  contact: string,
  email: string,
  actor: string,
) {
  const state = getDb();
  const rawToken = generateRawToken();
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
  const id = makeId('INV');
  const invite: Invitation = {
    id,
    companyName: company.trim(),
    contactName: contact.trim(),
    contactEmail: email.trim().toLowerCase(),
    tokenHash: hashToken(rawToken),
    createdAt: nowIso,
    expiresAt: expiresIso,
    status: 'Invited',
    vendorId: null,
    requestNote: null,
    requestType: null,
  };
  const link = `${baseUrlFromReq(req)}/?invite=${encodeURIComponent(rawToken)}`;
  const emailBody = `Hello ${invite.contactName},\n\nYou have been invited to complete vendor registration for ${invite.companyName}.\n\nOpen your secure VendorFlow link:\n${link}\n\nThis link expires in 7 days.\n\nRegards,\nProcurement Team`;
  const mail = await sendEmail(invite.contactEmail, 'Vendor registration invitation', emailBody);

  state.invitations.unshift(invite);
  addAudit(
    state,
    id,
    actor,
    'Vendor invited',
    `Invitation created for ${invite.companyName} (${invite.contactEmail}); emailSent=${mail.sent}.`,
  );
  saveDb(state);

  return {
    id,
    companyName: invite.companyName,
    contactName: invite.contactName,
    email: invite.contactEmail,
    expiresAt: expiresIso,
    status: invite.status,
    link,
    emailBody,
    emailSent: mail.sent,
    emailNote: mail.note,
  };
}

async function startServer() {
  getDb(); // Initialize & seed once on boot

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // --- Bootstrap & status ---
  app.get('/api/bootstrap/status', (_req, res) => {
    const state = getDb();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      hasActiveAdmin: hasActiveAdmin(state),
      strictGstinChecksum: state.settings.strictGstinChecksum,
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.post('/api/bootstrap/claim', (req, res) => {
    const state = getDb();
    if (hasActiveAdmin(state)) {
      res.status(409).json({ error: 'An active Admin account already exists. Please sign in.' });
      return;
    }
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!name || !isValidEmail(email)) {
      res.status(400).json({ error: 'Enter your name and a valid work email.' });
      return;
    }
    if (password.length < 12) {
      res.status(400).json({ error: 'Choose a password with at least 12 characters.' });
      return;
    }
    if (state.internalUsers.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'A user with this email already exists.' });
      return;
    }

    const { salt, hash } = passwordDigest(password);
    const id = makeId('USR');
    const nowIso = new Date().toISOString();
    const user: InternalUser = {
      id,
      name,
      email,
      role: 'Admin',
      status: 'Active',
      passwordSalt: salt,
      passwordHash: hash,
      inviteTokenHash: null,
      inviteExpiresAt: null,
      resetTokenHash: null,
      resetExpiresAt: null,
      createdAt: nowIso,
      lastLogin: nowIso,
    };
    state.internalUsers.push(user);
    addAudit(state, `USER:${id}`, email, 'Initial Admin created', 'Workspace claimed via first-run Admin setup.');
    saveDb(state);

    const token = createSession('internal', id);
    res.status(201).json({ token, user: sanitizeInternalUser(user) });
  });

  // --- Auth endpoints ---
  app.post('/api/auth/internal/login', (req, res) => {
    const state = getDb();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    const lockSeconds = checkLoginLockout(state, 'internal', email);
    if (lockSeconds > 0) {
      const minutes = Math.max(1, Math.ceil(lockSeconds / 60));
      res.status(429).json({
        error: `Too many failed sign-in attempts. Please wait about ${minutes} minute(s) before trying again.`,
      });
      return;
    }

    const user = state.internalUsers.find(
      (u) => u.email.toLowerCase() === email && u.status === 'Active',
    );
    if (!user || !passwordMatches(password, user.passwordSalt, user.passwordHash)) {
      recordLoginAttempt(state, 'internal', email, false);
      saveDb(state);
      res.status(401).json({ error: 'Email or password is incorrect.' });
      return;
    }

    recordLoginAttempt(state, 'internal', email, true);
    user.lastLogin = new Date().toISOString();
    saveDb(state);

    const token = createSession('internal', user.id);
    res.json({ token, user: sanitizeInternalUser(user) });
  });

  app.post('/api/auth/logout', (req, res) => {
    deleteSession(getBearerToken(req));
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req: AuthedRequest, res) => {
    const token = getBearerToken(req);
    const session = getSession(token);
    if (!session) {
      res.status(401).json({ error: 'Not signed in.' });
      return;
    }
    const state = getDb();
    if (session.kind === 'internal') {
      const user = state.internalUsers.find((u) => u.id === session.userId && u.status === 'Active');
      if (!user) {
        deleteSession(token);
        res.status(401).json({ error: 'Not signed in.' });
        return;
      }
      res.json({ kind: 'internal', user: sanitizeInternalUser(user) });
      return;
    }
    const account = state.vendorAccounts.find((a) => a.id === session.userId);
    if (!account) {
      deleteSession(token);
      res.status(401).json({ error: 'Not signed in.' });
      return;
    }
    const invite = state.invitations.find((i) => i.id === account.invitationId) || null;
    const draft = invite ? state.vendorDrafts.find((d) => d.invitationId === invite.id) || null : null;
    const vendor = invite?.vendorId ? state.vendors.find((v) => v.id === invite.vendorId) : undefined;
    res.json({
      kind: 'vendor',
      vendorAccount: { id: account.id, name: account.name, email: account.email },
      invitation: invite
        ? {
            id: invite.id,
            companyName: invite.companyName,
            contactName: invite.contactName,
            contactEmail: invite.contactEmail,
            status: invite.status,
            requestType: invite.requestType,
            requestNote: invite.requestNote,
            vendorId: invite.vendorId,
          }
        : null,
      draft: draft ? { updatedAt: draft.updatedAt, data: draft.data } : null,
      submittedVendor: sanitizeVendorForVendorView(vendor),
    });
  });

  app.post('/api/auth/staff/activate', (req, res) => {
    const state = getDb();
    const rawToken = String(req.body?.token || '').trim();
    const password = String(req.body?.password || '');
    if (!rawToken || password.length < 12) {
      res.status(400).json({ error: 'Provide a valid activation link and a password with at least 12 characters.' });
      return;
    }
    const tokenHash = hashToken(rawToken);
    const user = state.internalUsers.find(
      (u) =>
        u.inviteTokenHash === tokenHash &&
        u.status === 'Invited' &&
        u.inviteExpiresAt &&
        new Date(u.inviteExpiresAt).getTime() > Date.now(),
    );
    if (!user) {
      res.status(400).json({ error: 'This activation link is invalid, expired, or already used.' });
      return;
    }
    const { salt, hash } = passwordDigest(password);
    user.status = 'Active';
    user.passwordSalt = salt;
    user.passwordHash = hash;
    user.inviteTokenHash = null;
    user.inviteExpiresAt = null;
    addAudit(state, `USER:${user.id}`, user.email, 'Internal account activated', 'Password set from one-time activation link.');
    saveDb(state);
    res.json({ ok: true, email: user.email, role: user.role });
  });

  app.get('/api/auth/staff/invite-info', (req, res) => {
    const state = getDb();
    const rawToken = String(req.query.token || '').trim();
    if (!rawToken) {
      res.status(400).json({ error: 'Missing token.' });
      return;
    }
    const user = state.internalUsers.find(
      (u) =>
        u.inviteTokenHash === hashToken(rawToken) &&
        u.status === 'Invited' &&
        u.inviteExpiresAt &&
        new Date(u.inviteExpiresAt).getTime() > Date.now(),
    );
    if (!user) {
      res.status(404).json({ error: 'This activation link is invalid, expired, or already used.' });
      return;
    }
    res.json({ name: user.name, email: user.email, role: user.role });
  });

  app.get('/api/auth/staff/reset-info', (req, res) => {
    const state = getDb();
    const rawToken = String(req.query.token || '').trim();
    if (!rawToken) {
      res.status(400).json({ error: 'Missing token.' });
      return;
    }
    const user = state.internalUsers.find(
      (u) =>
        u.resetTokenHash === hashToken(rawToken) &&
        u.resetExpiresAt &&
        new Date(u.resetExpiresAt).getTime() > Date.now(),
    );
    if (!user) {
      res.status(404).json({ error: 'This password reset link is invalid, expired, or already used.' });
      return;
    }
    res.json({ name: user.name, email: user.email });
  });

  app.post('/api/auth/staff/reset', (req, res) => {
    const state = getDb();
    const rawToken = String(req.body?.token || '').trim();
    const password = String(req.body?.password || '');
    if (!rawToken || password.length < 12) {
      res.status(400).json({ error: 'Choose a password with at least 12 characters.' });
      return;
    }
    const user = state.internalUsers.find(
      (u) =>
        u.resetTokenHash === hashToken(rawToken) &&
        u.resetExpiresAt &&
        new Date(u.resetExpiresAt).getTime() > Date.now(),
    );
    if (!user) {
      res.status(400).json({ error: 'This password reset link is invalid, expired, or already used.' });
      return;
    }
    const { salt, hash } = passwordDigest(password);
    user.passwordSalt = salt;
    user.passwordHash = hash;
    user.resetTokenHash = null;
    user.resetExpiresAt = null;
    addAudit(state, `USER:${user.id}`, user.email, 'Password reset completed', 'Password updated via one-time reset link.');
    saveDb(state);
    res.json({ ok: true, email: user.email });
  });

  // --- Public Vendor Portal Auth ---
  app.post('/api/auth/vendor/signup', (req, res) => {
    const state = getDb();
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!name || !isValidEmail(email)) {
      res.status(400).json({ error: 'Enter your name and a valid email address.' });
      return;
    }
    if (password.length < 12) {
      res.status(400).json({ error: 'Choose a password with at least 12 characters.' });
      return;
    }
    if (state.vendorAccounts.some((a) => a.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'An account already exists for this email. Use Sign in instead.' });
      return;
    }

    const accountId = makeId('VACT');
    const invitationId = makeId('INV');
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + 3650 * 24 * 3600 * 1000).toISOString();
    const { salt, hash } = passwordDigest(password);

    state.invitations.unshift({
      id: invitationId,
      companyName: '',
      contactName: name,
      contactEmail: email,
      tokenHash: hashToken(generateRawToken()),
      createdAt: nowIso,
      expiresAt: expiresIso,
      status: 'Invited',
      vendorId: null,
      requestNote: null,
      requestType: null,
    });
    state.vendorAccounts.push({
      id: accountId,
      name,
      email,
      passwordSalt: salt,
      passwordHash: hash,
      invitationId,
      createdAt: nowIso,
    });
    addAudit(state, invitationId, email, 'Vendor account created', 'Self-registration via the universal vendor portal.');
    saveDb(state);

    const token = createSession('vendor', accountId);
    res.status(201).json({
      token,
      vendorAccount: { id: accountId, name, email },
    });
  });

  app.post('/api/auth/vendor/login', (req, res) => {
    const state = getDb();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    const lockSeconds = checkLoginLockout(state, 'vendor', email);
    if (lockSeconds > 0) {
      const minutes = Math.max(1, Math.ceil(lockSeconds / 60));
      res.status(429).json({
        error: `Too many failed attempts. Please wait about ${minutes} minute(s) before trying again.`,
      });
      return;
    }

    const account = state.vendorAccounts.find((a) => a.email.toLowerCase() === email);
    if (!account || !passwordMatches(password, account.passwordSalt, account.passwordHash)) {
      recordLoginAttempt(state, 'vendor', email, false);
      saveDb(state);
      res.status(401).json({ error: 'Email or password is incorrect.' });
      return;
    }

    recordLoginAttempt(state, 'vendor', email, true);
    saveDb(state);
    const token = createSession('vendor', account.id);
    res.json({
      token,
      vendorAccount: { id: account.id, name: account.name, email: account.email },
    });
  });

  app.get('/api/invite/lookup', (req, res) => {
    const rawToken = String(req.query.token || '').trim();
    const invite = findActiveInvitationByToken(rawToken);
    if (!invite) {
      res.status(404).json({ error: 'This invitation link is invalid, expired, or revoked.' });
      return;
    }
    const state = getDb();
    const draft = state.vendorDrafts.find((d) => d.invitationId === invite.id) || null;
    const vendor = invite.vendorId ? state.vendors.find((v) => v.id === invite.vendorId) : undefined;
    res.json({
      invitation: {
        id: invite.id,
        companyName: invite.companyName,
        contactName: invite.contactName,
        contactEmail: invite.contactEmail,
        status: invite.status,
        expiresAt: invite.expiresAt,
        requestType: invite.requestType,
        requestNote: invite.requestNote,
        vendorId: invite.vendorId,
      },
      draft: draft ? { updatedAt: draft.updatedAt, data: draft.data } : null,
      submittedVendor: sanitizeVendorForVendorView(vendor),
    });
  });

  // --- Vendor Excel & AI Extraction routes ---
  app.get('/api/excel/registration-template', async (_req, res) => {
    const buf = await buildRegistrationTemplate();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="vendor_registration_template.xlsx"');
    res.send(buf);
  });

  app.post(
    '/api/excel/registration-prefill',
    requireVendorAccess,
    uploadMemory.single('file'),
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Upload a completed .xlsx template.' });
        return;
      }
      try {
        const prefill = await parseRegistrationPrefill(req.file.buffer);
        res.json({ prefill });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Could not parse workbook.' });
      }
    },
  );

  app.post(
    '/api/ai/extract',
    requireVendorAccess,
    uploadMemory.array('files', 5),
    async (req, res) => {
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Upload at least one PDF, PNG, or JPG document.' });
        return;
      }
      const results = [];
      for (const file of files) {
        if (!isAllowedUpload(file)) {
          res.status(400).json({ error: `Unsupported file type for "${file.originalname}". Use PDF, PNG, or JPG.` });
          return;
        }
        try {
          if (process.env.GEMINI_API_KEY) {
            const extracted = await extractDocumentFields(
              file.buffer,
              file.mimetype,
              file.originalname,
            );
            results.push({ filename: file.originalname, extractedBy: 'gemini', ...extracted });
          } else {
            const offline = extractDocumentOffline(file.buffer, file.originalname);
            if (!offline) {
              res.status(502).json({
                error: 'GEMINI_API_KEY is not configured and no readable text was found in this file (offline fallback supports text-based PDFs only).',
              });
              return;
            }
            results.push({ filename: file.originalname, extractedBy: 'pdf-fallback', ...offline });
          }
        } catch (err) {
          const offline = extractDocumentOffline(file.buffer, file.originalname);
          if (offline) {
            results.push({ filename: file.originalname, extractedBy: 'pdf-fallback', ...offline });
          } else {
            res.status(502).json({
              error: err instanceof Error ? err.message : 'Document extraction failed.',
            });
            return;
          }
        }
      }
      res.json({ results });
    },
  );

  app.post('/api/vendor/draft', requireVendorAccess, (req: AuthedRequest, res) => {
    const state = getDb();
    const invite = req.vendorInvitation!;
    const data = req.body?.data || {};
    const nowIso = new Date().toISOString();
    const existingIdx = state.vendorDrafts.findIndex((d) => d.invitationId === invite.id);
    const payload = {
      invitationId: invite.id,
      updatedAt: nowIso,
      data: {
        companyName: String(data.companyName || ''),
        contactName: String(data.contactName || ''),
        country: String(data.country || 'India'),
        taxId: String(data.taxId || ''),
        pan: String(data.pan || ''),
        bankName: String(data.bankName || ''),
        accountName: String(data.accountName || ''),
        accountNumber: String(data.accountNumber || ''),
        ifsc: String(data.ifsc || ''),
        address: String(data.address || ''),
      },
    };
    if (existingIdx >= 0) {
      state.vendorDrafts[existingIdx] = payload;
    } else {
      state.vendorDrafts.push(payload);
    }
    saveDb(state);
    res.json({ updatedAt: nowIso });
  });

  app.post(
    '/api/vendor/submit',
    requireVendorAccess,
    uploadMemory.fields([
      { name: 'gst', maxCount: 1 },
      { name: 'bank', maxCount: 1 },
      { name: 'company', maxCount: 1 },
    ]),
    async (req: AuthedRequest, res) => {
      const state = getDb();
      const invite = req.vendorInvitation!;
      const body = req.body || {};

      const form: VendorFormInput = {
        companyName: String(body.companyName || '').trim(),
        contactName: String(body.contactName || '').trim(),
        email: invite.contactEmail.trim().toLowerCase(),
        country: String(body.country || 'India').trim(),
        taxId: String(body.taxId || '').trim(),
        pan: String(body.pan || '').trim(),
        bankName: String(body.bankName || '').trim(),
        accountName: String(body.accountName || '').trim(),
        accountNumber: String(body.accountNumber || '').trim(),
        ifsc: String(body.ifsc || '').trim(),
        address: String(body.address || '').trim(),
      };

      const required: Array<[string, string]> = [
        ['Registered company name', form.companyName],
        ['Contact person', form.contactName],
        ['Country', form.country],
        ['Tax registration ID', form.taxId],
        ['Registered address', form.address],
        ['Bank name', form.bankName],
        ['Account holder name', form.accountName],
        ['Account number', form.accountNumber],
      ];
      const missing = required.filter(([, val]) => !val).map(([label]) => label);
      if (missing.length > 0) {
        res.status(400).json({ error: `Complete required fields: ${missing.join(', ')}.` });
        return;
      }

      const isUpdate = invite.status === 'Action requested' && Boolean(invite.vendorId);
      const vendorId = isUpdate && invite.vendorId ? invite.vendorId : makeId('VEN');
      const existingVendor = isUpdate
        ? state.vendors.find((v) => v.id === vendorId)
        : undefined;

      const uploadedMap = (req.files || {}) as Record<string, Express.Multer.File[]>;
      const docs: VendorDocument[] = existingVendor ? [...existingVendor.documents] : [];
      const categories: Array<{ key: 'gst' | 'bank' | 'company'; label: string }> = [
        { key: 'gst', label: 'GST registration certificate' },
        { key: 'bank', label: 'Bank proof' },
        { key: 'company', label: 'Company registration certificate' },
      ];

      for (const cat of categories) {
        const fileArr = uploadedMap[cat.key];
        if (!fileArr || fileArr.length === 0) continue;
        const file = fileArr[0];
        if (!isAllowedUpload(file)) {
          res.status(400).json({ error: `Unsupported file type for ${cat.label}. Use PDF, PNG, or JPG.` });
          return;
        }
        const safeName = sanitizeFilename(file.originalname);
        const relPath = path.join(vendorId, `${cat.key}_${Date.now()}_${safeName}`);
        const absPath = resolveStoredDocument(UPLOADS_DIR, relPath);
        if (!absPath) {
          res.status(400).json({ error: 'Invalid upload filename.' });
          return;
        }
        fs.mkdirSync(path.dirname(absPath), { recursive: true });
        fs.writeFileSync(absPath, file.buffer);

        let identifiers: Record<string, string | undefined> = {};
        let confidence: Record<string, 'high' | 'medium' | 'low'> | undefined;
        let flags: string[] | undefined;
        let readNote = 'Document saved. Automatic extraction not configured.';
        let extractedBy: 'gemini' | 'pdf-fallback' | 'none' = 'none';

        const applyOfflineFallback = (reasonPrefix?: string) => {
          const offline = extractDocumentOffline(file.buffer, safeName);
          if (!offline) return false;
          identifiers = {
            companyName: offline.companyName,
            taxId: offline.taxId,
            pan: offline.pan,
            bankName: offline.bankName,
            accountName: offline.accountName,
            accountNumber: offline.accountNumber,
            ifsc: offline.ifsc,
            address: offline.address,
          };
          confidence = offline.confidence;
          flags = offline.flags;
          readNote = reasonPrefix ? `${reasonPrefix} ${offline.summary}` : offline.summary;
          extractedBy = 'pdf-fallback';
          return true;
        };

        if (process.env.GEMINI_API_KEY) {
          try {
            const extracted = await extractDocumentFields(file.buffer, file.mimetype, safeName);
            identifiers = {
              companyName: extracted.companyName,
              taxId: extracted.taxId,
              pan: extracted.pan,
              bankName: extracted.bankName,
              accountName: extracted.accountName,
              accountNumber: extracted.accountNumber,
              ifsc: extracted.ifsc,
              address: extracted.address,
            };
            confidence = extracted.confidence;
            flags = extracted.flags;
            readNote = extracted.summary;
            extractedBy = 'gemini';
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'error';
            if (!applyOfflineFallback(`Gemini unavailable (${msg});`)) {
              readNote = `Uploaded safely; AI reading unavailable (${msg}). Routed for review.`;
            }
          }
        } else {
          applyOfflineFallback();
        }

        const newDoc: VendorDocument = {
          id: makeId('DOC'),
          category: cat.key,
          type: cat.label,
          filename: file.originalname,
          mimeType: file.mimetype || 'application/octet-stream',
          size: file.size,
          storedAs: relPath,
          readNote,
          extractedBy,
          identifiers,
          confidence,
          flags,
        };
        const prevIdx = docs.findIndex((d) => d.category === cat.key);
        if (prevIdx >= 0) {
          docs[prevIdx] = newDoc;
        } else {
          docs.push(newDoc);
        }
      }

      const existingTaxIds = new Set(
        state.vendors
          .filter((v) => v.id !== vendorId)
          .map((v) => clean(v.taxId))
          .filter(Boolean),
      );
      const docFindings = compareDocumentsAgainstForm(form, docs);
      const verdict = validateVendor(
        form,
        existingTaxIds,
        docFindings,
        state.settings.strictGstinChecksum,
      );
      const reviewer = routeRole(verdict.status, verdict.risk);
      const nowIso = new Date().toISOString();

      const record: VendorRecord = {
        ...form,
        id: vendorId,
        createdAt: existingVendor ? existingVendor.createdAt : nowIso,
        updatedAt: existingVendor ? nowIso : null,
        documents: docs,
        status: verdict.status,
        risk: verdict.risk,
        findings: verdict.findings,
        decisionReason: verdict.reason,
        reviewer,
        reviewNote: existingVendor ? existingVendor.reviewNote : null,
        decidedBy: verdict.status === 'Pending' ? null : 'Automated engine',
        decidedAt: verdict.status === 'Pending' ? null : nowIso,
      };

      const vIdx = state.vendors.findIndex((v) => v.id === vendorId);
      if (vIdx >= 0) {
        state.vendors[vIdx] = record;
      } else {
        state.vendors.unshift(record);
      }

      invite.status = 'Submitted';
      invite.vendorId = vendorId;
      invite.requestNote = null;
      invite.requestType = null;
      state.vendorDrafts = state.vendorDrafts.filter((d) => d.invitationId !== invite.id);

      addAudit(
        state,
        vendorId,
        form.email,
        isUpdate ? 'Registration updated' : 'Submission processed',
        `${verdict.status} · ${verdict.risk} risk · Assigned to ${reviewer}.`,
      );
      if (reviewer !== 'Automated') {
        const approvers = state.internalUsers.filter((u) => u.role === 'Approver' && u.status === 'Active');
        for (const approver of approvers) {
          const mail = await sendEmail(
            approver.email,
            `VendorFlow review needed: ${form.companyName}`,
            `A vendor submission needs your attention.\n\nCompany: ${form.companyName}\nReference: ${vendorId}\nStatus: ${verdict.status}\nRisk: ${verdict.risk}\nReason: ${verdict.reason}\n\nOpen VendorFlow: ${baseUrlFromReq(req)}\n`,
          );
          addAudit(
            state,
            vendorId,
            'VendorFlow system',
            mail.sent ? 'Approver notification sent' : 'Approver email not sent',
            `Recipient: ${approver.email}; ${mail.note}`,
          );
        }
      }
      saveDb(state);

      res.status(201).json({
        vendor: sanitizeVendorForVendorView(record),
      });
    },
  );

  // --- Safe document download (internal OR owning vendor) ---
  app.get('/api/documents/:vendorId/:docId', (req: AuthedRequest, res) => {
    const state = getDb();
    const { vendorId, docId } = req.params;
    const vendor = state.vendors.find((v) => v.id === vendorId);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found.' });
      return;
    }

    const token = getBearerToken(req);
    const session = getSession(token);
    let authorized = false;

    if (session?.kind === 'internal') {
      const user = state.internalUsers.find((u) => u.id === session.userId && u.status === 'Active');
      authorized = Boolean(user);
    } else {
      const ctx = resolveVendorContext(req);
      if (ctx.invitation && ctx.invitation.vendorId === vendorId) {
        authorized = true;
      }
    }

    if (!authorized) {
      res.status(401).json({ error: 'Unauthorized document access.' });
      return;
    }

    const doc = vendor.documents.find((d) => d.id === docId);
    if (!doc || !doc.storedAs) {
      res.status(404).json({ error: 'No stored file is attached for this demo fixture.' });
      return;
    }

    const absPath = resolveStoredDocument(UPLOADS_DIR, doc.storedAs);
    if (!absPath || !fs.existsSync(absPath)) {
      res.status(404).json({ error: 'Stored file could not be located.' });
      return;
    }

    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${sanitizeFilename(doc.filename)}"`);
    fs.createReadStream(absPath).pipe(res);
  });

  // --- Internal Dashboard & Records ---
  app.get('/api/dashboard', requireInternal, (_req, res) => {
    const state = getDb();
    const total = state.vendors.length;
    const approved = state.vendors.filter((v) => v.status === 'Approved').length;
    const pending = state.vendors.filter((v) => v.status === 'Pending').length;
    const rejected = state.vendors.filter((v) => v.status === 'Rejected').length;
    const activeInvites = state.invitations.filter(
      (i) => i.status === 'Invited' || i.status === 'Action requested',
    ).length;

    const pendingAges = state.vendors
      .filter((v) => v.status === 'Pending')
      .map((v) => ({
        id: v.id,
        companyName: v.companyName,
        risk: v.risk,
        createdAt: v.createdAt,
        reason: v.findings[0]?.check || 'Review required',
        hoursOpen: Math.max(0, Math.round((Date.now() - new Date(v.createdAt).getTime()) / 3600000)),
      }))
      .sort((a, b) => b.hoursOpen - a.hoursOpen);

    const recentActivity = state.audit.slice(0, 6).map((evt) => {
      const v = state.vendors.find((item) => item.id === evt.vendorId);
      return {
        ...evt,
        companyName: v?.companyName || evt.vendorId,
        vendorStatus: v?.status || null,
      };
    });

    res.json({
      counts: { total, approved, pending, rejected, activeInvites },
      pendingAges,
      recentActivity,
    });
  });

  app.get('/api/vendors', requireInternal, (req, res) => {
    const state = getDb();
    const search = String(req.query.search || '').trim().toLowerCase();
    const status = String(req.query.status || 'All');
    const risk = String(req.query.risk || 'All');

    const items = state.vendors
      .filter((v) => {
        if (status !== 'All' && v.status !== status) return false;
        if (risk !== 'All' && v.risk !== risk) return false;
        if (search) {
          const hay = `${v.id} ${v.companyName} ${v.email} ${v.taxId} ${v.contactName}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    res.json({ vendors: items });
  });

  app.get('/api/vendors/:id', requireInternal, (req, res) => {
    const state = getDb();
    const vendor = state.vendors.find((v) => v.id === req.params.id);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor record not found.' });
      return;
    }
    const comments = state.vendorComments
      .filter((c) => c.vendorId === vendor.id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const linkedInviteIds = new Set(
      state.invitations.filter((i) => i.vendorId === vendor.id).map((i) => i.id),
    );
    const history = state.audit
      .filter((a) => a.vendorId === vendor.id || linkedInviteIds.has(a.vendorId))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    const hasLinkedInvite = state.invitations.some((i) => i.vendorId === vendor.id);

    res.json({ vendor, comments, history, hasLinkedInvite });
  });

  app.post('/api/vendors/:id/decision', requireInternal, (req: AuthedRequest, res) => {
    const state = getDb();
    const vendor = state.vendors.find((v) => v.id === req.params.id);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor record not found.' });
      return;
    }
    if (vendor.status !== 'Pending') {
      res.status(400).json({ error: 'Only Pending submissions can receive a review decision.' });
      return;
    }
    const decision = req.body?.decision === 'Approved' ? 'Approved' : req.body?.decision === 'Rejected' ? 'Rejected' : null;
    if (!decision) {
      res.status(400).json({ error: 'Decision must be Approved or Rejected.' });
      return;
    }
    const note = String(req.body?.note || '').trim();
    const actor = formatActor(req.internalUser!);
    const nowIso = new Date().toISOString();

    vendor.status = decision;
    vendor.reviewNote = note || null;
    vendor.decidedBy = actor;
    vendor.decidedAt = nowIso;

    addAudit(
      state,
      vendor.id,
      actor,
      decision === 'Approved' ? 'Approved vendor' : 'Rejected vendor',
      note || `${decision} by reviewer.`,
    );
    saveDb(state);
    res.json({ vendor });
  });

  app.post('/api/vendors/:id/request-update', requireInternal, async (req: AuthedRequest, res) => {
    const state = getDb();
    const vendor = state.vendors.find((v) => v.id === req.params.id);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor record not found.' });
      return;
    }
    if (vendor.status === 'Approved') {
      res.status(400).json({ error: 'Approved vendors do not require an update link.' });
      return;
    }
    const invite = state.invitations.find((i) => i.vendorId === vendor.id);
    if (!invite) {
      res.status(400).json({ error: 'No invitation is linked to this vendor record.' });
      return;
    }
    const requestType = String(req.body?.requestType || 'Details and documents').trim();
    const message = String(req.body?.message || '').trim();
    if (!message) {
      res.status(400).json({ error: 'Enter a message for the vendor before issuing an update link.' });
      return;
    }
    const rawToken = generateRawToken();
    const expiresIso = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    invite.tokenHash = hashToken(rawToken);
    invite.expiresAt = expiresIso;
    invite.status = 'Action requested';
    invite.requestType = requestType;
    invite.requestNote = message;

    const link = `${baseUrlFromReq(req)}/?invite=${encodeURIComponent(rawToken)}`;
    const mail = await sendEmail(
      vendor.email,
      `VendorFlow: update requested for ${vendor.companyName}`,
      `Update requested: ${requestType}\n\n${message}\n\nOpen your secure VendorFlow update form:\n${link}\n\nThis link expires in 7 days.\n`,
    );

    const actor = formatActor(req.internalUser!);
    addAudit(
      state,
      vendor.id,
      actor,
      'Vendor update requested',
      `Invitation ${invite.id} updated (${requestType}) for ${vendor.email}; emailSent=${mail.sent}.`,
    );
    saveDb(state);

    res.json({ link, expiresAt: expiresIso, requestType, email: vendor.email, emailSent: mail.sent, emailNote: mail.note });
  });

  app.post('/api/vendors/:id/comments', requireInternal, (req: AuthedRequest, res) => {
    const state = getDb();
    const vendor = state.vendors.find((v) => v.id === req.params.id);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor record not found.' });
      return;
    }
    const body = String(req.body?.body || '').trim();
    if (!body) {
      res.status(400).json({ error: 'Write a note before posting.' });
      return;
    }
    const actor = formatActor(req.internalUser!);
    const comment = {
      id: makeId('CMT'),
      vendorId: vendor.id,
      author: actor,
      body,
      createdAt: new Date().toISOString(),
    };
    state.vendorComments.unshift(comment);
    addAudit(state, vendor.id, actor, 'Internal comment added', body.slice(0, 220));
    saveDb(state);
    res.status(201).json({ comment });
  });

  app.post('/api/ai/review-brief', requireInternal, async (req, res) => {
    const state = getDb();
    const vendorId = String(req.body?.vendorId || '');
    const vendor = state.vendors.find((v) => v.id === vendorId);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor record not found.' });
      return;
    }
    const comments = state.vendorComments.filter((c) => c.vendorId === vendor.id);
    try {
      const brief = await generateReviewBrief(vendor, comments);
      res.json({ brief });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to generate review brief.',
      });
    }
  });

  app.get('/api/audit', requireInternal, (req, res) => {
    const state = getDb();
    const search = String(req.query.search || '').trim().toLowerCase();
    const action = String(req.query.action || 'All');

    const actions = Array.from(new Set(state.audit.map((a) => a.action))).sort();
    const events = state.audit.filter((evt) => {
      if (action !== 'All' && evt.action !== action) return false;
      if (search) {
        const hay = `${evt.vendorId} ${evt.actor} ${evt.action} ${evt.details}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });
    res.json({ events, actions });
  });

  // --- Admin-only routes: Invitations, Excel, Users, Settings ---
  app.get('/api/invitations', requireInternal, requireAdmin, (req, res) => {
    const state = getDb();
    const publicPortalUrl = `${baseUrlFromReq(req)}/?vendor=1`;
    res.json({
      publicPortalUrl,
      invitations: state.invitations.map((i) => ({
        id: i.id,
        companyName: i.companyName,
        contactName: i.contactName,
        contactEmail: i.contactEmail,
        createdAt: i.createdAt,
        expiresAt: i.expiresAt,
        status: i.status,
        vendorId: i.vendorId,
      })),
    });
  });

  app.post('/api/invitations', requireInternal, requireAdmin, async (req: AuthedRequest, res) => {
    const company = String(req.body?.companyName || '').trim();
    const contact = String(req.body?.contactName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!company || !contact || !isValidEmail(email)) {
      res.status(400).json({ error: 'Enter a company name, contact name, and valid email address.' });
      return;
    }
    const existing = findActiveInvitationByEmail(email);
    if (existing) {
      res.status(409).json({
        error: `An active invitation (${existing.id} · ${existing.status}) already exists for ${email}.`,
      });
      return;
    }
    const created = await createVendorInviteRecord(req, company, contact, email, formatActor(req.internalUser!));
    res.status(201).json({ invitation: created });
  });

  app.post('/api/invitations/:id/resend', requireInternal, requireAdmin, async (req: AuthedRequest, res) => {
    const state = getDb();
    const invite = state.invitations.find((i) => i.id === req.params.id);
    if (!invite || invite.status === 'Submitted' || invite.status === 'Revoked') {
      res.status(400).json({ error: 'Only active pending invitations can be resent.' });
      return;
    }
    const rawToken = generateRawToken();
    invite.tokenHash = hashToken(rawToken);
    invite.expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    const link = `${baseUrlFromReq(req)}/?invite=${encodeURIComponent(rawToken)}`;
    const mail = await sendEmail(
      invite.contactEmail,
      'Reminder: Vendor registration invitation',
      `Hello ${invite.contactName || 'Vendor'},\n\nHere is a refreshed VendorFlow link for ${invite.companyName || 'your registration'}. Use it within 7 days:\n\n${link}\n`,
    );
    addAudit(state, invite.id, formatActor(req.internalUser!), 'Invitation resent', `Fresh 7-day link generated for ${invite.contactEmail}; emailSent=${mail.sent}.`);
    saveDb(state);
    res.json({ link, expiresAt: invite.expiresAt, email: invite.contactEmail, emailSent: mail.sent, emailNote: mail.note });
  });

  app.post('/api/invitations/:id/revoke', requireInternal, requireAdmin, (req: AuthedRequest, res) => {
    const state = getDb();
    const invite = state.invitations.find((i) => i.id === req.params.id);
    if (!invite || invite.status === 'Submitted') {
      res.status(400).json({ error: 'Cannot revoke a submitted invitation.' });
      return;
    }
    invite.status = 'Revoked';
    invite.tokenHash = '';
    addAudit(state, invite.id, formatActor(req.internalUser!), 'Invitation revoked', `Link disabled for ${invite.contactEmail}.`);
    saveDb(state);
    res.json({ ok: true });
  });

  app.get('/api/excel/invite-template', requireInternal, requireAdmin, async (_req, res) => {
    const buf = await buildInvitationTemplate();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="vendorflow_bulk_invitations.xlsx"');
    res.send(buf);
  });

  app.post(
    '/api/excel/invite-preview',
    requireInternal,
    requireAdmin,
    uploadMemory.single('file'),
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Upload an .xlsx invitation workbook.' });
        return;
      }
      try {
        const parsed = await parseInvitationWorkbook(req.file.buffer);
        const rows = parsed.map((row) => ({
          ...row,
          duplicate: Boolean(findActiveInvitationByEmail(row.email)),
        }));
        res.json({ rows });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Could not read workbook.' });
      }
    },
  );

  app.post('/api/invitations/bulk', requireInternal, requireAdmin, async (req: AuthedRequest, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const skipDuplicates = Boolean(req.body?.skipDuplicates);
    const actor = formatActor(req.internalUser!);
    const created = [];

    for (const row of rows) {
      const company = String(row?.company || '').trim();
      const contact = String(row?.contact || '').trim();
      const email = String(row?.email || '').trim().toLowerCase();
      if (!company || !contact || !isValidEmail(email)) continue;
      if (skipDuplicates && findActiveInvitationByEmail(email)) continue;
      created.push(await createVendorInviteRecord(req, company, contact, email, actor));
    }
    res.status(201).json({ created });
  });

  app.get('/api/users', requireInternal, requireAdmin, (_req, res) => {
    const state = getDb();
    res.json({
      users: state.internalUsers
        .map(sanitizeInternalUser)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    });
  });

  app.post('/api/users', requireInternal, requireAdmin, async (req: AuthedRequest, res) => {
    const state = getDb();
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const role: InternalRole = req.body?.role === 'Admin' ? 'Admin' : 'Approver';
    if (!name || !isValidEmail(email)) {
      res.status(400).json({ error: 'Enter an employee name and valid work email.' });
      return;
    }
    if (state.internalUsers.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'A user with this email already exists.' });
      return;
    }
    const rawToken = generateRawToken();
    const id = makeId('USR');
    const expiresIso = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    const user: InternalUser = {
      id,
      name,
      email,
      role,
      status: 'Invited',
      passwordSalt: null,
      passwordHash: null,
      inviteTokenHash: hashToken(rawToken),
      inviteExpiresAt: expiresIso,
      resetTokenHash: null,
      resetExpiresAt: null,
      createdAt: new Date().toISOString(),
      lastLogin: null,
    };
    const activationLink = `${baseUrlFromReq(req)}/?staff_invite=${encodeURIComponent(rawToken)}`;
    const mail = await sendEmail(
      email,
      'Your VendorFlow account invitation',
      `Hello ${name},\n\nYou have been invited to VendorFlow as an ${role}. Use this link within 7 days to set your password:\n\n${activationLink}\n`,
    );
    state.internalUsers.unshift(user);
    addAudit(state, `USER:${id}`, formatActor(req.internalUser!), 'Internal user invited', `${email} assigned role ${role}; emailSent=${mail.sent}.`);
    saveDb(state);

    res.status(201).json({
      user: sanitizeInternalUser(user),
      activationLink,
      expiresAt: expiresIso,
      emailSent: mail.sent,
      emailNote: mail.note,
    });
  });

  app.patch('/api/users/:id', requireInternal, requireAdmin, (req: AuthedRequest, res) => {
    const state = getDb();
    const target = state.internalUsers.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const isSelf = target.id === req.internalUser!.id;
    const name = String(req.body?.name ?? target.name).trim();
    if (!name) {
      res.status(400).json({ error: 'Employee name cannot be empty.' });
      return;
    }
    target.name = name;
    if (!isSelf) {
      if (req.body?.role === 'Admin' || req.body?.role === 'Approver') {
        target.role = req.body.role;
      }
      if (target.status !== 'Invited' && (req.body?.status === 'Active' || req.body?.status === 'Inactive')) {
        target.status = req.body.status;
      }
    }
    addAudit(
      state,
      `USER:${target.id}`,
      formatActor(req.internalUser!),
      'Internal user updated',
      `Name: ${target.name}; Role: ${target.role}; Status: ${target.status}.`,
    );
    saveDb(state);
    res.json({ user: sanitizeInternalUser(target) });
  });

  app.post('/api/users/:id/resend-invite', requireInternal, requireAdmin, async (req: AuthedRequest, res) => {
    const state = getDb();
    const target = state.internalUsers.find((u) => u.id === req.params.id);
    if (!target || target.status !== 'Invited') {
      res.status(400).json({ error: 'Only pending invited users can receive a new activation link.' });
      return;
    }
    const rawToken = generateRawToken();
    target.inviteTokenHash = hashToken(rawToken);
    target.inviteExpiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    const activationLink = `${baseUrlFromReq(req)}/?staff_invite=${encodeURIComponent(rawToken)}`;
    const mail = await sendEmail(
      target.email,
      'VendorFlow account activation reminder',
      `Hello ${target.name},\n\nYour VendorFlow ${target.role} account is waiting for activation. Set your password within 7 days:\n\n${activationLink}\n`,
    );
    addAudit(state, `USER:${target.id}`, formatActor(req.internalUser!), 'Staff invite resent', `Fresh activation link for ${target.email}; emailSent=${mail.sent}.`);
    saveDb(state);
    res.json({ activationLink, expiresAt: target.inviteExpiresAt, emailSent: mail.sent, emailNote: mail.note });
  });

  app.post('/api/users/:id/reset-password', requireInternal, requireAdmin, async (req: AuthedRequest, res) => {
    const state = getDb();
    const target = state.internalUsers.find((u) => u.id === req.params.id);
    if (!target || target.status !== 'Active') {
      res.status(400).json({ error: 'Password reset links can only be issued for active accounts.' });
      return;
    }
    const rawToken = generateRawToken();
    target.resetTokenHash = hashToken(rawToken);
    target.resetExpiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const resetLink = `${baseUrlFromReq(req)}/?reset_password=${encodeURIComponent(rawToken)}`;
    const mail = await sendEmail(
      target.email,
      'VendorFlow password reset link',
      `Hello ${target.name},\n\nUse this secure link within 24 hours to reset your VendorFlow password:\n\n${resetLink}\n`,
    );
    addAudit(state, `USER:${target.id}`, formatActor(req.internalUser!), 'Password reset issued', `24h reset link created for ${target.email}; emailSent=${mail.sent}.`);
    saveDb(state);
    res.json({ resetLink, expiresAt: target.resetExpiresAt, emailSent: mail.sent, emailNote: mail.note });
  });

  app.patch('/api/settings', requireInternal, requireAdmin, (req: AuthedRequest, res) => {
    const state = getDb();
    if (typeof req.body?.strictGstinChecksum === 'boolean') {
      state.settings.strictGstinChecksum = req.body.strictGstinChecksum;
      addAudit(
        state,
        'SETTINGS',
        formatActor(req.internalUser!),
        'Validation rule updated',
        `Strict GSTIN mod-36 check digit set to ${state.settings.strictGstinChecksum ? 'enabled' : 'disabled'}.`,
      );
      saveDb(state);
    }
    res.json({ settings: state.settings });
  });

  app.post('/api/rules/test', requireInternal, (req, res) => {
    const state = getDb();
    const { companyName = '', accountName = '', gstin = '', pan = '', ifsc = '', strictChecksum } = req.body || {};
    const useStrict = typeof strictChecksum === 'boolean' ? strictChecksum : state.settings.strictGstinChecksum;
    const gstinOk = isValidGstin(gstin);
    const checksumOk = gstinChecksumValid(gstin);
    const panOk = !pan || isValidPan(pan);
    const panMatchesGstin = !pan || !gstinOk || clean(gstin).slice(2, 12) === clean(pan);
    const ifscOk = !ifsc || isValidIfsc(ifsc);
    const nameOk = !companyName || !accountName || namesMatch(companyName, accountName);

    res.json({
      strictChecksum: useStrict,
      gstinFormatValid: gstinOk,
      gstinChecksumValid: checksumOk,
      panValid: panOk,
      panMatchesGstin,
      ifscValid: ifscOk,
      namesMatch: nameOk,
    });
  });

  // --- Vite dev middleware OR static production build ---
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VendorFlow AI server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start VendorFlow AI server:', err);
  process.exit(1);
});
