import React from 'react';

const STATUS_COLOR_MAP: Record<string, string> = {
  Published: 'text-emerald-800',
  Issued: 'text-emerald-800',
  Approved: 'text-emerald-700',
  Active: 'text-emerald-700',
  Live: 'text-emerald-700',
  Submitted: 'text-blue-800',
  Resubmitted: 'text-blue-800',
  'In Testing': 'text-amber-800',
  Testing: 'text-amber-800',
  Pending: 'text-amber-800',
  'Correction Applied': 'text-emerald-800',
  'Correction Approved': 'text-emerald-700',
  'Correction Requested': 'text-amber-800',
  'Returned to Teacher': 'text-amber-800',
  'Resubmitted to Class Master': 'text-blue-800',
  'Forwarded to Exam Officer': 'text-indigo-800',
  'Under Review': 'text-blue-800',
  'Correction Rejected': 'text-red-700',
  Present: 'text-emerald-700',
  Absent: 'text-red-700',
  Excused: 'text-amber-800',
  Open: 'text-emerald-700',
  Superseded: 'text-slate-500',
  Valid: 'text-emerald-700',
  'Pending Exam Officer': 'text-amber-800',
  'Awaiting Principal Approval': 'text-blue-800',
  'Returned for correction': 'text-red-700',
  Rejected: 'text-red-700',
  Suspended: 'text-red-700',
  Deactivated: 'text-red-700',
  Revoked: 'text-red-700',
  'Rolled Back': 'text-red-700',
  Draft: 'text-slate-600',
  Prepared: 'text-slate-600',
  Archived: 'text-slate-500',
  Used: 'text-slate-600',
  Expired: 'text-slate-500',
  Closed: 'text-slate-500',
  Inactive: 'text-slate-500',
};

export function formatStatusDisplayText(status: string): string {
  if (status === 'Published') return 'Issued';
  if (status === 'PUBLISHED') return 'ISSUED';
  return status;
}

export function StatusText({ status, className = '' }: { status: string; className?: string }) {
  const display = formatStatusDisplayText(status);
  const color = STATUS_COLOR_MAP[display] ?? STATUS_COLOR_MAP[status] ?? 'text-slate-700';
  return (
    <span className={`font-medium whitespace-nowrap ${color} ${className}`}>
      {display}
    </span>
  );
}

export function MaintenanceNotice({
  moduleLabel,
  reason,
}: {
  moduleLabel: string;
  reason?: string;
}) {
  return (
    <div
      role="alert"
      className="border border-amber-300 bg-amber-50 rounded-md p-4 text-sm text-amber-950"
    >
      <p className="font-semibold">{moduleLabel} is currently under scheduled maintenance.</p>
      <p className="mt-1 text-amber-900">
        {reason?.trim()
          ? `Reason: ${reason}`
          : 'New mutations in this module are temporarily paused. All existing academic records remain safely preserved.'}
      </p>
    </div>
  );
}
