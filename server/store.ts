import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseState, SessionEntry } from './types.ts';
import { hashToken, makeId, passwordDigest } from './security.ts';
import { isValidEmail } from './validation.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const DB_FILE = path.join(DATA_DIR, 'vendorflow.json');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

function hoursAgoIso(hours: number): string {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

function daysFromNowIso(days: number): string {
  return new Date(Date.now() + days * 24 * 3600 * 1000).toISOString();
}

function createInitialSeed(): DatabaseState {
  const now = Date.now();
  const invApex = 'INV-APEX01';
  const invBluepeak = 'INV-BLUE02';
  const invCedar = 'INV-CEDA03';
  const invNorthstar = 'INV-NRTH04';
  const invDelta = 'INV-DLTA05';
  const invOrchid = 'INV-ORCH06';
  const invPendingInvite = 'INV-LIVE07';

  return {
    internalUsers: [],
    vendorAccounts: [],
    invitations: [
      {
        id: invApex,
        companyName: 'Apex Industrial Supplies Pvt Ltd',
        contactName: 'Rahul Sharma',
        contactEmail: 'rahul@apex.example',
        tokenHash: hashToken(`seed-${invApex}-${now}`),
        createdAt: hoursAgoIso(120),
        expiresAt: daysFromNowIso(30),
        status: 'Submitted',
        vendorId: 'VEN-APEX1001',
        requestNote: null,
        requestType: null,
      },
      {
        id: invBluepeak,
        companyName: 'Bluepeak Components Pvt Ltd',
        contactName: 'Asha Menon',
        contactEmail: 'asha@bluepeak.example',
        tokenHash: hashToken(`seed-${invBluepeak}-${now}`),
        createdAt: hoursAgoIso(98),
        expiresAt: daysFromNowIso(30),
        status: 'Submitted',
        vendorId: 'VEN-BLUE1002',
        requestNote: null,
        requestType: null,
      },
      {
        id: invCedar,
        companyName: 'Cedar Components Pvt Ltd',
        contactName: 'Karan Mehta',
        contactEmail: 'karan@cedar.example',
        tokenHash: hashToken(`seed-${invCedar}-${now}`),
        createdAt: hoursAgoIso(74),
        expiresAt: daysFromNowIso(30),
        status: 'Submitted',
        vendorId: 'VEN-CEDA1003',
        requestNote: null,
        requestType: null,
      },
      {
        id: invNorthstar,
        companyName: 'Northstar Industrial Supplies Pvt Ltd',
        contactName: 'Priya Rao',
        contactEmail: 'priya@northstar.example',
        tokenHash: hashToken(`seed-${invNorthstar}-${now}`),
        createdAt: hoursAgoIso(52),
        expiresAt: daysFromNowIso(30),
        status: 'Submitted',
        vendorId: 'VEN-NRTH1004',
        requestNote: null,
        requestType: null,
      },
      {
        id: invDelta,
        companyName: 'Delta Fabrication Pvt Ltd',
        contactName: 'Dev Shah',
        contactEmail: 'dev@delta.example',
        tokenHash: hashToken(`seed-${invDelta}-${now}`),
        createdAt: hoursAgoIso(28),
        expiresAt: daysFromNowIso(30),
        status: 'Submitted',
        vendorId: 'VEN-DLTA1005',
        requestNote: null,
        requestType: null,
      },
      {
        id: invOrchid,
        companyName: 'Orchid Systems Pvt Ltd',
        contactName: 'Maya Iyer',
        contactEmail: 'maya@orchid.example',
        tokenHash: hashToken(`seed-${invOrchid}-${now}`),
        createdAt: hoursAgoIso(14),
        expiresAt: daysFromNowIso(30),
        status: 'Submitted',
        vendorId: 'VEN-ORCH1006',
        requestNote: null,
        requestType: null,
      },
      {
        id: invPendingInvite,
        companyName: 'Veridian Precision Tools Pvt Ltd',
        contactName: 'Vikram Nair',
        contactEmail: 'vikram@veridian.example',
        tokenHash: hashToken(`seed-${invPendingInvite}-${now}`),
        createdAt: hoursAgoIso(18),
        expiresAt: daysFromNowIso(6),
        status: 'Invited',
        vendorId: null,
        requestNote: null,
        requestType: null,
      },
    ],
    vendorDrafts: [],
    vendors: [
      {
        id: 'VEN-APEX1001',
        createdAt: hoursAgoIso(114),
        updatedAt: null,
        companyName: 'Apex Industrial Supplies Pvt Ltd',
        contactName: 'Rahul Sharma',
        email: 'rahul@apex.example',
        country: 'India',
        taxId: '29QWERT1234Y1Z5',
        pan: 'QWERT1234Y',
        bankName: 'HDFC Bank',
        accountName: 'Apex Industrial Supplies Pvt Ltd',
        accountNumber: '50100123456789',
        ifsc: 'HDFC0001234',
        address: '24 Demo Industrial Layout, Bengaluru, Karnataka, 560001',
        documents: [
          {
            id: 'DOC-1',
            category: 'gst',
            type: 'GST registration certificate',
            filename: 'gst_registration_certificate.pdf',
            mimeType: 'application/pdf',
            size: 148200,
            storedAs: null,
            readNote: 'Verified identifier match (seeded demo fixture)',
            extractedBy: 'gemini',
            identifiers: { taxId: '29QWERT1234Y1Z5', pan: 'QWERT1234Y', companyName: 'Apex Industrial Supplies Pvt Ltd' },
            confidence: { taxId: 'high', pan: 'high', companyName: 'high' },
          },
          {
            id: 'DOC-2',
            category: 'bank',
            type: 'Bank proof',
            filename: 'bank_proof.pdf',
            mimeType: 'application/pdf',
            size: 96400,
            storedAs: null,
            readNote: 'Account holder, number, and IFSC matched',
            extractedBy: 'gemini',
            identifiers: { accountName: 'Apex Industrial Supplies Pvt Ltd', accountNumber: '50100123456789', ifsc: 'HDFC0001234', bankName: 'HDFC Bank' },
            confidence: { accountName: 'high', accountNumber: 'high', ifsc: 'high' },
          },
          {
            id: 'DOC-3',
            category: 'company',
            type: 'Company registration certificate',
            filename: 'company_registration_certificate.pdf',
            mimeType: 'application/pdf',
            size: 214500,
            storedAs: null,
            readNote: 'Registered legal name matched',
            extractedBy: 'gemini',
            identifiers: { companyName: 'Apex Industrial Supplies Pvt Ltd' },
            confidence: { companyName: 'high' },
          },
        ],
        status: 'Approved',
        risk: 'Low',
        findings: [],
        decisionReason: 'All configured format, consistency, duplicate, and document checks passed with low risk.',
        reviewer: 'Automated',
        reviewNote: null,
        decidedBy: 'Automated engine',
        decidedAt: hoursAgoIso(114),
      },
      {
        id: 'VEN-BLUE1002',
        createdAt: hoursAgoIso(92),
        updatedAt: null,
        companyName: 'Bluepeak Components Pvt Ltd',
        contactName: 'Asha Menon',
        email: 'asha@bluepeak.example',
        country: 'India',
        taxId: '27ASDFG5678H1Z2',
        pan: 'ASDFG5678H',
        bankName: 'State Bank of India',
        accountName: 'Bluepeak Components Pvt Ltd',
        accountNumber: '60012345678901',
        ifsc: 'SBIN0001234',
        address: '18 Demo Park, Pune, Maharashtra, 411001',
        documents: [
          {
            id: 'DOC-4',
            category: 'gst',
            type: 'GST registration certificate',
            filename: 'gst_registration_certificate.pdf',
            mimeType: 'application/pdf',
            size: 132100,
            storedAs: null,
            readNote: 'GSTIN and PAN matched',
            extractedBy: 'gemini',
            identifiers: { taxId: '27ASDFG5678H1Z2', pan: 'ASDFG5678H' },
            confidence: { taxId: 'high', pan: 'high' },
          },
          {
            id: 'DOC-5',
            category: 'bank',
            type: 'Bank proof',
            filename: 'bank_proof.pdf',
            mimeType: 'application/pdf',
            size: 108200,
            storedAs: null,
            readNote: 'Bank details matched',
            extractedBy: 'gemini',
            identifiers: { accountName: 'Bluepeak Components Pvt Ltd', accountNumber: '60012345678901', ifsc: 'SBIN0001234' },
            confidence: { accountName: 'high', accountNumber: 'high', ifsc: 'high' },
          },
        ],
        status: 'Pending',
        risk: 'Medium',
        findings: [
          {
            check: 'Missing Company registration certificate',
            finding: 'Company registration certificate was not uploaded with this submission.',
            severity: 'Medium',
          },
        ],
        decisionReason: 'Routed for Approver review: Missing Company registration certificate.',
        reviewer: 'Approver',
        reviewNote: null,
        decidedBy: null,
        decidedAt: null,
      },
      {
        id: 'VEN-CEDA1003',
        createdAt: hoursAgoIso(68),
        updatedAt: null,
        companyName: 'Cedar Components Pvt Ltd',
        contactName: 'Karan Mehta',
        email: 'karan@cedar.example',
        country: 'India',
        taxId: '24ZXCVB4321N1Z9',
        pan: 'ZXCVB4321N',
        bankName: 'ICICI Bank',
        accountName: 'Mismatched Person',
        accountNumber: '72004567890123',
        ifsc: 'ICIC0000456',
        address: '7 Demo Estate, Ahmedabad, Gujarat, 380001',
        documents: [
          {
            id: 'DOC-6',
            category: 'gst',
            type: 'GST registration certificate',
            filename: 'gst_registration_certificate.pdf',
            mimeType: 'application/pdf',
            size: 144000,
            storedAs: null,
            readNote: 'GSTIN and PAN matched',
            extractedBy: 'gemini',
            identifiers: { taxId: '24ZXCVB4321N1Z9', pan: 'ZXCVB4321N' },
            confidence: { taxId: 'high', pan: 'high' },
          },
          {
            id: 'DOC-7',
            category: 'bank',
            type: 'Bank proof',
            filename: 'bank_proof.pdf',
            mimeType: 'application/pdf',
            size: 112000,
            storedAs: null,
            readNote: 'Account holder mismatch flagged',
            extractedBy: 'gemini',
            identifiers: { accountName: 'Mismatched Person', accountNumber: '72004567890123', ifsc: 'ICIC0000456' },
            confidence: { accountName: 'high', accountNumber: 'high', ifsc: 'high' },
            flags: ['Beneficiary name does not match legal entity'],
          },
          {
            id: 'DOC-8',
            category: 'company',
            type: 'Company registration certificate',
            filename: 'company_registration_certificate.pdf',
            mimeType: 'application/pdf',
            size: 198400,
            storedAs: null,
            readNote: 'Company name matched',
            extractedBy: 'gemini',
            identifiers: { companyName: 'Cedar Components Pvt Ltd' },
            confidence: { companyName: 'high' },
          },
        ],
        status: 'Rejected',
        risk: 'High',
        findings: [
          {
            check: 'Bank account name mismatch',
            finding: 'Account holder "Mismatched Person" does not match company name "Cedar Components Pvt Ltd".',
            severity: 'High',
          },
        ],
        decisionReason: 'Rejected automatically due to high-severity check: Bank account name mismatch. Approver may request corrected details.',
        reviewer: 'Approver',
        reviewNote: null,
        decidedBy: 'Automated engine',
        decidedAt: hoursAgoIso(68),
      },
      {
        id: 'VEN-NRTH1004',
        createdAt: hoursAgoIso(46),
        updatedAt: null,
        companyName: 'Northstar Industrial Supplies Pvt Ltd',
        contactName: 'Priya Rao',
        email: 'priya@northstar.example',
        country: 'India',
        taxId: '29QWERT1234Y1Z5',
        pan: 'QWERT1234Y',
        bankName: 'Axis Bank',
        accountName: 'Northstar Industrial Supplies Pvt Ltd',
        accountNumber: '88001234567890',
        ifsc: 'UTIB0001234',
        address: '12 Demo Trade Centre, Chennai, Tamil Nadu, 600001',
        documents: [
          {
            id: 'DOC-9',
            category: 'gst',
            type: 'GST registration certificate',
            filename: 'gst_registration_certificate.pdf',
            mimeType: 'application/pdf',
            size: 129800,
            storedAs: null,
            readNote: 'Duplicate GSTIN detected against VEN-APEX1001',
            extractedBy: 'gemini',
            identifiers: { taxId: '29QWERT1234Y1Z5', pan: 'QWERT1234Y' },
            confidence: { taxId: 'high', pan: 'high' },
          },
          {
            id: 'DOC-10',
            category: 'bank',
            type: 'Bank proof',
            filename: 'bank_proof.pdf',
            mimeType: 'application/pdf',
            size: 101500,
            storedAs: null,
            readNote: 'Bank details matched',
            extractedBy: 'gemini',
            identifiers: { accountName: 'Northstar Industrial Supplies Pvt Ltd', accountNumber: '88001234567890', ifsc: 'UTIB0001234' },
            confidence: { accountName: 'high', accountNumber: 'high', ifsc: 'high' },
          },
          {
            id: 'DOC-11',
            category: 'company',
            type: 'Company registration certificate',
            filename: 'company_registration_certificate.pdf',
            mimeType: 'application/pdf',
            size: 204100,
            storedAs: null,
            readNote: 'Company name matched',
            extractedBy: 'gemini',
            identifiers: { companyName: 'Northstar Industrial Supplies Pvt Ltd' },
            confidence: { companyName: 'high' },
          },
        ],
        status: 'Pending',
        risk: 'Medium',
        findings: [
          {
            check: 'Duplicate tax ID',
            finding: 'Tax ID "29QWERT1234Y1Z5" is already registered to another vendor record (VEN-APEX1001).',
            severity: 'Medium',
          },
        ],
        decisionReason: 'Routed for Approver review: Duplicate tax ID.',
        reviewer: 'Approver',
        reviewNote: null,
        decidedBy: null,
        decidedAt: null,
      },
      {
        id: 'VEN-DLTA1005',
        createdAt: hoursAgoIso(22),
        updatedAt: null,
        companyName: 'Delta Fabrication Pvt Ltd',
        contactName: 'Dev Shah',
        email: 'dev@delta.example',
        country: 'India',
        taxId: '29INVALID',
        pan: 'NOPQR2468S',
        bankName: 'HDFC Bank',
        accountName: 'Delta Fabrication Pvt Ltd',
        accountNumber: '99001234567890',
        ifsc: 'HDFC0007890',
        address: '9 Demo Works, Jaipur, Rajasthan, 302001',
        documents: [
          {
            id: 'DOC-12',
            category: 'gst',
            type: 'GST registration certificate',
            filename: 'gst_registration_certificate.pdf',
            mimeType: 'application/pdf',
            size: 118400,
            storedAs: null,
            readNote: 'Invalid GSTIN format detected',
            extractedBy: 'gemini',
            identifiers: { taxId: '29INVALID', pan: 'NOPQR2468S' },
            confidence: { taxId: 'low', pan: 'high' },
            flags: ['GSTIN does not match 15-character structure'],
          },
          {
            id: 'DOC-13',
            category: 'bank',
            type: 'Bank proof',
            filename: 'bank_proof.pdf',
            mimeType: 'application/pdf',
            size: 98200,
            storedAs: null,
            readNote: 'Bank details matched',
            extractedBy: 'gemini',
            identifiers: { accountName: 'Delta Fabrication Pvt Ltd', accountNumber: '99001234567890', ifsc: 'HDFC0007890' },
            confidence: { accountName: 'high', accountNumber: 'high', ifsc: 'high' },
          },
          {
            id: 'DOC-14',
            category: 'company',
            type: 'Company registration certificate',
            filename: 'company_registration_certificate.pdf',
            mimeType: 'application/pdf',
            size: 186000,
            storedAs: null,
            readNote: 'Company name matched',
            extractedBy: 'gemini',
            identifiers: { companyName: 'Delta Fabrication Pvt Ltd' },
            confidence: { companyName: 'high' },
          },
        ],
        status: 'Rejected',
        risk: 'High',
        findings: [
          {
            check: 'GSTIN format',
            finding: 'Tax ID "29INVALID" does not match the 15-character Indian GSTIN format.',
            severity: 'High',
          },
        ],
        decisionReason: 'Rejected automatically due to high-severity check: GSTIN format. Approver may request corrected details.',
        reviewer: 'Approver',
        reviewNote: null,
        decidedBy: 'Automated engine',
        decidedAt: hoursAgoIso(22),
      },
      {
        id: 'VEN-ORCH1006',
        createdAt: hoursAgoIso(9),
        updatedAt: null,
        companyName: 'Orchid Systems Pvt Ltd',
        contactName: 'Maya Iyer',
        email: 'maya@orchid.example',
        country: 'India',
        taxId: '33TUVWX2468Y1Z4',
        pan: 'TUVWX2468Y',
        bankName: 'HDFC Bank',
        accountName: 'Orchid Systems Pvt Ltd',
        accountNumber: '73001234567890',
        ifsc: 'HDFC0005678',
        address: '5 Demo Plaza, Hyderabad, Telangana, 500001',
        documents: [
          {
            id: 'DOC-15',
            category: 'gst',
            type: 'GST registration certificate',
            filename: 'gst_registration_certificate.pdf',
            mimeType: 'application/pdf',
            size: 139000,
            storedAs: null,
            readNote: 'GSTIN mismatch between form and document',
            extractedBy: 'gemini',
            identifiers: { taxId: '33TUVWX9999Y1Z8', pan: 'TUVWX2468Y' },
            confidence: { taxId: 'medium', pan: 'high' },
            flags: ['Document shows GSTIN 33TUVWX9999Y1Z8'],
          },
          {
            id: 'DOC-16',
            category: 'bank',
            type: 'Bank proof',
            filename: 'bank_proof.pdf',
            mimeType: 'application/pdf',
            size: 94100,
            storedAs: null,
            readNote: 'Bank details matched',
            extractedBy: 'gemini',
            identifiers: { accountName: 'Orchid Systems Pvt Ltd', accountNumber: '73001234567890', ifsc: 'HDFC0005678' },
            confidence: { accountName: 'high', accountNumber: 'high', ifsc: 'high' },
          },
          {
            id: 'DOC-17',
            category: 'company',
            type: 'Company registration certificate',
            filename: 'company_registration_certificate.pdf',
            mimeType: 'application/pdf',
            size: 201300,
            storedAs: null,
            readNote: 'Company name matched',
            extractedBy: 'gemini',
            identifiers: { companyName: 'Orchid Systems Pvt Ltd' },
            confidence: { companyName: 'high' },
          },
        ],
        status: 'Pending',
        risk: 'Medium',
        findings: [
          {
            check: 'GST registration certificate: GSTIN differs',
            finding: 'Form GSTIN (33TUVWX2468Y1Z4) differs from document value (33TUVWX9999Y1Z8).',
            severity: 'Medium',
          },
        ],
        decisionReason: 'Routed for Approver review: GST registration certificate: GSTIN differs.',
        reviewer: 'Approver',
        reviewNote: null,
        decidedBy: null,
        decidedAt: null,
      },
    ],
    vendorComments: [
      {
        id: 'CMT-1001',
        vendorId: 'VEN-BLUE1002',
        author: 'System seed (Approver)',
        body: 'GST and bank proof look clean. Waiting for the Certificate of Incorporation before approving.',
        createdAt: hoursAgoIso(60),
      },
      {
        id: 'CMT-1002',
        vendorId: 'VEN-NRTH1004',
        author: 'System seed (Approver)',
        body: 'Confirm whether Northstar is a subsidiary sharing the same GSTIN as Apex Industrial Supplies.',
        createdAt: hoursAgoIso(24),
      },
    ],
    audit: [
      {
        id: 1,
        vendorId: 'VEN-APEX1001',
        timestamp: hoursAgoIso(114),
        actor: 'rahul@apex.example',
        action: 'Submission processed',
        details: 'Approved · Low risk · Assigned to Automated.',
      },
      {
        id: 2,
        vendorId: 'VEN-BLUE1002',
        timestamp: hoursAgoIso(92),
        actor: 'asha@bluepeak.example',
        action: 'Submission processed',
        details: 'Pending · Medium risk · Missing Company registration certificate.',
      },
      {
        id: 3,
        vendorId: 'VEN-CEDA1003',
        timestamp: hoursAgoIso(68),
        actor: 'karan@cedar.example',
        action: 'Submission processed',
        details: 'Rejected · High risk · Bank account name mismatch.',
      },
      {
        id: 4,
        vendorId: 'VEN-NRTH1004',
        timestamp: hoursAgoIso(46),
        actor: 'priya@northstar.example',
        action: 'Submission processed',
        details: 'Pending · Medium risk · Duplicate tax ID.',
      },
      {
        id: 5,
        vendorId: 'VEN-DLTA1005',
        timestamp: hoursAgoIso(22),
        actor: 'dev@delta.example',
        action: 'Submission processed',
        details: 'Rejected · High risk · GSTIN format.',
      },
      {
        id: 6,
        vendorId: 'VEN-ORCH1006',
        timestamp: hoursAgoIso(9),
        actor: 'maya@orchid.example',
        action: 'Submission processed',
        details: 'Pending · Medium risk · GST registration certificate: GSTIN differs.',
      },
    ],
    loginAttempts: [],
    settings: {
      strictGstinChecksum: process.env.VENDORFLOW_STRICT_GSTIN_CHECKSUM === '1',
    },
    nextAuditId: 7,
  };
}

let cachedState: DatabaseState | null = null;
const sessions = new Map<string, SessionEntry>();

function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export function getDb(): DatabaseState {
  if (cachedState) return cachedState;
  ensureDirs();
  if (fs.existsSync(DB_FILE)) {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    cachedState = JSON.parse(raw) as DatabaseState;
    if (!cachedState.settings) {
      cachedState.settings = { strictGstinChecksum: process.env.VENDORFLOW_STRICT_GSTIN_CHECKSUM === '1' };
    }
    if (!Array.isArray(cachedState.loginAttempts)) cachedState.loginAttempts = [];
    if (!Array.isArray(cachedState.vendorDrafts)) cachedState.vendorDrafts = [];
    if (!Array.isArray(cachedState.vendorComments)) cachedState.vendorComments = [];
  } else {
    cachedState = createInitialSeed();
    saveDb(cachedState);
  }
  bootstrapAdminFromEnv(cachedState);
  return cachedState;
}

export function saveDb(state: DatabaseState): void {
  ensureDirs();
  const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function addAudit(
  state: DatabaseState,
  vendorId: string,
  actor: string,
  action: string,
  details: string,
): void {
  const id = state.nextAuditId || state.audit.length + 1;
  state.nextAuditId = id + 1;
  state.audit.unshift({
    id,
    vendorId,
    timestamp: new Date().toISOString(),
    actor,
    action,
    details,
  });
}

function bootstrapAdminFromEnv(state: DatabaseState): void {
  if (state.internalUsers.length > 0) return;
  const email = (process.env.VENDORFLOW_BOOTSTRAP_ADMIN_EMAIL ?? '').trim().toLowerCase();
  const password = process.env.VENDORFLOW_BOOTSTRAP_ADMIN_PASSWORD ?? '';
  if (!email || !isValidEmail(email) || password.length < 12) return;

  const { salt, hash } = passwordDigest(password);
  const id = makeId('USR');
  state.internalUsers.push({
    id,
    name: 'Workspace Admin',
    email,
    role: 'Admin',
    status: 'Active',
    passwordSalt: salt,
    passwordHash: hash,
    inviteTokenHash: null,
    inviteExpiresAt: null,
    resetTokenHash: null,
    resetExpiresAt: null,
    createdAt: new Date().toISOString(),
    lastLogin: null,
  });
  addAudit(state, `USER:${id}`, email, 'Bootstrap admin created', 'Initial Admin created from environment settings.');
  saveDb(state);
}

export function hasActiveAdmin(state: DatabaseState): boolean {
  return state.internalUsers.some((u) => u.role === 'Admin' && u.status === 'Active');
}

export function createSession(kind: 'internal' | 'vendor', userId: string): string {
  const token = makeId('SES') + '_' + hashToken(`${userId}-${Date.now()}-${Math.random()}`).slice(0, 40);
  const now = Date.now();
  sessions.set(token, {
    token,
    kind,
    userId,
    createdAt: now,
    expiresAt: now + 24 * 60 * 60 * 1000,
  });
  return token;
}

export function getSession(token: string | undefined): SessionEntry | null {
  if (!token) return null;
  const entry = sessions.get(token);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return entry;
}

export function deleteSession(token: string | undefined): void {
  if (token) sessions.delete(token);
}
