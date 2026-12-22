import type {
  RiskLevel,
  ValidationFinding,
  VendorDocument,
  VendorFormInput,
  VendorStatus,
} from './types.ts';

export const COUNTRY_OPTIONS = [
  'India',
  'United States',
  'United Kingdom',
  'Singapore',
  'United Arab Emirates',
  'Germany',
  'Other',
];

const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const LEGAL_SUFFIXES = [
  'private limited',
  'pvt ltd',
  'pvt limited',
  'private ltd',
  'limited',
  'ltd',
  'llp',
  'llc',
  'inc',
  'incorporated',
  'corp',
  'corporation',
  'co',
  'company',
  'and co',
];

export function clean(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(String(email ?? '').trim());
}

export function isValidGstin(value: string): boolean {
  return GSTIN_RE.test(clean(value));
}

export function gstinChecksumValid(value: string): boolean {
  const code = clean(value);
  if (!GSTIN_RE.test(code)) return false;
  let total = 0;
  for (let i = 0; i < 14; i += 1) {
    const idx = GSTIN_CHARS.indexOf(code[i]);
    if (idx < 0) return false;
    const factor = i % 2 === 0 ? 1 : 2;
    const product = idx * factor;
    total += Math.floor(product / 36) + (product % 36);
  }
  const checkVal = (36 - (total % 36)) % 36;
  return code[14] === GSTIN_CHARS[checkVal];
}

export function isValidPan(value: string): boolean {
  return PAN_RE.test(clean(value));
}

export function isValidIfsc(value: string): boolean {
  return IFSC_RE.test(clean(value));
}

