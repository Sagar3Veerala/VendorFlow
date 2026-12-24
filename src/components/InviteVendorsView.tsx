import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  apiFetch,
  copyToClipboard,
  downloadProtectedFile,
  formatTimestamp,
  trySendEmail,
} from '../lib/api';
import {
  createBulkVendorInvitations,
  createVendorInvitation,
  fetchInvitations,
  resendVendorInvitation,
  revokeVendorInvitation,
} from '../lib/firestoreStore';
import { formatUserFriendlyError } from '../firebase';
import { StatusText } from './StatusIndicators';
import type { InvitationItem, SafeInternalUser } from '../types';

interface BulkPreviewRow {
  company: string;
  contact: string;
  email: string;
  duplicate: boolean;
}

interface CreatedInvite {
  id: string;
  companyName: string;
  email: string;
  link: string;
}

export function InviteVendorsView({
  currentUser,
  onOpenVendorPortal,
}: {
  currentUser: SafeInternalUser;
  onOpenVendorPortal: () => void;
}) {
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [publicUrl, setPublicUrl] = useState('');
  const [copiedPublic, setCopiedPublic] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [emailNotice, setEmailNotice] = useState<{ sent: boolean; text: string } | null>(null);

  // Single invite state
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [latestInvite, setLatestInvite] = useState<CreatedInvite | null>(null);
  const [copiedLatest, setCopiedLatest] = useState(false);

  // Bulk invite state
  const [previewRows, setPreviewRows] = useState<BulkPreviewRow[]>([]);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkCreated, setBulkCreated] = useState<CreatedInvite[]>([]);
  const [activeActionLink, setActiveActionLink] = useState<{ id: string; link: string } | null>(null);

  async function loadInvitations() {
    setLoading(true);
    try {
      const res = await fetchInvitations();
      setPublicUrl(res.publicPortalUrl);
      setInvitations(res.invitations);
    } catch (err) {
      setError(formatUserFriendlyError(err, 'Unable to load invitations.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInvitations();
  }, []);

  async function handleSingleInvite(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setEmailNotice(null);
    setInviting(true);
    try {
      const created = await createVendorInvitation(companyName, contactName, email, currentUser);
      setLatestInvite(created);
      const mail = await trySendEmail(
        created.email,
        `Vendor registration invitation — ${created.companyName}`,
        created.emailBody,
      );
      setEmailNotice({
        sent: mail.sent,
        text: mail.sent
          ? `Invitation email sent to ${created.email}.`
          : `Invitation saved. ${mail.note}`,
      });
      setCompanyName('');
      setContactName('');
      setEmail('');
      await loadInvitations();
    } catch (err) {
      setError(formatUserFriendlyError(err, 'Could not create invitation.'));
    } finally {
      setInviting(false);
    }
  }

  async function handleExcelUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setBulkCreated([]);
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await apiFetch<{ rows: Array<{ company: string; contact: string; email: string }> }>(
        '/api/excel/invite-preview',
        { method: 'POST', body: form },
      );
      const activeEmails = new Set(
        invitations
          .filter(
            (i) =>
              i.status !== 'Revoked' &&
              (i.status === 'Submitted' || new Date(i.expiresAt).getTime() > Date.now()),
          )
          .map((i) => i.contactEmail.toLowerCase()),
      );
      setPreviewRows(
        res.rows.map((r) => ({
          ...r,
          duplicate: activeEmails.has(r.email.trim().toLowerCase()),
        })),
      );
    } catch (err) {
      setPreviewRows([]);
      setError(formatUserFriendlyError(err, 'Could not parse Excel workbook.'));
    }
  }

  async function handleBulkCreate() {
    setBulkLoading(true);
    setError('');
    setEmailNotice(null);
    try {
      const created = await createBulkVendorInvitations(previewRows, skipDuplicates, currentUser);
      setBulkCreated(created);
      let sentCount = 0;
      for (const item of created) {
        const mail = await trySendEmail(
          item.email,
          `Vendor registration invitation — ${item.companyName}`,
          item.emailBody,
        );
        if (mail.sent) sentCount += 1;
      }
      if (created.length > 0) {
        setEmailNotice({
          sent: sentCount === created.length,
          text:
            sentCount > 0
              ? `Created ${created.length} invitation(s); emailed ${sentCount}/${created.length}.`
              : `Created ${created.length} invitation(s). SMTP not configured — copy links below.`,
        });
      }
      setPreviewRows([]);
      await loadInvitations();
    } catch (err) {
      setError(formatUserFriendlyError(err, 'Bulk invitation failed.'));
    } finally {
      setBulkLoading(false);
    }
  }

  async function handleResend(inv: InvitationItem) {
    setError('');
    setEmailNotice(null);
    try {
      const res = await resendVendorInvitation(inv.id, inv.contactEmail, currentUser);
      setActiveActionLink({ id: inv.id, link: res.link });
      const mail = await trySendEmail(
        inv.contactEmail,
        `Reminder: Vendor registration invitation — ${inv.companyName}`,
        `Hello ${inv.contactName || 'Vendor'},\n\nHere is your refreshed VendorFlow registration link (expires in 7 days):\n\n${res.link}\n\nRegards,\nProcurement Team`,
      );
      setEmailNotice({
        sent: mail.sent,
        text: mail.sent
          ? `Reminder email sent to ${inv.contactEmail}.`
          : `Link refreshed. ${mail.note}`,
      });
      await loadInvitations();
    } catch (err) {
      setError(formatUserFriendlyError(err, 'Could not resend invitation.'));
    }
  }

  async function handleRevoke(inv: InvitationItem) {
    setError('');
    try {
      await revokeVendorInvitation(inv.id, inv.contactEmail, currentUser);
      if (activeActionLink?.id === inv.id) setActiveActionLink(null);
      await loadInvitations();
    } catch (err) {
      setError(formatUserFriendlyError(err, 'Could not revoke invitation.'));
    }
  }

  const readyBulkCount = previewRows.filter((r) => !(skipDuplicates && r.duplicate)).length;

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-4 py-2.5 text-[13px] text-[#BE123C]">
          {error}
        </div>
      )}
      {emailNotice && (
        <div
          className={`rounded-lg px-4 py-2.5 text-[13px] border ${
            emailNotice.sent
              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
              : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
          }`}
        >
          {emailNotice.text}
        </div>
      )}

      <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-[#111827]">
            Universal vendor registration link
          </h2>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Share this reusable link with vendors. Each vendor signs in with Google and completes their own private registration.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <code className="text-[12px] font-mono bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#111827] max-w-[320px] truncate">
            {publicUrl || 'Loading…'}
          </code>
          <button
            type="button"
            onClick={async () => {
              await copyToClipboard(publicUrl);
              setCopiedPublic(true);
              setTimeout(() => setCopiedPublic(false), 1800);
            }}
            className="h-9 px-3 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[13px] font-medium text-[#334155] inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copiedPublic ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedPublic ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenVendorPortal}
            className="h-9 px-3 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[13px] font-medium text-[#334155] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Open portal</span>
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[#111827]">
              Invite one vendor
            </h2>
            <p className="text-[13px] text-[#64748B] mt-0.5">
              Generates a unique 7-day link bound to the vendor's email.
            </p>
          </div>
          <form onSubmit={handleSingleInvite} className="space-y-3.5">
            <div>
              <label className="block text-[12px] font-medium text-[#475569] mb-1">
                Vendor company name *
              </label>
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Acme Industrial Supplies Pvt Ltd"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px] text-[#111827] focus:border-[#4338CA] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#475569] mb-1">
                Contact person *
              </label>
              <input
                type="text"
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Rahul Sharma"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px] text-[#111827] focus:border-[#4338CA] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#475569] mb-1">
                Vendor email *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="rahul@acme.example"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px] text-[#111827] focus:border-[#4338CA] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={inviting}
              className="h-10 px-5 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] disabled:opacity-60 text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer"
            >
              {inviting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Create invitation link</span>
            </button>
          </form>

          {latestInvite && (
            <div className="pt-4 border-t border-[#F1F5F9] space-y-2">
              <div className="text-[12px] font-medium text-[#15803D]">
                Invitation created for {latestInvite.companyName} ({latestInvite.email})
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-[12px] font-mono bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 truncate text-[#111827]">
                  {latestInvite.link}
                </code>
                <button
                  type="button"
                  onClick={async () => {
                    await copyToClipboard(latestInvite.link);
                    setCopiedLatest(true);
                    setTimeout(() => setCopiedLatest(false), 1800);
                  }}
                  className="h-9 px-3 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[12px] font-medium text-[#334155] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {copiedLatest ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLatest ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[#111827]">
              Bulk invite from Excel
            </h2>
            <p className="text-[13px] text-[#64748B] mt-0.5">
              Download the template, fill one vendor per row, and upload to preview and detect duplicates.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() =>
                downloadProtectedFile('/api/excel/invite-template', 'vendorflow_bulk_invitations.xlsx')
              }
              className="h-9 px-3.5 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[13px] font-medium text-[#334155] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download template</span>
            </button>
            <label className="h-9 px-3.5 rounded-lg border border-[#CBD5E1] hover:border-[#4338CA] text-[13px] font-medium text-[#111827] inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-[#4338CA]" />
              <span>Upload .xlsx workbook</span>
              <input
                type="file"
                accept=".xlsx"
                onChange={handleExcelUpload}
                className="sr-only"
              />
            </label>
          </div>

          {previewRows.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="border border-[#E2E8F0] rounded-lg overflow-hidden max-h-[200px] overflow-y-auto">
                <table className="w-full text-left text-[12px]">
                  <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#64748B]">
                    <tr>
                      <th className="py-2 px-3">Company</th>
                      <th className="py-2 px-3">Email</th>
                      <th className="py-2 px-3">Check</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {previewRows.map((row, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-3 font-medium text-[#111827]">{row.company}</td>
                        <td className="py-2 px-3 text-[#475569]">{row.email}</td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {row.duplicate ? (
                            <span className="text-[#B45309] font-medium">Already invited</span>
                          ) : (
                            <span className="text-[#15803D] font-medium">New</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <label className="flex items-center gap-2 text-[13px] text-[#334155] cursor-pointer">
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                  className="rounded border-[#CBD5E1] accent-[#4338CA]"
                />
                <span>Skip emails with an existing active invitation</span>
              </label>
              <button
                type="button"
                disabled={bulkLoading || readyBulkCount === 0}
                onClick={handleBulkCreate}
                className="h-9 px-4 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] disabled:opacity-50 text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer"
              >
                {bulkLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Create {readyBulkCount} invitation{readyBulkCount === 1 ? '' : 's'}</span>
              </button>
            </div>
          )}

          {bulkCreated.length > 0 && (
            <div className="pt-3 border-t border-[#F1F5F9] space-y-2 text-[12px]">
              <div className="font-medium text-[#15803D]">
                Created {bulkCreated.length} invitation link(s).
              </div>
              {bulkCreated.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 py-1.5">
                  <span className="truncate font-medium text-[#111827]">{item.email}</span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(item.link)}
                    className="text-[#4338CA] font-medium cursor-pointer shrink-0"
                  >
                    Copy link
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {activeActionLink && (
        <div className="bg-[#EEF2FF] border border-[#C7D2FE] rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[12px] font-medium text-[#312E81]">
              Refreshed link for {activeActionLink.id} (expires in 7 days)
            </div>
            <code className="block text-[12px] font-mono text-[#3730A3] truncate mt-0.5">
              {activeActionLink.link}
            </code>
          </div>
          <button
            type="button"
            onClick={() => copyToClipboard(activeActionLink.link)}
            className="h-8 px-3 rounded-lg bg-white border border-[#C7D2FE] text-[12px] font-medium text-[#312E81] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copy link</span>
          </button>
        </div>
      )}

      <section className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#F1F5F9]">
          <h2 className="text-[15px] font-semibold text-[#111827]">
            Invitation history
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[12px] font-medium text-[#64748B]">
                <th className="py-2.5 px-5 whitespace-nowrap">ID</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Company</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Email</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Expires</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-5 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-[13px]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#64748B]">
                    Loading invitations…
                  </td>
                </tr>
              ) : (
                invitations.map((inv) => {
                  const canManage = inv.status === 'Invited' || inv.status === 'Action requested';
                  return (
                    <tr key={inv.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 px-5 font-mono text-[12px] text-[#475569] whitespace-nowrap">
                        {inv.id}
                      </td>
                      <td className="py-3 px-4 font-medium text-[#111827]">
                        {inv.companyName || 'Self-registered'}
                      </td>
                      <td className="py-3 px-4 text-[#475569]">{inv.contactEmail}</td>
                      <td className="py-3 px-4 text-[12px] text-[#64748B] whitespace-nowrap tabular-nums">
                        {formatTimestamp(inv.expiresAt)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusText status={inv.status} />
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {canManage ? (
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => handleResend(inv)}
                              className="text-[12px] font-medium text-[#4338CA] hover:text-[#3730A3] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Resend</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRevoke(inv)}
                              className="text-[12px] font-medium text-[#BE123C] hover:text-[#9F1239] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" />
                              <span>Revoke</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-[12px] text-[#94A3B8]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
