import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Lock,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  ClassResultSummaryRow,
  ResultCorrectionRequest,
  SchoolDataset,
  SchoolMember,
} from '../../types/smartreport';
import { buildClassResultSummaries } from '../../utils/academicEngine';
import {
  buildSchoolExamControlRows,
  computeSchoolExamControlSummary,
  evaluateClassApprovalGate,
  evaluateClassVerificationGate,
  isUnresolvedCorrection,
  matchesAcademicPeriod,
  validateBulkPublicationSelection,
  type SchoolExamControlRow,
} from '../../utils/examWorkflow';
import { ActionNotice } from '../ActionNotice';
import { MaintenanceNotice, StatusText } from '../StatusText';

export function SchoolExamControlPanel({
  dataset,
  actor,
  canVerify,
  canApprove,
  canPublish,
  processingMaintenance,
  publicationMaintenance,
  onVerifyClass,
  onApproveClass,
  onBulkPublishClasses,
  onCreateExamOfficerCorrection,
  onResolveCorrection,
}: {
  dataset: SchoolDataset;
  actor: SchoolMember;
  canVerify: boolean;
  canApprove: boolean;
  canPublish: boolean;
  processingMaintenance?: { underMaintenance: boolean; reason: string };
  publicationMaintenance?: { underMaintenance: boolean; reason: string };
  onVerifyClass: (
    classId: string,
    rows: ClassResultSummaryRow[]
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onApproveClass: (
    classId: string,
    rows: ClassResultSummaryRow[],
    overrides: Record<string, { teacherRemark?: string; principalRemark?: string; reason?: string }>
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onBulkPublishClasses: (
    classIds: string[]
  ) => Promise<{
    ok: boolean;
    okCount: number;
    failCount: number;
    results: Array<{ classId: string; className: string; ok: boolean; error?: string; count?: number }>;
  }>;
  onCreateExamOfficerCorrection: (
    req: Omit<ResultCorrectionRequest, 'id'>
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onResolveCorrection?: (
    req: ResultCorrectionRequest,
    decision: 'accept' | 'return',
    note: string
  ) => Promise<{ ok: boolean; error?: string }> | void;
}) {
  const [selectedSessionId, setSelectedSessionId] = useState(dataset.school.activeSessionId);
  const availableTerms = useMemo(
    () => dataset.terms.filter((t) => t.sessionId === selectedSessionId),
    [dataset.terms, selectedSessionId]
  );
  const [selectedTermId, setSelectedTermId] = useState(dataset.school.activeTermId);
  const effectiveTermId = availableTerms.some((t) => t.id === selectedTermId)
    ? selectedTermId
    : availableTerms.find((t) => t.isActive)?.id || availableTerms[0]?.id || dataset.school.activeTermId;

  const [drillClassId, setDrillClassId] = useState<string | null>(null);
  const [selectedPublishIds, setSelectedPublishIds] = useState<string[]>([]);
  const [showPublishConfirm, setShowPublishConfirm] = useState(false);
  const [correctionForm, setCorrectionForm] = useState<{
    classId: string;
    subjectId: string;
    studentId: string;
    field: 'ca1' | 'ca2' | 'exam';
    reason: string;
  } | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; kind: 'success' | 'error' } | null>(null);

  const controlRows = useMemo(
    () =>
      buildSchoolExamControlRows({
        dataset,
        sessionId: selectedSessionId,
        termId: effectiveTermId,
      }),
    [dataset, selectedSessionId, effectiveTermId]
  );

  const summary = useMemo(
    () => computeSchoolExamControlSummary(controlRows),
    [controlRows]
  );

  const readyToPublishRows = useMemo(
    () => controlRows.filter((r) => r.canPublish),
    [controlRows]
  );

  const bulkValidation = useMemo(
    () => validateBulkPublicationSelection(controlRows, selectedPublishIds),
    [controlRows, selectedPublishIds]
  );

  const drillRow: SchoolExamControlRow | undefined = drillClassId
    ? controlRows.find((r) => r.classId === drillClassId)
    : undefined;

  const drillSchoolClass = drillRow
    ? dataset.classes.find((c) => c.id === drillRow.classId)
    : undefined;

  const drillSummaries = useMemo(() => {
    if (!drillSchoolClass) return [];
    return buildClassResultSummaries({
      schoolClass: drillSchoolClass,
      students: dataset.students,
      subjects: dataset.subjects,
      assessments: dataset.assessments,
      sessionId: selectedSessionId,
      termId: effectiveTermId,
      gradeBands: dataset.gradingConfigs[0]?.bands ?? [],
      remarkBands: dataset.remarkConfigs[0]?.bands ?? [],
    });
  }, [drillSchoolClass, dataset, selectedSessionId, effectiveTermId]);

  const drillCorrections = useMemo(() => {
    if (!drillRow) return [];
    return dataset.corrections.filter(
      (c) =>
        c.schoolId === dataset.school.id &&
        matchesAcademicPeriod(c, selectedSessionId, effectiveTermId) &&
        c.classId === drillRow.classId &&
        isUnresolvedCorrection(c)
    );
  }, [drillRow, dataset.corrections, dataset.school.id, selectedSessionId, effectiveTermId]);

  const handleVerify = async (row: SchoolExamControlRow) => {
    const gate = evaluateClassVerificationGate(row);
    if (!gate.allowed) {
      setFeedback({ message: gate.reason || 'Verification blocked.', kind: 'error' });
      return;
    }
    const cls = dataset.classes.find((c) => c.id === row.classId);
    if (!cls) return;
    const rows = buildClassResultSummaries({
      schoolClass: cls,
      students: dataset.students,
      subjects: dataset.subjects,
      assessments: dataset.assessments,
      sessionId: selectedSessionId,
      termId: effectiveTermId,
      gradeBands: dataset.gradingConfigs[0]?.bands ?? [],
      remarkBands: dataset.remarkConfigs[0]?.bands ?? [],
    });
    setIsWorking(true);
    setFeedback(null);
    try {
      const res = await onVerifyClass(row.classId, rows);
      if (res && !res.ok) {
        setFeedback({ message: res.error || 'Verification failed.', kind: 'error' });
        return;
      }
      setFeedback({
        message: `${row.className} verified. Class Master has been notified that results are ready for final approval.`,
        kind: 'success',
      });
    } finally {
      setIsWorking(false);
    }
  };

  const handleApprove = async (row: SchoolExamControlRow) => {
    const gate = evaluateClassApprovalGate(row);
    if (!gate.allowed) {
      setFeedback({ message: gate.reason || 'Approval blocked.', kind: 'error' });
      return;
    }
    const cls = dataset.classes.find((c) => c.id === row.classId);
    if (!cls) return;
    const rows = buildClassResultSummaries({
      schoolClass: cls,
      students: dataset.students,
      subjects: dataset.subjects,
      assessments: dataset.assessments,
      sessionId: selectedSessionId,
      termId: effectiveTermId,
      gradeBands: dataset.gradingConfigs[0]?.bands ?? [],
      remarkBands: dataset.remarkConfigs[0]?.bands ?? [],
    });
    setIsWorking(true);
    setFeedback(null);
    try {
      const res = await onApproveClass(row.classId, rows, {});
      if (res && !res.ok) {
        setFeedback({ message: res.error || 'Approval failed.', kind: 'error' });
        return;
      }
      setFeedback({
        message: `${row.className} approved and locked. It is now listed under Ready for Publication (not auto-published).`,
        kind: 'success',
      });
    } finally {
      setIsWorking(false);
    }
  };

  const handleConfirmBulkPublish = async () => {
    if (bulkValidation.eligible.length === 0 || isWorking) return;
    setIsWorking(true);
    setFeedback(null);
    try {
      const ids = bulkValidation.eligible.map((r) => r.classId);
      const outcome = await onBulkPublishClasses(ids);
      setShowPublishConfirm(false);
      setSelectedPublishIds([]);
      if (outcome.failCount > 0) {
        const failedNames = outcome.results
          .filter((r) => !r.ok)
          .map((r) => `${r.className}: ${r.error || 'failed'}`)
          .join('; ');
        setFeedback({
          message: `Issued ${outcome.okCount} class(es), ${outcome.failCount} failed (${failedNames}).`,
          kind: outcome.okCount > 0 ? 'error' : 'error',
        });
      } else {
        setFeedback({
          message: `Successfully issued ${outcome.okCount} approved class(es) (${bulkValidation.totalStudents} student(s)).`,
          kind: 'success',
        });
      }
    } finally {
      setIsWorking(false);
    }
  };

  const handleSubmitCorrectionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionForm || !correctionForm.reason.trim()) return;
    const stu = dataset.students.find((s) => s.id === correctionForm.studentId);
    const sub = dataset.subjects.find((s) => s.id === correctionForm.subjectId);
    const cls = dataset.classes.find((c) => c.id === correctionForm.classId);
    if (!stu || !sub || !cls) return;
    const rec = dataset.assessments.find(
      (a) =>
        a.schoolId === dataset.school.id &&
        matchesAcademicPeriod(a, selectedSessionId, effectiveTermId) &&
        a.classId === cls.id &&
        a.subjectId === sub.id &&
        a.studentId === stu.id
    );
    const existingVal = Number(rec?.[correctionForm.field] ?? 0);
    const cm = dataset.members.find(
      (m) =>
        m.uid === cls.classMasterUid ||
        (m.status === 'Active' && m.classMasterClassIds?.includes(cls.id))
    );
    const teacher = dataset.members.find(
      (m) =>
        m.status === 'Active' &&
        m.assignedSubjectAssignments?.some(
          (sa) => sa.classId === cls.id && sa.subjectId === sub.id
        )
    );

    setIsWorking(true);
    setFeedback(null);
    try {
      const res = await onCreateExamOfficerCorrection({
        schoolId: dataset.school.id,
        sessionId: selectedSessionId,
        termId: effectiveTermId,
        classId: cls.id,
        className: cls.name,
        subjectId: sub.id,
        subjectName: `${sub.code} | ${sub.name}`,
        studentId: stu.id,
        studentName: stu.fullName,
        studentNumber: stu.studentNumber,
        field: correctionForm.field,
        originalValue: existingVal,
        proposedValue: existingVal,
        reason: correctionForm.reason.trim(),
        requestedByUid: actor.uid,
        requestedByName: actor.displayName,
        requestedAt: new Date().toISOString(),
        status: 'Correction Requested',
        isExamOfficerInitiated: true,
        reopenedComponent: correctionForm.field,
        assignedClassMasterUid: cm?.uid,
        assignedClassMasterName: cm?.displayName,
        responsibleTeacherUid: teacher?.uid,
        responsibleTeacherName: teacher?.displayName,
      });
      if (res && !res.ok) {
        setFeedback({ message: res.error || 'Could not issue correction request.', kind: 'error' });
        return;
      }
      setCorrectionForm(null);
      setFeedback({
        message: `Correction request sent to Class Master for ${stu.fullName} — ${sub.name} (${correctionForm.field.toUpperCase()}). Only that score component is reopened.`,
        kind: 'success',
      });
    } finally {
      setIsWorking(false);
    }
  };

  const toggleSelectPublish = (cid: string) => {
    setSelectedPublishIds((prev) =>
      prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid]
    );
  };

  const allPublishSelected =
    readyToPublishRows.length > 0 &&
    readyToPublishRows.every((r) => selectedPublishIds.includes(r.classId));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F2A44]">
            School Examination Control Dashboard
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Track every class from submission through separate Verification, Final Approval, and Centralized Bulk Publication.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Session"
            value={selectedSessionId}
            onChange={(e) => setSelectedSessionId(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded text-xs bg-white"
          >
            {dataset.sessions.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <select
            aria-label="Term"
            value={effectiveTermId}
            onChange={(e) => setSelectedTermId(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded text-xs bg-white"
          >
            {availableTerms.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>
      </div>

      {processingMaintenance?.underMaintenance && (
        <MaintenanceNotice moduleLabel="Result Processing" reason={processingMaintenance.reason} />
      )}
      {publicationMaintenance?.underMaintenance && (
        <MaintenanceNotice moduleLabel="Report-Card Publication" reason={publicationMaintenance.reason} />
      )}
      {feedback && (
        <ActionNotice
          message={feedback.message}
          kind={feedback.kind}
          duration={feedback.kind === 'error' ? '6s' : '4s'}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* Part E: 11 KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
        {[
          { label: 'Total School Classes', value: summary.totalClasses, tone: 'text-slate-950' },
          { label: 'Awaiting Submission', value: summary.awaitingSubmission, tone: 'text-slate-700' },
          { label: 'Partially Submitted', value: summary.partiallySubmitted, tone: 'text-amber-700' },
          { label: 'Ready for Verification', value: summary.readyForVerification, tone: 'text-blue-900' },
          { label: 'Under Verification', value: summary.underVerification, tone: 'text-indigo-700' },
          { label: 'Correction Requested', value: summary.correctionRequested, tone: 'text-orange-700' },
          { label: 'Supplementary Submissions', value: summary.supplementarySubmissions, tone: 'text-violet-700' },
          { label: 'Verified', value: summary.verified, tone: 'text-teal-700' },
          { label: 'Approved', value: summary.approved, tone: 'text-emerald-700' },
          { label: 'Ready to Issue', value: summary.readyForPublication, tone: 'text-emerald-800' },
          { label: 'Issued', value: summary.published, tone: 'text-[#0F2A44]' },
        ].map((card) => (
          <div key={card.label} className="bg-white border border-slate-200 rounded-lg p-3">
            <p className="text-[11px] font-medium text-slate-500 leading-tight">{card.label}</p>
            <p className={`text-2xl font-bold font-mono mt-1 ${card.tone}`}>{card.value}</p>
          </div>
        ))}
      </div>

      {/* Part E: School-Wide Class Examination Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70">
          <h3 className="text-sm font-bold text-slate-900">Class Verification &amp; Approval Queue</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-100 border-b border-slate-200 text-left uppercase text-slate-600 font-semibold">
              <tr>
                <th className="py-2.5 px-3 w-12">S/N</th>
                <th className="py-2.5 px-3">Class</th>
                <th className="py-2.5 px-3 text-right">Required Subjects</th>
                <th className="py-2.5 px-3 text-right">Submitted Subjects</th>
                <th className="py-2.5 px-3 text-right">Outstanding Subjects</th>
                <th className="py-2.5 px-3">Class Submission Status</th>
                <th className="py-2.5 px-3">Verification Status</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {controlRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    No active classes found for this school.
                  </td>
                </tr>
              ) : (
                controlRows.map((row) => (
                  <tr key={row.classId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono text-slate-500">{row.sn}</td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-slate-900">{row.className}</p>
                      <p className="text-[10.5px] text-slate-500">{row.studentCount} active student(s)</p>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">{row.requiredSubjectsCount}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-700 font-semibold">
                      {row.submittedSubjectsCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold">
                      <span className={row.outstandingSubjectsCount > 0 ? 'text-amber-700' : 'text-slate-400'}>
                        {row.outstandingSubjectsCount}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusText status={row.classSubmissionStatus} className="text-[11px]" />
                      {row.unresolvedCorrectionsCount > 0 && (
                        <p className="text-[10px] text-orange-700 font-medium mt-0.5">
                          {row.unresolvedCorrectionsCount} open correction(s)
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusText status={row.verificationStatus} className="text-[11px]" />
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDrillClassId(row.classId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 font-semibold"
                        >
                          <Eye className="w-3 h-3" aria-hidden="true" />
                          Details
                        </button>
                        {canVerify && row.canVerify && (
                          <button
                            type="button"
                            disabled={isWorking}
                            onClick={() => void handleVerify(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-700 text-white hover:bg-indigo-800 font-semibold disabled:opacity-50"
                          >
                            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                            Verify
                          </button>
                        )}
                        {canApprove && row.canApprove && (
                          <button
                            type="button"
                            disabled={isWorking}
                            onClick={() => void handleApprove(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0F2A44] text-white hover:bg-blue-900 font-semibold disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                            Approve
                          </button>
                        )}
                        {row.verificationStatus === 'Published' && (
                          <span className="inline-flex items-center gap-1 text-[10.5px] text-slate-500 font-medium">
                            <Lock className="w-3 h-3" aria-hidden="true" />
                            Issued
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Drill-down Class Details Drawer/Section */}
      {drillRow && (
        <section className="bg-white border-2 border-[#0F2A44] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-base font-bold text-[#0F2A44]">
                {drillRow.className} — Class Verification Details
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {drillRow.submittedSubjectsCount}/{drillRow.requiredSubjectsCount} subject(s) submitted
                {drillRow.outstandingSubjectsCount > 0 &&
                  ` · Outstanding: ${drillRow.outstandingSubjectNames.join(', ')}`}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {canVerify &&
                drillRow.verificationStatus !== 'Approved' &&
                drillRow.verificationStatus !== 'Published' && (
                  <button
                    type="button"
                    onClick={() =>
                      setCorrectionForm({
                        classId: drillRow.classId,
                        subjectId: drillRow.subjectRows[0]?.subjectId ?? '',
                        studentId:
                          dataset.students.find(
                            (s) => s.classId === drillRow.classId && s.status === 'Active'
                          )?.id ?? '',
                        field: 'exam',
                        reason: '',
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-amber-400 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    Request Specific Correction
                  </button>
                )}
              <button
                type="button"
                aria-label="Close class details"
                onClick={() => {
                  setDrillClassId(null);
                  setCorrectionForm(null);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                Close
              </button>
            </div>
          </div>

          {correctionForm && (
            <form
              onSubmit={handleSubmitCorrectionRequest}
              className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3 text-xs"
            >
              <p className="font-bold text-amber-950">
                Issue Specific Exam Officer Correction Request (Reopens ONLY One Score Field)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-amber-950 mb-1">Subject</label>
                  <select
                    value={correctionForm.subjectId}
                    onChange={(e) =>
                      setCorrectionForm((p) => (p ? { ...p, subjectId: e.target.value } : null))
                    }
                    className="w-full px-2.5 py-1.5 border border-amber-300 rounded bg-white"
                  >
                    {drillRow.subjectRows.map((s) => (
                      <option key={s.subjectId} value={s.subjectId}>
                        {s.subjectCode} | {s.subjectName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-amber-950 mb-1">Student</label>
                  <select
                    value={correctionForm.studentId}
                    onChange={(e) =>
                      setCorrectionForm((p) => (p ? { ...p, studentId: e.target.value } : null))
                    }
                    className="w-full px-2.5 py-1.5 border border-amber-300 rounded bg-white"
                  >
                    {dataset.students
                      .filter((s) => s.classId === drillRow.classId && s.status === 'Active')
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.fullName} ({s.studentNumber})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-amber-950 mb-1">Component</label>
                  <select
                    value={correctionForm.field}
                    onChange={(e) =>
                      setCorrectionForm((p) =>
                        p ? { ...p, field: e.target.value as 'ca1' | 'ca2' | 'exam' } : null
                      )
                    }
                    className="w-full px-2.5 py-1.5 border border-amber-300 rounded bg-white"
                  >
                    <option value="ca1">CA 1</option>
                    <option value="ca2">CA 2</option>
                    <option value="exam">EXAM</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-amber-950 mb-1">
                  Reason for Correction (Required)
                </label>
                <input
                  type="text"
                  required
                  value={correctionForm.reason}
                  onChange={(e) =>
                    setCorrectionForm((p) => (p ? { ...p, reason: e.target.value } : null))
                  }
                  placeholder="Describe the exact script/mark discrepancy..."
                  className="w-full px-3 py-1.5 border border-amber-300 rounded bg-white"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCorrectionForm(null)}
                  className="px-3 py-1.5 rounded border border-slate-300 bg-white font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isWorking}
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded bg-amber-700 text-white font-semibold hover:bg-amber-800 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  Send to Class Master
                </button>
              </div>
            </form>
          )}

          {drillCorrections.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-orange-900">
                Open Correction Requests ({drillCorrections.length})
              </p>
              {drillCorrections.map((c) => (
                <div
                  key={c.id}
                  className="rounded border border-orange-200 bg-orange-50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {c.studentName} · {c.subjectName} · <span className="uppercase">{c.field}</span>{' '}
                      ({c.originalValue} → {c.proposedValue})
                    </p>
                    <p className="text-slate-600">
                      Reason: {c.reason} · Status: <StatusText status={c.status} className="text-[11px]" />
                    </p>
                  </div>
                  {onResolveCorrection &&
                    (c.status === 'Forwarded to Exam Officer' ||
                      c.status === 'Resubmitted to Class Master') && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isWorking}
                          onClick={async () => {
                            setIsWorking(true);
                            try {
                              await onResolveCorrection(c, 'accept', 'Accepted by Exam Officer');
                            } finally {
                              setIsWorking(false);
                            }
                          }}
                          className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold hover:bg-emerald-800"
                        >
                          Accept Correction
                        </button>
                        <button
                          type="button"
                          disabled={isWorking}
                          onClick={async () => {
                            setIsWorking(true);
                            try {
                              await onResolveCorrection(c, 'return', 'Please re-verify score');
                            } finally {
                              setIsWorking(false);
                            }
                          }}
                          className="px-2.5 py-1 rounded border border-red-300 bg-white text-red-700 font-semibold hover:bg-red-50"
                        >
                          Return
                        </button>
                      </div>
                    )}
                </div>
              ))}
            </div>
          )}

          <div className="overflow-x-auto border border-slate-200 rounded">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 border-b border-slate-200 text-left uppercase text-slate-600">
                <tr>
                  <th className="py-2 px-3">Subject</th>
                  <th className="py-2 px-3">Teacher</th>
                  <th className="py-2 px-3 text-right">Complete</th>
                  <th className="py-2 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {drillRow.subjectRows.map((s) => (
                  <tr key={s.subjectId}>
                    <td className="py-2 px-3 font-medium text-slate-900">
                      {s.subjectCode} | {s.subjectName}
                    </td>
                    <td className="py-2 px-3 text-slate-600">
                      {s.teacherNames.join(', ') || 'Unassigned'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono">
                      {s.completeCount}/{s.studentCount}
                    </td>
                    <td className="py-2 px-3">
                      <StatusText status={s.submissionStatus} className="text-[11px]" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {drillSummaries.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 border-b border-slate-200 text-left uppercase text-slate-600">
                  <tr>
                    <th className="py-2 px-3">Pos.</th>
                    <th className="py-2 px-3">Student</th>
                    <th className="py-2 px-3 text-right">Subjects</th>
                    <th className="py-2 px-3 text-right">Aggregate</th>
                    <th className="py-2 px-3 text-right">Average</th>
                    <th className="py-2 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {drillSummaries.map((stu) => (
                    <tr key={stu.studentId}>
                      <td className="py-2 px-3 font-mono font-bold">{stu.positionDisplay}</td>
                      <td className="py-2 px-3">
                        <span className="font-medium text-slate-900">{stu.studentName}</span>
                        <span className="ml-2 font-mono text-[10.5px] text-slate-500">
                          {stu.studentNumber}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono">
                        {stu.subjectCount}/{stu.expectedSubjectCount}
                      </td>
                      <td className="py-2 px-3 text-right font-mono">
                        {stu.isComplete ? stu.aggregate : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono">
                        {stu.isComplete ? `${stu.average.toFixed(2)}%` : '—'}
                      </td>
                      <td className="py-2 px-3">
                        <StatusText status={stu.overallStatus} className="text-[11px]" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Part G: Centralized Bulk Publication — Ready for Publication */}
      {canPublish && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-emerald-50/70 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-emerald-950">
                Ready for Publication ({readyToPublishRows.length} Approved Class
                {readyToPublishRows.length === 1 ? '' : 'es'})
              </h3>
              <p className="text-xs text-emerald-900/80">
                Only Exam Officer–approved, unpublished classes appear here. Total students ready:{' '}
                <strong className="font-mono">
                  {readyToPublishRows.reduce((s, r) => s + r.studentCount, 0)}
                </strong>
                .
              </p>
            </div>
            {readyToPublishRows.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedPublishIds(
                      allPublishSelected ? [] : readyToPublishRows.map((r) => r.classId)
                    )
                  }
                  className="px-3 py-1.5 rounded border border-emerald-700 bg-white text-emerald-900 text-xs font-semibold hover:bg-emerald-50"
                >
                  {allPublishSelected ? 'Clear Selection' : 'Select All Approved'}
                </button>
                <button
                  type="button"
                  disabled={selectedPublishIds.length === 0 || isWorking || Boolean(publicationMaintenance?.underMaintenance)}
                  onClick={() => setShowPublishConfirm(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  Issue Selected ({selectedPublishIds.length})
                </button>
              </div>
            )}
          </div>

          {readyToPublishRows.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No approved classes are waiting for publication in this session and term.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 border-b border-slate-200 text-left uppercase text-slate-600 font-semibold">
                  <tr>
                    <th className="py-2.5 px-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all approved classes for publication"
                        checked={allPublishSelected}
                        onChange={() =>
                          setSelectedPublishIds(
                            allPublishSelected ? [] : readyToPublishRows.map((r) => r.classId)
                          )
                        }
                      />
                    </th>
                    <th className="py-2.5 px-3">Class</th>
                    <th className="py-2.5 px-3 text-right">Students</th>
                    <th className="py-2.5 px-3">Approved By</th>
                    <th className="py-2.5 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {readyToPublishRows.map((row) => (
                    <tr key={row.classId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.className} for publication`}
                          checked={selectedPublishIds.includes(row.classId)}
                          onChange={() => toggleSelectPublish(row.classId)}
                        />
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">{row.className}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{row.studentCount}</td>
                      <td className="py-2.5 px-3 text-slate-700">
                        {row.workflowRecord?.approvedByName || actor.displayName}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusText status="Approved" className="text-[11px]" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {showPublishConfirm && (
            <div className="p-4 border-t border-emerald-200 bg-emerald-50 space-y-3 text-xs">
              <p className="font-bold text-emerald-950">
                Confirm Centralized Bulk Issuance
              </p>
              <p className="text-emerald-900">
                Issuing <strong>{bulkValidation.eligible.length}</strong> class(es) covering{' '}
                <strong>{bulkValidation.totalStudents}</strong> student(s). Each class is issued
                atomically and duplicate issuance is prevented.
              </p>
              {bulkValidation.rejected.length > 0 && (
                <div className="rounded border border-red-200 bg-red-50 p-2 text-red-800">
                  Excluded: {bulkValidation.rejected.map((r) => `${r.className} (${r.reason})`).join('; ')}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPublishConfirm(false)}
                  className="px-3 py-1.5 rounded border border-slate-300 bg-white font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isWorking || bulkValidation.eligible.length === 0}
                  onClick={() => void handleConfirmBulkPublish()}
                  className="px-4 py-1.5 rounded bg-emerald-700 text-white font-semibold hover:bg-emerald-800 disabled:opacity-50"
                >
                  {isWorking ? 'Issuing...' : `Confirm & Issue (${bulkValidation.eligible.length})`}
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
