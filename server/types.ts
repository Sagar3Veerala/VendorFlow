export type InternalRole = 'Admin' | 'Approver';
export type UserStatus = 'Active' | 'Inactive' | 'Invited';
export type VendorStatus = 'Approved' | 'Pending' | 'Rejected';
export type RiskLevel = 'Low' | 'Medium' | 'High';
export type InvitationStatus = 'Invited' | 'Submitted' | 'Action requested' | 'Revoked';
export type SeverityLevel = 'High' | 'Medium' | 'Low';
export type ConfidenceLevel = 'high' | 'medium' | 'low';

export interface InternalUser {
  id: string;
  name: string;
  email: string;
  role: InternalRole;
  status: UserStatus;
  passwordSalt: string | null;
  passwordHash: string | null;
  inviteTokenHash: string | null;
  inviteExpiresAt: string | null;
  resetTokenHash: string | null;
  resetExpiresAt: string | null;
  createdAt: string;
  lastLogin: string | null;
}

export interface SafeInternalUser {
  id: string;
  name: string;
  email: string;
  role: InternalRole;
  status: UserStatus;
  createdAt: string;
  lastLogin: string | null;
}

export interface VendorAccount {
  id: string;
  name: string;
  email: string;
  passwordSalt: string;
  passwordHash: string;
  invitationId: string;
  createdAt: string;
}

export interface Invitation {
  id: string;
  companyName: string;
  contactName: string;
  contactEmail: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  status: InvitationStatus;
  vendorId: string | null;
  requestNote: string | null;
  requestType: string | null;
}

export interface VendorDraft {
  invitationId: string;
  updatedAt: string;
  data: Partial<VendorFormInput>;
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

export interface VendorFormInput {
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
}

export interface VendorRecord extends VendorFormInput {
  id: string;
  createdAt: string;
  updatedAt: string | null;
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

export interface LoginAttempt {
  scope: 'internal' | 'vendor';
  email: string;
  failedTimestamps: number[];
  lockedUntil: number | null;
}

export interface AppSettings {
  strictGstinChecksum: boolean;
}

export interface DatabaseState {
  internalUsers: InternalUser[];
  vendorAccounts: VendorAccount[];
  invitations: Invitation[];
  vendorDrafts: VendorDraft[];
  vendors: VendorRecord[];
  vendorComments: VendorComment[];
  audit: AuditEvent[];
  loginAttempts: LoginAttempt[];
  settings: AppSettings;
  nextAuditId: number;
}

export interface SessionEntry {
  token: string;
  kind: 'internal' | 'vendor';
  userId: string;
  createdAt: number;
  expiresAt: number;
}

export interface ExtractedDocumentResult {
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

export interface ReviewBriefResult {
  summary: string;
  recommendation: 'Approve' | 'Request update' | 'Reject';
  keyChecks: string[];
  emailSubject: string;
  emailBody: string;
}