export function normalizeCompanyName(name: string): string {
  let text = String(name ?? '')
    .toLowerCase()
    .replace(/\bm\s*\/\s*s\.?\b/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let changed = true;
  while (changed) {
    changed = false;
    for (const suffix of LEGAL_SUFFIXES) {
      if (text.endsWith(` ${suffix}`)) {
        text = text.slice(0, -(suffix.length + 1)).trim();
        changed = true;
      } else if (text === suffix) {
        return text;
      }
    }
  }
  return text;
}

export function namesMatch(left: string, right: string): boolean {
  const a = normalizeCompanyName(left);
  const b = normalizeCompanyName(right);
  if (!a || !b) return false;
  if (a === b) return true;
  return a.includes(b) || b.includes(a);
}

export function compareDocumentsAgainstForm(
  data: VendorFormInput,
  docs: VendorDocument[],
): ValidationFinding[] {
  const findings: ValidationFinding[] = [];
  const requiredCategories: Array<{ key: 'gst' | 'bank' | 'company'; label: string }> = [
    { key: 'gst', label: 'GST registration certificate' },
    { key: 'bank', label: 'Bank proof' },
    { key: 'company', label: 'Company registration certificate' },
  ];

  for (const cat of requiredCategories) {
    const doc = docs.find((d) => d.category === cat.key);
    if (!doc) {
      findings.push({
        check: `Missing ${cat.label}`,
        finding: `${cat.label} was not uploaded with this submission.`,
        severity: 'Medium',
      });
      continue;
    }

    const ids = doc.identifiers ?? {};
    const hasExtracted = Object.values(ids).some((v) => Boolean(v && String(v).trim()));
    if (!hasExtracted && doc.extractedBy === 'none') {
      findings.push({
        check: `${cat.label}: unreadable`,
        finding: `${doc.filename} could not be automatically read. Manual review required.`,
        severity: 'Medium',
      });
      continue;
    }

    if (cat.key === 'gst') {
      if (ids.taxId && clean(ids.taxId) !== clean(data.taxId)) {
        findings.push({
          check: `${cat.label}: GSTIN differs`,
          finding: `Form GSTIN (${clean(data.taxId)}) differs from document value (${clean(ids.taxId)}).`,
          severity: 'Medium',
        });
      }
      if (data.pan && ids.pan && clean(ids.pan) !== clean(data.pan)) {
        findings.push({
          check: `${cat.label}: PAN differs`,
          finding: `Form PAN (${clean(data.pan)}) differs from document value (${clean(ids.pan)}).`,
          severity: 'Medium',
        });
      }
    }

    if (cat.key === 'bank') {
      if (ids.accountName && !namesMatch(ids.accountName, data.accountName)) {
        findings.push({
          check: `${cat.label}: account name differs`,
          finding: `Form account holder (${data.accountName}) differs from document (${ids.accountName}).`,
          severity: 'Medium',
        });
      }
      if (ids.accountNumber && clean(ids.accountNumber) !== clean(data.accountNumber)) {
        findings.push({
          check: `${cat.label}: account number differs`,
          finding: `Form account number (${clean(data.accountNumber)}) differs from document (${clean(ids.accountNumber)}).`,
          severity: 'Medium',
        });
      }
      if (data.ifsc && ids.ifsc && clean(ids.ifsc) !== clean(data.ifsc)) {
        findings.push({
          check: `${cat.label}: IFSC differs`,
          finding: `Form IFSC (${clean(data.ifsc)}) differs from document (${clean(ids.ifsc)}).`,
          severity: 'Medium',
        });
      }
    }

    if (cat.key === 'company') {
      if (ids.companyName && !namesMatch(ids.companyName, data.companyName)) {
        findings.push({
          check: `${cat.label}: company name differs`,
          finding: `Form company name (${data.companyName}) differs from document (${ids.companyName}).`,
          severity: 'Medium',
        });
      }
    }
  }

  return findings;
}

export function routeRole(status: VendorStatus, risk: RiskLevel): string {
  if (status === 'Approved' && risk === 'Low') return 'Automated';
  return 'Approver';
}

export function validateVendor(
  data: VendorFormInput,
  existingTaxIds: Set<string>,
  docFindings: ValidationFinding[],
  strictChecksum = false,
): {
  status: VendorStatus;
  risk: RiskLevel;
  findings: ValidationFinding[];
  reason: string;
} {
  const findings: ValidationFinding[] = [];
  const isIndia = data.country.trim().toLowerCase() === 'india';
  const taxClean = clean(data.taxId);
  const panClean = clean(data.pan);
  const ifscClean = clean(data.ifsc);

  if (!isValidEmail(data.email)) {
    findings.push({
      check: 'Email format',
      finding: `Contact email "${data.email}" is not in a valid format.`,
      severity: 'High',
    });
  }

  if (isIndia) {
    if (!isValidGstin(taxClean)) {
      findings.push({
        check: 'GSTIN format',
        finding: `Tax ID "${taxClean || '—'}" does not match the 15-character Indian GSTIN format.`,
        severity: 'High',
      });
    } else if (strictChecksum && !gstinChecksumValid(taxClean)) {
      findings.push({
        check: 'GSTIN check digit',
        finding: `GSTIN "${taxClean}" failed the strict mod-36 check digit verification.`,
        severity: 'Medium',
      });
    }

    if (panClean) {
      if (!isValidPan(panClean)) {
        findings.push({
          check: 'PAN format',
          finding: `PAN "${panClean}" does not match the 10-character Indian PAN format.`,
          severity: 'High',
        });
      } else if (isValidGstin(taxClean) && taxClean.slice(2, 12) !== panClean) {
        findings.push({
          check: 'GSTIN/PAN mismatch',
          finding: `Embedded PAN in GSTIN (${taxClean.slice(2, 12)}) does not match entered PAN (${panClean}).`,
          severity: 'High',
        });
      }
    }

    if (ifscClean && !isValidIfsc(ifscClean)) {
      findings.push({
        check: 'IFSC format',
        finding: `IFSC "${ifscClean}" does not match the 11-character Indian IFSC format.`,
        severity: 'High',
      });
    }
  } else if (!taxClean) {
    findings.push({
      check: 'Tax ID missing',
      finding: 'Tax registration identifier is required.',
      severity: 'High',
    });
  }

  if (taxClean && existingTaxIds.has(taxClean)) {
    findings.push({
      check: 'Duplicate tax ID',
      finding: `Tax ID "${taxClean}" is already registered to another vendor record.`,
      severity: 'Medium',
    });
  }

  if (data.companyName && data.accountName && !namesMatch(data.companyName, data.accountName)) {
    findings.push({
      check: 'Bank account name mismatch',
      finding: `Account holder "${data.accountName}" does not match company name "${data.companyName}".`,
      severity: 'High',
    });
  }

  for (const df of docFindings) {
    findings.push(df);
  }

  const hasHigh = findings.some((f) => f.severity === 'High');
  const hasMedium = findings.some((f) => f.severity === 'Medium');

  if (hasHigh) {
    const firstHigh = findings.find((f) => f.severity === 'High');
    return {
      status: 'Rejected',
      risk: 'High',
      findings,
      reason: `Rejected automatically due to high-severity check: ${firstHigh?.check ?? 'Validation failure'}. Approver may request corrected details.`,
    };
  }
  if (hasMedium) {
    const firstMed = findings.find((f) => f.severity === 'Medium');
    return {
      status: 'Pending',
      risk: 'Medium',
      findings,
      reason: `Routed for Approver review: ${firstMed?.check ?? 'Manual review required'}${findings.length > 1 ? ` (+${findings.length - 1} more)` : ''}.`,
    };
  }

  return {
    status: 'Approved',
    risk: 'Low',
    findings,
    reason: 'All configured format, consistency, duplicate, and document checks passed with low risk.',
  };
}
