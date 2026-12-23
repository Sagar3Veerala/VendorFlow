import { useEffect, useState } from 'react';
import { ArrowUpRight, Clock } from 'lucide-react';
import { formatPendingAge, formatShortTime } from '../lib/api';
import { fetchDashboardData } from '../lib/firestoreStore';
import { formatUserFriendlyError } from '../firebase';
import { RiskText, StatusText } from './StatusIndicators';
import type { DashboardResponse, NavSection } from '../types';

function DonutChart({
  approved,
  pending,
  rejected,
}: {
  approved: number;
  pending: number;
  rejected: number;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const total = approved + pending + rejected;
  const radius = 64;
  const strokeWidth = 22;
  const circumference = 2 * Math.PI * radius;

  const segments = [
    { key: 'Approved', count: approved, color: '#15803D' },
    { key: 'Pending', count: pending, color: '#D97706' },
    { key: 'Rejected', count: rejected, color: '#BE123C' },
  ];

  let cumulativeOffset = 0;
  const onboardedPct = total ? Math.round((approved / total) * 100) : 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-8">
      <div className="relative w-[176px] h-[176px] shrink-0">
        <svg viewBox="0 0 180 180" className="w-full h-full -rotate-90">
          <circle
            cx="90"
            cy="90"
            r={radius}
            fill="none"
            stroke="#F1F5F9"
            strokeWidth={strokeWidth}
          />
          {total > 0 &&
            segments.map((seg) => {
              if (seg.count === 0) return null;
              const segLen = (seg.count / total) * circumference;
              const dashOffset = -cumulativeOffset;
              cumulativeOffset += segLen;
              const isActive = hovered === seg.key;
              return (
                <circle
                  key={seg.key}
                  cx="90"
                  cy="90"
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={isActive ? strokeWidth + 4 : strokeWidth}
                  strokeDasharray={`${Math.max(segLen - 2, 1)} ${circumference}`}
                  strokeDashoffset={dashOffset}
                  className="transition-all duration-150 cursor-pointer"
                  style={{ opacity: hovered && !isActive ? 0.45 : 1 }}
                  onMouseEnter={() => setHovered(seg.key)}
                  onMouseLeave={() => setHovered(null)}
                />
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-[28px] font-bold text-[#111827] tabular-nums leading-none">
            {hovered
              ? segments.find((s) => s.key === hovered)?.count ?? 0
              : `${onboardedPct}%`}
          </span>
          <span className="mt-1 text-[12px] text-[#64748B]">
            {hovered ?? 'Approved'}
          </span>
        </div>
      </div>

      <div className="w-full flex-1 space-y-3.5">
        {segments.map((seg) => {
          const pct = total ? Math.round((seg.count / total) * 100) : 0;
          return (
            <button
              key={seg.key}
              type="button"
              onMouseEnter={() => setHovered(seg.key)}
              onMouseLeave={() => setHovered(null)}
              className="w-full flex items-center justify-between text-left py-1.5 border-b border-[#F1F5F9] last:border-b-0 transition cursor-default"
            >
              <div className="flex items-center gap-2.5">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: seg.color }}
                />
                <span className="text-[14px] text-[#334155] font-medium">
                  {seg.key}
                </span>
              </div>
              <div className="flex items-center gap-3 tabular-nums">
                <span className="text-[13px] text-[#64748B]">{seg.count}</span>
                <span className="w-10 text-right text-[14px] font-semibold text-[#111827]">
                  {pct}%
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function OverviewView({
  onOpenVendor,
  onNavigate,
  isAdmin,
}: {
  onOpenVendor: (vendorId: string) => void;
  onNavigate: (section: NavSection) => void;
  isAdmin: boolean;
}) {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchDashboardData()
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(formatUserFriendlyError(err, 'Unable to load dashboard.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-[96px] bg-white border border-[#E2E8F0] rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 h-[280px] bg-white border border-[#E2E8F0] rounded-xl" />
          <div className="lg:col-span-7 h-[280px] bg-white border border-[#E2E8F0] rounded-xl" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-xl p-5 text-[14px] text-[#BE123C]">
        {error || 'Dashboard data is unavailable.'}
      </div>
    );
  }

  const { counts, pendingAges, recentActivity } = data;
  const kpis = [
    {
      label: 'Total vendors',
      value: counts.total,
      meta: `${counts.activeInvites} active invite${counts.activeInvites === 1 ? '' : 's'}`,
      onClick: () => onNavigate('records'),
    },
    {
      label: 'Pending review',
      value: counts.pending,
      meta: 'Awaiting decision',
      accent: 'text-[#B45309]',
      onClick: () => onNavigate('queue'),
    },
    {
      label: 'Approved',
      value: counts.approved,
      meta: counts.total ? `${Math.round((counts.approved / counts.total) * 100)}% of total` : '—',
      accent: 'text-[#15803D]',
      onClick: () => onNavigate('records'),
    },
    {
      label: 'Needs attention',
      value: counts.rejected,
      meta: 'Flagged or rejected',
      accent: 'text-[#BE123C]',
      onClick: () => onNavigate('records'),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={kpi.onClick}
            className="text-left bg-white border border-[#E2E8F0] hover:border-[#CBD5E1] rounded-xl p-5 transition cursor-pointer group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium text-[#64748B]">
                {kpi.label}
              </span>
              <ArrowUpRight className="w-4 h-4 text-[#94A3B8] opacity-0 group-hover:opacity-100 transition" />
            </div>
            <div className={`mt-2 text-[28px] font-bold tracking-tight tabular-nums ${kpi.accent || 'text-[#111827]'}`}>
              {kpi.value}
            </div>
            <div className="mt-1 text-[12px] text-[#64748B]">{kpi.meta}</div>
          </button>
        ))}
      </div>

      {counts.total === 0 ? (
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-10 text-center">
          <p className="text-[15px] font-medium text-[#111827]">No vendor submissions yet</p>
          <p className="mt-1 text-[14px] text-[#64748B]">
            Invite your first vendor to begin automated checks and review workflows.
          </p>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('invite')}
              className="mt-4 px-4 py-2 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-[14px] font-medium cursor-pointer"
            >
              Invite vendor
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <section className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-xl p-6 flex flex-col">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-[15px] font-semibold text-[#111827]">
                Onboarding breakdown
              </h2>
              <span className="text-[12px] text-[#64748B] tabular-nums">
                {counts.total} total
              </span>
            </div>
            <div className="my-auto">
              <DonutChart
                approved={counts.approved}
                pending={counts.pending}
                rejected={counts.rejected}
              />
            </div>
          </section>

          <section className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-xl p-6 flex flex-col">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-[15px] font-semibold text-[#111827]">
                Pending review queue
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('queue')}
                className="text-[13px] font-medium text-[#4338CA] hover:text-[#3730A3] cursor-pointer whitespace-nowrap"
              >
                View all
              </button>
            </div>
            {pendingAges.length === 0 ? (
              <div className="my-auto py-8 text-center text-[14px] text-[#64748B]">
                All submissions are reviewed. Nothing is waiting in the queue.
              </div>
            ) : (
              <div className="divide-y divide-[#F1F5F9]">
                {pendingAges.slice(0, 5).map((item) => {
                  const age = formatPendingAge(item.createdAt);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onOpenVendor(item.id)}
                      className="w-full py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[#F8FAFC] -mx-2 px-2 rounded-lg transition cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[14px] font-medium text-[#111827] truncate">
                          {item.companyName}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[12px] text-[#64748B] truncate">
                          <span className="font-mono">{item.id}</span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{item.reason}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-5 shrink-0">
                        <RiskText risk={item.risk} />
                        <span
                          className={`inline-flex items-center gap-1 text-[12px] font-medium tabular-nums whitespace-nowrap ${
                            age.urgent ? 'text-[#BE123C]' : 'text-[#64748B]'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>{age.label}</span>
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      <section className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#F1F5F9] flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[#111827]">
            Recent activity
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('audit')}
            className="text-[13px] font-medium text-[#4338CA] hover:text-[#3730A3] cursor-pointer whitespace-nowrap"
          >
            Audit trail
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[12px] font-medium text-[#64748B]">
                <th className="py-2.5 px-6 whitespace-nowrap">Time</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Action</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Vendor / Reference</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-6 whitespace-nowrap">By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-[13px]">
              {recentActivity.map((evt) => (
                <tr key={evt.id} className="hover:bg-[#F8FAFC] transition">
                  <td className="py-3 px-6 font-mono text-[12px] text-[#64748B] whitespace-nowrap tabular-nums">
                    {formatShortTime(evt.timestamp)}
                  </td>
                  <td className="py-3 px-4 font-medium text-[#111827] whitespace-nowrap">
                    {evt.action}
                  </td>
                  <td className="py-3 px-4 text-[#334155]">
                    {evt.vendorStatus ? (
                      <button
                        type="button"
                        onClick={() => onOpenVendor(evt.vendorId)}
                        className="hover:text-[#4338CA] font-medium cursor-pointer text-left"
                      >
                        {evt.companyName}
                      </button>
                    ) : (
                      <span>{evt.companyName}</span>
                    )}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {evt.vendorStatus ? (
                      <StatusText status={evt.vendorStatus} />
                    ) : (
                      <span className="text-[#94A3B8]">—</span>
                    )}
                  </td>
                  <td className="py-3 px-6 text-[#64748B] whitespace-nowrap">
                    {evt.actor}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
