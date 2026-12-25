import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, FileSpreadsheet, Lock } from 'lucide-react';
import type { SchoolDataset, SchoolMember } from '../../types/smartreport';
import { getEffectiveTeacherAssignments } from '../../utils/academicStructure';
import { buildSubjectTeacherDashboardRows } from '../../utils/examWorkflow';
import {
  buildSubmissionHistoryBatches,
  type SubmissionHistoryBatch,
} from '../../utils/submissionsHistory';
import { StatusText } from '../StatusText';

const STATUS_OPTIONS = [
  { value: 'all', label: 'All Submitted History' },
  { value: 'Submitted', label: 'Submitted' },
  { value: 'Resubmitted', label: 'Resubmitted' },
  { value: 'Verified', label: 'Verified' },
  { value: 'Approved', label: 'Approved' },
  { value: 'Report Card Generated', label: 'Report Card Generated' },
  { value: 'Published', label: 'Published' },
  { value: 'Returned for correction', label: 'Returned for correction' },
  { value: 'Draft', label: 'Drafts Only' },
] as const;

function formatTimestamp(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function MySubmissionsPanel({
  dataset,
  actor,
  onOpenInEntry,
}: {
  dataset: SchoolDataset;
  actor: SchoolMember;
  onOpenInEntry: (classId?: string, subjectId?: string) => void;
}) {
  const [sessionFilter, setSessionFilter] = useState<string>('all');
  const [termFilter, setTermFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [includeDrafts, setIncludeDrafts] = useState(false);
  const [search, setSearch] = useState('');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const assignedPairs = useMemo(
    () => getEffectiveTeacherAssignments(dataset, actor),
    [dataset, actor]
  );

  const activeSessionId = sessionFilter === 'all' ? dataset.school.activeSessionId : sessionFilter;
  const activeTermId =
    termFilter === 'all'
      ? dataset.terms.find((t) => t.sessionId === activeSessionId && t.isActive)?.id ||
        dataset.school.activeTermId
      : termFilter;

  const teacherDashboard = useMemo(
    () =>
      buildSubjectTeacherDashboardRows({
        dataset,
        actor,
        sessionId: activeSessionId,
        termId: activeTermId,
      }),
    [dataset, actor, activeSessionId, activeTermId]
  );

  // Compute summary metrics across all of this teacher's batches (including drafts for visibility)
  const allBatches = useMemo(
    () =>
      buildSubmissionHistoryBatches({
        assessments: dataset.assessments,
        sessions: dataset.sessions,
        terms: dataset.terms,
        classes: dataset.classes,
        subjects: dataset.subjects,
        students: dataset.students,
        actorUid: actor.uid,
        assignedPairs,
        includeDrafts: true,
      }),
    [
      dataset.assessments,
      dataset.sessions,
      dataset.terms,
      dataset.classes,
      dataset.subjects,
      dataset.students,
      actor.uid,
      assignedPairs,
    ]
  );

  const summary = useMemo(() => {
    let submitted = 0;
    let verifiedOrHigher = 0;
    let returned = 0;
    let drafts = 0;
    for (const batch of allBatches) {
      if (batch.primaryStatus === 'Draft') {
        drafts += 1;
      } else if (batch.primaryStatus === 'Returned for correction') {
        returned += 1;
      } else if (
        batch.primaryStatus === 'Verified' ||
        batch.primaryStatus === 'Approved' ||
        batch.primaryStatus === 'Report Card Generated' ||
        batch.primaryStatus === 'Published'
      ) {
        verifiedOrHigher += 1;
      } else {
        submitted += 1;
      }
    }
    return { submitted, verifiedOrHigher, returned, drafts };
  }, [allBatches]);

  const batches = useMemo(
    () =>
      buildSubmissionHistoryBatches({
        assessments: dataset.assessments,
        sessions: dataset.sessions,
        terms: dataset.terms,
        classes: dataset.classes,
        subjects: dataset.subjects,
        students: dataset.students,
        actorUid: actor.uid,
        assignedPairs,
        includeDrafts,
        sessionFilter,
        termFilter,
        statusFilter,
        search,
      }),
    [
      dataset.assessments,
      dataset.sessions,
      dataset.terms,
      dataset.classes,
      dataset.subjects,
      dataset.students,
      actor.uid,
      assignedPairs,
      includeDrafts,
      sessionFilter,
      termFilter,
      statusFilter,
      search,
    ]
  );

  const availableTerms = useMemo(
    () =>
      sessionFilter === 'all'
        ? dataset.terms
        : dataset.terms.filter((t) => t.sessionId === sessionFilter),
    [dataset.terms, sessionFilter]
  );

  const renderBatchDetail = (batch: SubmissionHistoryBatch) => (
    <div className="bg-slate-50 border-t border-slate-200 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            Submitted: <strong className="text-slate-900">{batch.submittedCount + batch.resubmittedCount}</strong>
          </span>
          <span>
            Verified: <strong className="text-slate-900">{batch.verifiedCount}</strong>
          </span>
          <span>
            Approved: <strong className="text-slate-900">{batch.approvedCount}</strong>
          </span>
          <span>
            Published: <strong className="text-slate-900">{batch.publishedCount}</strong>
          </span>
          {batch.returnedCount > 0 && (
            <span className="text-red-700 font-medium">
              Returned: {batch.returnedCount}
            </span>
          )}
          {batch.verifiedByName && (
            <span>
              Verified by: <strong className="text-slate-900">{batch.verifiedByName}</strong>
            </span>
          )}
          {batch.approvedByName && (
            <span>
              Approved by: <strong className="text-slate-900">{batch.approvedByName}</strong>
            </span>
          )}
        </div>
        {(batch.primaryStatus === 'Returned for correction' ||
          batch.primaryStatus === 'Draft' ||
          batch.draftCount > 0) && (
          <button
            type="button"
            onClick={() => onOpenInEntry(batch.classId, batch.subjectId)}
            className="px-3 py-1.5 rounded bg-[#0F2A44] text-white font-semibold hover:bg-blue-900"
          >
            Edit in CA &amp; Exam Entry
          </button>
        )}
      </div>

      {batch.returnReason && (
        <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
          <strong>Return Note:</strong> {batch.returnReason}
        </div>
      )}

      <div className="overflow-x-auto bg-white border border-slate-200 rounded-md">
        <table className="w-full text-xs">
          <thead className="bg-slate-100 border-b border-slate-200 text-left uppercase text-slate-600 font-semibold">
            <tr>
              <th className="py-2.5 px-3 w-10">S/N</th>
              <th className="py-2.5 px-3">STUDENT</th>
              <th className="py-2.5 px-3 text-right">CA 1</th>
              <th className="py-2.5 px-3 text-right">CA 2</th>
              <th className="py-2.5 px-3 text-right">C.A</th>
              <th className="py-2.5 px-3 text-right">EXAM</th>
              <th className="py-2.5 px-3 text-right">TOTAL</th>
              <th className="py-2.5 px-3 text-center">GRADE</th>
              <th className="py-2.5 px-3">STATUS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {batch.rows.map(({ record, studentName, studentNumber }, idx) => (
              <tr key={record.id} className="hover:bg-slate-50">
                <td className="py-2 px-3 font-mono text-slate-500">{idx + 1}</td>
                <td className="py-2 px-3">
                  <p className="font-medium text-slate-900">{studentName}</p>
                  <p className="font-mono text-[11px] text-slate-500">{studentNumber}</p>
                  {record.returnReason && (
                    <p className="text-[11px] text-red-700 mt-0.5">Returned: {record.returnReason}</p>
                  )}
                </td>
                <td className="py-2 px-3 text-right font-mono">{record.ca1 ?? '—'}</td>
                <td className="py-2 px-3 text-right font-mono">{record.ca2 ?? '—'}</td>
                <td className="py-2 px-3 text-right font-mono font-semibold">{record.combinedCa ?? '—'}</td>
                <td className="py-2 px-3 text-right font-mono">{record.exam ?? '—'}</td>
                <td className="py-2 px-3 text-right font-mono font-semibold text-slate-950">
                  {record.totalScore ?? '—'}
                </td>
                <td className="py-2 px-3 text-center font-semibold">{record.grade ?? '—'}</td>
                <td className="py-2 px-3">
                  <StatusText status={record.status} className="text-[11px]" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-950">My Result Submissions</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Submitted history of your CA and examination scores, review progress, approvals, and returned items.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenInEntry()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
          Go to CA &amp; Exam Entry
        </button>
      </div>

      {/* Part C: 7 KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Assigned Subjects</p>
          <p className="text-2xl font-bold font-mono text-slate-950 mt-1">
            {teacherDashboard.summary.assignedSubjects}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Pending Entry</p>
          <p className="text-2xl font-bold font-mono text-amber-700 mt-1">
            {teacherDashboard.summary.pendingEntry}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Drafts</p>
          <p className="text-2xl font-bold font-mono text-slate-700 mt-1">
            {teacherDashboard.summary.drafts}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Submitted</p>
          <p className="text-2xl font-bold font-mono text-blue-900 mt-1">
            {teacherDashboard.summary.submitted}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Returned</p>
          <p className="text-2xl font-bold font-mono text-red-700 mt-1">
            {teacherDashboard.summary.returned}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Correction Requests</p>
          <p className="text-2xl font-bold font-mono text-orange-700 mt-1">
            {teacherDashboard.summary.correctionRequests}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Locked Subjects</p>
          <p className="text-2xl font-bold font-mono text-emerald-700 mt-1">
            {teacherDashboard.summary.lockedSubjects}
          </p>
        </div>
      </div>

      {/* Part C: Exact Subject Submission Status Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Subject Submission Status</h3>
            <p className="text-xs text-slate-500">
              Scores remain editable before Class Master submission and lock automatically once the class is submitted.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500">
            {teacherDashboard.rows.length} assigned
          </span>
        </div>
        {teacherDashboard.rows.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No active subject assignments found for the selected academic period.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 border-b border-slate-200 text-left uppercase text-slate-600 font-semibold">
                <tr>
                  <th className="py-2.5 px-3 w-12">S/N</th>
                  <th className="py-2.5 px-3">Class</th>
                  <th className="py-2.5 px-3">Subject</th>
                  <th className="py-2.5 px-3 text-right">Student Count</th>
                  <th className="py-2.5 px-3">Submission Status</th>
                  <th className="py-2.5 px-3">Last Updated</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {teacherDashboard.rows.map((row) => (
                  <tr key={`${row.classId}__${row.subjectId}`} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono text-slate-500">{row.sn}</td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900">{row.className}</td>
                    <td className="py-2.5 px-3">
                      <span className="font-mono text-slate-500 mr-1.5">{row.subjectCode}</span>
                      <span className="font-medium text-slate-900">{row.subjectName}</span>
                      {row.isSupplementary && (
                        <span className="ml-2 text-[10px] font-semibold text-amber-700">
                          Supplementary
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {row.completeCount}/{row.studentCount}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="inline-flex items-center gap-1.5">
                        {row.isLocked && (
                          <Lock className="w-3 h-3 text-slate-500 shrink-0" aria-label="Locked" />
                        )}
                        <StatusText status={row.submissionStatus} className="text-[11px]" />
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                      {row.lastUpdated ? formatTimestamp(row.lastUpdated) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenInEntry(row.classId, row.subjectId)}
                        className="text-xs font-semibold text-blue-900 hover:underline"
                      >
                        {row.hasActiveCorrection
                          ? 'Edit Correction'
                          : row.isLocked
                          ? 'View Scores'
                          : 'Open Entry'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Historical batch summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Submitted Batches</p>
          <p className="text-2xl font-bold font-mono text-slate-950 mt-1">{summary.submitted}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Verified / Approved</p>
          <p className="text-2xl font-bold font-mono text-emerald-700 mt-1">{summary.verifiedOrHigher}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Returned for Correction</p>
          <p className="text-2xl font-bold font-mono text-red-700 mt-1">{summary.returned}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Pending Drafts</p>
          <p className="text-2xl font-bold font-mono text-amber-700 mt-1">{summary.drafts}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="sub-session" className="block text-xs font-medium text-slate-600 mb-1">
            Session
          </label>
          <select
            id="sub-session"
            value={sessionFilter}
            onChange={(e) => {
              setSessionFilter(e.target.value);
              setTermFilter('all');
            }}
            className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
          >
            <option value="all">All Sessions</option>
            {dataset.sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="sub-term" className="block text-xs font-medium text-slate-600 mb-1">
            Term
          </label>
          <select
            id="sub-term"
            value={termFilter}
            onChange={(e) => setTermFilter(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
          >
            <option value="all">All Terms</option>
            {availableTerms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="sub-status" className="block text-xs font-medium text-slate-600 mb-1">
            Status
          </label>
          <select
            id="sub-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 min-w-[200px]">
          <label htmlFor="sub-search" className="block text-xs font-medium text-slate-600 mb-1">
            Search
          </label>
          <input
            id="sub-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by class, subject, or student..."
            className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
          />
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-700 pb-2 cursor-pointer">
          <input
            type="checkbox"
            checked={includeDrafts}
            onChange={(e) => setIncludeDrafts(e.target.checked)}
          />
          Include Drafts
        </label>
      </div>

      {/* Submission history list */}
      {batches.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-800">
            No submitted result history found for the selected filters.
          </p>
          <p className="text-xs text-slate-500">
            {summary.drafts > 0 && !includeDrafts && statusFilter !== 'Draft'
              ? `You have ${summary.drafts} draft batch(es) not yet submitted. Check "Include Drafts" or submit them from CA & Exam Entry.`
              : 'Once you submit scores in CA & Exam Entry, your submission history and verification status will appear here.'}
          </p>
          <button
            type="button"
            onClick={() => onOpenInEntry()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#0F2A44] text-white text-xs font-semibold hover:bg-blue-900"
          >
            Open CA &amp; Exam Entry
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden divide-y divide-slate-200">
          {batches.map((batch, index) => {
            const expanded = expandedKey === batch.key;
            return (
              <div key={batch.key}>
                <div className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50">
                  <button
                    type="button"
                    onClick={() => setExpandedKey(expanded ? null : batch.key)}
                    className="flex items-start gap-3 text-left flex-1 min-w-[240px]"
                    aria-expanded={expanded}
                  >
                    <span className="mt-0.5 text-slate-400">
                      {expanded ? (
                        <ChevronDown className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-950">
                        <span className="font-mono text-xs text-slate-400 mr-2">{index + 1}.</span>
                        {batch.classLabel} ·{' '}
                        {batch.subjectCode ? `${batch.subjectCode} — ` : ''}
                        {batch.subjectName}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {batch.sessionName} · {batch.termName} · {batch.totalRecords} student(s)
                        {batch.averageScore !== null ? ` · Avg ${batch.averageScore}` : ''}
                      </p>
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <div className="text-right hidden sm:block">
                      <p className="text-slate-400 text-[11px] uppercase tracking-wide">Submitted</p>
                      <p className="text-slate-700 font-medium">{formatTimestamp(batch.lastTimestamp)}</p>
                    </div>
                    <StatusText status={batch.primaryStatus} className="text-xs" />
                    <button
                      type="button"
                      onClick={() => setExpandedKey(expanded ? null : batch.key)}
                      className="text-xs font-semibold text-blue-900 hover:underline whitespace-nowrap"
                    >
                      {expanded ? 'Hide Records' : 'View Records'}
                    </button>
                  </div>
                </div>
                {expanded && renderBatchDetail(batch)}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
