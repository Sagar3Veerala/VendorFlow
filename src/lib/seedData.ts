import type { VendorDocument, ValidationFinding, RiskLevel, VendorStatus, InvitationStatus } from '../types';

function hoursAgoIso(hours: number): string {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

function daysFromNowIso(days: number): string {
  return new Date(Date.now() + days * 24 * 3600 * 1000).toISOString();
}

export interface SeedVendor {
  id: string;
  invitationId: string;
  submittedAt: string;
  resubmittedAt: string;
  companyName: string;
  contactName: string;
  email: string;
  country: string;
  taxId: string;
  pan: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  ifsc: string;
  address: string;
  documents: VendorDocument[];
  status: VendorStatus;
  risk: RiskLevel;
  findings: ValidationFinding[];
  decisionReason: string;
  reviewer: string;
  reviewNote: string;
  decidedBy: string;
  decidedAt: string;
}

export interface SeedInvitation {
  id: string;
  companyName: string;
  contactName: string;
  contactEmail: string;
  status: InvitationStatus;
  vendorId: string;
  requestType: string;
  requestNote: string;
  expiresAt: string;
}

export interface SeedComment {
  id: string;
  vendorId: string;
  author: string;
  body: string;
}

export interface SeedAudit {
  id: string;
  vendorId: string;
  actor: string;
  action: string;
  details: string;
  eventTime: string;
}

export function buildDemoSeedPack(): {
  vendors: SeedVendor[];
  invitations: SeedInvitation[];
  comments: SeedComment[];
  audit: SeedAudit[];
} {
  const invitations: SeedInvitation[] = [
    {
      id: 'INV-APEX01',
      companyName: 'Apex Industrial Supplies Pvt Ltd',
      contactName: 'Rahul Sharma',
      contactEmail: 'rahul@apex.example',
      status: 'Submitted',
      vendorId: 'VEN-APEX1001',
      requestType: '',
      requestNote: '',
      expiresAt: daysFromNowIso(30),
    },
    {
      id: 'INV-BLUE02',
      companyName: 'Bluepeak Components Pvt Ltd',
      contactName: 'Asha Menon',
      contactEmail: 'asha@bluepeak.example',
      status: 'Submitted',
      vendorId: 'VEN-BLUE1002',
      requestType: '',
      requestNote: '',
      expiresAt: daysFromNowIso(30),
    },
    {
      id: 'INV-CEDA03',
      companyName: 'Cedar Components Pvt Ltd',
      contactName: 'Karan Mehta',
      contactEmail: 'karan@cedar.example',
      status: 'Submitted',
      vendorId: 'VEN-CEDA1003',
      requestType: '',
      requestNote: '',
      expiresAt: daysFromNowIso(30),
    },
    {
      id: 'INV-NRTH04',
      companyName: 'Northstar Industrial Supplies Pvt Ltd',
      contactName: 'Priya Rao',
      contactEmail: 'priya@northstar.example',
      status: 'Submitted',
      vendorId: 'VEN-NRTH1004',
      requestType: '',
      requestNote: '',
      expiresAt: daysFromNowIso(30),
    },
    {
      id: 'INV-DLTA05',
      companyName: 'Delta Fabrication Pvt Ltd',
      contactName: 'Dev Shah',
      contactEmail: 'dev@delta.example',
      status: 'Submitted',
      vendorId: 'VEN-DLTA1005',
      requestType: '',
      requestNote: '',
      expiresAt: daysFromNowIso(30),
    },
    {
      id: 'INV-ORCH06',
      companyName: 'Orchid Systems Pvt Ltd',
      contactName: 'Maya Iyer',
      contactEmail: 'maya@orchid.example',
      status: 'Submitted',
      vendorId: 'VEN-ORCH1006',
      requestType: '',
      requestNote: '',
      expiresAt: daysFromNowIso(30),
    },
    {
      id: 'INV-LIVE07',
      companyName: 'Veridian Precision Tools Pvt Ltd',
      contactName: 'Vikram Nair',
      contactEmail: 'vikram@veridian.example',
      status: 'Invited',
      vendorId: '',
      requestType: '',
      requestNote: '',
      expiresAt: daysFromNowIso(6),
    },
  ];

  const vendors: SeedVendor[] = [
    {
      id: 'VEN-APEX1001',
      invitationId: 'INV-APEX01',
      submittedAt: hoursAgoIso(114),
      resubmittedAt: '',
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
          identifiers: {
            taxId: '29QWERT1234Y1Z5',
            pan: 'QWERT1234Y',
            companyName: 'Apex Industrial Supplies Pvt Ltd',
          },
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
          identifiers: {
            accountName: 'Apex Industrial Supplies Pvt Ltd',
            accountNumber: '50100123456789',
            ifsc: 'HDFC0001234',
            bankName: 'HDFC Bank',
          },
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
      decisionReason:
        'All configured format, consistency, duplicate, and document checks passed with low risk.',
      reviewer: 'Automated',
      reviewNote: '',
      decidedBy: 'Automated engine',
      decidedAt: hoursAgoIso(114),
    },
    {
      id: 'VEN-BLUE1002',
      invitationId: 'INV-BLUE02',
      submittedAt: hoursAgoIso(92),
      resubmittedAt: '',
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
          identifiers: {
            accountName: 'Bluepeak Components Pvt Ltd',
            accountNumber: '60012345678901',
            ifsc: 'SBIN0001234',
          },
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
      reviewNote: '',
      decidedBy: '',
      decidedAt: '',
    },
    {
      id: 'VEN-CEDA1003',
      invitationId: 'INV-CEDA03',
      submittedAt: hoursAgoIso(68),
      resubmittedAt: '',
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
          identifiers: {
            accountName: 'Mismatched Person',
            accountNumber: '72004567890123',
            ifsc: 'ICIC0000456',
          },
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
          finding:
            'Account holder "Mismatched Person" does not match company name "Cedar Components Pvt Ltd".',
          severity: 'High',
        },
      ],
      decisionReason:
        'Rejected automatically due to high-severity check: Bank account name mismatch. Approver may request corrected details.',
      reviewer: 'Approver',
      reviewNote: '',
      decidedBy: 'Automated engine',
      decidedAt: hoursAgoIso(68),
    },
    {
      id: 'VEN-NRTH1004',
      invitationId: 'INV-NRTH04',
      submittedAt: hoursAgoIso(46),
      resubmittedAt: '',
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
          identifiers: {
            accountName: 'Northstar Industrial Supplies Pvt Ltd',
            accountNumber: '88001234567890',
            ifsc: 'UTIB0001234',
          },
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
          finding:
            'Tax ID "29QWERT1234Y1Z5" is already registered to another vendor record (VEN-APEX1001).',
          severity: 'Medium',
        },
      ],
      decisionReason: 'Routed for Approver review: Duplicate tax ID.',
      reviewer: 'Approver',
      reviewNote: '',
      decidedBy: '',
      decidedAt: '',
    },
    {
      id: 'VEN-DLTA1005',
      invitationId: 'INV-DLTA05',
      submittedAt: hoursAgoIso(22),
      resubmittedAt: '',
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
          identifiers: {
            accountName: 'Delta Fabrication Pvt Ltd',
            accountNumber: '99001234567890',
            ifsc: 'HDFC0007890',
          },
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
      decisionReason:
        'Rejected automatically due to high-severity check: GSTIN format. Approver may request corrected details.',
      reviewer: 'Approver',
      reviewNote: '',
      decidedBy: 'Automated engine',
      decidedAt: hoursAgoIso(22),
    },
    {
      id: 'VEN-ORCH1006',
      invitationId: 'INV-ORCH06',
      submittedAt: hoursAgoIso(9),
      resubmittedAt: '',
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
          identifiers: {
            accountName: 'Orchid Systems Pvt Ltd',
            accountNumber: '73001234567890',
            ifsc: 'HDFC0005678',
          },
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
          finding:
            'Form GSTIN (33TUVWX2468Y1Z4) differs from document value (33TUVWX9999Y1Z8).',
          severity: 'Medium',
        },
      ],
      decisionReason:
        'Routed for Approver review: GST registration certificate: GSTIN differs.',
      reviewer: 'Approver',
      reviewNote: '',
      decidedBy: '',
      decidedAt: '',
    },
  ];

  const comments: SeedComment[] = [
    {
      id: 'CMT-1001',
      vendorId: 'VEN-BLUE1002',
      author: 'System seed (Approver)',
      body: 'GST and bank proof look clean. Waiting for the Certificate of Incorporation before approving.',
    },
    {
      id: 'CMT-1002',
      vendorId: 'VEN-NRTH1004',
      author: 'System seed (Approver)',
      body: 'Confirm whether Northstar is a subsidiary sharing the same GSTIN as Apex Industrial Supplies.',
    },
  ];

  const audit: SeedAudit[] = [
    {
      id: 'AUD-SEED01',
      vendorId: 'VEN-APEX1001',
      actor: 'rahul@apex.example',
      action: 'Submission processed',
      details: 'Approved · Low risk · Assigned to Automated.',
      eventTime: hoursAgoIso(114),
    },
    {
      id: 'AUD-SEED02',
      vendorId: 'VEN-BLUE1002',
      actor: 'asha@bluepeak.example',
      action: 'Submission processed',
      details: 'Pending · Medium risk · Missing Company registration certificate.',
      eventTime: hoursAgoIso(92),
    },
    {
      id: 'AUD-SEED03',
      vendorId: 'VEN-CEDA1003',
      actor: 'karan@cedar.example',
      action: 'Submission processed',
      details: 'Rejected · High risk · Bank account name mismatch.',
      eventTime: hoursAgoIso(68),
    },
    {
      id: 'AUD-SEED04',
      vendorId: 'VEN-NRTH1004',
      actor: 'priya@northstar.example',
      action: 'Submission processed',
      details: 'Pending · Medium risk · Duplicate tax ID.',
      eventTime: hoursAgoIso(46),
    },
    {
      id: 'AUD-SEED05',
      vendorId: 'VEN-DLTA1005',
      actor: 'dev@delta.example',
      action: 'Submission processed',
      details: 'Rejected · High risk · GSTIN format.',
      eventTime: hoursAgoIso(22),
    },
    {
      id: 'AUD-SEED06',
      vendorId: 'VEN-ORCH1006',
      actor: 'maya@orchid.example',
      action: 'Submission processed',
      details: 'Pending · Medium risk · GST registration certificate: GSTIN differs.',
      eventTime: hoursAgoIso(9),
    },
  ];

  return { vendors, invitations, comments, audit };
}
