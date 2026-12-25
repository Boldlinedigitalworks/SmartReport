import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Lock,
  RotateCcw,
  Send,
} from 'lucide-react';
import type {
  ClassResultSummaryRow,
  ResultCorrectionRequest,
  SchoolDataset,
  SchoolMember,
} from '../../types/smartreport';
import {
  buildClassResultSummaries,
  formatClassFullLabel,
} from '../../utils/academicEngine';
import {
  buildClassMasterSubjectRows,
  evaluateClassSubmissionReadiness,
  findClassWorkflow,
  isUnresolvedCorrection,
  matchesAcademicPeriod,
} from '../../utils/examWorkflow';
import { ActionNotice } from '../ActionNotice';
import { StatusText } from '../StatusText';

export function ClassResultsControlPanel({
  dataset,
  actor,
  scopedClassIds,
  canSubmitForApproval,
  processingMaintenance,
  onSubmitClassForApproval,
  onForwardCorrectionToExamOfficer,
  onReturnSubject,
}: {
  dataset: SchoolDataset;
  actor: SchoolMember;
  scopedClassIds?: string[];
  canSubmitForApproval: boolean;
  processingMaintenance?: { underMaintenance: boolean; reason: string };
  onSubmitClassForApproval: (
    classId: string,
    options?: {
      isPartial?: boolean;
      submittedSubjectIds?: string[];
      outstandingSubjectIds?: string[];
      readyToForwardIds?: string[];
      note?: string;
    }
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onForwardCorrectionToExamOfficer?: (
    correctionId: string,
    note?: string
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onReturnSubject?: (
    classId: string,
    subjectId: string,
    reason: string
  ) => Promise<{ ok: boolean; error?: string }> | void;
}) {
  const authorizedClasses = useMemo(() => {
    const active = dataset.classes.filter((c) => c.isActive !== false && !c.isArchived);
    if (!scopedClassIds || scopedClassIds.length === 0) return active;
    return active.filter((c) => scopedClassIds.includes(c.id));
  }, [dataset.classes, scopedClassIds]);

  const [classId, setClassId] = useState(authorizedClasses[0]?.id ?? '');
  const effectiveClassId = authorizedClasses.some((c) => c.id === classId)
    ? classId
    : authorizedClasses[0]?.id ?? '';
  const selectedClass = authorizedClasses.find((c) => c.id === effectiveClassId);

  const [expandedSubjectId, setExpandedSubjectId] = useState<string | null>(null);
  const [returnReasonMap, setReturnReasonMap] = useState<Record<string, string>>({});
  const [showPartialConfirm, setShowPartialConfirm] = useState(false);
  const [partialAcknowledged, setPartialAcknowledged] = useState(false);
  const [submissionNote, setSubmissionNote] = useState('');
  const [isWorking, setIsWorking] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; kind: 'success' | 'error' } | null>(null);

  const sessionId = dataset.school.activeSessionId;
  const termId = dataset.school.activeTermId;
  const activeSession = dataset.sessions.find((s) => s.id === sessionId);
  const activeTerm = dataset.terms.find((t) => t.id === termId);

  const classWorkflow = useMemo(
    () => findClassWorkflow(dataset.classWorkflows, sessionId, termId, effectiveClassId),
    [dataset.classWorkflows, sessionId, termId, effectiveClassId]
  );

  const subjectRows = useMemo(() => {
    if (!selectedClass) return [];
    return buildClassMasterSubjectRows({
      dataset,
      schoolClass: selectedClass,
      sessionId,
      termId,
    });
  }, [dataset, selectedClass, sessionId, termId]);

  const readiness = useMemo(
    () => evaluateClassSubmissionReadiness(subjectRows),
    [subjectRows]
  );

  const classCorrections = useMemo(
    () =>
      dataset.corrections.filter(
        (c) =>
          c.schoolId === dataset.school.id &&
          matchesAcademicPeriod(c, sessionId, termId) &&
          c.classId === effectiveClassId &&
          isUnresolvedCorrection(c)
      ),
    [dataset.corrections, dataset.school.id, sessionId, termId, effectiveClassId]
  );

  const summaries: ClassResultSummaryRow[] = useMemo(() => {
    if (!selectedClass) return [];
    return buildClassResultSummaries({
      schoolClass: selectedClass,
      students: dataset.students,
      subjects: dataset.subjects,
      assessments: dataset.assessments,
      sessionId,
      termId,
      gradeBands: dataset.gradingConfigs[0]?.bands ?? [],
      remarkBands: dataset.remarkConfigs[0]?.bands ?? [],
    });
  }, [selectedClass, dataset, sessionId, termId]);

  const metrics = useMemo(() => {
    const total = subjectRows.length;
    const readyToForward = subjectRows.filter(
      (r) => r.isCompleteAndSubmitted && !r.isForwardedToExamOfficer
    ).length;
    const outstanding = subjectRows.filter(
      (r) => !r.isCompleteAndSubmitted && !r.isForwardedToExamOfficer
    ).length;
    const supplementary = subjectRows.filter((r) => r.isSupplementary).length;
    const locked = subjectRows.filter((r) => r.isLocked).length;
    const verified = subjectRows.filter((r) => r.submissionStatus === 'Verified').length;
    const approved = subjectRows.filter(
      (r) => r.submissionStatus === 'Approved' || r.submissionStatus === 'Published'
    ).length;
    return {
      total,
      readyToForward,
      outstanding,
      supplementary,
      locked,
      verified,
      approved,
      correctionRequests: classCorrections.length,
    };
  }, [subjectRows, classCorrections.length]);

  const executeSubmit = async (isPartial: boolean) => {
    if (!selectedClass || isWorking) return;
    setIsWorking(true);
    setFeedback(null);
    try {
      const res = await onSubmitClassForApproval(selectedClass.id, {
        isPartial,
        submittedSubjectIds: readiness.submittedSubjectIds,
        outstandingSubjectIds: readiness.outstandingSubjectIds,
        readyToForwardIds: readiness.readyToForwardIds,
        note: submissionNote.trim() || undefined,
      });
      if (res && !res.ok) {
        setFeedback({
          message: res.error || 'Could not submit class results to the Exam Officer.',
          kind: 'error',
        });
        return;
      }
      setShowPartialConfirm(false);
      setPartialAcknowledged(false);
      setSubmissionNote('');
      setFeedback({
        message: isPartial
          ? `Partial class submission forwarded (${readiness.readyToForwardIds.length} subject(s) submitted, ${readiness.outstandingSubjectIds.length} outstanding). Submitted subjects are now locked.`
          : `Class submission forwarded to the Exam Officer (${readiness.readyToForwardIds.length} subject(s)). Submitted subjects are now locked.`,
        kind: 'success',
      });
    } finally {
      setIsWorking(false);
    }
  };

  const handleCorrectionForward = async (req: ResultCorrectionRequest) => {
    if (!onForwardCorrectionToExamOfficer || isWorking) return;
    setIsWorking(true);
    setFeedback(null);
    try {
      const res = await onForwardCorrectionToExamOfficer(
        req.id,
        `Forwarded by Class Master ${actor.displayName}`
      );
      if (res && !res.ok) {
        setFeedback({
          message: res.error || 'Could not forward correction to the Exam Officer.',
          kind: 'error',
        });
        return;
      }
      setFeedback({
        message: `Correction for ${req.studentName} (${req.subjectName}) forwarded to the Exam Officer.`,
        kind: 'success',
      });
    } finally {
      setIsWorking(false);
    }
  };

  if (authorizedClasses.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-2">
        <h3 className="text-base font-bold text-slate-900">No Assigned Class</h3>
        <p className="text-xs text-slate-600">
          You are not currently assigned as Class Master for any active class. Contact your school Principal.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F2A44]">Class Results Control Dashboard</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Track subject submissions, coordinate corrections, submit full or partial class results, and forward supplementary subjects to the Exam Officer.
          </p>
        </div>
        <div className="text-xs text-slate-600 bg-white border border-slate-200 rounded px-3 py-2">
          <span className="font-semibold text-slate-900">{activeSession?.name || 'Active Session'}</span>
          {' · '}
          <span>{activeTerm?.name || 'Active Term'}</span>
        </div>
      </div>

      {feedback && (
        <ActionNotice
          message={feedback.message}
          kind={feedback.kind}
          duration={feedback.kind === 'error' ? '6s' : '4s'}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* Class Selector & Workflow Banner */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <label htmlFor="cm-ctrl-class" className="text-xs font-semibold text-slate-700">
            Class
          </label>
          <select
            id="cm-ctrl-class"
            value={effectiveClassId}
            onChange={(e) => {
              setClassId(e.target.value);
              setExpandedSubjectId(null);
            }}
            className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
          >
            {authorizedClasses.map((c) => (
              <option key={c.id} value={c.id}>
                {formatClassFullLabel(c.name, c.arm, c.departmentCode)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span>
            Class Status:{' '}
            <StatusText status={classWorkflow?.status || 'Awaiting Submission'} className="text-xs" />
          </span>
          {classWorkflow?.submittedAt && (
            <span className="text-slate-500">
              Submitted by <strong className="text-slate-800">{classWorkflow.submittedByName}</strong>
              {' on '}
              {new Date(classWorkflow.submittedAt).toLocaleDateString()}
            </span>
          )}
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Required Subjects</p>
          <p className="text-2xl font-bold font-mono text-slate-950 mt-1">{metrics.total}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Ready to Submit</p>
          <p className="text-2xl font-bold font-mono text-blue-900 mt-1">{metrics.readyToForward}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Outstanding</p>
          <p className="text-2xl font-bold font-mono text-amber-700 mt-1">{metrics.outstanding}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Correction Requests</p>
          <p className="text-2xl font-bold font-mono text-orange-700 mt-1">{metrics.correctionRequests}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Supplementary</p>
          <p className="text-2xl font-bold font-mono text-indigo-700 mt-1">{metrics.supplementary}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Locked / Forwarded</p>
          <p className="text-2xl font-bold font-mono text-slate-700 mt-1">{metrics.locked}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Verified / Approved</p>
          <p className="text-2xl font-bold font-mono text-emerald-700 mt-1">
            {metrics.verified + metrics.approved}
          </p>
        </div>
      </div>

      {/* Part D: Exact Subject-by-Subject Control Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Subject Submission Progress</h3>
            <p className="text-xs text-slate-500">
              Submitted subjects lock automatically when forwarded to the Exam Officer. Outstanding subjects remain open for supplementary submission.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500">
            {summaries.length} active student(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-100 border-b border-slate-200 text-left uppercase text-slate-600 font-semibold">
              <tr>
                <th className="py-2.5 px-3 w-12">S/N</th>
                <th className="py-2.5 px-3">Subject</th>
                <th className="py-2.5 px-3">Subject Teacher</th>
                <th className="py-2.5 px-3 text-right">Student Count</th>
                <th className="py-2.5 px-3">Submission Status</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {subjectRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No approved subjects are assigned to this class yet.
                  </td>
                </tr>
              ) : (
                subjectRows.map((row) => {
                  const expanded = expandedSubjectId === row.subjectId;
                  const subjectAssessments = dataset.assessments.filter(
                    (a) =>
                      a.schoolId === dataset.school.id &&
                      matchesAcademicPeriod(a, sessionId, termId) &&
                      a.classId === effectiveClassId &&
                      a.subjectId === row.subjectId
                  );
                  return (
                    <React.Fragment key={row.subjectId}>
                      <tr className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono text-slate-500">{row.sn}</td>
                        <td className="py-2.5 px-3">
                          <span className="font-mono text-slate-500 mr-1.5">{row.subjectCode}</span>
                          <span className="font-semibold text-slate-900">{row.subjectName}</span>
                          {row.isSupplementary && (
                            <span className="ml-2 text-[10px] font-semibold text-indigo-700">
                              Supplementary
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">
                          {row.teacherNames.length > 0 ? row.teacherNames.join(', ') : 'Unassigned'}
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
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSubjectId(expanded ? null : row.subjectId)
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-900 hover:underline"
                          >
                            {expanded ? (
                              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            {expanded ? 'Hide' : 'Inspect'}
                          </button>
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="bg-slate-50">
                          <td colSpan={6} className="p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                              <div>
                                Complete: <strong>{row.completeCount}/{row.studentCount}</strong>
                                {' · '}Submitted: <strong>{row.submittedCount}</strong>
                                {' · '}Drafts: <strong>{row.draftCount}</strong>
                                {' · '}Returned: <strong className="text-red-700">{row.returnedCount}</strong>
                              </div>
                              {!row.isLocked && onReturnSubject && row.submittedCount > 0 && (
                                <div className="flex flex-wrap items-center gap-2">
                                  <input
                                    type="text"
                                    value={returnReasonMap[row.subjectId] ?? ''}
                                    onChange={(e) =>
                                      setReturnReasonMap((p) => ({
                                        ...p,
                                        [row.subjectId]: e.target.value,
                                      }))
                                    }
                                    placeholder="Return reason for teacher..."
                                    className="px-2.5 py-1 border border-slate-300 rounded text-xs bg-white w-56"
                                  />
                                  <button
                                    type="button"
                                    disabled={isWorking}
                                    onClick={async () => {
                                      const reason =
                                        (returnReasonMap[row.subjectId] ?? '').trim() ||
                                        'Please review and resubmit scores.';
                                      setIsWorking(true);
                                      try {
                                        const res = await onReturnSubject(
                                          effectiveClassId,
                                          row.subjectId,
                                          reason
                                        );
                                        if (res && !res.ok) {
                                          setFeedback({
                                            message: res.error || 'Could not return subject.',
                                            kind: 'error',
                                          });
                                        } else {
                                          setFeedback({
                                            message: `${row.subjectName} returned to teacher for revision.`,
                                            kind: 'success',
                                          });
                                          setReturnReasonMap((p) => ({ ...p, [row.subjectId]: '' }));
                                        }
                                      } finally {
                                        setIsWorking(false);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-red-300 text-red-700 rounded bg-white hover:bg-red-50 font-semibold"
                                  >
                                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                    Return to Teacher
                                  </button>
                                </div>
                              )}
                            </div>
                            <div className="overflow-x-auto bg-white border border-slate-200 rounded">
                              <table className="w-full text-[11px]">
                                <thead className="bg-slate-100 border-b border-slate-200 text-left uppercase text-slate-600">
                                  <tr>
                                    <th className="py-1.5 px-2.5">Student</th>
                                    <th className="py-1.5 px-2 text-right">CA 1</th>
                                    <th className="py-1.5 px-2 text-right">CA 2</th>
                                    <th className="py-1.5 px-2 text-right">Exam</th>
                                    <th className="py-1.5 px-2 text-right">Total</th>
                                    <th className="py-1.5 px-2">Status</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {subjectAssessments.length === 0 ? (
                                    <tr>
                                      <td colSpan={6} className="py-3 text-center text-slate-500">
                                        No scores entered for this subject yet.
                                      </td>
                                    </tr>
                                  ) : (
                                    subjectAssessments.map((rec) => {
                                      const stu = dataset.students.find((s) => s.id === rec.studentId);
                                      return (
                                        <tr key={rec.id}>
                                          <td className="py-1.5 px-2.5 font-medium text-slate-900">
                                            {stu?.fullName || rec.studentId}
                                            <span className="ml-1.5 font-mono text-[10px] text-slate-500">
                                              {stu?.studentNumber || ''}
                                            </span>
                                          </td>
                                          <td className="py-1.5 px-2 text-right font-mono">{rec.ca1 ?? '—'}</td>
                                          <td className="py-1.5 px-2 text-right font-mono">{rec.ca2 ?? '—'}</td>
                                          <td className="py-1.5 px-2 text-right font-mono">{rec.exam ?? '—'}</td>
                                          <td className="py-1.5 px-2 text-right font-mono font-semibold">{rec.totalScore ?? '—'}</td>
                                          <td className="py-1.5 px-2">
                                            <StatusText status={rec.status} className="text-[10px]" />
                                          </td>
                                        </tr>
                                      );
                                    })
                                  )}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Active Correction Requests sent by Exam Officer */}
      {classCorrections.length > 0 && (
        <section className="bg-amber-50 border border-amber-200 rounded-lg p-4 space-y-3">
          <div className="flex items-center gap-2 text-amber-950 font-bold text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            Active Correction Requests ({classCorrections.length})
          </div>
          <div className="space-y-2">
            {classCorrections.map((req) => (
              <div
                key={req.id}
                className="bg-white border border-amber-200 rounded p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5">
                  <p className="font-semibold text-slate-900">
                    {req.studentName} ({req.studentNumber || req.studentId}) · {req.subjectName}
                  </p>
                  <p className="text-slate-600">
                    Field: <strong className="uppercase">{req.field}</strong> · Existing:{' '}
                    <strong className="font-mono">{req.originalValue}</strong> · Proposed:{' '}
                    <strong className="font-mono">{req.proposedValue}</strong> · Reason: {req.reason}
                  </p>
                  <p className="text-slate-500">
                    Status: <StatusText status={req.status} className="text-[11px]" />
                    {req.responsibleTeacherName ? ` · Teacher: ${req.responsibleTeacherName}` : ''}
                    {req.requestedByName ? ` · Requested by: ${req.requestedByName}` : ''}
                  </p>
                </div>
                {onForwardCorrectionToExamOfficer &&
                  (req.status === 'Resubmitted to Class Master' ||
                    (req.status === 'Correction Requested' && !req.isExamOfficerInitiated)) && (
                    <button
                      type="button"
                      disabled={isWorking}
                      onClick={() => void handleCorrectionForward(req)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#0F2A44] text-white font-semibold hover:bg-blue-900 disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      Forward to Exam Officer
                    </button>
                  )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Submission Action Bar (Supports Full, Partial & Supplementary Forwarding) */}
      {canSubmitForApproval && !processingMaintenance?.underMaintenance && (
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <h3 className="text-sm font-bold text-slate-950">
                Submit Class Results to Exam Officer
              </h3>
              <p className="text-xs text-slate-600">
                {readiness.canSubmit
                  ? readiness.isPartial
                    ? `Partial submission ready: ${readiness.readyToForwardIds.length} new subject(s) ready to forward while ${readiness.outstandingSubjectIds.length} subject(s) remain outstanding. Outstanding subjects will NOT be set to 0 and will remain open for supplementary submission.`
                    : `All ${subjectRows.length} required subject(s) are complete and ready to forward to the Exam Officer.`
                  : readiness.reason || 'Waiting for teachers to submit complete subject scores.'}
              </p>
            </div>
            {readiness.canSubmit && (
              <div className="flex flex-wrap items-center gap-2">
                {readiness.isPartial ? (
                  <button
                    type="button"
                    disabled={isWorking}
                    onClick={() => {
                      setPartialAcknowledged(false);
                      setShowPartialConfirm(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-amber-700 text-white text-xs font-semibold hover:bg-amber-800 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    Submit Partial Class ({readiness.readyToForwardIds.length} Ready)
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isWorking}
                    onClick={() => void executeSubmit(false)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#0F2A44] text-white text-xs font-semibold hover:bg-blue-900 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    {classWorkflow?.submittedAt
                      ? `Forward Supplementary (${readiness.readyToForwardIds.length})`
                      : `Submit Full Class (${readiness.readyToForwardIds.length})`}
                  </button>
                )}
              </div>
            )}
          </div>

          {showPartialConfirm && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3 text-xs">
              <p className="font-bold text-amber-950">
                Confirm Partial Class Submission to Exam Officer
              </p>
              <p className="text-amber-900">
                You are forwarding <strong>{readiness.readyToForwardIds.length}</strong> newly submitted
                subject(s). These subjects will be locked immediately for Subject Teachers. The
                following <strong>{readiness.outstandingSubjectIds.length}</strong> outstanding
                subject(s) will remain open for supplementary submission (no zero scores will be
                created, and the Exam Officer cannot verify or approve the class until all
                subjects are submitted):
              </p>
              <ul className="list-disc pl-5 text-amber-950 space-y-0.5">
                {subjectRows
                  .filter((r) => readiness.outstandingSubjectIds.includes(r.subjectId))
                  .map((r) => (
                    <li key={r.subjectId}>
                      <strong>{r.subjectCode}</strong> — {r.subjectName}
                    </li>
                  ))}
              </ul>
              <div>
                <label htmlFor="partial-sub-note" className="block font-semibold text-amber-950 mb-1">
                  Note for Exam Officer (optional)
                </label>
                <input
                  id="partial-sub-note"
                  type="text"
                  value={submissionNote}
                  onChange={(e) => setSubmissionNote(e.target.value)}
                  placeholder="e.g., Submitting completed subjects while awaiting Mathematics teacher..."
                  className="w-full px-3 py-1.5 border border-amber-300 rounded bg-white text-slate-900"
                />
              </div>
              <label className="flex items-start gap-2 cursor-pointer font-medium text-amber-950">
                <input
                  type="checkbox"
                  checked={partialAcknowledged}
                  onChange={(e) => setPartialAcknowledged(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I acknowledge this is a partial submission with outstanding subjects and confirm
                  the submitted subjects should be locked for Exam Officer review.
                </span>
              </label>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPartialConfirm(false)}
                  className="px-3 py-1.5 rounded border border-slate-300 bg-white text-slate-800 font-semibold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!partialAcknowledged || isWorking}
                  onClick={() => void executeSubmit(true)}
                  className="px-3.5 py-1.5 rounded bg-amber-700 text-white font-semibold hover:bg-amber-800 disabled:opacity-50"
                >
                  {isWorking ? 'Submitting...' : 'Confirm Partial Submission'}
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
