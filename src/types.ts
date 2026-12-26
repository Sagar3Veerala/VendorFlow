export type InternalRole = 'Admin' | 'Approver';
export type UserStatus = 'Active' | 'Inactive' | 'Invited';
export type VendorStatus = 'Approved' | 'Pending' | 'Rejected';
export type RiskLevel = 'Low' | 'Medium' | 'High';
export type InvitationStatus = 'Invited' | 'Submitted' | 'Action requested' | 'Revoked';
export type SeverityLevel = 'High' | 'Medium' | 'Low';
export type ConfidenceLevel = 'high' | 'medium' | 'low';

export interface SafeInternalUser {
  id: string;
  name: string;
  email: string;
  role: InternalRole;
  status: UserStatus;
  createdAt: string;
  lastLogin: string | null;
}

export interface VendorAccountInfo {
  id: string;
  name: string;
  email: string;
}

export interface VendorDocument {
  id: string;
  category: 'gst' | 'bank' | 'company';
  type: string;
  filename: string;
  mimeType: string;
  size: number;
  storedAs: string | null;
  readNote: string;
  extractedBy: 'gemini' | 'pdf-fallback' | 'none';
  identifiers: Record<string, string | undefined>;
  confidence?: Record<string, ConfidenceLevel>;
  flags?: string[];
}

export interface ValidationFinding {
  check: string;
  finding: string;
  severity: SeverityLevel;
}

export interface VendorRecord {
  id: string;
  createdAt: string;
  updatedAt: string | null;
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
  reviewNote: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

export interface VendorComment {
  id: string;
  vendorId: string;
  author: string;
  body: string;
  createdAt: string;
}

export interface AuditEvent {
  id: number;
  vendorId: string;
  timestamp: string;
  actor: string;
  action: string;
  details: string;
}

export interface DashboardResponse {
  counts: {
    total: number;
    approved: number;
    pending: number;
    rejected: number;
    activeInvites: number;
  };
  pendingAges: Array<{
    id: string;
    companyName: string;
    risk: RiskLevel;
    createdAt: string;
    reason: string;
    hoursOpen: number;
  }>;
  recentActivity: Array<
    AuditEvent & {
      companyName: string;
      vendorStatus: VendorStatus | null;
    }
  >;
}

export interface InvitationItem {
  id: string;
  companyName: string;
  contactName: string;
  contactEmail: string;
  createdAt: string;
  expiresAt: string;
  status: InvitationStatus;
  vendorId: string | null;
}

export interface VendorPortalInvitation {
  id: string;
  companyName: string;
  contactName: string;
  contactEmail: string;
  status: InvitationStatus;
  requestType: string | null;
  requestNote: string | null;
  vendorId: string | null;
}

export interface VendorFormValues {
  companyName: string;
  contactName: string;
  country: string;
  taxId: string;
  pan: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  ifsc: string;
  address: string;
}

export interface SubmittedVendorView extends VendorFormValues {
  id: string;
  email: string;
  createdAt: string;
  updatedAt: string | null;
  publicStatus: 'Approved' | 'Under review' | 'Not approved';
  documents: Array<{
    id: string;
    category: 'gst' | 'bank' | 'company';
    type: string;
    filename: string;
    size: number;
    hasFile: boolean;
  }>;
}

export interface ExtractedDocItem {
  filename: string;
  documentType: string;
  companyName?: string;
  taxId?: string;
  pan?: string;
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  ifsc?: string;
  address?: string;
  confidence: Record<string, ConfidenceLevel>;
  summary: string;
  flags: string[];
}

export interface ReviewBrief {
  summary: string;
  recommendation: 'Approve' | 'Request update' | 'Reject';
  keyChecks: string[];
  emailSubject: string;
  emailBody: string;
}

export type NavSection =
  | 'overview'
  | 'queue'
  | 'records'
  | 'invite'
  | 'users'
  | 'audit'
  | 'rules';
