import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Search } from 'lucide-react';
import { apiFetch, exportCsv, formatTimestamp } from '../lib/api';
import type { AuditEvent } from '../types';

const PAGE_SIZE_OPTIONS = [5, 10, 25, 50];

export function AuditView() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [actions, setActions] = useState<string[]>([]);
  const [actionFilter, setActionFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setPage(1);
  }, [actionFilter, search, pageSize]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const qs = new URLSearchParams();
    if (actionFilter !== 'All') qs.set('action', actionFilter);
    if (search.trim()) qs.set('search', search.trim());
    apiFetch<{ events: AuditEvent[]; actions: string[] }>(`/api/audit?${qs.toString()}`)
      .then((res) => {
        if (!active) return;
        setEvents(res.events);
        setActions(res.actions);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load audit trail.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [actionFilter, search]);

  const pageCount = Math.max(1, Math.ceil(events.length / pageSize));
  const safePage = Math.min(Math.max(1, page), pageCount);
  const start = (safePage - 1) * pageSize;
  const end = Math.min(start + pageSize, events.length);
  const visibleEvents = events.slice(start, end);

  function handleExport() {
    exportCsv(
      'vendor_audit_trail.csv',
      ['ID', 'Reference', 'Timestamp', 'Actor', 'Action', 'Details'],
      events.map((e) => [e.id, e.vendorId, e.timestamp, e.actor, e.action, e.details]),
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
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by reference, actor, action, or details"
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#E2E8F0] bg-white text-[13px] text-[#111827] placeholder:text-[#94A3B8] focus:border-[#4338CA] focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-2.5">
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            aria-label="Filter by action"
            className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-[13px] text-[#334155] focus:border-[#4338CA] focus:outline-none cursor-pointer"
          >
            <option value="All">All actions</option>
            {actions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={events.length === 0}
            onClick={handleExport}
            className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] disabled:opacity-50 text-[13px] font-medium text-[#334155] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-4 py-2.5 text-[13px] text-[#BE123C]">
          {error}
        </div>
      )}

      <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[12px] font-medium text-[#64748B]">
                <th className="py-2.5 px-5 whitespace-nowrap">Time</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Reference</th>
                <th className="py-2.5 px-4 whitespace-nowrap">By</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Action</th>
                <th className="py-2.5 px-5">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-[13px]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[#64748B]">
                    Loading audit events…
                  </td>
                </tr>
              ) : visibleEvents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[#64748B]">
                    No audit events match the current filter.
                  </td>
                </tr>
              ) : (
                visibleEvents.map((evt) => (
                  <tr key={evt.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-5 font-mono text-[12px] text-[#64748B] whitespace-nowrap tabular-nums">
                      {formatTimestamp(evt.timestamp)}
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px] text-[#475569] whitespace-nowrap">
                      {evt.vendorId}
                    </td>
                    <td className="py-3 px-4 text-[#334155] whitespace-nowrap">
                      {evt.actor}
                    </td>
                    <td className="py-3 px-4 font-medium text-[#111827] whitespace-nowrap">
                      {evt.action}
                    </td>
                    <td className="py-3 px-5 text-[#475569]">{evt.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {!loading && events.length > 0 && (
          <div className="border-t border-[#E2E8F0] px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F8FAFC]/60 text-[12px] text-[#64748B]">
            <div className="flex items-center gap-2.5">
              <label htmlFor="audit-page-size" className="whitespace-nowrap">
                Rows per page
              </label>
              <select
                id="audit-page-size"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="h-8 px-2 rounded-md border border-[#E2E8F0] bg-white text-[12px] text-[#334155] focus:border-[#4338CA] focus:outline-none cursor-pointer"
              >
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
              <span className="tabular-nums whitespace-nowrap">
                Showing {start + 1}–{end} of {events.length} · Page {safePage} of {pageCount}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 px-2.5 rounded-md border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] disabled:opacity-45 text-[#334155] inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={safePage >= pageCount}
                onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                className="h-8 px-2.5 rounded-md border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] disabled:opacity-45 text-[#334155] inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
