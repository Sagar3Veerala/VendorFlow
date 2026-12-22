import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
} from 'lucide-react';
import type { RiskLevel, SeverityLevel, VendorStatus } from '../types';

export function StatusText({
  status,
  labelOverride,
}: {
  status: VendorStatus | 'Under review' | 'Not approved' | string;
  labelOverride?: string;
}) {
  const label = labelOverride || status;
  if (status === 'Approved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#15803D] whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  if (status === 'Pending' || status === 'Under review' || status === 'Action requested') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#B45309] whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  if (status === 'Rejected' || status === 'Not approved' || status === 'Revoked') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#BE123C] whitespace-nowrap">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  return (
    <span className="text-[13px] font-medium text-[#475569] whitespace-nowrap">
      {label}
    </span>
  );
}

export function RiskText({ risk }: { risk: RiskLevel | SeverityLevel }) {
  if (risk === 'Low') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#15803D] whitespace-nowrap">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        <span>Low</span>
      </span>
    );
  }
  if (risk === 'Medium') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#B45309] whitespace-nowrap">
        <ShieldQuestion className="w-3.5 h-3.5 shrink-0" />
        <span>Medium</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#BE123C] whitespace-nowrap">
      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
      <span>High</span>
    </span>
  );
}
