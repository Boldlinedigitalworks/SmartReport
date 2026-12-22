import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Lock,
  Printer,
  RotateCcw,
  Send,
} from 'lucide-react';
import type {
  AssessmentRecord,
  AssessmentStatus,
  ClassResultSummaryRow,
  ReportCardSnapshot,
  ResultCorrectionRequest,
  SchoolDataset,
  SchoolMember,
} from '../../types/smartreport';
import {
  buildClassResultSummaries,
  canPerformCorrectionStep,
  normalizeCorrectionStatus,
  resolveAssessmentConfig,
  resolveGrade,
  validateAssessmentScores,
} from '../../utils/academicEngine';
import {
  canTeacherAccessClassSubject,
  getEffectiveTeacherAssignments,
} from '../../utils/academicStructure';
import { downloadBatchReportCardsPdf } from '../../utils/pdfReportCard';
import { makeUniqueId } from '../../utils/security';
import { MaintenanceNotice, StatusText } from '../StatusText';
import { BatchReportCardsView, ReportCardSheet } from '../ReportCardSheet';
import { ActionNotice } from '../ActionNotice';

export function ScoreEntryPanel({
  dataset,
  actor,
  canEnterCa,
  canEnterExam,
  canSubmit,
  maintenance,
  initialClassId,
  initialSubjectId,
  onSaveAssessments,
}: {
  dataset: SchoolDataset;
  actor: SchoolMember;
  canEnterCa: boolean;
  canEnterExam: boolean;
  canSubmit: boolean;
  maintenance?: { underMaintenance: boolean; reason: string };
  initialClassId?: string;
  initialSubjectId?: string;
  onSaveAssessments: (
    records: AssessmentRecord[],
    actionLabel: string
  ) => Promise<{ ok: boolean; error?: string } | boolean | void> | void;
}) {
  const isAdminOverride =
    actor.roleTemplates.includes('principal') ||
    actor.roleTemplates.includes('school_admin');

  const assignedPairs = useMemo(
    () => getEffectiveTeacherAssignments(dataset, actor),
    [dataset, actor]
  );

  const authorizedClasses = useMemo(() => {
    if (isAdminOverride) return dataset.classes.filter((c) => c.isActive !== false);
    const allowedIds = new Set(assignedPairs.map((a) => a.classId));
    return dataset.classes.filter((c) => allowedIds.has(c.id) && c.isActive !== false);
  }, [isAdminOverride, dataset.classes, assignedPairs]);

  const [classId, setClassId] = useState(initialClassId || authorizedClasses[0]?.id || '');
  const effectiveClassId = authorizedClasses.some((c) => c.id === classId)
    ? classId
    : authorizedClasses[0]?.id ?? '';
  const selectedClass = authorizedClasses.find((c) => c.id === effectiveClassId);

  const availableSubjects = useMemo(() => {
    if (!selectedClass) return [];
    const classApproved = dataset.subjects.filter(
      (s) => s.isActive !== false && selectedClass.subjectIds.includes(s.id)
    );
    if (isAdminOverride) return classApproved;
    const allowedSubIds = new Set(
      assignedPairs.filter((a) => a.classId === selectedClass.id).map((a) => a.subjectId)
    );
    return classApproved.filter((s) => allowedSubIds.has(s.id));
  }, [dataset.subjects, selectedClass, isAdminOverride, assignedPairs]);

  const [subjectId, setSubjectId] = useState(initialSubjectId || availableSubjects[0]?.id || '');
  const effectiveSubjectId = availableSubjects.some((s) => s.id === subjectId)
    ? subjectId
    : availableSubjects[0]?.id ?? '';
  const [drafts, setDrafts] = useState<Record<string, { ca1: string; ca2: string; exam: string }>>({});
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const isLockedStatus = (status?: AssessmentStatus) =>
    status === 'Verified' ||
    status === 'Approved' ||
    status === 'Report Card Generated' ||
    status === 'Published';

  const gradeBands = dataset.gradingConfigs[0]?.bands ?? [];
  const cfg = resolveAssessmentConfig(dataset.assessmentConfigs, effectiveClassId, effectiveSubjectId);
  const students = useMemo(
    () =>
      dataset.students
        .filter((s) => s.classId === effectiveClassId && s.status === 'Active')
        .sort((a, b) => {
          const cmp = a.fullName.localeCompare(b.fullName, undefined, { sensitivity: 'base' });
          return cmp !== 0 ? cmp : a.studentNumber.localeCompare(b.studentNumber);
        }),
    [dataset.students, effectiveClassId]
  );

  const getExisting = (studentId: string) =>
    dataset.assessments.find(
      (a) =>
        a.sessionId === dataset.school.activeSessionId &&
        a.termId === dataset.school.activeTermId &&
        a.classId === effectiveClassId &&
        a.subjectId === effectiveSubjectId &&
        a.studentId === studentId
    );

  const getValues = (studentId: string) => {
    if (drafts[studentId]) return drafts[studentId];
    const ex = getExisting(studentId);
    return {
      ca1: ex?.ca1 !== null && ex?.ca1 !== undefined ? String(ex.ca1) : '',
      ca2: ex?.ca2 !== null && ex?.ca2 !== undefined ? String(ex.ca2) : '',
      exam: ex?.exam !== null && ex?.exam !== undefined ? String(ex.exam) : '',
    };
  };

  const setField = (studentId: string, field: 'ca1' | 'ca2' | 'exam', val: string) => {
    const cur = getValues(studentId);
    setDrafts((prev) => ({
      ...prev,
      [studentId]: { ...cur, [field]: val },
    }));
  };

  const parseNum = (raw: string): number | null => {
    if (raw.trim() === '') return null;
    const n = Number(raw);
    return Number.isNaN(n) ? Number.NaN : n;
  };

  const commit = async (targetStatus: AssessmentStatus) => {
    if (isSaving) return;
    setError('');
    setFeedback('');
    if (!effectiveClassId || !effectiveSubjectId) {
      setError('Select an authorized class and subject before saving scores.');
      return;
    }
    if (!canEnterCa && !canEnterExam && !(targetStatus === 'Submitted' && canSubmit)) {
      setError('You do not have permission to save or submit scores for this subject.');
      return;
    }
    if (!isAdminOverride && !canTeacherAccessClassSubject(dataset, actor, effectiveClassId, effectiveSubjectId)) {
      setError('Access denied: you are no longer assigned to enter scores for this class and subject.');
      return;
    }
    const now = new Date().toISOString();
    const toSave: AssessmentRecord[] = [];
    const safeIdPart = (val: string) => val.replace(/[^a-zA-Z0-9_-]/g, '_');

    for (const stu of students) {
      const existing = getExisting(stu.id);
      if (existing && isLockedStatus(existing.status)) {
        continue;
      }
      const vals = getValues(stu.id);
      const ca1 = parseNum(vals.ca1);
      const ca2 = parseNum(vals.ca2);
      const exam = parseNum(vals.exam);

      const check = validateAssessmentScores(ca1, ca2, exam, cfg.maxCa1, cfg.maxCa2, cfg.maxExam);
      if (!check.valid) {
        setError(`${stu.fullName}: ${check.error}`);
        return;
      }

      if (targetStatus === 'Submitted' && (ca1 === null || ca2 === null || exam === null)) {
        setError(`Complete CA 1, CA 2, and Exam for ${stu.fullName} before submitting.`);
        return;
      }

      const maxTotal = cfg.maxCa1 + cfg.maxCa2 + cfg.maxExam;
      const g =
        check.totalScore !== null ? resolveGrade(check.totalScore, maxTotal, gradeBands) : null;

      const resolvedStatus: AssessmentStatus =
        targetStatus === 'Submitted' && existing?.status === 'Returned for correction'
          ? 'Resubmitted'
          : targetStatus === 'Submitted'
          ? 'Submitted'
          : existing?.status === 'Returned for correction'
          ? 'Returned for correction'
          : 'Draft';

      const generatedId = `as_${safeIdPart(dataset.school.activeTermId)}_${safeIdPart(effectiveSubjectId)}_${safeIdPart(stu.id)}`;
      const recordId = existing?.id ?? generatedId.slice(0, 128);

      toSave.push({
        id: recordId,
        schoolId: dataset.school.id,
        sessionId: dataset.school.activeSessionId,
        termId: dataset.school.activeTermId,
        classId: effectiveClassId,
        subjectId: effectiveSubjectId,
        studentId: stu.id,
        teacherUid: existing?.teacherUid ?? actor.uid,
        ca1,
        ca2,
        exam,
        maxCa1: cfg.maxCa1,
        maxCa2: cfg.maxCa2,
        maxExam: cfg.maxExam,
        combinedCa: check.combinedCa,
        totalScore: check.totalScore,
        grade: g?.grade ?? null,
        gradeDescription: g?.description ?? null,
        status: resolvedStatus,
        returnReason: resolvedStatus === 'Resubmitted' ? undefined : existing?.returnReason,
        updatedBy: actor.uid,
        updatedAt: now,
        submittedAt:
          resolvedStatus === 'Submitted' || resolvedStatus === 'Resubmitted'
            ? now
            : existing?.submittedAt,
      });
    }

    if (toSave.length === 0) {
      setError('All records in this subject are already verified, approved, or published.');
      return;
    }

    setIsSaving(true);
    try {
      const outcome = await onSaveAssessments(
        toSave,
        targetStatus === 'Submitted' ? 'Submitted Subject Assessments' : 'Saved Assessment Drafts'
      );
      if (outcome === false || (typeof outcome === 'object' && outcome !== null && !outcome.ok)) {
        const msg =
          typeof outcome === 'object' && outcome !== null && outcome.error
            ? outcome.error
            : 'Scores could not be saved. Your entered values remain on screen — please try again.';
        setError(msg);
        return;
      }
      setDrafts({});
      setFeedback(
        targetStatus === 'Submitted'
          ? `Submitted ${toSave.length} assessment records for review.`
          : `Saved ${toSave.length} draft assessment records.`
      );
    } catch {
      setError('Scores could not be saved right now. Your entered values remain on screen — please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-950">CA &amp; Examination Entry</h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Enter CA 1 and CA 2 separately. C.A, Total, and Grade are calculated automatically.
        </p>
      </div>

      {maintenance?.underMaintenance && (
        <MaintenanceNotice moduleLabel="CA and Examination Entry" reason={maintenance.reason} />
      )}
      <ActionNotice message={error} kind="error" duration="6s" onDismiss={() => setError('')} />
      <ActionNotice message={feedback} kind="success" duration="4s" onDismiss={() => setFeedback('')} />

      {authorizedClasses.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-600">
          No classes or subjects are currently assigned to your account. Ask your Class Master to assign you to approved class subjects before entering scores.
        </div>
      ) : (
      <>
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap gap-3">
          <div>
            <label htmlFor="se-class" className="block text-xs font-medium text-slate-600 mb-1">Class</label>
            <select
              id="se-class"
              value={effectiveClassId}
              onChange={(e) => {
                setClassId(e.target.value);
                setDrafts({});
              }}
              className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
            >
              {authorizedClasses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}{c.arm ? ` — ${c.arm}` : ''}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="se-subj" className="block text-xs font-medium text-slate-600 mb-1">Subject</label>
            <select
              id="se-subj"
              value={effectiveSubjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setDrafts({});
              }}
              className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
            >
              {availableSubjects.map((s) => (
                <option key={s.id} value={s.id}>{s.code} | {s.name}</option>
              ))}
            </select>
          </div>
        </div>
        <p className="text-xs font-mono text-slate-600">
          Max Marks: CA1 {cfg.maxCa1} · CA2 {cfg.maxCa2} · Exam {cfg.maxExam}
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600 uppercase">
            <tr>
              <th className="py-3 px-4 w-12">S/N</th>
              <th className="py-3 px-4">STUDENT</th>
              <th className="py-3 px-3 text-right">CA 1</th>
              <th className="py-3 px-3 text-right">CA 2</th>
              <th className="py-3 px-3 text-right">C.A</th>
              <th className="py-3 px-3 text-right">EXAM</th>
              <th className="py-3 px-3 text-right">TOTAL</th>
              <th className="py-3 px-3 text-center">GRADE</th>
              <th className="py-3 px-4">STATUS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {students.map((stu, idx) => {
              const ex = getExisting(stu.id);
              const locked =
                isSaving ||
                Boolean(maintenance?.underMaintenance) ||
                isLockedStatus(ex?.status);
              const vals = getValues(stu.id);
              const ca1 = parseNum(vals.ca1);
              const ca2 = parseNum(vals.ca2);
              const exam = parseNum(vals.exam);
              const check = validateAssessmentScores(ca1, ca2, exam, cfg.maxCa1, cfg.maxCa2, cfg.maxExam);
              const g =
                check.valid && check.totalScore !== null
                  ? resolveGrade(check.totalScore, cfg.maxCa1 + cfg.maxCa2 + cfg.maxExam, gradeBands)
                  : null;

              return (
                <tr key={stu.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-500">{idx + 1}</td>
                  <td className="py-2.5 px-4">
                    <p className="font-medium text-slate-900">{stu.fullName}</p>
                    <p className="text-xs font-mono text-slate-500">{stu.studentNumber}</p>
                    {ex?.returnReason && (
                      <p className="text-xs text-red-700 mt-0.5">Returned: {ex.returnReason}</p>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={cfg.maxCa1}
                      disabled={locked || !canEnterCa}
                      aria-label={`CA 1 for ${stu.fullName}`}
                      value={vals.ca1}
                      onChange={(e) => setField(stu.id, 'ca1', e.target.value)}
                      className="w-20 px-2 py-1 border border-slate-300 rounded text-right font-mono tabular-nums text-sm disabled:bg-slate-100"
                    />
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={cfg.maxCa2}
                      disabled={locked || !canEnterCa}
                      aria-label={`CA 2 for ${stu.fullName}`}
                      value={vals.ca2}
                      onChange={(e) => setField(stu.id, 'ca2', e.target.value)}
                      className="w-20 px-2 py-1 border border-slate-300 rounded text-right font-mono tabular-nums text-sm disabled:bg-slate-100"
                    />
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                    {check.combinedCa !== null ? check.combinedCa : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={cfg.maxExam}
                      disabled={locked || !canEnterExam}
                      aria-label={`Examination score for ${stu.fullName}`}
                      value={vals.exam}
                      onChange={(e) => setField(stu.id, 'exam', e.target.value)}
                      className="w-20 px-2 py-1 border border-slate-300 rounded text-right font-mono tabular-nums text-sm disabled:bg-slate-100"
                    />
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-950">
                    {check.totalScore !== null ? check.totalScore : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-center font-mono font-bold text-blue-950">
                    {g?.grade ?? '—'}
                  </td>
                  <td className="py-2.5 px-4">
                    <StatusText status={ex?.status ?? 'Draft'} className="text-xs" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!maintenance?.underMaintenance && (canEnterCa || canEnterExam || canSubmit) && (
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void commit('Draft')}
            className="px-4 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isSaving ? 'Saving...' : 'Save Drafts'}
          </button>
          {canSubmit && (
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void commit('Submitted')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              {isSaving ? 'Submitting...' : 'Submit Assessments'}
            </button>
          )}
        </div>
      )}
      </>
      )}
    </div>
  );
}

export function ClassResultsApprovalPanel({
  dataset,
  mode = 'all',
  canSubmitForApproval,
  canVerify = false,
  canApprove,
  canReturn,
  canPrintDownload,
  canOverrideRemarks,
  principalDisplayName,
  processingMaintenance,
  publicationMaintenance,
  onVerifyClass,
  onApproveClass,
  onReturnClass,
  onSubmitClassForApproval,
}: {
  dataset: SchoolDataset;
  mode?: 'review' | 'verify' | 'approve' | 'all';
  canSubmitForApproval: boolean;
  canVerify?: boolean;
  canApprove: boolean;
  canReturn: boolean;
  canPublish?: boolean;
  canPrintDownload: boolean;
  canOverrideRemarks: boolean;
  principalDisplayName: string;
  processingMaintenance?: { underMaintenance: boolean; reason: string };
  publicationMaintenance?: { underMaintenance: boolean; reason: string };
  onSubmitClassForApproval: (classId: string) => void;
  onVerifyClass?: (classId: string, rows: ClassResultSummaryRow[]) => void;
  onApproveClass: (
    classId: string,
    rows: ClassResultSummaryRow[],
    overrides: Record<string, { teacherRemark?: string; principalRemark?: string; reason?: string }>
  ) => void;
  onReturnClass: (classId: string, reason: string) => void;
  onPublishSnapshots?: (classId: string) => void;
}) {
  const [classId, setClassId] = useState(dataset.classes[0]?.id ?? '');
  const [returnReason, setReturnReason] = useState('');
  const [overrides, setOverrides] = useState<
    Record<string, { teacherRemark?: string; principalRemark?: string; reason?: string }>
  >({});
  const [editingRemarksFor, setEditingRemarksFor] = useState<string | null>(null);
  const [previewCard, setPreviewCard] = useState<ReportCardSnapshot | null>(null);
  const [feedback, setFeedback] = useState('');

  const schoolClass = dataset.classes.find((c) => c.id === classId);
  const gradeBands = dataset.gradingConfigs[0]?.bands ?? [];
  const remarkBands = dataset.remarkConfigs[0]?.bands ?? [];

  const summaries = useMemo(() => {
    if (!schoolClass) return [];
    return buildClassResultSummaries({
      schoolClass,
      students: dataset.students,
      subjects: dataset.subjects,
      assessments: dataset.assessments,
      sessionId: dataset.school.activeSessionId,
      termId: dataset.school.activeTermId,
      gradeBands,
      remarkBands,
    });
  }, [schoolClass, dataset.students, dataset.subjects, dataset.assessments, dataset.school.activeSessionId, dataset.school.activeTermId, gradeBands, remarkBands]);

  const completeCount = summaries.filter((r) => r.isComplete).length;
  const incompleteCount = summaries.length - completeCount;
  const submittedCount = summaries.filter((r) =>
    ['Submitted', 'Resubmitted'].includes(r.overallStatus)
  ).length;
  const verifiedCount = summaries.filter((r) =>
    ['Verified', 'Approved', 'Report Card Generated', 'Published'].includes(r.overallStatus)
  ).length;
  const readyForPrincipalApproval = summaries.filter((r) => r.overallStatus === 'Verified');
  const classSnapshots = dataset.reportCards.filter(
    (rc) =>
      rc.classId === classId &&
      rc.sessionId === dataset.school.activeSessionId &&
      rc.termId === dataset.school.activeTermId
  );

  const openDraftPreview = (row: ClassResultSummaryRow) => {
    const existingSnap = classSnapshots
      .filter((s) => s.studentId === row.studentId)
      .sort((a, b) => b.revisionNumber - a.revisionNumber)[0];
    if (existingSnap) {
      setPreviewCard(existingSnap);
      return;
    }
    const ses = dataset.sessions.find((s) => s.id === dataset.school.activeSessionId);
    const trm = dataset.terms.find((t) => t.id === dataset.school.activeTermId);
    const activeSig = dataset.signatures.find((s) => s.isActive);
    const ovr = overrides[row.studentId];

    setPreviewCard({
      id: `preview_${row.studentId}`,
      schoolId: dataset.school.id,
      environment: dataset.school.environment,
      sessionId: dataset.school.activeSessionId,
      sessionName: ses?.name ?? '',
      termId: dataset.school.activeTermId,
      termName: trm?.name ?? '',
      classId,
      className: schoolClass?.name ?? '',
      studentId: row.studentId,
      studentName: row.studentName,
      studentNumber: row.studentNumber,
      schoolName: dataset.school.name,
      schoolAddress: dataset.school.address,
      schoolContact: `${dataset.school.contactEmail} · ${dataset.school.contactPhone}`,
      schoolLogoDataUrl: dataset.school.logoDataUrl,
      subjects: row.lines,
      aggregate: row.aggregate,
      average: row.average,
      position: row.position,
      positionDisplay: row.positionDisplay,
      totalStudentsInClass: completeCount,
      teacherRemark: ovr?.teacherRemark ?? row.teacherRemark,
      principalRemark: ovr?.principalRemark ?? row.principalRemark,
      teacherRemarkOverridden: Boolean(ovr?.teacherRemark),
      principalRemarkOverridden: Boolean(ovr?.principalRemark),
      nextTermResumptionDate: trm?.nextTermResumptionDate ?? '',
      gradingConfigSnapshot: gradeBands,
      remarkConfigSnapshot: remarkBands,
      signatureVersionId: activeSig?.id,
      signatureDataUrl: activeSig?.dataUrl,
      signaturePrincipalName: activeSig?.principalName || principalDisplayName,
      approvedByName: principalDisplayName,
      status: row.overallStatus,
      revisionNumber: 1,
      createdAt: new Date().toISOString(),
    });
  };

  if (previewCard) {
    return (
      <ReportCardSheet
        card={previewCard}
        subjectsCatalog={dataset.subjects}
        canPrintDownload={canPrintDownload}
        onClose={() => setPreviewCard(null)}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-[#0F2A44]">
          {mode === 'verify'
            ? 'Result Verification (Exam Officer)'
            : mode === 'approve'
            ? 'Results & Final Approval (Principal)'
            : mode === 'review'
            ? 'Class Result Review & Submission'
            : 'Class Results, Verification & Approval'}
        </h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Workflow: Draft → Submitted → Verified (Exam Officer) → Approved (Principal) → Report Card Generated → Published (Exam Officer).
        </p>
      </div>

      {processingMaintenance?.underMaintenance && (
        <MaintenanceNotice moduleLabel="Result Processing" reason={processingMaintenance.reason} />
      )}
      {publicationMaintenance?.underMaintenance && (
        <MaintenanceNotice moduleLabel="Report-Card Publication" reason={publicationMaintenance.reason} />
      )}
      <ActionNotice message={feedback} kind="success" duration="4s" onDismiss={() => setFeedback('')} />

      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <label htmlFor="res-class" className="text-xs font-medium text-slate-600">Class</label>
          <select
            id="res-class"
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
          >
            {dataset.classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        <div className="text-xs text-slate-600 flex flex-wrap items-center gap-3">
          <span>
            Complete: <strong className="font-mono text-emerald-700">{completeCount}</strong>
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span>
            Incomplete: <strong className="font-mono text-amber-800">{incompleteCount}</strong>
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span>
            Approved: <strong className="font-mono text-slate-900">{classSnapshots.length}</strong>
          </span>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600 uppercase">
            <tr>
              <th className="py-3 px-4">POS.</th>
              <th className="py-3 px-4">STUDENT</th>
              <th className="py-3 px-3 text-right">SUBJECTS</th>
              <th className="py-3 px-3 text-right">AGGREGATE</th>
              <th className="py-3 px-3 text-right">AVERAGE</th>
              <th className="py-3 px-4">REMARKS</th>
              <th className="py-3 px-4">STATUS</th>
              <th className="py-3 px-4 text-right">VIEW</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {summaries.map((row) => {
              const ovr = overrides[row.studentId];
              return (
                <tr key={row.studentId} className="align-top hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono font-bold text-blue-950 whitespace-nowrap">
                    {row.positionDisplay}
                  </td>
                  <td className="py-3 px-4">
                    <p className="font-medium text-slate-900">{row.studentName}</p>
                    <p className="text-xs font-mono text-slate-500">{row.studentNumber}</p>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                    {row.subjectCount}/{row.expectedSubjectCount}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums">
                    {row.isComplete ? row.aggregate : '—'}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {row.isComplete ? `${row.average.toFixed(2)}%` : '—'}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700 max-w-xs">
                    {row.isComplete ? (
                      <>
                        <p><strong>T:</strong> {ovr?.teacherRemark ?? row.teacherRemark}</p>
                        <p className="mt-0.5"><strong>P:</strong> {ovr?.principalRemark ?? row.principalRemark}</p>
                      </>
                    ) : (
                      <p className="text-slate-500 italic">Pending complete subject scores</p>
                    )}
                    {canOverrideRemarks && row.isComplete && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingRemarksFor(editingRemarksFor === row.studentId ? null : row.studentId)
                        }
                        className="mt-1 text-blue-900 hover:underline font-medium"
                      >
                        {editingRemarksFor === row.studentId ? 'Done' : 'Override'}
                      </button>
                    )}
                    {editingRemarksFor === row.studentId && (
                      <div className="mt-2 space-y-1.5 p-2 bg-slate-50 border border-slate-200 rounded">
                        <input
                          value={ovr?.teacherRemark ?? row.teacherRemark}
                          onChange={(e) =>
                            setOverrides((p) => ({
                              ...p,
                              [row.studentId]: { ...p[row.studentId], teacherRemark: e.target.value },
                            }))
                          }
                          placeholder="Teacher remark override"
                          className="w-full px-2 py-1 border border-slate-300 rounded text-xs"
                        />
                        <input
                          value={ovr?.principalRemark ?? row.principalRemark}
                          onChange={(e) =>
                            setOverrides((p) => ({
                              ...p,
                              [row.studentId]: { ...p[row.studentId], principalRemark: e.target.value },
                            }))
                          }
                          placeholder="Principal remark override"
                          className="w-full px-2 py-1 border border-slate-300 rounded text-xs"
                        />
                        <input
                          value={ovr?.reason ?? ''}
                          onChange={(e) =>
                            setOverrides((p) => ({
                              ...p,
                              [row.studentId]: { ...p[row.studentId], reason: e.target.value },
                            }))
                          }
                          placeholder="Reason for remark override"
                          className="w-full px-2 py-1 border border-slate-300 rounded text-xs"
                        />
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <StatusText status={row.isComplete ? row.overallStatus : 'Draft'} className="text-xs" />
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      disabled={!row.isComplete}
                      onClick={() => openDraftPreview(row)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-900 hover:underline disabled:opacity-40"
                    >
                      <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                      Preview
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Approval Action Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        {canReturn && !processingMaintenance?.underMaintenance ? (
          <div className="flex flex-1 gap-2 max-w-md">
            <input
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="Reason if returning results for correction..."
              className="flex-1 px-3 py-1.5 border border-slate-300 rounded text-sm"
            />
            <button
              type="button"
              onClick={() => {
                onReturnClass(
                  classId,
                  returnReason.trim() || 'Please review incomplete or flagged subject scores.'
                );
                setReturnReason('');
                setFeedback('Class results returned for correction.');
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium border border-red-300 text-red-700 rounded hover:bg-red-50 whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              Return
            </button>
          </div>
        ) : (
          <div />
        )}

        <div className="flex flex-wrap gap-2">
          {canSubmitForApproval && !processingMaintenance?.underMaintenance && (
            <button
              type="button"
              disabled={completeCount === 0}
              onClick={() => {
                onSubmitClassForApproval(classId);
                setFeedback('Completed class results submitted to the Exam Officer for verification.');
              }}
              className="px-4 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 disabled:opacity-40"
            >
              Submit for Verification ({completeCount})
            </button>
          )}
          {canVerify && onVerifyClass && !processingMaintenance?.underMaintenance && (
            <button
              type="button"
              disabled={submittedCount === 0}
              onClick={() => {
                const toVerify = summaries.filter((s) =>
                  ['Submitted', 'Resubmitted'].includes(s.overallStatus)
                );
                onVerifyClass(classId, toVerify);
                setFeedback(
                  `Verified ${toVerify.length} student result(s) and forwarded to Principal for final approval.`
                );
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-indigo-700 text-white rounded-md hover:bg-indigo-800 disabled:opacity-40"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              Verify Submitted ({submittedCount})
            </button>
          )}
          {canApprove && !processingMaintenance?.underMaintenance && (
            <button
              type="button"
              disabled={readyForPrincipalApproval.length === 0}
              title={
                readyForPrincipalApproval.length === 0
                  ? 'Exam Officer must verify submitted results before Principal approval.'
                  : 'Approve verified class results'
              }
              onClick={() => {
                onApproveClass(classId, readyForPrincipalApproval, overrides);
                setFeedback(
                  `Approved ${readyForPrincipalApproval.length} verified student result(s). Exam Officer may now generate report cards.`
                );
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#0F2A44] text-white rounded-md hover:bg-[#163A5F] disabled:opacity-40"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              Approve Verified ({readyForPrincipalApproval.length})
            </button>
          )}
        </div>
      </div>

      {verifiedCount === 0 && canApprove && completeCount > 0 && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900">
          Separation of duties active: results must first be verified by the <strong>Exam Officer</strong> before the Principal can approve them.
        </div>
      )}
    </div>
  );
}

export function ReportCardsAndHistoryPanel({
  dataset,
  canPrintDownload,
  canGenerate = false,
  canPublish = false,
  initialStudentFilter,
  generationMaintenance,
  publicationMaintenance,
  onGenerateReportCards,
  onPublishSnapshots,
}: {
  dataset: SchoolDataset;
  canPrintDownload: boolean;
  canGenerate?: boolean;
  canPublish?: boolean;
  initialStudentFilter?: string;
  generationMaintenance?: { underMaintenance: boolean; reason: string };
  publicationMaintenance?: { underMaintenance: boolean; reason: string };
  onGenerateReportCards?: (classId: string) => void;
  onPublishSnapshots?: (classId: string) => void;
}) {
  const [studentFilter, setStudentFilter] = useState(initialStudentFilter ?? 'all');
  const [classFilter, setClassFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedCard, setSelectedCard] = useState<ReportCardSnapshot | null>(null);
  const [batchCards, setBatchCards] = useState<{ cards: ReportCardSnapshot[]; label: string } | null>(null);
  const [actionMsg, setActionMsg] = useState('');

  // Deduplicate to latest snapshot per student/session/term while preserving full list for class export
  const filtered = useMemo(() => {
    const base = dataset.reportCards.filter((rc) => {
      if (studentFilter !== 'all' && rc.studentId !== studentFilter) return false;
      if (classFilter !== 'all' && rc.classId !== classFilter) return false;
      return true;
    });
    return [...base].sort((a, b) => {
      return a.studentName.trim().localeCompare(b.studentName.trim(), undefined, { sensitivity: 'base' });
    });
  }, [dataset.reportCards, studentFilter, classFilter]);

  const approvedFiltered = filtered.filter((rc) =>
    ['Approved', 'Report Card Generated', 'Published'].includes(rc.status)
  );
  const readyToGenerateClasses = useMemo(() => {
    const approvedAssessments = dataset.assessments.filter(
      (a) =>
        a.sessionId === dataset.school.activeSessionId &&
        a.termId === dataset.school.activeTermId &&
        a.status === 'Approved'
    );
    const ids = new Set(approvedAssessments.map((a) => a.classId));
    return dataset.classes.filter((c) => ids.has(c.id));
  }, [dataset.assessments, dataset.classes, dataset.school.activeSessionId, dataset.school.activeTermId]);
  const generatedUnpublished = filtered.filter(
    (rc) => rc.status === 'Report Card Generated' || rc.status === 'Approved'
  );
  const allChecked =
    approvedFiltered.length > 0 &&
    approvedFiltered.every((rc) => selectedIds.includes(rc.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (allChecked) {
      setSelectedIds([]);
    } else {
      setSelectedIds(approvedFiltered.map((rc) => rc.id));
    }
  };

  if (batchCards && canPrintDownload) {
    return (
      <BatchReportCardsView
        cards={batchCards.cards}
        subjectsCatalog={dataset.subjects}
        batchLabel={batchCards.label}
        onClose={() => setBatchCards(null)}
      />
    );
  }

  if (selectedCard) {
    return (
      <ReportCardSheet
        card={selectedCard}
        subjectsCatalog={dataset.subjects}
        canPrintDownload={canPrintDownload}
        onClose={() => setSelectedCard(null)}
      />
    );
  }

  const selectedClassObj = dataset.classes.find((c) => c.id === classFilter);
  const distinctBatchClasses = [...new Set(approvedFiltered.map((rc) => rc.className))];
  const batchLabel = selectedClassObj
    ? selectedClassObj.name
    : distinctBatchClasses.length === 1
    ? distinctBatchClasses[0]
    : 'All_Classes';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Report Cards &amp; Academic History</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {canPrintDownload
              ? 'Select individual students or print and download all approved class report cards at once.'
              : 'View approved student report cards. Printing and PDF download are reserved strictly for the Exam Officer.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter report cards by class"
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setSelectedIds([]);
            }}
            className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
          >
            <option value="all">All Classes</option>
            {dataset.classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <select
            aria-label="Filter report cards by student"
            value={studentFilter}
            onChange={(e) => {
              setStudentFilter(e.target.value);
              setSelectedIds([]);
            }}
            className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
          >
            <option value="all">All Students</option>
            {[...dataset.students]
              .sort((a, b) => a.fullName.trim().localeCompare(b.fullName.trim(), undefined, { sensitivity: 'base' }))
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({s.studentNumber})
                </option>
              ))}
          </select>
        </div>
      </div>

      {generationMaintenance?.underMaintenance && (
        <MaintenanceNotice moduleLabel="Report-Card Generation" reason={generationMaintenance.reason} />
      )}
      {publicationMaintenance?.underMaintenance && (
        <MaintenanceNotice moduleLabel="Report-Card Publication" reason={publicationMaintenance.reason} />
      )}
      <ActionNotice message={actionMsg} kind="success" duration="4s" onDismiss={() => setActionMsg('')} />

      {/* Exam Officer Generate & Publish Lifecycle Controls (strictly hidden for Principal/Class Master/Subject Teacher) */}
      {(canGenerate || canPublish) && (readyToGenerateClasses.length > 0 || generatedUnpublished.length > 0) && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#0F2A44]">
            Exam Officer Report Card Lifecycle
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {canGenerate && !generationMaintenance?.underMaintenance && onGenerateReportCards && readyToGenerateClasses.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  onGenerateReportCards(c.id);
                  setActionMsg(`Generated official report card snapshots for ${c.name}.`);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0F2A44] text-white rounded hover:bg-[#163A5F]"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                Generate Cards: {c.name}
              </button>
            ))}
            {canPublish && !publicationMaintenance?.underMaintenance && onPublishSnapshots && generatedUnpublished.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const targetClassId = classFilter !== 'all' ? classFilter : generatedUnpublished[0].classId;
                  onPublishSnapshots(targetClassId);
                  setActionMsg('Published generated report cards to permanent academic history.');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800"
              >
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                Publish Generated Cards ({generatedUnpublished.length})
              </button>
            )}
          </div>
        </div>
      )}

      {!canPrintDownload && (
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-md flex items-center gap-2 text-xs text-slate-600">
          <Lock className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          <span>
            Read-only view. Generating, publishing, printing, and PDF downloads of report cards are reserved strictly for the <strong>Exam Officer</strong> (and System Administrator).
          </span>
        </div>
      )}

      {/* Exam Officer 1-Click Batch Action Bar */}
      {canPrintDownload && approvedFiltered.length > 0 && !generationMaintenance?.underMaintenance && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-700">
            {selectedIds.length > 0
              ? `${selectedIds.length} student report card${selectedIds.length === 1 ? '' : 's'} selected`
              : `${approvedFiltered.length} approved report card${approvedFiltered.length === 1 ? '' : 's'} ready`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const picked = approvedFiltered.filter((rc) => selectedIds.includes(rc.id));
                    const pickedClasses = [...new Set(picked.map((rc) => rc.className))];
                    const label =
                      picked.length === 1
                        ? picked[0].studentName
                        : pickedClasses.length === 1
                        ? `${pickedClasses[0]}_Selected_${picked.length}`
                        : `Selected_${picked.length}_Students`;
                    setBatchCards({ cards: picked, label });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-900 rounded hover:bg-slate-50"
                >
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  Print Selected ({selectedIds.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const picked = approvedFiltered.filter((rc) => selectedIds.includes(rc.id));
                    const pickedClasses = [...new Set(picked.map((rc) => rc.className))];
                    const label =
                      picked.length === 1
                        ? picked[0].studentName
                        : pickedClasses.length === 1
                        ? `${pickedClasses[0]}_Selected_${picked.length}`
                        : `Selected_${picked.length}_Students`;
                    downloadBatchReportCardsPdf(picked, label, dataset.subjects);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Download Selected PDF
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() =>
                setBatchCards({
                  cards: approvedFiltered,
                  label: batchLabel,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-white border border-blue-900 text-blue-900 rounded hover:bg-blue-50"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              Print All Approved ({approvedFiltered.length})
            </button>
            <button
              type="button"
              onClick={() => downloadBatchReportCardsPdf(approvedFiltered, batchLabel, dataset.subjects)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-blue-900 text-white rounded hover:bg-blue-800"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download All PDF ({approvedFiltered.length})
            </button>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-600">
          No approved report cards exist yet. Approve complete class results under <strong>Results &amp; Approval</strong> first.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600 uppercase">
              <tr>
                {canPrintDownload && (
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all approved report cards"
                      checked={allChecked}
                      onChange={toggleSelectAll}
                    />
                  </th>
                )}
                <th className="py-3 px-3 w-12">S/N</th>
                <th className="py-3 px-4">STUDENT</th>
                <th className="py-3 px-4">SESSION / TERM</th>
                <th className="py-3 px-4">CLASS</th>
                <th className="py-3 px-3 text-right">AGGREGATE</th>
                <th className="py-3 px-3 text-right">AVERAGE</th>
                <th className="py-3 px-3">POS.</th>
                <th className="py-3 px-4">STATUS</th>
                <th className="py-3 px-4 text-right">ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.map((rc, idx) => (
                <tr key={rc.id} className="hover:bg-slate-50">
                  {canPrintDownload && (
                    <td className="py-3 px-4">
                      <input
                        type="checkbox"
                        aria-label={`Select report card for ${rc.studentName}`}
                        checked={selectedIds.includes(rc.id)}
                        onChange={() => toggleSelect(rc.id)}
                      />
                    </td>
                  )}
                  <td className="py-3 px-3 font-mono text-xs text-slate-500">{idx + 1}</td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <p className="font-medium text-slate-900">{rc.studentName}</p>
                    <p className="text-xs font-mono text-slate-500">{rc.studentNumber}</p>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                    {rc.sessionName} · {rc.termName}
                  </td>
                  <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{rc.className}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">{rc.aggregate}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">{rc.average.toFixed(2)}%</td>
                  <td className="py-3 px-3 font-mono font-semibold text-blue-950">{rc.positionDisplay}</td>
                  <td className="py-3 px-4">
                    <StatusText status={rc.status} className="text-xs" />
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      disabled={Boolean(generationMaintenance?.underMaintenance)}
                      onClick={() => setSelectedCard(rc)}
                      className="text-xs font-medium text-blue-900 hover:underline disabled:opacity-40"
                    >
                      {canPrintDownload ? 'Open / Print / PDF' : 'Preview'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function CorrectionsPanel({
  dataset,
  actor,
  canHandleCorrections,
  canAuthorize,
  onCreateCorrection,
  onExamOfficerCorrect,
  onDecideCorrection,
}: {
  dataset: SchoolDataset;
  actor: SchoolMember;
  canHandleCorrections: boolean;
  canAuthorize: boolean;
  onCreateCorrection: (req: ResultCorrectionRequest) => void;
  onExamOfficerCorrect: (
    req: ResultCorrectionRequest,
    outcome: 'Awaiting Principal Approval' | 'Rejected',
    correctedValue: number,
    note: string
  ) => void;
  onDecideCorrection: (req: ResultCorrectionRequest, decision: 'Approved' | 'Rejected', note: string) => void;
}) {
  const approvedRecords = useMemo(
    () =>
      dataset.assessments.filter(
        (a) => a.status === 'Approved' || a.status === 'Published'
      ),
    [dataset.assessments]
  );

  // Cascading finder state for creating a new correction request
  const [reqClassId, setReqClassId] = useState<string>('all');
  const [reqSubjectId, setReqSubjectId] = useState<string>('all');
  const [reqSearch, setReqSearch] = useState<string>('');
  const [reqStudentId, setReqStudentId] = useState<string>('');
  const [field, setField] = useState<'ca1' | 'ca2' | 'exam'>('exam');
  const [proposedValue, setProposedValue] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Queue filter state
  const [filterClassId, setFilterClassId] = useState<string>('all');
  const [filterSubjectId, setFilterSubjectId] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterQuery, setFilterQuery] = useState<string>('');

  // Per-row action state (so typing in one row never affects another)
  const [officerScores, setOfficerScores] = useState<Record<string, string>>({});
  const [officerNotes, setOfficerNotes] = useState<Record<string, string>>({});
  const [principalNotes, setPrincipalNotes] = useState<Record<string, string>>({});

  // Available classes that have approved/published records
  const classesWithApproved = useMemo(() => {
    const ids = new Set(approvedRecords.map((a) => a.classId));
    return dataset.classes.filter((c) => ids.has(c.id));
  }, [approvedRecords, dataset.classes]);

  // Available subjects filtered by chosen class
  const subjectsWithApproved = useMemo(() => {
    const ids = new Set(
      approvedRecords
        .filter((a) => reqClassId === 'all' || a.classId === reqClassId)
        .map((a) => a.subjectId)
    );
    return dataset.subjects.filter((s) => ids.has(s.id));
  }, [approvedRecords, dataset.subjects, reqClassId]);

  // Matching student-subject records filtered by class, subject, and search term
  const matchingRecords = useMemo(() => {
    const q = reqSearch.trim().toLowerCase();
    return approvedRecords
      .filter((a) => {
        if (reqClassId !== 'all' && a.classId !== reqClassId) return false;
        if (reqSubjectId !== 'all' && a.subjectId !== reqSubjectId) return false;
        if (q) {
          const stu = dataset.students.find((s) => s.id === a.studentId);
          const sub = dataset.subjects.find((s) => s.id === a.subjectId);
          const hay = `${stu?.fullName ?? ''} ${stu?.studentNumber ?? ''} ${sub?.code ?? ''} ${sub?.name ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const sa = dataset.students.find((s) => s.id === a.studentId)?.fullName ?? '';
        const sb = dataset.students.find((s) => s.id === b.studentId)?.fullName ?? '';
        return sa.localeCompare(sb);
      });
  }, [approvedRecords, reqClassId, reqSubjectId, reqSearch, dataset.students, dataset.subjects]);

  const selectedRecord = useMemo(() => {
    if (!reqStudentId) return matchingRecords[0];
    return matchingRecords.find((a) => a.id === reqStudentId) ?? matchingRecords[0];
  }, [matchingRecords, reqStudentId]);

  const selectedStudent = selectedRecord
    ? dataset.students.find((s) => s.id === selectedRecord.studentId)
    : undefined;
  const selectedSubject = selectedRecord
    ? dataset.subjects.find((s) => s.id === selectedRecord.subjectId)
    : undefined;
  const selectedClass = selectedRecord
    ? dataset.classes.find((c) => c.id === selectedRecord.classId)
    : undefined;

  const selectedFieldMax = selectedRecord
    ? field === 'ca1'
      ? selectedRecord.maxCa1
      : field === 'ca2'
      ? selectedRecord.maxCa2
      : selectedRecord.maxExam
    : 100;

  const selectedFieldCurrent = selectedRecord ? Number(selectedRecord[field] ?? 0) : 0;

  const filteredCorrections = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return dataset.corrections.filter((c) => {
      const normalized = normalizeCorrectionStatus(c.status);
      if (filterClassId !== 'all' && c.classId !== filterClassId) return false;
      if (filterSubjectId !== 'all' && c.subjectId !== filterSubjectId) return false;
      if (filterStatus !== 'all' && normalized !== filterStatus) return false;
      if (q) {
        const hay = `${c.studentName} ${c.studentNumber ?? ''} ${c.subjectName} ${c.className ?? ''} ${c.reason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dataset.corrections, filterClassId, filterSubjectId, filterStatus, filterQuery]);

  const handleRequest = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    if (!selectedRecord) {
      setError('Select an approved student record using the Class, Subject, or Student selectors.');
      return;
    }
    const max = selectedFieldMax;
    const rawVal = proposedValue.trim() === '' ? selectedFieldCurrent : Number(proposedValue);
    if (Number.isNaN(rawVal) || rawVal < 0 || rawVal > max) {
      setError(`Proposed ${field.toUpperCase()} score must be between 0 and ${max}.`);
      return;
    }
    if (!reason.trim()) {
      setError('Provide a clear reason for requesting this score correction.');
      return;
    }
    onCreateCorrection({
      id: makeUniqueId('cor'),
      schoolId: dataset.school.id,
      sessionId: selectedRecord.sessionId,
      termId: selectedRecord.termId,
      classId: selectedRecord.classId,
      className: selectedClass?.name,
      subjectId: selectedRecord.subjectId,
      studentId: selectedRecord.studentId,
      studentNumber: selectedStudent?.studentNumber,
      studentName: selectedStudent?.fullName ?? selectedRecord.studentId,
      subjectName: selectedSubject ? `${selectedSubject.code} | ${selectedSubject.name}` : selectedRecord.subjectId,
      field,
      originalValue: selectedFieldCurrent,
      teacherRequestedValue: rawVal,
      proposedValue: rawVal,
      reason: reason.trim(),
      requestedByUid: actor.uid,
      requestedByName: actor.displayName,
      requestedAt: new Date().toISOString(),
      status: 'Pending Exam Officer',
    });
    setProposedValue('');
    setReason('');
    setFeedback('Correction request sent to the Exam Officer for verification and adjustment.');
  };

  const handleOfficerAction = (
    c: ResultCorrectionRequest,
    outcome: 'Awaiting Principal Approval' | 'Rejected'
  ) => {
    setError('');
    setFeedback('');
    const rawScore = officerScores[c.id] !== undefined ? Number(officerScores[c.id]) : c.proposedValue;
    const rec = dataset.assessments.find(
      (a) =>
        a.studentId === c.studentId &&
        a.subjectId === c.subjectId &&
        a.sessionId === c.sessionId &&
        a.termId === c.termId
    );
    const max = rec
      ? c.field === 'ca1'
        ? rec.maxCa1
        : c.field === 'ca2'
        ? rec.maxCa2
        : rec.maxExam
      : 100;
    if (outcome === 'Awaiting Principal Approval' && (Number.isNaN(rawScore) || rawScore < 0 || rawScore > max)) {
      setError(`Corrected ${c.field.toUpperCase()} score must be between 0 and ${max}.`);
      return;
    }
    const note = (officerNotes[c.id] ?? '').trim() || (outcome === 'Rejected' ? 'Insufficient evidence' : 'Score verified and corrected by Exam Officer');
    onExamOfficerCorrect(c, outcome, outcome === 'Rejected' ? c.proposedValue : rawScore, note);
    setFeedback(
      outcome === 'Awaiting Principal Approval'
        ? `Correction for ${c.studentName} verified and forwarded to Principal for final acceptance.`
        : `Correction request for ${c.studentName} rejected.`
    );
  };

  const pendingOfficerCount = dataset.corrections.filter(
    (c) => normalizeCorrectionStatus(c.status) === 'Pending Exam Officer'
  ).length;
  const awaitingPrincipalCount = dataset.corrections.filter(
    (c) => normalizeCorrectionStatus(c.status) === 'Awaiting Principal Approval'
  ).length;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-950">Corrections After Approval</h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Approved and published results follow a strict 3-step audited correction workflow.
        </p>
      </div>

      {/* 3-Step Role Workflow Guide */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <p className="font-semibold text-slate-950">1. Teacher Requests</p>
          <p className="text-slate-600 mt-0.5">
            Find student by class, subject, or name and submit the correction request with evidence.
          </p>
        </div>
        <div className="bg-white border border-amber-200 rounded-md p-3.5">
          <p className="font-semibold text-amber-900">
            2. Exam Officer Corrects ({pendingOfficerCount} pending)
          </p>
          <p className="text-slate-600 mt-0.5">
            Verifies script, updates the score, and forwards to the Principal for final approval.
          </p>
        </div>
        <div className="bg-white border border-blue-200 rounded-md p-3.5">
          <p className="font-semibold text-blue-950">
            3. Principal Accepts ({awaitingPrincipalCount} awaiting)
          </p>
          <p className="text-slate-600 mt-0.5">
            Only accepts or rejects requests already corrected and forwarded by the Exam Officer.
          </p>
        </div>
      </div>

      <ActionNotice message={error} kind="error" duration="6s" onDismiss={() => setError('')} />
      <ActionNotice message={feedback} kind="success" duration="4s" onDismiss={() => setFeedback('')} />

      {/* Teacher Correction Request Form with Cascading Finders */}
      <form onSubmit={handleRequest} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-slate-950">Find Student &amp; Request Correction</h3>
          <span className="text-xs text-slate-500">
            {approvedRecords.length} approved/published record{approvedRecords.length === 1 ? '' : 's'}
          </span>
        </div>

        {approvedRecords.length === 0 ? (
          <p className="text-sm text-slate-600 py-2">
            No approved or published assessment records exist yet. Unapproved scores can be edited directly under <strong>CA &amp; Exam Entry</strong>.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label htmlFor="cor-class" className="block text-xs font-medium text-slate-600 mb-1">
                  1. Class
                </label>
                <select
                  id="cor-class"
                  value={reqClassId}
                  onChange={(e) => {
                    setReqClassId(e.target.value);
                    setReqSubjectId('all');
                    setReqStudentId('');
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white"
                >
                  <option value="all">All Classes</option>
                  {classesWithApproved.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="cor-subj" className="block text-xs font-medium text-slate-600 mb-1">
                  2. Subject
                </label>
                <select
                  id="cor-subj"
                  value={reqSubjectId}
                  onChange={(e) => {
                    setReqSubjectId(e.target.value);
                    setReqStudentId('');
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white"
                >
                  <option value="all">All Subjects</option>
                  {subjectsWithApproved.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} | {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="cor-search" className="block text-xs font-medium text-slate-600 mb-1">
                  Quick Search (Student Name or ID)
                </label>
                <input
                  id="cor-search"
                  type="search"
                  value={reqSearch}
                  onChange={(e) => {
                    setReqSearch(e.target.value);
                    setReqStudentId('');
                  }}
                  placeholder="e.g. Isyaku Ibrahim Tofa or KMG-2026-001"
                  className="w-full px-3 py-2 border border-slate-300 rounded text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-6">
                <label htmlFor="cor-student" className="block text-xs font-medium text-slate-600 mb-1">
                  3. Select Student Record ({matchingRecords.length} match{matchingRecords.length === 1 ? '' : 'es'})
                </label>
                <select
                  id="cor-student"
                  value={selectedRecord?.id ?? ''}
                  onChange={(e) => {
                    setReqStudentId(e.target.value);
                    const rec = matchingRecords.find((a) => a.id === e.target.value);
                    if (rec) setProposedValue(String(rec[field] ?? 0));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white"
                >
                  {matchingRecords.length === 0 ? (
                    <option value="">No matching approved record found</option>
                  ) : (
                    matchingRecords.map((a) => {
                      const stu = dataset.students.find((s) => s.id === a.studentId);
                      const sub = dataset.subjects.find((s) => s.id === a.subjectId);
                      const cls = dataset.classes.find((c) => c.id === a.classId);
                      return (
                        <option key={a.id} value={a.id}>
                          {stu?.fullName ?? a.studentId} ({stu?.studentNumber ?? '—'}) · {cls?.name ?? ''} · {sub ? `${sub.code} | ${sub.name}` : a.subjectId}
                        </option>
                      );
                    })
                  )}
                </select>
              </div>

              <div className="lg:col-span-3">
                <label htmlFor="cor-field" className="block text-xs font-medium text-slate-600 mb-1">
                  Score Component
                </label>
                <select
                  id="cor-field"
                  value={field}
                  onChange={(e) => {
                    const nextField = e.target.value as 'ca1' | 'ca2' | 'exam';
                    setField(nextField);
                    if (selectedRecord) {
                      setProposedValue(String(selectedRecord[nextField] ?? 0));
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white"
                >
                  <option value="ca1">CA 1</option>
                  <option value="ca2">CA 2</option>
                  <option value="exam">Examination</option>
                </select>
              </div>

              <div className="lg:col-span-3">
                <label htmlFor="cor-val" className="block text-xs font-medium text-slate-600 mb-1">
                  Requested Score (0–{selectedFieldMax})
                </label>
                <input
                  id="cor-val"
                  type="number"
                  step="0.5"
                  min={0}
                  max={selectedFieldMax}
                  required
                  value={proposedValue}
                  onChange={(e) => setProposedValue(e.target.value)}
                  placeholder={`Current: ${selectedFieldCurrent}`}
                  className="w-full px-3 py-2 border border-slate-300 rounded text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            {selectedRecord && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
                <div>
                  <p className="text-slate-500">Current CA 1</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5">{selectedRecord.ca1 ?? '—'}</p>
                </div>
                <div>
                  <p className="text-slate-500">Current CA 2</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5">{selectedRecord.ca2 ?? '—'}</p>
                </div>
                <div>
                  <p className="text-slate-500">C.A Total</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5">{selectedRecord.combinedCa ?? '—'}</p>
                </div>
                <div>
                  <p className="text-slate-500">Current Exam</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5">{selectedRecord.exam ?? '—'}</p>
                </div>
                <div>
                  <p className="text-slate-500">Saved Total</p>
                  <p className="font-mono font-bold text-blue-950 mt-0.5">{selectedRecord.totalScore ?? '—'}</p>
                </div>
                <div>
                  <p className="text-slate-500">Record Status</p>
                  <p className="mt-0.5">
                    <StatusText status={selectedRecord.status} className="text-xs" />
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <input
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason for correction (e.g. Exam script recounted by subject teacher)"
                className="flex-1 px-3 py-2 border border-slate-300 rounded text-sm"
              />
              <button
                type="submit"
                disabled={!selectedRecord}
                className="px-4 py-2 text-sm font-medium bg-blue-900 text-white rounded hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap"
              >
                Request Correction
              </button>
            </div>
          </>
        )}
      </form>

      {/* Queue Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center gap-3">
        <input
          type="search"
          aria-label="Filter correction queue"
          value={filterQuery}
          onChange={(e) => setFilterQuery(e.target.value)}
          placeholder="Filter queue by student name, ID, or reason..."
          className="flex-1 min-w-[200px] px-3 py-1.5 border border-slate-300 rounded text-sm"
        />
        <select
          aria-label="Filter corrections by class"
          value={filterClassId}
          onChange={(e) => setFilterClassId(e.target.value)}
          className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
        >
          <option value="all">All Classes</option>
          {dataset.classes.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          aria-label="Filter corrections by subject"
          value={filterSubjectId}
          onChange={(e) => setFilterSubjectId(e.target.value)}
          className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
        >
          <option value="all">All Subjects</option>
          {dataset.subjects.map((s) => (
            <option key={s.id} value={s.id}>{s.code} | {s.name}</option>
          ))}
        </select>
        <select
          aria-label="Filter corrections by status"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
        >
          <option value="all">All Statuses</option>
          <option value="Pending Exam Officer">Pending Exam Officer</option>
          <option value="Awaiting Principal Approval">Awaiting Principal Approval</option>
          <option value="Approved">Approved</option>
          <option value="Rejected">Rejected</option>
        </select>
      </div>

      {/* Correction Queue Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600 uppercase">
            <tr>
              <th className="py-3 px-3 w-12">S/N</th>
              <th className="py-3 px-4">STUDENT / CLASS / SUBJECT</th>
              <th className="py-3 px-4">SCORE CHANGE</th>
              <th className="py-3 px-4">REASON &amp; NOTES</th>
              <th className="py-3 px-4">STATUS</th>
              <th className="py-3 px-4 text-right">ACTION</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {filteredCorrections.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-500">
                  No correction requests match the current filter.
                </td>
              </tr>
            ) : (
              filteredCorrections.map((c, idx) => {
                const normalized = normalizeCorrectionStatus(c.status);
                const canOfficerAct =
                  canHandleCorrections && canPerformCorrectionStep(c.status, 'exam_officer_correct');
                const canPrincipalAct =
                  canAuthorize && canPerformCorrectionStep(c.status, 'principal_accept');
                const clsName = c.className || dataset.classes.find((x) => x.id === c.classId)?.name || '';
                const officerVal =
                  officerScores[c.id] !== undefined ? officerScores[c.id] : String(c.proposedValue);

                return (
                  <tr key={c.id} className="align-top hover:bg-slate-50">
                    <td className="py-3 px-3 font-mono text-xs text-slate-500">{idx + 1}</td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-950">{c.studentName}</p>
                      <p className="text-xs font-mono text-slate-500">
                        {c.studentNumber || dataset.students.find((s) => s.id === c.studentId)?.studentNumber || '—'}
                        {clsName ? ` · ${clsName}` : ''}
                      </p>
                      <p className="text-xs text-slate-700 mt-0.5">{c.subjectName}</p>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">
                      <p className="text-slate-900">
                        {c.field.toUpperCase()}: {c.originalValue} → <strong>{c.proposedValue}</strong>
                      </p>
                      {c.teacherRequestedValue !== undefined && c.teacherRequestedValue !== c.proposedValue && (
                        <p className="text-slate-500 mt-0.5">
                          Teacher asked: {c.teacherRequestedValue}
                        </p>
                      )}
                      <p className="text-slate-500 mt-0.5 font-sans">By {c.requestedByName}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 max-w-xs space-y-1">
                      <p><strong>Teacher:</strong> {c.reason}</p>
                      {c.correctedByName && (
                        <p className="text-blue-900">
                          <strong>Exam Officer ({c.correctedByName}):</strong> {c.examOfficerNote || 'Verified & corrected'}
                        </p>
                      )}
                      {c.authorizedByName && (
                        <p className="text-slate-600">
                          <strong>Principal ({c.authorizedByName}):</strong> {c.decisionNote || c.status}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusText status={normalized} className="text-xs" />
                    </td>
                    <td className="py-3 px-4 text-right">
                      {canOfficerAct ? (
                        <div className="flex flex-col items-end gap-1.5 min-w-[210px]">
                          <div className="flex items-center gap-1.5 w-full">
                            <input
                              type="number"
                              step="0.5"
                              aria-label={`Corrected score for ${c.studentName}`}
                              value={officerVal}
                              onChange={(e) =>
                                setOfficerScores((prev) => ({ ...prev, [c.id]: e.target.value }))
                              }
                              className="w-20 px-2 py-1 border border-slate-300 rounded text-xs font-mono text-right"
                            />
                            <input
                              aria-label={`Exam officer note for ${c.studentName}`}
                              value={officerNotes[c.id] ?? ''}
                              onChange={(e) =>
                                setOfficerNotes((prev) => ({ ...prev, [c.id]: e.target.value }))
                              }
                              placeholder="Verification note"
                              className="flex-1 min-w-[110px] px-2 py-1 border border-slate-300 rounded text-xs"
                            />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOfficerAction(c, 'Awaiting Principal Approval')}
                              className="px-2.5 py-1 text-xs font-medium bg-blue-900 text-white rounded hover:bg-blue-800 whitespace-nowrap"
                            >
                              Correct &amp; Forward
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOfficerAction(c, 'Rejected')}
                              className="px-2.5 py-1 text-xs font-medium border border-red-300 text-red-700 rounded hover:bg-red-50 whitespace-nowrap"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      ) : canPrincipalAct ? (
                        <div className="flex flex-col items-end gap-1.5 min-w-[200px]">
                          <input
                            aria-label={`Principal decision note for ${c.studentName}`}
                            value={principalNotes[c.id] ?? ''}
                            onChange={(e) =>
                              setPrincipalNotes((prev) => ({ ...prev, [c.id]: e.target.value }))
                            }
                            placeholder="Principal approval note"
                            className="w-full px-2 py-1 border border-slate-300 rounded text-xs"
                          />
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                onDecideCorrection(
                                  c,
                                  'Approved',
                                  (principalNotes[c.id] ?? '').trim() || 'Accepted Exam Officer correction'
                                )
                              }
                              className="px-2.5 py-1 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800 whitespace-nowrap"
                            >
                              Accept Correction
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onDecideCorrection(
                                  c,
                                  'Rejected',
                                  (principalNotes[c.id] ?? '').trim() || 'Rejected after Principal review'
                                )
                              }
                              className="px-2.5 py-1 text-xs font-medium border border-red-300 text-red-700 rounded hover:bg-red-50 whitespace-nowrap"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      ) : normalized === 'Pending Exam Officer' ? (
                        <span className="text-xs text-amber-800">Awaiting Exam Officer</span>
                      ) : normalized === 'Awaiting Principal Approval' ? (
                        <span className="text-xs text-blue-900">Awaiting Principal</span>
                      ) : (
                        <span className="text-xs text-slate-500">
                          {c.authorizedByName ?? c.correctedByName ?? 'Completed'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function MonitoringPanel({
  dataset,
  scopedClassIds,
}: {
  dataset: SchoolDataset;
  scopedClassIds?: string[];
}) {
  const classes = useMemo(() => {
    if (!scopedClassIds || scopedClassIds.length === 0) return dataset.classes;
    return dataset.classes.filter((c) => scopedClassIds.includes(c.id));
  }, [dataset.classes, scopedClassIds]);

  const rows = useMemo(() => {
    const list: {
      key: string;
      className: string;
      subjectLabel: string;
      teacherName: string;
      entered: number;
      expected: number;
      submitted: number;
      verified: number;
      approved: number;
      returned: number;
    }[] = [];
    for (const cls of classes) {
      const stuIds = new Set(
        dataset.students
          .filter((s) => s.classId === cls.id && s.status === 'Active')
          .map((s) => s.id)
      );
      for (const subId of cls.subjectIds) {
        const sub = dataset.subjects.find((s) => s.id === subId);
        if (!sub) continue;
        const recs = dataset.assessments.filter(
          (a) =>
            a.sessionId === dataset.school.activeSessionId &&
            a.termId === dataset.school.activeTermId &&
            a.classId === cls.id &&
            a.subjectId === subId &&
            stuIds.has(a.studentId)
        );
        const teacher = dataset.members.find(
          (m) =>
            m.status === 'Active' &&
            m.assignedSubjectAssignments.some(
              (as) => as.classId === cls.id && as.subjectId === subId
            )
        );
        list.push({
          key: `${cls.id}_${subId}`,
          className: `${cls.name}${cls.arm ? ` — ${cls.arm}` : ''}`,
          subjectLabel: `${sub.code} | ${sub.name}`,
          teacherName: teacher?.displayName ?? 'Unassigned',
          entered: recs.filter((r) => r.ca1 !== null && r.ca2 !== null && r.exam !== null).length,
          expected: stuIds.size,
          submitted: recs.filter((r) => ['Submitted', 'Resubmitted'].includes(r.status)).length,
          verified: recs.filter((r) => r.status === 'Verified').length,
          approved: recs.filter((r) => ['Approved', 'Report Card Generated', 'Published'].includes(r.status)).length,
          returned: recs.filter((r) => r.status === 'Returned for correction').length,
        });
      }
    }
    return list;
  }, [classes, dataset]);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
      <div>
        <h2 className="text-xl font-bold text-[#0F2A44]">CA &amp; Exam Monitoring</h2>
        <p className="text-xs text-slate-600 mt-0.5">
          Live completion matrix tracking score entry, submissions, returned items, verification, and approval per class and subject.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead className="bg-slate-50 border-y border-slate-200 text-left text-xs uppercase tracking-wide text-slate-600">
            <tr>
              <th className="py-2.5 px-3 w-12">S/N</th>
              <th className="py-2.5 px-3">Class</th>
              <th className="py-2.5 px-3">Subject</th>
              <th className="py-2.5 px-3">Subject Teacher</th>
              <th className="py-2.5 px-3 text-right">Complete</th>
              <th className="py-2.5 px-3 text-right">Submitted</th>
              <th className="py-2.5 px-3 text-right">Returned</th>
              <th className="py-2.5 px-3 text-right">Verified</th>
              <th className="py-2.5 px-3 text-right">Approved</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r, idx) => (
              <tr key={r.key} className="hover:bg-slate-50/70">
                <td className="py-2.5 px-3 font-mono text-xs text-slate-500">{idx + 1}</td>
                <td className="py-2.5 px-3 font-medium text-[#0F2A44]">{r.className}</td>
                <td className="py-2.5 px-3 text-slate-800">{r.subjectLabel}</td>
                <td className="py-2.5 px-3 text-slate-600">{r.teacherName}</td>
                <td className="py-2.5 px-3 text-right font-mono">
                  <span className={r.expected > 0 && r.entered === r.expected ? 'text-emerald-700 font-semibold' : 'text-amber-800'}>
                    {r.entered}/{r.expected}
                  </span>
                </td>
                <td className="py-2.5 px-3 text-right font-mono">{r.submitted}</td>
                <td className="py-2.5 px-3 text-right font-mono text-red-700">{r.returned}</td>
                <td className="py-2.5 px-3 text-right font-mono text-indigo-700">{r.verified}</td>
                <td className="py-2.5 px-3 text-right font-mono text-emerald-700">{r.approved}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-500">
                  No class-subject mappings found yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

