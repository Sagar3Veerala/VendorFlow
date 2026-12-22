import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Eye,
  FileText,
  Loader2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  apiFetch,
  copyToClipboard,
  downloadProtectedFile,
  exportCsv,
  fetchProtectedBlobUrl,
  formatFileSize,
  formatPendingAge,
  formatTimestamp,
} from '../lib/api';
import { RiskText, StatusText } from './StatusIndicators';
import type {
  ReviewBrief,
  VendorComment,
  VendorRecord,
  AuditEvent,
} from '../types';

type DetailTab = 'overview' | 'documents' | 'checks' | 'activity' | 'actions';

export function VendorRecordsView({
  mode,
  selectedVendorId,
  onSelectVendor,
  onOpenInvite,
  isAdmin,
  onCountsChanged,
}: {
  mode: 'all' | 'queue';
  selectedVendorId: string | null;
  onSelectVendor: (id: string | null) => void;
  onOpenInvite: () => void;
  isAdmin: boolean;
  onCountsChanged: () => void;
}) {
  const [vendors, setVendors] = useState<VendorRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>(mode === 'queue' ? 'Pending' : 'All');
  const [riskFilter, setRiskFilter] = useState<string>('All');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  useEffect(() => {
    setStatusFilter(mode === 'queue' ? 'Pending' : 'All');
    setPage(1);
  }, [mode]);

  async function loadList() {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (mode === 'queue') qs.set('status', 'Pending');
      else if (statusFilter !== 'All') qs.set('status', statusFilter);
      if (riskFilter !== 'All') qs.set('risk', riskFilter);
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<{ vendors: VendorRecord[] }>(`/api/vendors?${qs.toString()}`);
      setVendors(res.vendors);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load vendor records.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadList();
  }, [mode, statusFilter, riskFilter]);

  const filtered = useMemo(() => {
    if (!search.trim()) return vendors;
    const needle = search.trim().toLowerCase();
    return vendors.filter((v) =>
      `${v.id} ${v.companyName} ${v.email} ${v.taxId} ${v.contactName}`
        .toLowerCase()
        .includes(needle),
    );
  }, [vendors, search]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const slice = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  if (selectedVendorId) {
    return (
      <VendorDetailPanel
        vendorId={selectedVendorId}
        onBack={() => {
          onSelectVendor(null);
          loadList();
          onCountsChanged();
        }}
        onUpdated={() => {
          loadList();
          onCountsChanged();
        }}
      />
    );
  }

  function handleExportCsv() {
    exportCsv(
      mode === 'queue' ? 'pending_vendor_reviews.csv' : 'vendor_records.csv',
      ['Vendor ID', 'Company', 'Contact', 'Email', 'Country', 'Tax ID', 'PAN', 'Bank', 'Account Holder', 'IFSC', 'Status', 'Risk', 'Reviewer', 'Created At', 'Updated At'],
      filtered.map((v) => [
        v.id,
        v.companyName,
        v.contactName,
        v.email,
        v.country,
        v.taxId,
        v.pan,
        v.bankName,
        v.accountName,
        v.ifsc,
        v.status,
        v.risk,
        v.reviewer,
        v.createdAt,
        v.updatedAt ?? '',
      ]),
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search company, ID, email, or GSTIN"
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#E2E8F0] bg-white text-[13px] text-[#111827] placeholder:text-[#94A3B8] focus:border-[#4338CA] focus:ring-2 focus:ring-[#4338CA]/15 focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {mode !== 'queue' && (
            <div className="flex items-center gap-0.5 p-0.5 bg-[#E2E8F0]/60 rounded-lg">
              {['All', 'Pending', 'Approved', 'Rejected'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setStatusFilter(st);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 text-[12px] font-medium rounded-md transition cursor-pointer whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-white text-[#111827] shadow-2xs'
                      : 'text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          )}
          <select
            value={riskFilter}
            onChange={(e) => {
              setRiskFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by risk"
            className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-[13px] text-[#334155] focus:border-[#4338CA] focus:outline-none cursor-pointer"
          >
            <option value="All">All risks</option>
            <option value="Low">Low risk</option>
            <option value="Medium">Medium risk</option>
            <option value="High">High risk</option>
          </select>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] disabled:opacity-50 text-[13px] font-medium text-[#334155] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-xl p-4 text-[13px] text-[#BE123C]">
          {error}
        </div>
      )}

      <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[12px] font-medium text-[#64748B]">
                <th className="py-2.5 px-5 whitespace-nowrap">Vendor ID</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Company</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Tax ID</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Risk</th>
                <th className="py-2.5 px-4 whitespace-nowrap">
                  {mode === 'queue' ? 'Age' : 'Submitted'}
                </th>
                <th className="py-2.5 px-5 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-[13px]">
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td colSpan={7} className="py-4 px-5">
                      <div className="h-4 bg-[#F1F5F9] rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : slice.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-6 text-center">
                    <p className="text-[14px] font-medium text-[#111827]">
                      {mode === 'queue'
                        ? 'No pending vendor reviews'
                        : 'No matching vendor records'}
                    </p>
                    <p className="mt-1 text-[13px] text-[#64748B]">
                      {mode === 'queue'
                        ? 'All submissions have been reviewed or approved.'
                        : 'Try clearing filters or inviting a new vendor.'}
                    </p>
                    {isAdmin && mode !== 'queue' && (
                      <button
                        type="button"
                        onClick={onOpenInvite}
                        className="mt-4 px-4 py-2 rounded-lg bg-[#4338CA] text-white text-[13px] font-medium cursor-pointer"
                      >
                        Invite vendor
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                slice.map((vendor) => {
                  const age = formatPendingAge(vendor.createdAt);
                  return (
                    <tr
                      key={vendor.id}
                      onClick={() => onSelectVendor(vendor.id)}
                      className="hover:bg-[#F8FAFC] transition cursor-pointer"
                    >
                      <td className="py-3 px-5 font-mono text-[12px] text-[#4338CA] font-medium whitespace-nowrap">
                        {vendor.id}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#111827]">{vendor.companyName}</div>
                        <div className="text-[12px] text-[#64748B]">{vendor.email}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-[12px] text-[#475569] whitespace-nowrap">
                        {vendor.taxId || '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusText status={vendor.status} />
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <RiskText risk={vendor.risk} />
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-[12px] tabular-nums">
                        {mode === 'queue' ? (
                          <span className={age.urgent ? 'text-[#BE123C] font-medium' : 'text-[#64748B]'}>
                            {age.label}
                          </span>
                        ) : (
                          <span className="text-[#64748B]">{formatTimestamp(vendor.createdAt)}</span>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectVendor(vendor.id);
                          }}
                          className="text-[13px] font-medium text-[#4338CA] hover:text-[#3730A3] cursor-pointer"
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {!loading && filtered.length > 0 && (
          <div className="px-5 py-3 border-t border-[#F1F5F9] flex items-center justify-between text-[12px] text-[#64748B] tabular-nums">
            <span>
              Showing {(currentPage - 1) * pageSize + 1}–
              {Math.min(currentPage * pageSize, filtered.length)} of {filtered.length} records
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded-md border border-[#E2E8F0] hover:bg-[#F8FAFC] disabled:opacity-40 text-[#334155] cursor-pointer"
              >
                Previous
              </button>
              <span className="px-1">
                {currentPage} / {pageCount}
              </span>
              <button
                type="button"
                disabled={currentPage >= pageCount}
                onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                className="px-2.5 py-1 rounded-md border border-[#E2E8F0] hover:bg-[#F8FAFC] disabled:opacity-40 text-[#334155] cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function VendorDetailPanel({
  vendorId,
  onBack,
  onUpdated,
}: {
  vendorId: string;
  onBack: () => void;
  onUpdated: () => void;
}) {
  const [vendor, setVendor] = useState<VendorRecord | null>(null);
  const [comments, setComments] = useState<VendorComment[]>([]);
  const [history, setHistory] = useState<AuditEvent[]>([]);
  const [hasLinkedInvite, setHasLinkedInvite] = useState(false);
  const [tab, setTab] = useState<DetailTab>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Comment state
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  // Decision state
  const [decisionNote, setDecisionNote] = useState('');
  const [deciding, setDeciding] = useState(false);

  // Update request state
  const [requestType, setRequestType] = useState('Details and documents');
  const [requestMessage, setRequestMessage] = useState('');
  const [sendingUpdate, setSendingUpdate] = useState(false);
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Gemini AI review brief state
  const [brief, setBrief] = useState<ReviewBrief | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState('');

  // Preview modal
  const [previewDoc, setPreviewDoc] = useState<{
    filename: string;
    mimeType: string;
    url: string;
  } | null>(null);

  async function loadDetail() {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{
        vendor: VendorRecord;
        comments: VendorComment[];
        history: AuditEvent[];
        hasLinkedInvite: boolean;
      }>(`/api/vendors/${encodeURIComponent(vendorId)}`);
      setVendor(res.vendor);
      setComments(res.comments);
      setHistory(res.history);
      setHasLinkedInvite(res.hasLinkedInvite);

      const issues = res.vendor.findings.map((f) => `- ${f.finding}`).join('\n');
      setRequestMessage(
        `Hello ${res.vendor.contactName || 'Vendor'},\n\nPlease review and update your registration details or supporting documents:\n${issues || '- Please provide the additional information requested by Procurement.'}\n\nUse your secure VendorFlow link to resubmit.\n\nRegards,\nProcurement Team`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load vendor record.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDetail();
    return () => {
      if (previewDoc?.url) URL.revokeObjectURL(previewDoc.url);
    };
  }, [vendorId]);

  async function handlePostComment(e: React.FormEvent) {
    e.preventDefault();
    if (!commentText.trim()) return;
    setPostingComment(true);
    try {
      await apiFetch(`/api/vendors/${encodeURIComponent(vendorId)}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: commentText.trim() }),
      });
      setCommentText('');
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post note.');
    } finally {
      setPostingComment(false);
    }
  }

  async function handleDecision(decision: 'Approved' | 'Rejected') {
    setDeciding(true);
    setError('');
    try {
      await apiFetch(`/api/vendors/${encodeURIComponent(vendorId)}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, note: decisionNote.trim() }),
      });
      setDecisionNote('');
      await loadDetail();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record decision.');
    } finally {
      setDeciding(false);
    }
  }

  async function handleRequestUpdate(e: React.FormEvent) {
    e.preventDefault();
    setSendingUpdate(true);
    setError('');
    try {
      const res = await apiFetch<{ link: string }>(
        `/api/vendors/${encodeURIComponent(vendorId)}/request-update`,
        {
          method: 'POST',
          body: JSON.stringify({ requestType, message: requestMessage }),
        },
      );
      setGeneratedLink(res.link);
      await loadDetail();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create update link.');
    } finally {
      setSendingUpdate(false);
    }
  }

  async function handleGenerateBrief() {
    setBriefLoading(true);
    setBriefError('');
    try {
      const res = await apiFetch<{ brief: ReviewBrief }>('/api/ai/review-brief', {
        method: 'POST',
        body: JSON.stringify({ vendorId }),
      });
      setBrief(res.brief);
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : 'Unable to generate review brief.');
    } finally {
      setBriefLoading(false);
    }
  }

  async function handlePreviewDocument(docId: string, filename: string, mimeType: string) {
    try {
      const url = await fetchProtectedBlobUrl(
        `/api/documents/${encodeURIComponent(vendorId)}/${encodeURIComponent(docId)}`,
      );
      setPreviewDoc({ filename, mimeType, url });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview unavailable.');
    }
  }

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-[14px] text-[#64748B]">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading vendor record…</span>
      </div>
    );
  }

  if (!vendor) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#475569] hover:text-[#111827] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to records</span>
        </button>
        <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-xl p-5 text-[14px] text-[#BE123C]">
          {error || 'Vendor record not found.'}
        </div>
      </div>
    );
  }

  const age = formatPendingAge(vendor.createdAt);
  const tabs: Array<{ id: DetailTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'documents', label: `Documents (${vendor.documents.length})` },
    { id: 'checks', label: `Checks (${vendor.findings.length})` },
    { id: 'activity', label: `Activity & notes (${comments.length})` },
    { id: 'actions', label: 'Actions' },
  ];

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#475569] hover:text-[#111827] cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to vendor list</span>
      </button>

      <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-[20px] font-semibold tracking-tight text-[#111827]">
            {vendor.companyName}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-[#64748B]">
            <span className="font-mono text-[#334155]">{vendor.id}</span>
            <span aria-hidden="true">·</span>
            <span>Submitted {formatTimestamp(vendor.createdAt)}</span>
            {vendor.updatedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span>Updated {formatTimestamp(vendor.updatedAt)}</span>
              </>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="text-[11px] font-medium text-[#64748B] mb-1">Status</div>
            <div className="flex items-center gap-2.5">
              <StatusText status={vendor.status} />
              {vendor.status === 'Pending' && (
                <span className={`text-[12px] tabular-nums ${age.urgent ? 'text-[#BE123C] font-medium' : 'text-[#64748B]'}`}>
                  · {age.label}
                </span>
              )}
            </div>
          </div>
          <div className="h-8 w-px bg-[#E2E8F0]" />
          <div>
            <div className="text-[11px] font-medium text-[#64748B] mb-1">Risk</div>
            <RiskText risk={vendor.risk} />
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-4 py-2.5 text-[13px] text-[#BE123C]">
          {error}
        </div>
      )}

      <div className="border-b border-[#E2E8F0] flex items-center gap-6 overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`pb-3 text-[13px] font-medium border-b-2 transition whitespace-nowrap cursor-pointer ${
              tab === t.id
                ? 'border-[#4338CA] text-[#4338CA]'
                : 'border-transparent text-[#64748B] hover:text-[#111827]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <h3 className="text-[14px] font-semibold text-[#111827]">
              Company and contact
            </h3>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-[13px]">
              <div>
                <dt className="text-[#64748B] text-[12px]">Contact person</dt>
                <dd className="mt-0.5 font-medium text-[#111827]">{vendor.contactName || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#64748B] text-[12px]">Email</dt>
                <dd className="mt-0.5 font-medium text-[#111827] break-all">{vendor.email || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#64748B] text-[12px]">Country</dt>
                <dd className="mt-0.5 font-medium text-[#111827]">{vendor.country || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#64748B] text-[12px]">Tax ID (GSTIN)</dt>
                <dd className="mt-0.5 font-mono text-[#111827]">{vendor.taxId || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#64748B] text-[12px]">PAN</dt>
                <dd className="mt-0.5 font-mono text-[#111827]">{vendor.pan || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#64748B] text-[12px]">Assigned reviewer</dt>
                <dd className="mt-0.5 font-medium text-[#111827]">{vendor.reviewer || '—'}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[#64748B] text-[12px]">Registered address</dt>
                <dd className="mt-0.5 text-[#334155] leading-relaxed">{vendor.address || '—'}</dd>
              </div>
            </dl>
          </section>

          <div className="space-y-6">
            <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
              <h3 className="text-[14px] font-semibold text-[#111827]">
                Banking details
              </h3>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-[13px]">
                <div>
                  <dt className="text-[#64748B] text-[12px]">Bank name</dt>
                  <dd className="mt-0.5 font-medium text-[#111827]">{vendor.bankName || '—'}</dd>
                </div>
                <div>
                  <dt className="text-[#64748B] text-[12px]">Account holder</dt>
                  <dd className="mt-0.5 font-medium text-[#111827]">{vendor.accountName || '—'}</dd>
                </div>
                <div>
                  <dt className="text-[#64748B] text-[12px]">Account number</dt>
                  <dd className="mt-0.5 font-mono text-[#111827]">{vendor.accountNumber || '—'}</dd>
                </div>
                <div>
                  <dt className="text-[#64748B] text-[12px]">IFSC code</dt>
                  <dd className="mt-0.5 font-mono text-[#111827]">{vendor.ifsc || '—'}</dd>
                </div>
              </dl>
            </section>

            <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-2.5">
              <h3 className="text-[14px] font-semibold text-[#111827]">
                Decision summary
              </h3>
              <p className="text-[13px] text-[#334155] leading-relaxed">
                {vendor.decisionReason}
              </p>
              {(vendor.decidedBy || vendor.decidedAt) && (
                <p className="text-[12px] text-[#64748B] pt-1">
                  Recorded by {vendor.decidedBy || '—'}
                  {vendor.decidedAt ? ` · ${formatTimestamp(vendor.decidedAt)}` : ''}
                </p>
              )}
              {vendor.reviewNote && (
                <div className="pt-2 border-t border-[#F1F5F9]">
                  <div className="text-[12px] text-[#64748B]">Reviewer note</div>
                  <p className="mt-0.5 text-[13px] text-[#111827]">{vendor.reviewNote}</p>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {tab === 'documents' && (
        <div className="space-y-4">
          {vendor.documents.length === 0 ? (
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-8 text-center text-[14px] text-[#64748B]">
              No supporting documents were attached to this submission.
            </div>
          ) : (
            vendor.documents.map((doc) => {
              const entries = Object.entries(doc.identifiers || {}).filter(([, v]) => Boolean(v));
              return (
                <article
                  key={doc.id}
                  className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <FileText className="w-5 h-5 text-[#4338CA] mt-0.5 shrink-0" />
                      <div>
                        <h3 className="text-[14px] font-semibold text-[#111827]">
                          {doc.type}
                        </h3>
                        <p className="text-[12px] text-[#64748B] mt-0.5">
                          <span className="font-mono">{doc.filename}</span> · {formatFileSize(doc.size)} · {doc.readNote}
                        </p>
                      </div>
                    </div>
                    {doc.storedAs ? (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handlePreviewDocument(doc.id, doc.filename, doc.mimeType)}
                          className="h-8 px-3 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[12px] font-medium text-[#334155] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadProtectedFile(
                              `/api/documents/${encodeURIComponent(vendor.id)}/${encodeURIComponent(doc.id)}`,
                              doc.filename,
                            )
                          }
                          className="h-8 px-3 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[12px] font-medium text-[#334155] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download</span>
                        </button>
                      </div>
                    ) : (
                      <span className="text-[12px] text-[#94A3B8] whitespace-nowrap">
                        Seeded demo metadata
                      </span>
                    )}
                  </div>

                  {entries.length > 0 && (
                    <div className="pt-3 border-t border-[#F1F5F9] grid grid-cols-2 sm:grid-cols-4 gap-3 text-[12px]">
                      {entries.map(([key, val]) => {
                        const conf = doc.confidence?.[key];
                        return (
                          <div key={key}>
                            <div className="text-[#64748B] capitalize">
                              {key.replace(/([A-Z])/g, ' $1')}
                              {conf && (
                                <span
                                  className={`ml-1.5 ${
                                    conf === 'high'
                                      ? 'text-[#15803D]'
                                      : conf === 'medium'
                                        ? 'text-[#B45309]'
                                        : 'text-[#BE123C]'
                                  }`}
                                >
                                  ({conf})
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 font-mono text-[#111827] break-all">{val}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {doc.flags && doc.flags.length > 0 && (
                    <div className="pt-2 text-[12px] text-[#BE123C]">
                      Flags: {doc.flags.join(' · ')}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {tab === 'checks' && (
        <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
          {vendor.findings.length === 0 ? (
            <div className="p-8 text-center text-[14px] text-[#15803D] font-medium">
              All configured format, duplicate, and cross-document checks passed.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[12px] font-medium text-[#64748B]">
                  <th className="py-2.5 px-5">Check</th>
                  <th className="py-2.5 px-4">Finding</th>
                  <th className="py-2.5 px-5 whitespace-nowrap">Severity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] text-[13px]">
                {vendor.findings.map((f, idx) => (
                  <tr key={idx}>
                    <td className="py-3.5 px-5 font-medium text-[#111827] whitespace-nowrap">
                      {f.check}
                    </td>
                    <td className="py-3.5 px-4 text-[#475569]">{f.finding}</td>
                    <td className="py-3.5 px-5 whitespace-nowrap">
                      <RiskText risk={f.severity} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'activity' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-[14px] font-semibold text-[#111827]">
                Internal comments
              </h3>
              <p className="text-[12px] text-[#64748B] mt-0.5">
                Visible only to Admin and Approver accounts. Vendors never see these notes.
              </p>
            </div>
            <form onSubmit={handlePostComment} className="space-y-3">
              <textarea
                rows={3}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Record verification calls, checks, or reviewer context…"
                className="w-full p-3 rounded-lg border border-[#CBD5E1] text-[13px] text-[#111827] focus:border-[#4338CA] focus:ring-2 focus:ring-[#4338CA]/15 focus:outline-none resize-none"
              />
              <button
                type="submit"
                disabled={postingComment || !commentText.trim()}
                className="px-4 py-2 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] disabled:opacity-50 text-white text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                {postingComment && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Post note</span>
              </button>
            </form>
            <div className="pt-2 divide-y divide-[#F1F5F9]">
              {comments.length === 0 ? (
                <p className="py-4 text-[13px] text-[#64748B]">No internal comments yet.</p>
              ) : (
                comments.map((c) => (
                  <div key={c.id} className="py-3">
                    <div className="text-[12px] text-[#64748B]">
                      <span className="font-medium text-[#111827]">{c.author}</span> ·{' '}
                      {formatTimestamp(c.createdAt)}
                    </div>
                    <p className="mt-1 text-[13px] text-[#334155] leading-relaxed">{c.body}</p>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#F1F5F9]">
              <h3 className="text-[14px] font-semibold text-[#111827]">Audit history</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[12px] font-medium text-[#64748B]">
                    <th className="py-2.5 px-5 whitespace-nowrap">Time</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Action</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">By</th>
                    <th className="py-2.5 px-5">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] text-[12px]">
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td className="py-3 px-5 font-mono text-[#64748B] whitespace-nowrap">
                        {formatTimestamp(h.timestamp)}
                      </td>
                      <td className="py-3 px-4 font-medium text-[#111827] whitespace-nowrap">
                        {h.action}
                      </td>
                      <td className="py-3 px-4 text-[#475569] whitespace-nowrap">{h.actor}</td>
                      <td className="py-3 px-5 text-[#475569]">{h.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {tab === 'actions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            {vendor.status === 'Pending' && (
              <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
                <div>
                  <h3 className="text-[15px] font-semibold text-[#111827]">
                    Review decision
                  </h3>
                  <p className="text-[13px] text-[#64748B] mt-0.5">
                    Record a short reason so the decision is clear in the audit trail.
                  </p>
                </div>
                <input
                  type="text"
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  placeholder="Optional decision note"
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px] text-[#111827] focus:border-[#4338CA] focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={deciding}
                    onClick={() => handleDecision('Approved')}
                    className="h-10 px-5 rounded-lg bg-[#15803D] hover:bg-[#166534] disabled:opacity-60 text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer"
                  >
                    {deciding && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Approve vendor</span>
                  </button>
                  <button
                    type="button"
                    disabled={deciding}
                    onClick={() => handleDecision('Rejected')}
                    className="h-10 px-5 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] hover:bg-[#FFE4E6] disabled:opacity-60 text-[#BE123C] text-[14px] font-medium cursor-pointer"
                  >
                    Reject vendor
                  </button>
                </div>
              </section>
            )}

            {vendor.status !== 'Approved' && (
              <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
                <div>
                  <h3 className="text-[15px] font-semibold text-[#111827]">
                    Request vendor update
                  </h3>
                  <p className="text-[13px] text-[#64748B] mt-0.5">
                    Issue a secure 7-day link so the vendor can correct details or re-upload documents.
                  </p>
                </div>
                {!hasLinkedInvite ? (
                  <p className="text-[13px] text-[#64748B]">
                    No invitation record is linked to this vendor, so an update link cannot be issued.
                  </p>
                ) : (
                  <form onSubmit={handleRequestUpdate} className="space-y-4">
                    <div>
                      <label className="block text-[12px] font-medium text-[#475569] mb-1">
                        What should the vendor update?
                      </label>
                      <select
                        value={requestType}
                        onChange={(e) => setRequestType(e.target.value)}
                        className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[14px] text-[#111827] focus:border-[#4338CA] focus:outline-none"
                      >
                        <option>Details and documents</option>
                        <option>Registration details</option>
                        <option>Supporting documents</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[#475569] mb-1">
                        Message to vendor
                      </label>
                      <textarea
                        rows={6}
                        value={requestMessage}
                        onChange={(e) => setRequestMessage(e.target.value)}
                        className="w-full p-3 rounded-lg border border-[#CBD5E1] text-[13px] text-[#111827] leading-relaxed focus:border-[#4338CA] focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={sendingUpdate}
                      className="h-10 px-5 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] disabled:opacity-60 text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer"
                    >
                      {sendingUpdate && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>Generate 7-day update link</span>
                    </button>
                  </form>
                )}

                {generatedLink && (
                  <div className="pt-4 border-t border-[#F1F5F9] space-y-2">
                    <div className="text-[12px] font-medium text-[#15803D]">
                      Update link ready (expires in 7 days)
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 text-[12px] font-mono bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 overflow-x-auto text-[#111827]">
                        {generatedLink}
                      </code>
                      <button
                        type="button"
                        onClick={async () => {
                          await copyToClipboard(generatedLink);
                          setCopiedLink(true);
                          setTimeout(() => setCopiedLink(false), 1800);
                        }}
                        className="h-9 px-3 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[12px] font-medium text-[#334155] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        {copiedLink ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {vendor.status === 'Approved' && (
              <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 text-[14px] text-[#475569]">
                This vendor is approved. No follow-up action is currently needed.
              </div>
            )}
          </div>

          <section className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4 h-fit">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-semibold text-[#111827]">
                  AI review brief
                </h3>
                <p className="text-[12px] text-[#64748B] mt-0.5">
                  Summarize findings and draft a tailored vendor follow-up message.
                </p>
              </div>
              <Sparkles className="w-4 h-4 text-[#4338CA] shrink-0 mt-1" />
            </div>
            <button
              type="button"
              onClick={handleGenerateBrief}
              disabled={briefLoading}
              className="w-full h-9 px-4 rounded-lg border border-[#CBD5E1] hover:border-[#4338CA] hover:bg-[#EEF2FF]/60 text-[13px] font-medium text-[#111827] inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
            >
              {briefLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-[#4338CA]" />
              )}
              <span>{brief ? 'Regenerate review brief' : 'Generate review brief'}</span>
            </button>
            {briefError && (
              <p className="text-[12px] text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2">
                {briefError}
              </p>
            )}
            {brief && (
              <div className="space-y-4 pt-3 border-t border-[#F1F5F9] text-[13px]">
                <div>
                  <div className="text-[12px] font-medium text-[#64748B]">Recommendation</div>
                  <div className="mt-0.5 font-semibold text-[#111827]">{brief.recommendation}</div>
                </div>
                <div>
                  <div className="text-[12px] font-medium text-[#64748B]">Summary</div>
                  <p className="mt-1 text-[#334155] leading-relaxed">{brief.summary}</p>
                </div>
                <div>
                  <div className="text-[12px] font-medium text-[#64748B]">Key checks</div>
                  <ul className="mt-1 space-y-1.5 text-[#334155] list-disc pl-4">
                    {brief.keyChecks.map((check, i) => (
                      <li key={i}>{check}</li>
                    ))}
                  </ul>
                </div>
                {vendor.status !== 'Approved' && hasLinkedInvite && (
                  <button
                    type="button"
                    onClick={() => setRequestMessage(brief.emailBody)}
                    className="w-full h-9 px-3 rounded-lg bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[#3730A3] text-[12px] font-medium cursor-pointer"
                  >
                    Use drafted email in update request
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {previewDoc && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/60 flex items-center justify-center p-4"
          onClick={() => {
            URL.revokeObjectURL(previewDoc.url);
            setPreviewDoc(null);
          }}
        >
          <div
            className="bg-white rounded-xl border border-[#E2E8F0] w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between">
              <span className="text-[14px] font-semibold text-[#111827] truncate">
                {previewDoc.filename}
              </span>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewDoc.url);
                  setPreviewDoc(null);
                }}
                className="p-1.5 rounded-md hover:bg-[#F1F5F9] text-[#64748B] cursor-pointer"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-[#F8FAFC] p-4 flex items-center justify-center min-h-[420px]">
              {previewDoc.mimeType.startsWith('image/') ? (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.filename}
                  className="max-w-full max-h-[72vh] rounded-lg border border-[#E2E8F0]"
                />
              ) : (
                <iframe
                  src={previewDoc.url}
                  title={previewDoc.filename}
                  className="w-full h-[72vh] rounded-lg border border-[#E2E8F0] bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
