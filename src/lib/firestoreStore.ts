import type { User as FirebaseUser } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  OperationType,
  db,
  emailToKey,
  handleFirestoreError,
} from '../firebase';
import { buildDemoSeedPack } from './seedData';
import {
  cleanIdentifier,
  compareDocumentsAgainstForm,
  isValidEmail,
  routeRole,
  validateVendorSubmission,
} from './validation';
import type {
  AuditEvent,
  DashboardResponse,
  InternalRole,
  InvitationItem,
  SafeInternalUser,
  SubmittedVendorView,
  VendorComment,
  VendorDocument,
  VendorFormValues,
  VendorPortalInvitation,
  VendorRecord,
} from '../types';

export type WorkspaceRole = 'Admin' | 'Approver' | 'Vendor';

export interface WorkspaceUserProfile {
  uid: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  status: 'Active' | 'Inactive';
  createdAt: string;
  lastLogin: string | null;
}

export interface StaffDirectoryRow {
  id: string;
  source: 'user' | 'invite';
  name: string;
  email: string;
  role: InternalRole;
  status: 'Active' | 'Inactive' | 'Invited' | 'Revoked';
  createdAt: string;
  lastLogin: string | null;
}

function makeShortId(prefix: string): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `${prefix}-${hex}`;
}

function tsToIso(val: unknown, fallback = ''): string {
  if (!val) return fallback;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return fallback;
}

function formatActor(user: SafeInternalUser): string {
  return `${user.name} (${user.role})`;
}

function sanitizeDocForFirestore(docItem: VendorDocument): Record<string, unknown> {
  const cleanIds: Record<string, string> = {};
  for (const [k, v] of Object.entries(docItem.identifiers || {})) {
    if (typeof v === 'string' && v.trim()) {
      cleanIds[k] = v.trim().slice(0, 300);
    }
  }
  const out: Record<string, unknown> = {
    id: (docItem.id || 'DOC-ITEM').slice(0, 64),
    category: docItem.category,
    type: (docItem.type || 'Document').slice(0, 120),
    filename: (docItem.filename || 'document').slice(0, 200),
    mimeType: (docItem.mimeType || 'application/octet-stream').slice(0, 120),
    size: Math.floor(Math.min(Math.max(0, Number(docItem.size) || 0), 10485760)),
    readNote: (docItem.readNote || '').slice(0, 500),
    extractedBy:
      docItem.extractedBy === 'gemini' || docItem.extractedBy === 'pdf-fallback'
        ? docItem.extractedBy
        : 'none',
    identifiers: cleanIds,
  };
  if (typeof docItem.storedAs === 'string' && docItem.storedAs.trim()) {
    out.storedAs = docItem.storedAs.trim().slice(0, 200);
  }
  if (docItem.confidence && typeof docItem.confidence === 'object') {
    const cleanConfidence: Record<string, string> = {};
    for (const [k, v] of Object.entries(docItem.confidence)) {
      if (v === 'high' || v === 'medium' || v === 'low') {
        cleanConfidence[k] = v;
      }
    }
    if (Object.keys(cleanConfidence).length > 0) {
      out.confidence = cleanConfidence;
    }
  }
  if (Array.isArray(docItem.flags) && docItem.flags.length > 0) {
    out.flags = docItem.flags.slice(0, 10).map((f) => String(f).slice(0, 200));
  }
  return out;
}

function mapVendorDoc(data: Record<string, unknown>): VendorRecord {
  return {
    id: String(data.id || ''),
    createdAt: String(data.submittedAt || tsToIso(data.createdAt)),
    updatedAt: data.resubmittedAt ? String(data.resubmittedAt) : null,
    companyName: String(data.companyName || ''),
    contactName: String(data.contactName || ''),
    email: String(data.email || ''),
    country: String(data.country || 'India'),
    taxId: String(data.taxId || ''),
    pan: String(data.pan || ''),
    bankName: String(data.bankName || ''),
    accountName: String(data.accountName || ''),
    accountNumber: String(data.accountNumber || ''),
    ifsc: String(data.ifsc || ''),
    address: String(data.address || ''),
    documents: Array.isArray(data.documents) ? (data.documents as VendorDocument[]) : [],
    status: (data.status as VendorRecord['status']) || 'Pending',
    risk: (data.risk as VendorRecord['risk']) || 'Medium',
    findings: Array.isArray(data.findings) ? (data.findings as VendorRecord['findings']) : [],
    decisionReason: String(data.decisionReason || ''),
    reviewer: String(data.reviewer || 'Approver'),
    reviewNote: data.reviewNote ? String(data.reviewNote) : null,
    decidedBy: data.decidedBy ? String(data.decidedBy) : null,
    decidedAt: data.decidedAt ? String(data.decidedAt) : null,
  };
}

export function toSubmittedVendorView(vendor: VendorRecord): SubmittedVendorView {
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
      hasFile: false,
    })),
  };
}

