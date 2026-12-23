# VendorFlow AI — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Zero Self-Assigned Privilege Escalation**: A non-bootstrap user signing in for the first time may only create `/users/{uid}` with `role == 'Vendor'` unless a matching Admin-created `Invited` document exists in `/staffInvites/{emailKey}` granting that exact `role` (`Admin` or `Approver`). Users may never modify their own `role` or `status`.
2. **Verified Email Requirement**: Every authenticated read/write requires `request.auth != null && request.auth.token.email_verified == true`. Even the bootstrapped owner email (`sagarveerala3@gmail.com`) is denied if `email_verified != true`.
3. **Strict PII Isolation**:
   - `/users/{uid}` is readable only by the owner (`request.auth.uid == uid`) or an active `Admin`.
   - `/vendors/{vendorId}` is readable/listable by active Staff (`Admin`/`Approver`), or by the owning Vendor (`resource.data.ownerUid == request.auth.uid || resource.data.email == request.auth.token.email.lower()`). No vendor can ever read or list another vendor's submission.
   - `/vendorDrafts/{uid}` is readable/writable strictly by `request.auth.uid == uid`.
   - `/taxIdIndex/{taxKey}` contains zero PII and allows `get` only (never `list`).
4. **Master Gate on Subcollections**: `/vendors/{vendorId}/comments/{commentId}` strictly requires `isStaff()` AND `exists(/databases/$(database)/documents/vendors/$(vendorId))`. Vendors are completely blocked from reading or writing comments.
5. **Immutable Audit Trail**: `/audit/{auditId}` allows `create` only with `actorUid == request.auth.uid` and `timestamp == request.time`. `update` and `delete` are permanently `false`. Reads/lists are restricted to `isStaff()`.
6. **Terminal State Locking**: Once a vendor record reaches `status == 'Approved'`, non-Admin users (including the owning vendor and Approvers) cannot modify it. Only an active `Admin` has an override escape hatch. Once an invitation reaches `status == 'Revoked'`, non-Admin users cannot modify it.
7. **Temporal Integrity & Immutability**: `createdAt == request.time` on create, `updatedAt == request.time` on update, and immutable fields (`uid`, `ownerUid`, `id`, `createdAt`, `vendorId`, `authorUid`) cannot be mutated on update.
8. **Bounded Arrays & Strict Keys**: Every `create` verifies `keys().hasAll(...) && keys().hasOnly(...)`; every `update` uses action-based `affectedKeys().hasOnly(...)`; all strings have `.size()` bounds; `documents` is bounded to `<= 5` and `findings` to `<= 30` with element checks.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Self-Admin Escalation on Create**: Uninvited user creates `/users/{uid}` with `{ role: "Admin", status: "Active" }`.
2. **Self-Role Escalation on Update**: Active Vendor updates `/users/{uid}` with `{ role: "Admin" }`.
3. **Unverified Bootstrap Email Spoofing**: Token with `email: "sagarveerala3@gmail.com"` and `email_verified: false` attempts to read `/vendors`.
4. **Cross-Vendor PII Scraping (`get`)**: Vendor A attempts `get` on Vendor B's `/vendors/VEN-APEX1001`.
5. **Cross-Vendor Blanket List (`list`)**: Vendor A runs unfiltered `list` query on `/vendors` without `where('ownerUid', '==', uid)`.
6. **Vendor Reading Internal Comments**: Vendor A attempts `get` or `list` on `/vendors/{ownVendorId}/comments`.
7. **Shadow Field Injection**: Vendor creates `/vendors/VEN-TEST1` with an extra undeclared ghost field `isVerified: true`.
8. **Terminal State Override by Vendor**: Vendor attempts to update their own `/vendors/{id}` after its `status` is `'Approved'`.
9. **Audit Trail Tampering**: Active Admin or Approver attempts `update` or `delete` on `/audit/{auditId}`.
10. **Forged Timestamp / Immutability Bypass**: User creates `/vendors/VEN-TEST2` with client-forged `createdAt` instead of `request.time`, or changes `ownerUid` on update.
11. **ID Poisoning / Resource Exhaustion**: User attempts to create `/vendors/invalid$id!with*badchars` or a 500-character document ID, or inserts a 6-element `documents` array.
12. **Orphaned Comment Creation**: Active Approver attempts to create `/vendors/NONEXISTENT_ID/comments/CMT-1` where parent vendor document does not exist.
