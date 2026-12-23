import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { fetchWorkspaceSettings, updateWorkspaceSettings } from '../lib/firestoreStore';
import { formatUserFriendlyError } from '../firebase';
import type { SafeInternalUser } from '../types';

interface TestResult {
  strictChecksum: boolean;
  gstinFormatValid: boolean;
  gstinChecksumValid: boolean;
  panValid: boolean;
  panMatchesGstin: boolean;
  ifscValid: boolean;
  namesMatch: boolean;
}

export function RulesView({
  isAdmin,
  currentUser,
}: {
  isAdmin: boolean;
  currentUser: SafeInternalUser;
}) {
  const [strictChecksum, setStrictChecksum] = useState(false);
  const [aiConfigured, setAiConfigured] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [error, setError] = useState('');

  // Interactive rule tester
  const [companyName, setCompanyName] = useState('Acme Industrial Pvt Ltd');
  const [accountName, setAccountName] = useState('Acme Industrial Private Limited');
  const [gstin, setGstin] = useState('27ASDFG5678H1Z2');
  const [pan, setPan] = useState('ASDFG5678H');
  const [ifsc, setIfsc] = useState('HDFC0001234');
  const [result, setResult] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    fetchWorkspaceSettings()
      .then((cfg) => setStrictChecksum(cfg.strictGstinChecksum))
      .catch(() => {});
    apiFetch<{ aiConfigured: boolean }>('/api/config/status')
      .then((res) => setAiConfigured(res.aiConfigured))
      .catch(() => {});
  }, []);

  async function toggleStrictChecksum() {
    if (!isAdmin) return;
    setSavingRule(true);
    setError('');
    try {
      const next = !strictChecksum;
      await updateWorkspaceSettings(next, currentUser);
      setStrictChecksum(next);
    } catch (err) {
      setError(formatUserFriendlyError(err, 'Unable to update setting.'));
    } finally {
      setSavingRule(false);
    }
  }

  async function runRuleTest(e: React.FormEvent) {
    e.preventDefault();
    setTesting(true);
    setError('');
    try {
      const res = await apiFetch<TestResult>('/api/rules/test', {
        method: 'POST',
        body: JSON.stringify({
          companyName,
          accountName,
          gstin,
          pan,
          ifsc,
          strictChecksum,
        }),
      });
      setResult(res);
    } catch (err) {
      setError(formatUserFriendlyError(err, 'Unable to run rule check.'));
    } finally {
      setTesting(false);
    }
  }

  const checkRow = (label: string, ok: boolean) => (
    <div className="flex items-center justify-between py-2 border-b border-[#F1F5F9] last:border-b-0 text-[13px]">
      <span className="text-[#334155]">{label}</span>
      {ok ? (
        <span className="inline-flex items-center gap-1.5 text-[#15803D] font-medium">
          <CheckCircle2 className="w-4 h-4" />
          <span>Pass</span>
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-[#BE123C] font-medium">
          <XCircle className="w-4 h-4" />
          <span>Fail</span>
        </span>
      )}
    </div>
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-7 space-y-6">
        <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
          <h2 className="text-[16px] font-semibold text-[#111827]">
            Validation rules & configuration
          </h2>
          {error && (
            <p className="text-[13px] text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2">
              {error}
            </p>
          )}
          <div className="flex items-start justify-between gap-4 py-3 border-y border-[#F1F5F9]">
            <div>
              <div className="text-[14px] font-medium text-[#111827]">
                Strict GSTIN mod-36 check digit
              </div>
              <p className="text-[13px] text-[#64748B] mt-0.5">
                When enabled, GSTINs that pass regex syntax but fail the Indian mod-36 checksum are routed to Pending review.
              </p>
            </div>
            <button
              type="button"
              disabled={!isAdmin || savingRule}
              onClick={toggleStrictChecksum}
              className={`relative h-6 w-11 rounded-full transition shrink-0 cursor-pointer disabled:opacity-50 ${
                strictChecksum ? 'bg-[#4338CA]' : 'bg-[#CBD5E1]'
              }`}
              aria-pressed={strictChecksum}
              aria-label="Toggle strict GSTIN checksum"
            >
              <span
                className={`block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                  strictChecksum ? 'translate-x-5.5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>
          <div className="text-[13px] text-[#475569] space-y-2.5 leading-relaxed">
            <p>
              <span className="font-medium text-[#111827]">Document reading:</span>{' '}
              {aiConfigured
                ? 'Server-side multimodal AI extraction is enabled for PDF, PNG, and JPG documents.'
                : 'AI extraction is unavailable until the API key is configured in Settings > Secrets.'}
            </p>
            <p>
              <span className="font-medium text-[#111827]">Risk routing:</span> Low risk is approved automatically. Medium risk (missing doc, duplicate GSTIN, document mismatch, strict checksum failure) routes to Pending review. High risk (invalid GSTIN/PAN/IFSC, PAN/GSTIN mismatch, bank account name mismatch) is rejected automatically with an Approver update option.
            </p>
            <p>
              <span className="font-medium text-[#111827]">Shared cloud persistence:</span> Workspace users, vendor records, invitations, internal comments, and audit history are stored in Firebase Firestore with verified Google Sign-In and role-based access rules.
            </p>
          </div>
        </section>

        <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-3">
          <h2 className="text-[16px] font-semibold text-[#111827]">Scope & assumptions</h2>
          <ul className="space-y-2 text-[13px] text-[#475569] list-disc pl-5 leading-relaxed">
            <li>Format checks and AI document extraction support human review; they do not establish legal authenticity.</li>
            <li>No live banking, GST portal, sanctions, or government registry APIs are connected.</li>
            <li>Resubmitted vendor records preserve their original submission timestamp and record the updated timestamp.</li>
            <li>Use fictional vendor details for demo and evaluation runs.</li>
          </ul>
        </section>
      </div>

      <section className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4 h-fit">
        <div>
          <h2 className="text-[16px] font-semibold text-[#111827]">Interactive rule tester</h2>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Verify India identifiers and legal-suffix bank name matching live.
          </p>
        </div>
        <form onSubmit={runRuleTest} className="space-y-3">
          <div>
            <label className="block text-[12px] font-medium text-[#475569] mb-1">
              Company name
            </label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px] focus:border-[#4338CA] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#475569] mb-1">
              Bank account holder name
            </label>
            <input
              type="text"
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px] focus:border-[#4338CA] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium text-[#475569] mb-1">
                GSTIN
              </label>
              <input
                type="text"
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] font-mono text-[13px] focus:border-[#4338CA] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#475569] mb-1">
                PAN
              </label>
              <input
                type="text"
                value={pan}
                onChange={(e) => setPan(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] font-mono text-[13px] focus:border-[#4338CA] focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#475569] mb-1">
              IFSC
            </label>
            <input
              type="text"
              value={ifsc}
              onChange={(e) => setIfsc(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] font-mono text-[13px] focus:border-[#4338CA] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={testing}
            className="w-full h-9 px-4 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-[13px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Run checks</span>
          </button>
        </form>

        {result && (
          <div className="pt-3 border-t border-[#F1F5F9]">
            {checkRow('GSTIN 15-char format', result.gstinFormatValid)}
            {checkRow('GSTIN mod-36 check digit', result.gstinChecksumValid)}
            {checkRow('PAN 10-char format', result.panValid)}
            {checkRow('PAN matches GSTIN', result.panMatchesGstin)}
            {checkRow('IFSC format', result.ifscValid)}
            {checkRow('Legal-suffix name match', result.namesMatch)}
          </div>
        )}
      </section>
    </div>
  );
}