// =============================================================================
// Auth Profile Sync + One-Time Guarded Demo Seed
// =============================================================================
export async function syncSignedInUser(fbUser: FirebaseUser): Promise<WorkspaceUserProfile> {
  const uid = fbUser.uid;
  const email = (fbUser.email || '').trim().toLowerCase();
  if (!email) {
    throw new Error('Your Google account did not provide a verified email address.');
  }
  const displayName = (
    fbUser.displayName?.trim() ||
    email.split('@')[0]?.trim() ||
    'Workspace User'
  ).slice(0, 120);
  const isBootstrap = email === BOOTSTRAP_ADMIN_EMAIL && fbUser.emailVerified;
  const inviteKey = emailToKey(email);

  const userRef = doc(db, 'users', uid);
  const inviteRef = doc(db, 'staffInvites', inviteKey);

  let existingUserSnap;
  try {
    existingUserSnap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  let staffInviteSnap = null;
  try {
    staffInviteSnap = await getDoc(inviteRef);
  } catch {
    // No staff invite or unreadable — continue with default Vendor role
  }

  const inviteData = staffInviteSnap?.exists() ? staffInviteSnap.data() : null;
  const hasActiveStaffInvite =
    Boolean(inviteData) &&
    inviteData?.status === 'Invited' &&
    String(inviteData?.email || '').toLowerCase() === email &&
    (inviteData?.role === 'Admin' || inviteData?.role === 'Approver');

  if (!existingUserSnap.exists()) {
    let assignedRole: WorkspaceRole = 'Vendor';
    let assignedName = displayName;
    if (isBootstrap) {
      assignedRole = 'Admin';
    } else if (hasActiveStaffInvite) {
      assignedRole = inviteData!.role as InternalRole;
      if (typeof inviteData!.name === 'string' && inviteData!.name.trim()) {
        assignedName = inviteData!.name.trim().slice(0, 120);
      }
    }

    try {
      await setDoc(userRef, {
        uid,
        name: assignedName,
        email,
        role: assignedRole,
        status: 'Active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastLogin: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
    }

    if (hasActiveStaffInvite) {
      try {
        await updateDoc(inviteRef, {
          status: 'Activated',
          updatedAt: serverTimestamp(),
        });
      } catch (invErr) {
        console.warn('Could not mark staff invite as Activated:', invErr);
      }
    }

    try {
      const auditId = makeShortId('AUD');
      await setDoc(doc(db, 'audit', auditId), {
        vendorId: `USER-${uid.slice(0, 12)}`,
        actorUid: uid,
        actor: email,
        action: assignedRole === 'Vendor' ? 'Vendor account signed in' : 'Workspace staff signed in',
        details: `Profile initialized with role ${assignedRole}.`,
        eventTime: new Date().toISOString(),
        timestamp: serverTimestamp(),
      });
    } catch (audErr) {
      console.warn('Non-fatal initial audit write skipped:', audErr);
    }

    if (assignedRole === 'Admin') {
      try {
        await seedWorkspaceIfNeeded(fbUser);
      } catch (seedErr) {
        console.error('Non-fatal demo seed error on first login:', seedErr);
      }
    }

    const nowIso = new Date().toISOString();
    return {
      uid,
      name: assignedName,
      email,
      role: assignedRole,
      status: 'Active',
      createdAt: nowIso,
      lastLogin: nowIso,
    };
  }

  const data = existingUserSnap.data();
  let currentRole = (data.role as WorkspaceRole) || 'Vendor';
  let currentStatus = (data.status as 'Active' | 'Inactive') || 'Active';
  let currentName = String(data.name || '').trim().slice(0, 120) || displayName;

  // Check if user should upgrade to Bootstrap Admin or newly invited Staff role
  let upgradedRole: WorkspaceRole | null = null;
  let restoreActive = false;
  if (isBootstrap) {
    if (currentRole !== 'Admin') upgradedRole = 'Admin';
    if (currentStatus !== 'Active') restoreActive = true;
  } else if (currentStatus === 'Active' && hasActiveStaffInvite && currentRole === 'Vendor') {
    upgradedRole = inviteData!.role as InternalRole;
    if (typeof inviteData!.name === 'string' && inviteData!.name.trim()) {
      currentName = inviteData!.name.trim().slice(0, 120);
    }
  }

  const batch = writeBatch(db);
  if (upgradedRole || restoreActive) {
    const patch: Record<string, unknown> = {
      name: currentName,
      role: upgradedRole || currentRole,
      lastLogin: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (restoreActive) {
      patch.status = 'Active';
      currentStatus = 'Active';
    }
    batch.update(userRef, patch);
    if (hasActiveStaffInvite && !isBootstrap) {
      batch.update(inviteRef, {
        status: 'Activated',
        updatedAt: serverTimestamp(),
      });
    }
    if (upgradedRole) currentRole = upgradedRole;
  } else {
    batch.update(userRef, {
      name: currentName,
      lastLogin: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }

  if (currentRole === 'Admin' && currentStatus === 'Active') {
    try {
      await seedWorkspaceIfNeeded(fbUser);
    } catch (seedErr) {
      console.error('Non-fatal demo seed error on login:', seedErr);
    }
  }

  return {
    uid,
    name: currentName,
    email,
    role: currentRole,
    status: currentStatus,
    createdAt: tsToIso(data.createdAt, new Date().toISOString()),
    lastLogin: new Date().toISOString(),
  };
}

export async function seedWorkspaceIfNeeded(fbUser: FirebaseUser): Promise<void> {
  const settingsRef = doc(db, 'settings', 'config');
  let settingsSnap;
  try {
    settingsSnap = await getDoc(settingsRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/config');
  }

  if (settingsSnap.exists() && settingsSnap.data()?.demoSeeded === true) {
    return;
  }

  const seed = buildDemoSeedPack();
  const uid = fbUser.uid;

  // 1. Seed vendors (idempotent: skip if vendors already exist)
  const existingVendors = await getDocs(query(collection(db, 'vendors'), limit(1)));
  let seededVendorsNow = false;
  if (existingVendors.empty) {
    const vendorsBatch = writeBatch(db);
    for (const v of seed.vendors) {
      vendorsBatch.set(doc(db, 'vendors', v.id), {
        id: v.id,
        ownerUid: uid,
        invitationId: v.invitationId,
        submittedAt: v.submittedAt,
        resubmittedAt: v.resubmittedAt,
        companyName: v.companyName,
        contactName: v.contactName,
        email: v.email.toLowerCase(),
        country: v.country,
        taxId: v.taxId,
        pan: v.pan,
        bankName: v.bankName,
        accountName: v.accountName,
        accountNumber: v.accountNumber,
        ifsc: v.ifsc,
        address: v.address,
        documents: v.documents.map(sanitizeDocForFirestore),
        status: v.status,
        risk: v.risk,
        findings: v.findings,
        decisionReason: v.decisionReason,
        reviewer: v.reviewer,
        reviewNote: v.reviewNote,
        decidedBy: v.decidedBy,
        decidedAt: v.decidedAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await vendorsBatch.commit();
      seededVendorsNow = true;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'vendors/seed');
    }
  }

  // 2. Seed taxIdIndex (idempotent)
  if (seededVendorsNow) {
    const taxBatch = writeBatch(db);
    const seenTaxKeys = new Set<string>();
    for (const v of seed.vendors) {
      const taxKey = cleanIdentifier(v.taxId).replace(/[^A-Z0-9_-]/g, '_');
      if (taxKey && !seenTaxKeys.has(taxKey)) {
        seenTaxKeys.add(taxKey);
        taxBatch.set(doc(db, 'taxIdIndex', taxKey), {
          vendorId: v.id,
          ownerUid: uid,
          createdAt: serverTimestamp(),
        });
      }
    }
    try {
      await taxBatch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'taxIdIndex/seed');
    }
  }

  // 3. Seed invitations (idempotent: skip if invitations already exist)
  const existingInvites = await getDocs(query(collection(db, 'invitations'), limit(1)));
  if (existingInvites.empty) {
    const invBatch = writeBatch(db);
    for (const inv of seed.invitations) {
      invBatch.set(doc(db, 'invitations', inv.id), {
        id: inv.id,
        companyName: inv.companyName,
        contactName: inv.contactName,
        contactEmail: inv.contactEmail.toLowerCase(),
        ownerUid: '',
        status: inv.status,
        vendorId: inv.vendorId,
        requestType: inv.requestType,
        requestNote: inv.requestNote,
        expiresAt: inv.expiresAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await invBatch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'invitations/seed');
    }
  }

  // 4. Seed audit events (idempotent: skip if AUD-SEED01 already exists)
  const firstSeedAudit = await getDoc(doc(db, 'audit', 'AUD-SEED01'));
  if (!firstSeedAudit.exists()) {
    const auditBatch = writeBatch(db);
    for (const a of seed.audit) {
      auditBatch.set(doc(db, 'audit', a.id), {
        vendorId: a.vendorId,
        actorUid: uid,
        actor: a.actor,
        action: a.action,
        details: a.details,
        eventTime: a.eventTime,
        timestamp: serverTimestamp(),
      });
    }
    try {
      await auditBatch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'audit/seed');
    }
  }

  // 5. Seed subcollection comments (parent vendor docs now exist for Master Gate)
  if (seededVendorsNow) {
    const commentsBatch = writeBatch(db);
    for (const c of seed.comments) {
      commentsBatch.set(doc(db, 'vendors', c.vendorId, 'comments', c.id), {
        id: c.id,
        vendorId: c.vendorId,
        authorUid: uid,
        author: c.author,
        body: c.body,
        createdAt: serverTimestamp(),
      });
    }
    try {
      await commentsBatch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'vendors/comments');
    }
  }

  // 6. Mark workspace seeded sentinel LAST
  try {
    await setDoc(settingsRef, {
      strictGstinChecksum: false,
      demoSeeded: true,
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/config');
  }
}

// =============================================================================
// Internal Dashboard & Vendor Records
// =============================================================================
export async function fetchDashboardData(): Promise<DashboardResponse> {
  let vendorSnaps;
  let inviteSnaps;
  let auditSnaps;

  try {
    [vendorSnaps, inviteSnaps, auditSnaps] = await Promise.all([
      getDocs(query(collection(db, 'vendors'), limit(200))),
      getDocs(query(collection(db, 'invitations'), limit(200))),
      getDocs(query(collection(db, 'audit'), limit(100))),
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'vendors');
  }

  const vendors = vendorSnaps.docs.map((d) => mapVendorDoc(d.data()));
  const invitations = inviteSnaps.docs.map((d) => d.data());
  const auditEvents = auditSnaps.docs
    .map((d, idx) => {
      const data = d.data();
      return {
        id: idx + 1,
        docId: d.id,
        vendorId: String(data.vendorId || ''),
        timestamp: String(data.eventTime || tsToIso(data.timestamp)),
        actor: String(data.actor || ''),
        action: String(data.action || ''),
        details: String(data.details || ''),
      };
    })
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const total = vendors.length;
  const approved = vendors.filter((v) => v.status === 'Approved').length;
  const pending = vendors.filter((v) => v.status === 'Pending').length;
  const rejected = vendors.filter((v) => v.status === 'Rejected').length;
  const activeInvites = invitations.filter(
    (i) => i.status === 'Invited' || i.status === 'Action requested',
  ).length;

  const pendingAges = vendors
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

  const recentActivity = auditEvents.slice(0, 6).map((evt) => {
    const v = vendors.find((item) => item.id === evt.vendorId);
    return {
      id: evt.id,
      vendorId: evt.vendorId,
      timestamp: evt.timestamp,
      actor: evt.actor,
      action: evt.action,
      details: evt.details,
      companyName: v?.companyName || evt.vendorId,
      vendorStatus: v?.status || null,
    };
  });

  return {
    counts: { total, approved, pending, rejected, activeInvites },
    pendingAges,
    recentActivity,
  };
}

export async function fetchVendors(filters: {
  status?: string;
  risk?: string;
  search?: string;
}): Promise<VendorRecord[]> {
  let snap;
  try {
    snap = await getDocs(query(collection(db, 'vendors'), limit(200)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'vendors');
  }

  const search = (filters.search || '').trim().toLowerCase();
  return snap.docs
    .map((d) => mapVendorDoc(d.data()))
    .filter((v) => {
      if (filters.status && filters.status !== 'All' && v.status !== filters.status) return false;
      if (filters.risk && filters.risk !== 'All' && v.risk !== filters.risk) return false;
      if (search) {
        const hay = `${v.id} ${v.companyName} ${v.email} ${v.taxId} ${v.contactName}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function fetchVendorDetail(vendorId: string): Promise<{
  vendor: VendorRecord;
  comments: VendorComment[];
  history: AuditEvent[];
  hasLinkedInvite: boolean;
  linkedInviteId: string | null;
}> {
  const vendorRef = doc(db, 'vendors', vendorId);
  let vendorSnap;
  try {
    vendorSnap = await getDoc(vendorRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `vendors/${vendorId}`);
  }
  if (!vendorSnap.exists()) {
    throw new Error('Vendor record not found.');
  }

  const rawVendor = vendorSnap.data();
  const vendor = mapVendorDoc(rawVendor);

  let commentSnaps;
  let inviteSnaps;
  let auditSnaps;
  try {
    [commentSnaps, inviteSnaps, auditSnaps] = await Promise.all([
      getDocs(query(collection(db, 'vendors', vendorId, 'comments'), limit(100))),
      getDocs(query(collection(db, 'invitations'), where('vendorId', '==', vendorId), limit(10))),
      getDocs(query(collection(db, 'audit'), limit(200))),
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `vendors/${vendorId}/comments`);
  }

  const comments: VendorComment[] = commentSnaps.docs
    .map((d) => {
      const c = d.data();
      return {
        id: String(c.id || d.id),
        vendorId: String(c.vendorId || vendorId),
        author: String(c.author || ''),
        body: String(c.body || ''),
        createdAt: tsToIso(c.createdAt, new Date().toISOString()),
      };
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const linkedInviteIds = new Set(inviteSnaps.docs.map((d) => d.id));
  if (typeof rawVendor.invitationId === 'string' && rawVendor.invitationId) {
    linkedInviteIds.add(rawVendor.invitationId);
  }
  const firstInviteId = inviteSnaps.docs[0]?.id || (rawVendor.invitationId ? String(rawVendor.invitationId) : null);

  const history: AuditEvent[] = auditSnaps.docs
    .map((d, idx) => {
      const a = d.data();
      return {
        id: idx + 1,
        vendorId: String(a.vendorId || ''),
        timestamp: String(a.eventTime || tsToIso(a.timestamp)),
        actor: String(a.actor || ''),
        action: String(a.action || ''),
        details: String(a.details || ''),
      };
    })
    .filter((a) => a.vendorId === vendorId || linkedInviteIds.has(a.vendorId))
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return {
    vendor,
    comments,
    history,
    hasLinkedInvite: Boolean(firstInviteId),
    linkedInviteId: firstInviteId,
  };
}

export async function recordVendorDecision(
  vendorId: string,
  decision: 'Approved' | 'Rejected',
  note: string,
  actorUser: SafeInternalUser,
): Promise<void> {
  const actor = formatActor(actorUser);
  const nowIso = new Date().toISOString();

  try {
    await updateDoc(doc(db, 'vendors', vendorId), {
      status: decision,
      reviewNote: note.trim().slice(0, 1000),
      decidedBy: actor.slice(0, 160),
      decidedAt: nowIso,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `vendors/${vendorId}`);
  }

  try {
    await setDoc(doc(db, 'audit', makeShortId('AUD')), {
      vendorId,
      actorUid: actorUser.id,
      actor,
      action: decision === 'Approved' ? 'Approved vendor' : 'Rejected vendor',
      details: (note.trim() || `${decision} by reviewer.`).slice(0, 1000),
      eventTime: nowIso,
      timestamp: serverTimestamp(),
    });
  } catch (audErr) {
    console.warn('Non-fatal audit write skipped on vendor decision:', audErr);
  }
}

export async function postVendorComment(
  vendorId: string,
  body: string,
  actorUser: SafeInternalUser,
): Promise<void> {
  const cleanBody = body.trim().slice(0, 2000);
  if (!cleanBody) throw new Error('Write a note before posting.');
  const commentId = makeShortId('CMT');
  const actor = formatActor(actorUser);
  const nowIso = new Date().toISOString();

  const batch = writeBatch(db);
  batch.set(doc(db, 'vendors', vendorId, 'comments', commentId), {
    id: commentId,
    vendorId,
    authorUid: actorUser.id,
    author: actor.slice(0, 160),
    body: cleanBody,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'audit', makeShortId('AUD')), {
    vendorId,
    actorUid: actorUser.id,
    actor,
    action: 'Internal comment added',
    details: cleanBody.slice(0, 220),
    eventTime: nowIso,
    timestamp: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `vendors/${vendorId}/comments/${commentId}`);
  }
}

export async function requestVendorUpdate(
  vendorId: string,
  inviteId: string,
  vendorEmail: string,
  requestType: string,
  message: string,
  actorUser: SafeInternalUser,
): Promise<{ link: string; expiresAt: string }> {
  const cleanMsg = message.trim().slice(0, 2000);
  if (!cleanMsg) throw new Error('Enter a message for the vendor before issuing an update link.');

  const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
  const actor = formatActor(actorUser);
  const nowIso = new Date().toISOString();

  const batch = writeBatch(db);
  batch.update(doc(db, 'invitations', inviteId), {
    status: 'Action requested',
    expiresAt,
    requestType: requestType.trim().slice(0, 120),
    requestNote: cleanMsg,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'audit', makeShortId('AUD')), {
    vendorId,
    actorUid: actorUser.id,
    actor,
    action: 'Vendor update requested',
    details: `Invitation ${inviteId} updated (${requestType}) for ${vendorEmail}.`,
    eventTime: nowIso,
    timestamp: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `invitations/${inviteId}`);
  }

  const link = `${window.location.origin}/?invite=${encodeURIComponent(inviteId)}`;
  return { link, expiresAt };
}

// =============================================================================
// Invitations (Admin)
// =============================================================================
export async function fetchInvitations(): Promise<{
  publicPortalUrl: string;
  invitations: InvitationItem[];
}> {
  let snap;
  try {
    snap = await getDocs(query(collection(db, 'invitations'), limit(200)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'invitations');
  }

  const invitations: InvitationItem[] = snap.docs
    .map((d) => {
      const i = d.data();
      return {
        id: String(i.id || d.id),
        companyName: String(i.companyName || ''),
        contactName: String(i.contactName || ''),
        contactEmail: String(i.contactEmail || ''),
        createdAt: tsToIso(i.createdAt, new Date().toISOString()),
        expiresAt: String(i.expiresAt || ''),
        status: (i.status as InvitationItem['status']) || 'Invited',
        vendorId: i.vendorId ? String(i.vendorId) : null,
      };
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return {
    publicPortalUrl: `${window.location.origin}/?vendor=1`,
    invitations,
  };
}

export async function createVendorInvitation(
  companyName: string,
  contactName: string,
  email: string,
  actorUser: SafeInternalUser,
): Promise<{ id: string; companyName: string; email: string; link: string; emailBody: string }> {
  const cleanCompany = companyName.trim().slice(0, 200);
  const cleanContact = contactName.trim().slice(0, 120);
  const cleanEmail = email.trim().toLowerCase().slice(0, 200);
  if (!cleanCompany || !cleanContact || !isValidEmail(cleanEmail)) {
    throw new Error('Enter a company name, contact name, and valid email address.');
  }

  const existing = await fetchInvitations();
  const dup = existing.invitations.find(
    (i) =>
      i.contactEmail.toLowerCase() === cleanEmail &&
      i.status !== 'Revoked' &&
      (i.status === 'Submitted' || new Date(i.expiresAt).getTime() > Date.now()),
  );
  if (dup) {
    throw new Error(`An active invitation (${dup.id} · ${dup.status}) already exists for ${cleanEmail}.`);
  }

  const inviteId = makeShortId('INV');
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
  const actor = formatActor(actorUser);
  const nowIso = new Date().toISOString();

  const batch = writeBatch(db);
  batch.set(doc(db, 'invitations', inviteId), {
    id: inviteId,
    companyName: cleanCompany,
    contactName: cleanContact,
    contactEmail: cleanEmail,
    ownerUid: '',
    status: 'Invited',
    vendorId: '',
    requestType: '',
    requestNote: '',
    expiresAt,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'audit', makeShortId('AUD')), {
    vendorId: inviteId,
    actorUid: actorUser.id,
    actor,
    action: 'Vendor invited',
    details: `Invitation created for ${cleanCompany} (${cleanEmail}).`,
    eventTime: nowIso,
    timestamp: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `invitations/${inviteId}`);
  }

  const link = `${window.location.origin}/?invite=${encodeURIComponent(inviteId)}`;
  return {
    id: inviteId,
    companyName: cleanCompany,
    email: cleanEmail,
    link,
    emailBody: `Hello ${cleanContact},\n\nYou have been invited to complete vendor onboarding for ${cleanCompany} on VendorFlow AI.\n\nOpen your secure registration link (valid for 7 days):\n${link}\n\nRegards,\nProcurement Team`,
  };
}

export async function createBulkVendorInvitations(
  rows: Array<{ company: string; contact: string; email: string; duplicate?: boolean }>,
  skipDuplicates: boolean,
  actorUser: SafeInternalUser,
): Promise<Array<{ id: string; companyName: string; email: string; link: string; emailBody: string }>> {
  const existing = await fetchInvitations();
  const activeEmails = new Set(
    existing.invitations
      .filter(
        (i) =>
          i.status !== 'Revoked' &&
          (i.status === 'Submitted' || new Date(i.expiresAt).getTime() > Date.now()),
      )
      .map((i) => i.contactEmail.toLowerCase()),
  );

  const actor = formatActor(actorUser);
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
  const nowIso = new Date().toISOString();
  const created: Array<{ id: string; companyName: string; email: string; link: string; emailBody: string }> = [];

  const batch = writeBatch(db);
  for (const row of rows.slice(0, 100)) {
    const cleanCompany = String(row.company || '').trim().slice(0, 200);
    const cleanContact = String(row.contact || '').trim().slice(0, 120);
    const cleanEmail = String(row.email || '').trim().toLowerCase().slice(0, 200);
    if (!cleanCompany || !cleanContact || !isValidEmail(cleanEmail)) continue;
    if (skipDuplicates && activeEmails.has(cleanEmail)) continue;
    activeEmails.add(cleanEmail);

    const inviteId = makeShortId('INV');
    batch.set(doc(db, 'invitations', inviteId), {
      id: inviteId,
      companyName: cleanCompany,
      contactName: cleanContact,
      contactEmail: cleanEmail,
      ownerUid: '',
      status: 'Invited',
      vendorId: '',
      requestType: '',
      requestNote: '',
      expiresAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'audit', makeShortId('AUD')), {
      vendorId: inviteId,
      actorUid: actorUser.id,
      actor,
      action: 'Vendor invited',
      details: `Bulk invitation created for ${cleanCompany} (${cleanEmail}).`,
      eventTime: nowIso,
      timestamp: serverTimestamp(),
    });
    const link = `${window.location.origin}/?invite=${encodeURIComponent(inviteId)}`;
    created.push({
      id: inviteId,
      companyName: cleanCompany,
      email: cleanEmail,
      link,
      emailBody: `Hello ${cleanContact},\n\nYou have been invited to complete vendor onboarding for ${cleanCompany} on VendorFlow AI.\n\nOpen your secure registration link (valid for 7 days):\n${link}\n\nRegards,\nProcurement Team`,
    });
  }

  if (created.length > 0) {
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'invitations');
    }
  }
  return created;
}

export async function resendVendorInvitation(
  inviteId: string,
  contactEmail: string,
  actorUser: SafeInternalUser,
): Promise<{ link: string; expiresAt: string }> {
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
  const actor = formatActor(actorUser);
  const nowIso = new Date().toISOString();

  const batch = writeBatch(db);
  batch.update(doc(db, 'invitations', inviteId), {
    expiresAt,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'audit', makeShortId('AUD')), {
    vendorId: inviteId,
    actorUid: actorUser.id,
    actor,
    action: 'Invitation resent',
    details: `Fresh 7-day expiry issued for ${contactEmail}.`,
    eventTime: nowIso,
    timestamp: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `invitations/${inviteId}`);
  }
  return {
    link: `${window.location.origin}/?invite=${encodeURIComponent(inviteId)}`,
    expiresAt,
  };
}

export async function revokeVendorInvitation(
  inviteId: string,
  contactEmail: string,
  actorUser: SafeInternalUser,
): Promise<void> {
  const actor = formatActor(actorUser);
  const nowIso = new Date().toISOString();

  const batch = writeBatch(db);
  batch.update(doc(db, 'invitations', inviteId), {
    status: 'Revoked',
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'audit', makeShortId('AUD')), {
    vendorId: inviteId,
    actorUid: actorUser.id,
    actor,
    action: 'Invitation revoked',
    details: `Link disabled for ${contactEmail}.`,
    eventTime: nowIso,
    timestamp: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `invitations/${inviteId}`);
  }
}

// =============================================================================
// Users & Roles (Admin)
// =============================================================================
export async function fetchStaffDirectory(): Promise<StaffDirectoryRow[]> {
  let userSnaps;
  let inviteSnaps;
  try {
    [userSnaps, inviteSnaps] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(200))),
      getDocs(query(collection(db, 'staffInvites'), limit(200))),
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }

  const staffUsers: StaffDirectoryRow[] = userSnaps.docs
    .map((d) => d.data())
    .filter((u) => u.role === 'Admin' || u.role === 'Approver')
    .map((u) => ({
      id: String(u.uid),
      source: 'user' as const,
      name: String(u.name || ''),
      email: String(u.email || ''),
      role: u.role as InternalRole,
      status: (u.status as 'Active' | 'Inactive') || 'Active',
      createdAt: tsToIso(u.createdAt),
      lastLogin: tsToIso(u.lastLogin) || null,
    }));

  const activeUserEmails = new Set(staffUsers.map((u) => u.email.toLowerCase()));

  const pendingInvites: StaffDirectoryRow[] = inviteSnaps.docs
    .map((d) => d.data())
    .filter((inv) => !activeUserEmails.has(String(inv.email || '').toLowerCase()))
    .map((inv) => ({
      id: String(inv.emailKey),
      source: 'invite' as const,
      name: String(inv.name || ''),
      email: String(inv.email || ''),
      role: (inv.role as InternalRole) || 'Approver',
      status: inv.status === 'Revoked' ? 'Revoked' : 'Invited',
      createdAt: tsToIso(inv.createdAt),
      lastLogin: null,
    }));

  return [...staffUsers, ...pendingInvites].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export async function inviteStaffMember(
  name: string,
  email: string,
  role: InternalRole,
  actorUser: SafeInternalUser,
): Promise<{ email: string; role: InternalRole; workspaceLink: string }> {
  const cleanName = name.trim().slice(0, 120);
  const cleanEmail = email.trim().toLowerCase().slice(0, 200);
  if (!cleanName || !isValidEmail(cleanEmail)) {
    throw new Error('Enter the employee name and a valid work email.');
  }

  const key = emailToKey(cleanEmail);
  const inviteRef = doc(db, 'staffInvites', key);
  const existing = await getDoc(inviteRef);
  const actor = formatActor(actorUser);
  const nowIso = new Date().toISOString();

  const batch = writeBatch(db);
  if (existing.exists()) {
    batch.update(inviteRef, {
      name: cleanName,
      role,
      status: 'Invited',
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(inviteRef, {
      emailKey: key,
      name: cleanName,
      email: cleanEmail,
      role,
      status: 'Invited',
      invitedByUid: actorUser.id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'audit', makeShortId('AUD')), {
    vendorId: `STAFF-${key.slice(0, 24)}`,
    actorUid: actorUser.id,
    actor,
    action: 'Staff access granted',
    details: `${cleanName} (${cleanEmail}) assigned role ${role}.`,
    eventTime: nowIso,
    timestamp: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `staffInvites/${key}`);
  }

  return {
    email: cleanEmail,
    role,
    workspaceLink: window.location.origin,
  };
}

export async function updateStaffMember(
  target: StaffDirectoryRow,
  updates: { name: string; role: InternalRole; status: 'Active' | 'Inactive' | 'Invited' | 'Revoked' },
  actorUser: SafeInternalUser,
): Promise<void> {
  const cleanName = updates.name.trim().slice(0, 120);
  const actor = formatActor(actorUser);
  const nowIso = new Date().toISOString();
  const batch = writeBatch(db);

  if (target.source === 'user') {
    if (target.id === actorUser.id && (updates.role !== 'Admin' || updates.status !== 'Active')) {
      throw new Error('You cannot remove your own Admin role or deactivate your own account.');
    }
    batch.update(doc(db, 'users', target.id), {
      name: cleanName,
      role: updates.role,
      status: updates.status === 'Inactive' ? 'Inactive' : 'Active',
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(doc(db, 'staffInvites', target.id), {
      name: cleanName,
      role: updates.role,
      status: updates.status === 'Revoked' ? 'Revoked' : 'Invited',
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'audit', makeShortId('AUD')), {
    vendorId: `STAFF-${target.id.slice(0, 24)}`,
    actorUid: actorUser.id,
    actor,
    action: 'Staff account updated',
    details: `${target.email} updated to ${updates.role} (${updates.status}).`,
    eventTime: nowIso,
    timestamp: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      target.source === 'user' ? `users/${target.id}` : `staffInvites/${target.id}`,
    );
  }
}

// =============================================================================
// Audit Trail & Settings
// =============================================================================
export async function fetchAuditTrail(filters: {
  action?: string;
  search?: string;
}): Promise<{ events: AuditEvent[]; actions: string[] }> {
  let snap;
  try {
    snap = await getDocs(query(collection(db, 'audit'), limit(200)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'audit');
  }

  const all: AuditEvent[] = snap.docs
    .map((d, idx) => {
      const a = d.data();
      return {
        id: idx + 1,
        vendorId: String(a.vendorId || ''),
        timestamp: String(a.eventTime || tsToIso(a.timestamp)),
        actor: String(a.actor || ''),
        action: String(a.action || ''),
        details: String(a.details || ''),
      };
    })
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const actions = Array.from(new Set(all.map((e) => e.action))).sort();
  const search = (filters.search || '').trim().toLowerCase();

  const events = all.filter((evt) => {
    if (filters.action && filters.action !== 'All' && evt.action !== filters.action) return false;
    if (search) {
      const hay = `${evt.vendorId} ${evt.actor} ${evt.action} ${evt.details}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  return { events, actions };
}

export async function fetchWorkspaceSettings(): Promise<{ strictGstinChecksum: boolean }> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'config'));
    if (!snap.exists()) return { strictGstinChecksum: false };
    return { strictGstinChecksum: Boolean(snap.data()?.strictGstinChecksum) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/config');
  }
}

export async function updateWorkspaceSettings(
  strictGstinChecksum: boolean,
  actorUser: SafeInternalUser,
): Promise<void> {
  const settingsRef = doc(db, 'settings', 'config');
  const existing = await getDoc(settingsRef);
  const nowIso = new Date().toISOString();
  const actor = formatActor(actorUser);

  const batch = writeBatch(db);
  if (existing.exists()) {
    batch.update(settingsRef, {
      strictGstinChecksum,
      updatedByUid: actorUser.id,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(settingsRef, {
      strictGstinChecksum,
      demoSeeded: false,
      updatedByUid: actorUser.id,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'audit', makeShortId('AUD')), {
    vendorId: 'SETTINGS',
    actorUid: actorUser.id,
    actor,
    action: 'Validation rule updated',
    details: `Strict GSTIN mod-36 check digit ${strictGstinChecksum ? 'enabled' : 'disabled'}.`,
    eventTime: nowIso,
    timestamp: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'settings/config');
  }
}

// =============================================================================
// Vendor Portal (Signed-in Vendor with Google)
// =============================================================================
export async function loadVendorPortalContext(
  fbUser: FirebaseUser,
  inviteIdFromUrl: string,
): Promise<{
  invitation: VendorPortalInvitation;
  draft: { updatedAt: string; data: Partial<VendorFormValues> } | null;
  submittedVendor: SubmittedVendorView | null;
  rawSubmittedVendor: VendorRecord | null;
}> {
  const uid = fbUser.uid;
  const email = (fbUser.email || '').trim().toLowerCase();
  const displayName = (fbUser.displayName || email.split('@')[0] || 'Vendor').trim().slice(0, 120);

  let inviteData: Record<string, unknown> | null = null;
  let inviteId = '';

  if (inviteIdFromUrl) {
    const ref = doc(db, 'invitations', inviteIdFromUrl);
    let snap;
    try {
      snap = await getDoc(ref);
    } catch {
      throw new Error(
        `This invitation link is bound to a different email address or is no longer active. Sign in with the invited Google email.`,
      );
    }
    if (!snap.exists()) {
      throw new Error('This invitation link is invalid or no longer exists.');
    }
    const data = snap.data();
    if (data.status === 'Revoked') {
      throw new Error('This invitation link has been revoked by Procurement.');
    }
    if (data.status !== 'Submitted' && new Date(String(data.expiresAt)).getTime() < Date.now()) {
      throw new Error('This invitation link has expired. Ask Procurement to resend it.');
    }
    inviteId = snap.id;
    inviteData = data;
  } else {
    // Look up existing invitation owned by this user or sent to their email address
    let byOwnerSnap;
    let byEmailSnap = null;
    try {
      byOwnerSnap = await getDocs(
        query(collection(db, 'invitations'), where('ownerUid', '==', uid), limit(10)),
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'invitations');
    }
    try {
      byEmailSnap = await getDocs(
        query(collection(db, 'invitations'), where('contactEmail', '==', email), limit(10)),
      );
    } catch {
      byEmailSnap = null;
    }

    const candidates = [...byOwnerSnap.docs, ...(byEmailSnap ? byEmailSnap.docs : [])].filter(
      (d) => d.data().status !== 'Revoked',
    );
    if (candidates.length > 0) {
      candidates.sort(
        (a, b) =>
          new Date(tsToIso(b.data().updatedAt)).getTime() -
          new Date(tsToIso(a.data().updatedAt)).getTime(),
      );
      inviteId = candidates[0].id;
      inviteData = candidates[0].data();
    } else {
      // Create a private self-registration invitation for this vendor
      inviteId = makeShortId('INV');
      const expiresAt = new Date(Date.now() + 3650 * 24 * 3600 * 1000).toISOString();
      const payload = {
        id: inviteId,
        companyName: '',
        contactName: displayName,
        contactEmail: email,
        ownerUid: uid,
        status: 'Invited',
        vendorId: '',
        requestType: '',
        requestNote: '',
        expiresAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'invitations', inviteId), payload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `invitations/${inviteId}`);
      }
      inviteData = { ...payload, createdAt: new Date().toISOString() };
    }
  }

  const invitation: VendorPortalInvitation = {
    id: inviteId,
    companyName: String(inviteData.companyName || ''),
    contactName: String(inviteData.contactName || displayName),
    contactEmail: String(inviteData.contactEmail || email),
    status: (inviteData.status as VendorPortalInvitation['status']) || 'Invited',
    requestType: inviteData.requestType ? String(inviteData.requestType) : null,
    requestNote: inviteData.requestNote ? String(inviteData.requestNote) : null,
    vendorId: inviteData.vendorId ? String(inviteData.vendorId) : null,
  };

  // Load private draft
  let draft: { updatedAt: string; data: Partial<VendorFormValues> } | null = null;
  try {
    const draftSnap = await getDoc(doc(db, 'vendorDrafts', uid));
    if (draftSnap.exists()) {
      const d = draftSnap.data();
      draft = {
        updatedAt: tsToIso(d.updatedAt, new Date().toISOString()),
        data: {
          companyName: String(d.companyName || ''),
          contactName: String(d.contactName || ''),
          country: String(d.country || 'India'),
          taxId: String(d.taxId || ''),
          pan: String(d.pan || ''),
          bankName: String(d.bankName || ''),
          accountName: String(d.accountName || ''),
          accountNumber: String(d.accountNumber || ''),
          ifsc: String(d.ifsc || ''),
          address: String(d.address || ''),
        },
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `vendorDrafts/${uid}`);
  }

  // Load submitted vendor if linked
  let rawSubmittedVendor: VendorRecord | null = null;
  if (invitation.vendorId) {
    try {
      const vSnap = await getDoc(doc(db, 'vendors', invitation.vendorId));
      if (vSnap.exists()) {
        rawSubmittedVendor = mapVendorDoc(vSnap.data());
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `vendors/${invitation.vendorId}`);
    }
  }

  return {
    invitation,
    draft,
    submittedVendor: rawSubmittedVendor ? toSubmittedVendorView(rawSubmittedVendor) : null,
    rawSubmittedVendor,
  };
}

export async function saveVendorDraft(
  fbUser: FirebaseUser,
  invitationId: string,
  form: VendorFormValues,
): Promise<{ updatedAt: string }> {
  const uid = fbUser.uid;
  const draftRef = doc(db, 'vendorDrafts', uid);
  const existing = await getDoc(draftRef);
  const fields = {
    invitationId: invitationId.slice(0, 64),
    companyName: form.companyName.slice(0, 200),
    contactName: form.contactName.slice(0, 120),
    country: form.country.slice(0, 80),
    taxId: form.taxId.slice(0, 64),
    pan: form.pan.slice(0, 32),
    bankName: form.bankName.slice(0, 160),
    accountName: form.accountName.slice(0, 200),
    accountNumber: form.accountNumber.slice(0, 64),
    ifsc: form.ifsc.slice(0, 32),
    address: form.address.slice(0, 600),
    updatedAt: serverTimestamp(),
  };

  try {
    if (existing.exists()) {
      await updateDoc(draftRef, fields);
    } else {
      await setDoc(draftRef, { uid, ...fields });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `vendorDrafts/${uid}`);
  }
  return { updatedAt: new Date().toISOString() };
}

export async function submitVendorRegistration(
  fbUser: FirebaseUser,
  invitation: VendorPortalInvitation,
  existingVendor: VendorRecord | null,
  form: VendorFormValues,
  uploadedDocs: VendorDocument[],
): Promise<SubmittedVendorView> {
  const uid = fbUser.uid;
  const email = (fbUser.email || invitation.contactEmail).trim().toLowerCase();

  const cleanForm: VendorFormValues & { email: string } = {
    companyName: form.companyName.trim().slice(0, 200),
    contactName: form.contactName.trim().slice(0, 120),
    email,
    country: (form.country || 'India').trim().slice(0, 80),
    taxId: form.taxId.trim().slice(0, 64),
    pan: form.pan.trim().slice(0, 32),
    bankName: form.bankName.trim().slice(0, 160),
    accountName: form.accountName.trim().slice(0, 200),
    accountNumber: form.accountNumber.trim().slice(0, 64),
    ifsc: form.ifsc.trim().slice(0, 32),
    address: form.address.trim().slice(0, 600),
  };

  const required: Array<[string, string]> = [
    ['Registered company name', cleanForm.companyName],
    ['Contact person', cleanForm.contactName],
    ['Country', cleanForm.country],
    ['Tax registration ID', cleanForm.taxId],
    ['Registered address', cleanForm.address],
    ['Bank name', cleanForm.bankName],
    ['Account holder name', cleanForm.accountName],
    ['Account number', cleanForm.accountNumber],
  ];
  const missing = required.filter(([, val]) => !val).map(([label]) => label);
  if (missing.length > 0) {
    throw new Error(`Complete required fields: ${missing.join(', ')}.`);
  }

  const isUpdate = invitation.status === 'Action requested' && Boolean(invitation.vendorId && existingVendor);
  const vendorId = isUpdate && invitation.vendorId ? invitation.vendorId : makeShortId('VEN');

  // Merge new uploaded docs with any previously uploaded docs on resubmission
  const docs: VendorDocument[] = existingVendor ? [...existingVendor.documents] : [];
  for (const newDoc of uploadedDocs) {
    const idx = docs.findIndex((d) => d.category === newDoc.category);
    if (idx >= 0) docs[idx] = newDoc;
    else docs.push(newDoc);
  }

  // Duplicate Tax ID lookup via PII-free taxIdIndex
  const taxKey = cleanIdentifier(cleanForm.taxId).replace(/[^A-Z0-9_-]/g, '_');
  let duplicateVendorId: string | null = null;
  let taxIndexExists = false;
  if (taxKey) {
    try {
      const idxSnap = await getDoc(doc(db, 'taxIdIndex', taxKey));
      if (idxSnap.exists()) {
        taxIndexExists = true;
        const registeredVendorId = String(idxSnap.data()?.vendorId || '');
        if (registeredVendorId && registeredVendorId !== vendorId) {
          duplicateVendorId = registeredVendorId;
        }
      }
    } catch {
      // ignore lookup error
    }
  }

  // Read strict GSTIN checksum setting
  let strictChecksum = false;
  try {
    const cfg = await fetchWorkspaceSettings();
    strictChecksum = cfg.strictGstinChecksum;
  } catch {
    strictChecksum = false;
  }

  const docFindings = compareDocumentsAgainstForm(cleanForm, docs);
  const verdict = validateVendorSubmission(cleanForm, duplicateVendorId, docFindings, strictChecksum);
  const reviewer = routeRole(verdict.status, verdict.risk);
  const nowIso = new Date().toISOString();

  // Check if draft exists before adding delete to batch
  let hasDraft = false;
  try {
    const dSnap = await getDoc(doc(db, 'vendorDrafts', uid));
    hasDraft = dSnap.exists();
  } catch {
    hasDraft = false;
  }

  const sanitizedDocs = docs.slice(0, 5).map(sanitizeDocForFirestore);
  const sanitizedFindings = verdict.findings.slice(0, 30).map((f) => ({
    check: String(f.check || 'Validation check').slice(0, 160),
    finding: String(f.finding || 'Manual review required.').slice(0, 500),
    severity: f.severity === 'High' || f.severity === 'Medium' || f.severity === 'Low' ? f.severity : 'Medium',
  }));
  const decisionReason = (verdict.reason || 'Submission processed.').slice(0, 500);

  const batch = writeBatch(db);
  const vendorRef = doc(db, 'vendors', vendorId);

  if (isUpdate && existingVendor) {
    batch.update(vendorRef, {
      companyName: cleanForm.companyName,
      contactName: cleanForm.contactName,
      country: cleanForm.country,
      taxId: cleanForm.taxId,
      pan: cleanForm.pan,
      bankName: cleanForm.bankName,
      accountName: cleanForm.accountName,
      accountNumber: cleanForm.accountNumber,
      ifsc: cleanForm.ifsc,
      address: cleanForm.address,
      documents: sanitizedDocs,
      status: verdict.status,
      risk: verdict.risk,
      findings: sanitizedFindings,
      decisionReason,
      reviewer,
      decidedBy: verdict.status === 'Pending' ? '' : 'Automated engine',
      decidedAt: verdict.status === 'Pending' ? '' : nowIso,
      resubmittedAt: nowIso,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(vendorRef, {
      id: vendorId,
      ownerUid: uid,
      invitationId: invitation.id,
      submittedAt: nowIso,
      resubmittedAt: '',
      companyName: cleanForm.companyName,
      contactName: cleanForm.contactName,
      email: cleanForm.email,
      country: cleanForm.country,
      taxId: cleanForm.taxId,
      pan: cleanForm.pan,
      bankName: cleanForm.bankName,
      accountName: cleanForm.accountName,
      accountNumber: cleanForm.accountNumber,
      ifsc: cleanForm.ifsc,
      address: cleanForm.address,
      documents: sanitizedDocs,
      status: verdict.status,
      risk: verdict.risk,
      findings: sanitizedFindings,
      decisionReason,
      reviewer,
      reviewNote: '',
      decidedBy: verdict.status === 'Pending' ? '' : 'Automated engine',
      decidedAt: verdict.status === 'Pending' ? '' : nowIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Atomically sync vendor + invitation (required by firestore.rules getAfter cross-check).
  batch.update(doc(db, 'invitations', invitation.id), {
    ownerUid: uid,
    companyName: cleanForm.companyName,
    contactName: cleanForm.contactName,
    status: 'Submitted',
    vendorId,
    requestType: '',
    requestNote: '',
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, `vendors/${vendorId}`);
  }

  // Secondary writes run outside the vendor/invitation batch so a non-critical rule edge case
  // can never block a vendor from submitting their registration.
  try {
    await setDoc(doc(db, 'audit', makeShortId('AUD')), {
      vendorId,
      actorUid: uid,
      actor: email,
      action: isUpdate ? 'Registration updated' : 'Submission processed',
      details: `${verdict.status} · ${verdict.risk} risk · Assigned to ${reviewer}.`,
      eventTime: nowIso,
      timestamp: serverTimestamp(),
    });
  } catch (audErr) {
    console.warn('Non-fatal audit write skipped on vendor submit:', audErr);
  }

  if (taxKey && !taxIndexExists) {
    try {
      await setDoc(doc(db, 'taxIdIndex', taxKey), {
        vendorId,
        ownerUid: uid,
        createdAt: serverTimestamp(),
      });
    } catch (taxErr) {
      console.warn('Non-fatal taxIdIndex write skipped on vendor submit:', taxErr);
    }
  }

  if (hasDraft) {
    try {
      await deleteDoc(doc(db, 'vendorDrafts', uid));
    } catch (draftErr) {
      console.warn('Non-fatal draft cleanup skipped on vendor submit:', draftErr);
    }
  }

  const record: VendorRecord = {
    id: vendorId,
    createdAt: existingVendor ? existingVendor.createdAt : nowIso,
    updatedAt: existingVendor ? nowIso : null,
    ...cleanForm,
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
  return toSubmittedVendorView(record);
}
