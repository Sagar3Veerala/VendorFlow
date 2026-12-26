import { useRef, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  Download,
  FileSpreadsheet,
  Loader2,
  LogOut,
  Save,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { StatusText } from './StatusIndicators';
import {
  COUNTRY_OPTIONS,
  apiFetch,
  downloadProtectedFile,
  formatFileSize,
  formatTimestamp,
} from '../lib/api';
import { saveVendorDraft, submitVendorRegistration } from '../lib/firestoreStore';
import { formatUserFriendlyError } from '../firebase';
import type {
  ExtractedDocItem,
  SubmittedVendorView,
  VendorDocument,
  VendorFormValues,
  VendorPortalInvitation,
  VendorRecord,
} from '../types';

function makeDocId(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return `DOC-${Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

export function VendorPortalView({
  firebaseUser,
  invitation,
  initialDraft,
  initialSubmittedVendor,
  rawSubmittedVendor,
  accountName,
  canReturnToStaff,
  onReturnToStaff,
  onSignOut,
  onSubmitted,
}: {
  firebaseUser: FirebaseUser;
  invitation: VendorPortalInvitation;
  initialDraft: { updatedAt: string; data: Partial<VendorFormValues> } | null;
  initialSubmittedVendor: SubmittedVendorView | null;
  rawSubmittedVendor: VendorRecord | null;
  accountName: string;
  canReturnToStaff: boolean;
  onReturnToStaff: () => void;
  onSignOut: () => void;
  onSubmitted: (vendor: SubmittedVendorView) => void;
}) {
  const isActionRequested = invitation.status === 'Action requested';
  const showStatusView = invitation.status === 'Submitted' && initialSubmittedVendor;

  const [form, setForm] = useState<VendorFormValues>({
    companyName:
      initialDraft?.data.companyName ??
      initialSubmittedVendor?.companyName ??
      invitation.companyName ??
      '',
    contactName:
      initialDraft?.data.contactName ??
      initialSubmittedVendor?.contactName ??
      invitation.contactName ??
      accountName ??
      '',
    country: initialDraft?.data.country ?? initialSubmittedVendor?.country ?? 'India',
    taxId: initialDraft?.data.taxId ?? initialSubmittedVendor?.taxId ?? '',
    pan: initialDraft?.data.pan ?? initialSubmittedVendor?.pan ?? '',
    bankName: initialDraft?.data.bankName ?? initialSubmittedVendor?.bankName ?? '',
    accountName: initialDraft?.data.accountName ?? initialSubmittedVendor?.accountName ?? '',
    accountNumber: initialDraft?.data.accountNumber ?? initialSubmittedVendor?.accountNumber ?? '',
    ifsc: initialDraft?.data.ifsc ?? initialSubmittedVendor?.ifsc ?? '',
    address: initialDraft?.data.address ?? initialSubmittedVendor?.address ?? '',
  });

  const [gstFile, setGstFile] = useState<File | null>(null);
  const [bankFile, setBankFile] = useState<File | null>(null);
  const [companyFile, setCompanyFile] = useState<File | null>(null);
  const extractedCacheRef = useRef<Map<string, ExtractedDocItem>>(new Map());

  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(initialDraft?.updatedAt ?? null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Excel modal
  const [showExcel, setShowExcel] = useState(false);
  const [excelLoading, setExcelLoading] = useState(false);

  // AI extraction modal
  const [showAi, setShowAi] = useState(false);
  const [aiFiles, setAiFiles] = useState<File[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResults, setAiResults] = useState<ExtractedDocItem[]>([]);
  const [aiError, setAiError] = useState('');

  function updateField<K extends keyof VendorFormValues>(key: K, value: VendorFormValues[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSaveDraft() {
    setSavingDraft(true);
    setError('');
    setNotice('');
    try {
      const res = await saveVendorDraft(firebaseUser, invitation.id, form);
      setDraftSavedAt(res.updatedAt);
      setNotice(`Draft saved at ${formatTimestamp(res.updatedAt)}.`);
    } catch (err) {
      setError(formatUserFriendlyError(err, 'Unable to save draft.'));
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleExcelPrefill(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setExcelLoading(true);
    setError('');
    const body = new FormData();
    body.append('file', file);
    try {
      const res = await apiFetch<{ prefill: Partial<VendorFormValues> }>(
        '/api/excel/registration-prefill',
        { method: 'POST', body },
      );
      setForm((prev) => ({
        ...prev,
        ...Object.fromEntries(
          Object.entries(res.prefill).filter(([, v]) => Boolean(v)),
        ),
      }));
      setNotice('Form fields prefilled from Excel workbook. Review before submitting.');
      setShowExcel(false);
    } catch (err) {
      setError(formatUserFriendlyError(err, 'Could not read Excel workbook.'));
    } finally {
      setExcelLoading(false);
    }
  }

  async function handleAiExtract() {
    if (aiFiles.length === 0) return;
    setAiLoading(true);
    setAiError('');
    setAiResults([]);
    const body = new FormData();
    aiFiles.forEach((f) => body.append('files', f));
    try {
      const res = await apiFetch<{ results: ExtractedDocItem[] }>('/api/ai/extract', {
        method: 'POST',
        body,
      });
      setAiResults(res.results);
      // Cache extracted results by filename so Submit never re-runs extraction on the same files.
      for (const item of res.results) {
        if (item.filename) {
          extractedCacheRef.current.set(item.filename.toLowerCase(), item);
        }
      }
    } catch (err) {
      setAiError(formatUserFriendlyError(err, 'Document extraction failed.'));
    } finally {
      setAiLoading(false);
    }
  }

  function applyAiSuggestions() {
    const updates: Partial<VendorFormValues> = {};
    for (const r of aiResults) {
      if (r.companyName && !updates.companyName) updates.companyName = r.companyName;
      if (r.taxId && !updates.taxId) updates.taxId = r.taxId;
      if (r.pan && !updates.pan) updates.pan = r.pan;
      if (r.bankName && !updates.bankName) updates.bankName = r.bankName;
      if (r.accountName && !updates.accountName) updates.accountName = r.accountName;
      if (r.accountNumber && !updates.accountNumber) updates.accountNumber = r.accountNumber;
      if (r.ifsc && !updates.ifsc) updates.ifsc = r.ifsc;
      if (r.address && !updates.address) updates.address = r.address;
    }
    setForm((prev) => ({ ...prev, ...updates }));
    setNotice('Prefilled values from uploaded documents. Review every field and attach the required files before submitting.');
    setShowAi(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);

    try {
      const allSlots: Array<{ key: 'gst' | 'bank' | 'company'; label: string; file: File | null }> = [
        { key: 'gst', label: 'GST registration certificate', file: gstFile },
        { key: 'bank', label: 'Bank proof', file: bankFile },
        { key: 'company', label: 'Company registration certificate', file: companyFile },
      ];
      const slots = allSlots.filter((s) => Boolean(s.file));

      // Extract only files not already cached from "Extract from documents", in ONE parallel request.
      const uncached = slots.filter(
        (s) => s.file && !extractedCacheRef.current.has(s.file.name.toLowerCase()),
      );
      if (uncached.length > 0) {
        try {
          const fd = new FormData();
          for (const slot of uncached) {
            if (slot.file) fd.append('files', slot.file);
          }
          const extractedRes = await apiFetch<{ results: ExtractedDocItem[] }>('/api/ai/extract', {
            method: 'POST',
            body: fd,
          });
          for (const item of extractedRes.results || []) {
            if (item.filename) {
              extractedCacheRef.current.set(item.filename.toLowerCase(), item);
            }
          }
        } catch {
          // Proceed cleanly with form submission; missing metadata routes for review.
        }
      }

      const uploadedDocs: VendorDocument[] = [];
      for (const slot of slots) {
        if (!slot.file) continue;
        const item = extractedCacheRef.current.get(slot.file.name.toLowerCase());
        let identifiers: Record<string, string | undefined> = {};
        let confidence: Record<string, 'high' | 'medium' | 'low'> | undefined;
        let flags: string[] | undefined;
        let readNote = 'Document uploaded and metadata recorded.';
        let extractedBy: 'gemini' | 'none' = 'none';

        if (item) {
          identifiers = {
            companyName: item.companyName,
            taxId: item.taxId,
            pan: item.pan,
            bankName: item.bankName,
            accountName: item.accountName,
            accountNumber: item.accountNumber,
            ifsc: item.ifsc,
            address: item.address,
          };
          confidence = item.confidence;
          flags = item.flags;
          readNote = item.summary || readNote;
          extractedBy = 'gemini';
        }

        uploadedDocs.push({
          id: makeDocId(),
          category: slot.key,
          type: slot.label,
          filename: slot.file.name,
          mimeType: slot.file.type || 'application/octet-stream',
          size: slot.file.size,
          storedAs: null,
          readNote,
          extractedBy,
          identifiers,
          confidence,
          flags,
        });
      }

      const submitted = await submitVendorRegistration(
        firebaseUser,
        invitation,
        rawSubmittedVendor,
        form,
        uploadedDocs,
      );
      onSubmitted(submitted);
    } catch (err) {
      setError(formatUserFriendlyError(err, 'Could not submit registration.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F6F7F9]">
      <header className="bg-white border-b border-[#E2E8F0]">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-4 whitespace-nowrap shrink-0">
            <div className="flex items-center gap-2.5">
              <BrandMark size={26} />
              <span className="text-[16px] font-bold tracking-tight text-[#111827]">
                VendorFlow AI
              </span>
            </div>
            {canReturnToStaff && (
              <button
                type="button"
                onClick={onReturnToStaff}
                className="text-[12px] font-medium text-[#4338CA] hover:text-[#3730A3] inline-flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to workspace</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-4 text-[13px] min-w-0">
            <span className="text-[#475569] truncate">
              {accountName || invitation.contactName || 'Vendor'} · {invitation.contactEmail}
            </span>
            <button
              type="button"
              onClick={onSignOut}
              className="text-[#64748B] hover:text-[#111827] inline-flex items-center gap-1.5 font-medium cursor-pointer shrink-0 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-8">
        {showStatusView ? (
          <div className="space-y-6">
            <div>
              <h1 className="text-[22px] font-semibold tracking-tight text-[#111827]">
                Your vendor registration
              </h1>
              <p className="mt-1 text-[14px] text-[#64748B]">
                Reference <span className="font-mono text-[#334155]">{initialSubmittedVendor.id}</span> · Submitted{' '}
                {formatTimestamp(initialSubmittedVendor.createdAt)}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
              <div className="md:col-span-4 bg-white border border-[#E2E8F0] rounded-xl p-6">
                <div className="text-[12px] font-medium text-[#64748B] mb-2">Current status</div>
                <StatusText status={initialSubmittedVendor.publicStatus} />
              </div>
              <div className="md:col-span-8 bg-white border border-[#E2E8F0] rounded-xl p-6">
                <div className="text-[13px] font-semibold text-[#111827] mb-1">Next step</div>
                <p className="text-[14px] text-[#475569] leading-relaxed">
                  {initialSubmittedVendor.publicStatus === 'Approved'
                    ? 'Your registration is approved. Procurement will contact you if anything else is needed.'
                    : initialSubmittedVendor.publicStatus === 'Under review'
                      ? 'Procurement is reviewing your submission. If more information is needed, they will send an update link.'
                      : 'Your registration is not approved at this time. Contact the procurement team for next steps.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <section className="bg-white border border-[#E2E8F0] rounded-xl p-6">
                <h2 className="text-[14px] font-semibold text-[#111827] mb-4">Company details</h2>
                <dl className="grid grid-cols-2 gap-4 text-[13px]">
                  <div>
                    <dt className="text-[12px] text-[#64748B]">Company</dt>
                    <dd className="mt-0.5 font-medium text-[#111827]">{initialSubmittedVendor.companyName}</dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[#64748B]">Contact</dt>
                    <dd className="mt-0.5 font-medium text-[#111827]">{initialSubmittedVendor.contactName}</dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[#64748B]">Tax ID</dt>
                    <dd className="mt-0.5 font-mono text-[#111827]">{initialSubmittedVendor.taxId}</dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[#64748B]">PAN</dt>
                    <dd className="mt-0.5 font-mono text-[#111827]">{initialSubmittedVendor.pan || '—'}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[12px] text-[#64748B]">Address</dt>
                    <dd className="mt-0.5 text-[#334155]">{initialSubmittedVendor.address}</dd>
                  </div>
                </dl>
              </section>
              <section className="bg-white border border-[#E2E8F0] rounded-xl p-6">
                <h2 className="text-[14px] font-semibold text-[#111827] mb-4">Banking details</h2>
                <dl className="grid grid-cols-2 gap-4 text-[13px]">
                  <div>
                    <dt className="text-[12px] text-[#64748B]">Bank</dt>
                    <dd className="mt-0.5 font-medium text-[#111827]">{initialSubmittedVendor.bankName}</dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[#64748B]">Account holder</dt>
                    <dd className="mt-0.5 font-medium text-[#111827]">{initialSubmittedVendor.accountName}</dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[#64748B]">Account number</dt>
                    <dd className="mt-0.5 font-mono text-[#111827]">{initialSubmittedVendor.accountNumber}</dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[#64748B]">IFSC</dt>
                    <dd className="mt-0.5 font-mono text-[#111827]">{initialSubmittedVendor.ifsc || '—'}</dd>
                  </div>
                </dl>
              </section>
            </div>

            <section className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-[#F1F5F9]">
                <h2 className="text-[14px] font-semibold text-[#111827]">Documents received</h2>
              </div>
              {initialSubmittedVendor.documents.length === 0 ? (
                <p className="p-6 text-[13px] text-[#64748B]">No documents attached.</p>
              ) : (
                <div className="divide-y divide-[#F1F5F9]">
                  {initialSubmittedVendor.documents.map((d) => (
                    <div key={d.id} className="px-6 py-3.5 flex items-center justify-between gap-4 text-[13px]">
                      <div>
                        <div className="font-medium text-[#111827]">{d.type}</div>
                        <div className="text-[12px] text-[#64748B]">
                          <span className="font-mono">{d.filename}</span> · {formatFileSize(d.size)}
                        </div>
                      </div>
                      <span className="text-[12px] text-[#15803D] font-medium">Received</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h1 className="text-[22px] font-semibold tracking-tight text-[#111827]">
                  Vendor registration
                </h1>
                <p className="mt-1 text-[14px] text-[#64748B]">
                  Complete your company, tax, banking, and supporting document details.
                  {draftSavedAt && ` Draft saved ${formatTimestamp(draftSavedAt)}.`}
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowExcel(true)}
                  className="h-9 px-3.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[13px] font-medium text-[#334155] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-4 h-4 text-[#15803D]" />
                  <span>Import Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAi(true)}
                  className="h-9 px-3.5 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[13px] font-medium text-[#312E81] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4 text-[#4338CA]" />
                  <span>Extract from documents</span>
                </button>
              </div>
            </div>

            {isActionRequested && (
              <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-5 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
                <div className="text-[13px] text-[#78350F] space-y-1">
                  <div className="font-semibold">
                    Update requested: {invitation.requestType || 'Registration details'}
                  </div>
                  <p className="whitespace-pre-line leading-relaxed">
                    {invitation.requestNote || 'Please review your registration and re-upload any requested documents.'}
                  </p>
                </div>
              </div>
            )}

            {error && (
              <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-4 py-2.5 text-[13px] text-[#BE123C]">
                {error}
              </div>
            )}
            {notice && (
              <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg px-4 py-2.5 text-[13px] text-[#15803D]">
                {notice}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-6">
              <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
                <div>
                  <h2 className="text-[15px] font-semibold text-[#111827]">
                    1. Company and tax information
                  </h2>
                  <p className="text-[12px] text-[#64748B] mt-0.5">
                    Use the legal entity details shown on your official certificates.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[12px] font-medium text-[#475569] mb-1">
                      Registered company name *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.companyName}
                      onChange={(e) => updateField('companyName', e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px] focus:border-[#4338CA] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#475569] mb-1">
                      Contact person *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.contactName}
                      onChange={(e) => updateField('contactName', e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px] focus:border-[#4338CA] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#475569] mb-1">
                      Country *
                    </label>
                    <select
                      value={form.country}
                      onChange={(e) => updateField('country', e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[14px] focus:border-[#4338CA] focus:outline-none"
                    >
                      {COUNTRY_OPTIONS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#475569] mb-1">
                      Tax registration ID (GSTIN for India) *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.taxId}
                      onChange={(e) => updateField('taxId', e.target.value)}
                      placeholder="29ABCDE1234F1Z5"
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono text-[14px] focus:border-[#4338CA] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-[12px] font-medium text-[#475569] mb-1">
                        Registered address *
                      </label>
                      <textarea
                        rows={2}
                        required
                        value={form.address}
                        onChange={(e) => updateField('address', e.target.value)}
                        className="w-full p-3 rounded-lg border border-[#CBD5E1] text-[14px] focus:border-[#4338CA] focus:outline-none resize-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[#475569] mb-1">
                        PAN (India, optional)
                      </label>
                      <input
                        type="text"
                        value={form.pan}
                        onChange={(e) => updateField('pan', e.target.value)}
                        placeholder="ABCDE1234F"
                        className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono text-[14px] focus:border-[#4338CA] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              </section>

              <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
                <div>
                  <h2 className="text-[15px] font-semibold text-[#111827]">
                    2. Bank account details
                  </h2>
                  <p className="text-[12px] text-[#64748B] mt-0.5">
                    Account holder name should match your registered company name.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[12px] font-medium text-[#475569] mb-1">
                      Bank name *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.bankName}
                      onChange={(e) => updateField('bankName', e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px] focus:border-[#4338CA] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#475569] mb-1">
                      Account holder name *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.accountName}
                      onChange={(e) => updateField('accountName', e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px] focus:border-[#4338CA] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#475569] mb-1">
                      Account number *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.accountNumber}
                      onChange={(e) => updateField('accountNumber', e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono text-[14px] focus:border-[#4338CA] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#475569] mb-1">
                      IFSC code (India)
                    </label>
                    <input
                      type="text"
                      value={form.ifsc}
                      onChange={(e) => updateField('ifsc', e.target.value)}
                      placeholder="HDFC0001234"
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono text-[14px] focus:border-[#4338CA] focus:outline-none"
                    />
                  </div>
                </div>
              </section>

              <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
                <div>
                  <h2 className="text-[15px] font-semibold text-[#111827]">
                    3. Supporting documents
                  </h2>
                  <p className="text-[12px] text-[#64748B] mt-0.5">
                    PDF, PNG, or JPG up to 10 MB each. Omitting a file routes your submission for manual review.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {[
                    { label: 'GST registration certificate', file: gstFile, setFile: setGstFile },
                    { label: 'Bank proof / cancelled cheque', file: bankFile, setFile: setBankFile },
                    { label: 'Company registration certificate', file: companyFile, setFile: setCompanyFile },
                  ].map((slot) => (
                    <label
                      key={slot.label}
                      className="border border-dashed border-[#CBD5E1] hover:border-[#4338CA] rounded-lg p-4 flex flex-col gap-2 cursor-pointer transition bg-[#F8FAFC]"
                    >
                      <span className="text-[12px] font-medium text-[#334155]">{slot.label}</span>
                      <span className="text-[12px] text-[#4338CA] font-medium inline-flex items-center gap-1.5 truncate">
                        <Upload className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{slot.file ? slot.file.name : 'Choose file'}</span>
                      </span>
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg"
                        onChange={(e) => slot.setFile(e.target.files?.[0] || null)}
                        className="sr-only"
                      />
                    </label>
                  ))}
                </div>
              </section>

              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={savingDraft}
                  onClick={handleSaveDraft}
                  className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[14px] font-medium text-[#334155] inline-flex items-center gap-2 cursor-pointer"
                >
                  {savingDraft ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>Save draft</span>
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 px-6 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] disabled:opacity-60 text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isActionRequested ? 'Resubmit registration' : 'Submit registration'}</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </main>

      {showExcel && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/50 flex items-center justify-center p-4"
          onClick={() => setShowExcel(false)}
        >
          <div
            className="bg-white rounded-xl border border-[#E2E8F0] w-full max-w-md p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-[#111827]">
                Import details from Excel
              </h2>
              <button
                type="button"
                onClick={() => setShowExcel(false)}
                className="p-1 text-[#64748B] hover:text-[#111827] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[13px] text-[#64748B] leading-relaxed">
              Download the template, enter your company and bank details, then upload it to prefill the form.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() =>
                  downloadProtectedFile(
                    '/api/excel/registration-template',
                    'vendor_registration_template.xlsx',
                  )
                }
                className="h-9 px-3.5 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[13px] font-medium text-[#334155] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download template</span>
              </button>
              <label className="h-9 px-3.5 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer">
                {excelLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                <span>Upload .xlsx</span>
                <input type="file" accept=".xlsx" onChange={handleExcelPrefill} className="sr-only" />
              </label>
            </div>
          </div>
        </div>
      )}

      {showAi && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/50 flex items-center justify-center p-4"
          onClick={() => setShowAi(false)}
        >
          <div
            className="bg-white rounded-xl border border-[#E2E8F0] w-full max-w-xl p-6 space-y-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-[#111827] inline-flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#4338CA]" />
                <span>AI document extraction</span>
              </h2>
              <button
                type="button"
                onClick={() => setShowAi(false)}
                className="p-1 text-[#64748B] hover:text-[#111827] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[13px] text-[#64748B] leading-relaxed">
              Upload GST certificates, bank proofs, or company registration PDFs/images. Extracted fields include confidence indicators — review before submitting.
            </p>
            <label className="block border border-dashed border-[#CBD5E1] hover:border-[#4338CA] rounded-lg p-5 text-center cursor-pointer bg-[#F8FAFC]">
              <Upload className="w-5 h-5 text-[#4338CA] mx-auto mb-1.5" />
              <div className="text-[13px] font-medium text-[#111827]">
                {aiFiles.length > 0
                  ? `${aiFiles.length} file(s) selected`
                  : 'Select PDF, PNG, or JPG documents'}
              </div>
              <input
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg"
                onChange={(e) => setAiFiles(Array.from(e.target.files || []))}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              disabled={aiLoading || aiFiles.length === 0}
              onClick={handleAiExtract}
              className="w-full h-10 px-4 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] disabled:opacity-50 text-white text-[14px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {aiLoading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Extract details</span>
            </button>

            {aiError && (
              <p className="text-[13px] text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2">
                {aiError}
              </p>
            )}

            {aiResults.length > 0 && (
              <div className="space-y-3 pt-2">
                {aiResults.map((res, idx) => (
                  <div key={idx} className="border border-[#E2E8F0] rounded-lg p-4 space-y-2 text-[12px]">
                    <div className="font-semibold text-[#111827]">
                      {res.documentType} · <span className="font-mono font-normal text-[#64748B]">{res.filename}</span>
                    </div>
                    <p className="text-[#475569]">{res.summary}</p>
                    {res.flags.length > 0 && (
                      <p className="text-[#BE123C]">Flags: {res.flags.join(' · ')}</p>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={applyAiSuggestions}
                  className="w-full h-9 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-[13px] font-medium cursor-pointer"
                >
                  Apply extracted values to form
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
