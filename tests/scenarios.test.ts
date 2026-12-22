import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildInvitationTemplate,
  buildRegistrationTemplate,
  parseInvitationWorkbook,
  parseRegistrationPrefill,
} from '../server/excel.ts';
import { isSmtpConfigured, sendEmail } from '../server/mailer.ts';
import { extractDocumentOffline, extractIdentifiersFromText } from '../server/pdfFallback.ts';
import {
  checkLoginLockout,
  hashToken,
  passwordDigest,
  passwordMatches,
  recordLoginAttempt,
  resolveStoredDocument,
} from '../server/security.ts';
import {
  gstinChecksumValid,
  isValidEmail,
  isValidGstin,
  isValidIfsc,
  isValidPan,
  namesMatch,
  routeRole,
  validateVendor,
} from '../server/validation.ts';
import type { DatabaseState, VendorFormInput } from '../server/types.ts';

function baseVendor(overrides: Partial<VendorFormInput> = {}): VendorFormInput {
  return {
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
    ...overrides,
  };
}

function makeSimplePdfBuffer(lines: string[]): Buffer {
  const ops = ['BT', '/F1 12 Tf', '54 748 Td'];
  for (const line of lines) {
    const safe = line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    ops.push(`(${safe}) Tj`, '0 -20 Td');
  }
  ops.push('ET');
  const stream = ops.join('\n');
  return Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n%%EOF\n`,
    'latin1',
  );
}

test('format validators accept valid Indian identifiers and reject invalid ones', () => {
  assert.equal(isValidGstin('29ABCDE1234F1Z5'), true);
  assert.equal(isValidGstin('29INVALID'), false);
  assert.equal(isValidPan('ABCDE1234F'), true);
  assert.equal(isValidPan('INVALID'), false);
  assert.equal(isValidIfsc('HDFC0001234'), true);
  assert.equal(isValidIfsc('HDFC1001234'), false);
  assert.equal(isValidEmail('demo@acme.example'), true);
  assert.equal(isValidEmail('bad-email'), false);
  assert.equal(gstinChecksumValid('27ASDFG5678H1Z2'), true);
  assert.equal(gstinChecksumValid('29QWERT1234Y1Z5'), false);
});

test('validateVendor handles happy path, duplicate, mismatch, PAN/GSTIN, and strict checksum', () => {
  const happy = validateVendor(baseVendor(), new Set(), [], false);
  assert.equal(happy.status, 'Approved');
  assert.equal(happy.risk, 'Low');
  assert.equal(routeRole(happy.status, happy.risk), 'Automated');

  const dup = validateVendor(baseVendor(), new Set(['29QWERT1234Y1Z5']), [], false);
  assert.equal(dup.status, 'Pending');
  assert.equal(dup.risk, 'Medium');
  assert.ok(dup.findings.some((f) => f.check === 'Duplicate tax ID'));

  const bankMismatch = validateVendor(baseVendor({ accountName: 'Mismatched Person' }), new Set(), [], false);
  assert.equal(bankMismatch.status, 'Rejected');
  assert.equal(bankMismatch.risk, 'High');
  assert.ok(bankMismatch.findings.some((f) => f.check === 'Bank account name mismatch'));

  const panMismatch = validateVendor(baseVendor({ pan: 'ABCDE1234F' }), new Set(), [], false);
  assert.equal(panMismatch.status, 'Rejected');
  assert.ok(panMismatch.findings.some((f) => f.check === 'GSTIN/PAN mismatch'));

  const strictCheck = validateVendor(baseVendor(), new Set(), [], true);
  assert.equal(strictCheck.status, 'Pending');
  assert.ok(strictCheck.findings.some((f) => f.check === 'GSTIN check digit'));

  assert.equal(namesMatch('Acme Pvt Ltd', 'Acme Private Limited'), true);
  assert.equal(namesMatch('Cedar Components Pvt Ltd', 'Mismatched Person'), false);
});

test('offline PDF fallback extracts identifiers and skips images', () => {
  const pdf = makeSimplePdfBuffer([
    'GST Registration Certificate',
    'Legal Name: Vertex Logistics Pvt Ltd',
    'GSTIN: 33STUVW7890Q1Z2',
    'PAN: STUVW7890Q',
    'Account Holder Name: Vertex Logistics Pvt Ltd',
    'Account Number: 90112233445566',
    'IFSC: KKBK0001122',
  ]);
  const extracted = extractDocumentOffline(pdf, 'gst_registration_certificate.pdf');
  assert.ok(extracted);
  assert.equal(extracted.documentType, 'GST registration certificate');
  assert.equal(extracted.taxId, '33STUVW7890Q1Z2');
  assert.equal(extracted.pan, 'STUVW7890Q');
  assert.equal(extracted.ifsc, 'KKBK0001122');
  assert.equal(extracted.accountNumber, '90112233445566');
  assert.equal(extracted.companyName, 'Vertex Logistics Pvt Ltd');
  assert.equal(extracted.confidence.taxId, 'high');

  assert.equal(extractDocumentOffline(pdf, 'scan.png'), null);
  const direct = extractIdentifiersFromText('Trade Name: Demo Co\nBeneficiary Name: Demo Co');
  assert.equal(direct.companyName, 'Demo Co');
  assert.equal(direct.accountName, 'Demo Co');
});

test('security helpers: password hashing, token hashing, path traversal, and login lockout', () => {
  const { salt, hash } = passwordDigest('correct-horse-battery-staple');
  assert.equal(passwordMatches('correct-horse-battery-staple', salt, hash), true);
  assert.equal(passwordMatches('wrong-password', salt, hash), false);
  assert.equal(hashToken('sample-token').length, 64);

  assert.equal(resolveStoredDocument('/tmp/uploads', '../../etc/passwd'), null);
  assert.ok(resolveStoredDocument('/tmp/uploads', 'VEN-1/file.pdf'));

  const state: DatabaseState = {
    internalUsers: [],
    vendorAccounts: [],
    invitations: [],
    vendorDrafts: [],
    vendors: [],
    vendorComments: [],
    audit: [],
    loginAttempts: [],
    settings: { strictGstinChecksum: false },
    nextAuditId: 1,
  };
  for (let i = 0; i < 5; i += 1) {
    recordLoginAttempt(state, 'internal', 'user@example.com', false);
  }
  assert.ok(checkLoginLockout(state, 'internal', 'user@example.com') > 0);
  recordLoginAttempt(state, 'internal', 'user@example.com', true);
  assert.equal(checkLoginLockout(state, 'internal', 'user@example.com'), 0);
});

test('Excel invitation and registration template round-trips', async () => {
  const inviteBuf = await buildInvitationTemplate();
  const parsedInvites = await parseInvitationWorkbook(inviteBuf);
  assert.ok(parsedInvites.length >= 1);
  assert.ok(parsedInvites[0].email.includes('@'));

  const regBuf = await buildRegistrationTemplate();
  const parsedReg = await parseRegistrationPrefill(regBuf);
  assert.equal(parsedReg.companyName, 'Acme Industrial Supplies Pvt Ltd');
  assert.equal(parsedReg.taxId, '29ABCDE1234F1Z5');
});

test('SMTP helper falls back cleanly when unconfigured', async () => {
  const prevHost = process.env.VENDORFLOW_SMTP_HOST;
  const prevFrom = process.env.VENDORFLOW_SMTP_FROM;
  delete process.env.VENDORFLOW_SMTP_HOST;
  delete process.env.VENDORFLOW_SMTP_FROM;
  try {
    assert.equal(isSmtpConfigured(), false);
    const result = await sendEmail('test@example.com', 'Subject', 'Body');
    assert.equal(result.sent, false);
    assert.match(result.note, /SMTP is not configured/i);
  } finally {
    if (prevHost !== undefined) process.env.VENDORFLOW_SMTP_HOST = prevHost;
    if (prevFrom !== undefined) process.env.VENDORFLOW_SMTP_FROM = prevFrom;
  }
});
