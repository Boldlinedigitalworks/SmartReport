import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type { SchoolDataset } from '../../types/smartreport';
import { escapeCsvCell } from '../../utils/security';

export function TeacherActivityPanel({ dataset }: { dataset: SchoolDataset }) {
  const stats = useMemo(() => {
    return [...dataset.members]
      .sort((a, b) => a.displayName.trim().localeCompare(b.displayName.trim(), undefined, { sensitivity: 'base' }))
      .map((member) => {
      const recs = dataset.assessments.filter(
        (a) =>
          a.sessionId === dataset.school.activeSessionId &&
          a.termId === dataset.school.activeTermId &&
          a.teacherUid === member.uid
      );
      const ca1Count = recs.filter((r) => r.ca1 !== null).length;
      const ca2Count = recs.filter((r) => r.ca2 !== null).length;
      const examCount = recs.filter((r) => r.exam !== null).length;
      const drafts = recs.filter((r) => r.status === 'Draft').length;
      const submitted = recs.filter(
        (r) => r.status === 'Submitted' || r.status === 'Resubmitted'
      ).length;
      const returned = recs.filter((r) => r.status === 'Returned for correction').length;
      const approved = recs.filter(
        (r) => r.status === 'Approved' || r.status === 'Published'
      ).length;
      const latest = recs.length
        ? recs.map((r) => r.updatedAt).sort().reverse()[0]
        : null;

      return {
        uid: member.uid,
        name: member.displayName,
        staffId: member.staffId,
        assignedClasses: member.assignedClassIds.length,
        assignedSubjects: member.assignedSubjectAssignments.length,
        assessedStudents: new Set(recs.map((r) => r.studentId)).size,
        ca1Count,
        ca2Count,
        examCount,
        drafts,
        submitted,
        returned,
        approved,
        latest,
      };
    });
  }, [dataset]);

  const exportCsv = () => {
    const header = [
      'Staff ID',
      'Teacher Name',
      'Assigned Classes',
      'Assigned Subjects',
      'Students Assessed',
      'CA1 Entries',
      'CA2 Entries',
      'Exam Entries',
      'Draft',
      'Submitted',
      'Returned',
      'Approved/Published',
      'Latest Activity',
    ];
    const rows = stats.map((s) =>
      [
        s.staffId,
        s.name,
        s.assignedClasses,
        s.assignedSubjects,
        s.assessedStudents,
        s.ca1Count,
        s.ca2Count,
        s.examCount,
        s.drafts,
        s.submitted,
        s.returned,
        s.approved,
        s.latest ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    const blob = new Blob([[header.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SmartReport_Teacher_Activity_${dataset.school.code}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">Teacher Activity Tracking</h1>
          <p className="text-sm text-slate-600 mt-1">
            Real submission statistics derived directly from assessment database records for the active term.
          </p>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-white border border-slate-300 rounded-md hover:bg-slate-50"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          Export CSV
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
            <tr>
              <th className="py-3 px-3 w-12">S/N</th>
              <th className="py-3 px-4">Teacher</th>
              <th className="py-3 px-3 text-right">Subjects</th>
              <th className="py-3 px-3 text-right">Students</th>
              <th className="py-3 px-3 text-right">CA 1</th>
              <th className="py-3 px-3 text-right">CA 2</th>
              <th className="py-3 px-3 text-right">Exam</th>
              <th className="py-3 px-3 text-right">Draft</th>
              <th className="py-3 px-3 text-right">Submitted</th>
              <th className="py-3 px-3 text-right">Returned</th>
              <th className="py-3 px-3 text-right">Approved</th>
              <th className="py-3 px-4">Last Activity</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {stats.map((s, idx) => (
              <tr key={s.uid} className="hover:bg-slate-50">
                <td className="py-3 px-3 font-mono text-xs text-slate-500">{idx + 1}</td>
                <td className="py-3 px-4">
                  <p className="font-medium text-slate-900">{s.name}</p>
                  <p className="text-xs font-mono text-slate-500">{s.staffId}</p>
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">{s.assignedSubjects}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">{s.assessedStudents}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">{s.ca1Count}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">{s.ca2Count}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">{s.examCount}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">{s.drafts}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-blue-800">{s.submitted}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-red-700">{s.returned}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700">{s.approved}</td>
                <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                  {s.latest ? new Date(s.latest).toLocaleString() : 'No entries yet'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SchoolAuditLogsPanel({ dataset }: { dataset: SchoolDataset }) {
  const [query, setQuery] = useState('');
  const filtered = dataset.auditLogs.filter((l) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      l.action.toLowerCase().includes(q) ||
      l.actorName.toLowerCase().includes(q) ||
      (l.reason ?? '').toLowerCase().includes(q) ||
      l.targetId.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">School Audit Logs</h1>
          <p className="text-sm text-slate-600 mt-1">
            Append-only log of invitations, permission changes, assessment submissions, approvals, corrections, and signature updates.
          </p>
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search audit trail..."
          aria-label="Search school audit logs"
          className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white w-60"
        />
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
            <tr>
              <th className="py-3 px-3 w-12">S/N</th>
              <th className="py-3 px-4">Date &amp; Time</th>
              <th className="py-3 px-4">User</th>
              <th className="py-3 px-4">Action</th>
              <th className="py-3 px-4">Target</th>
              <th className="py-3 px-4">Details / Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-500">
                  No audit entries match your search.
                </td>
              </tr>
            ) : (
              filtered.map((l, idx) => (
                <tr key={l.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-mono text-xs text-slate-500">{idx + 1}</td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                    {new Date(l.timestamp).toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-slate-900">{l.actorName}</td>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{l.action}</td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-600">{l.targetId}</td>
                  <td className="py-2.5 px-4 text-xs text-slate-600">
                    {l.reason || l.newValue || '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
