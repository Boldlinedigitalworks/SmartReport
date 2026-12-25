import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Printer,
  RotateCcw,
  Send,
  Upload,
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
  formatClassFullLabel,
  normalizeCorrectionStatus,
  parseStrictWholeScore,
  resolveAssessmentConfig,
  resolveGrade,
  validateAssessmentScores,
} from '../../utils/academicEngine';
import {
  canTeacherAccessClassSubject,
  getEffectiveTeacherAssignments,
} from '../../utils/academicStructure';
import {
  buildResultTemplateCsv,
  buildResultTemplateXlsx,
  parseCsvRows,
  parseXlsxRows,
  validateResultImportRows,
  type ResultImportReport,
} from '../../utils/excelResultIO';
import { downloadBatchReportCardsPdf } from '../../utils/pdfReportCard';
import { makeUniqueId } from '../../utils/security';
import {
  evaluateTeacherFieldEditability,
  filterCorrectionsForActor,
  findActivePrincipalSignature,
  findClassWorkflow,
  formatReportCardStatusLabel,
  isSubjectLockedForTeacher,
  resolveClassMasterSignatureForClass,
} from '../../utils/examWorkflow';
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
  // Only staff with explicit Subject Teacher assignment enter scores.
  // Principal is NOT granted routine exam score entry bypass unless dual-assigned.
  const isAdminOverride = false;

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
  const selectedSubject = availableSubjects.find((s) => s.id === effectiveSubjectId);
  const [drafts, setDrafts] = useState<Record<string, { ca1: string; ca2: string; exam: string }>>({});
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [bulkField, setBulkField] = useState<'ca1' | 'ca2' | 'exam'>(canEnterCa ? 'ca1' : 'exam');
  const [bulkValue, setBulkValue] = useState('');
  const [pendingBulkOverwrite, setPendingBulkOverwrite] = useState<{
    field: 'ca1' | 'ca2' | 'exam';
    value: string;
    targetIds: string[];
    existingCount: number;
  } | null>(null);
  const [importReport, setImportReport] = useState<ResultImportReport | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const hasFinalizedReportCard = (studentId?: string) => {
    if (!studentId) return false;
    return dataset.reportCards.some(
      (rc) =>
        rc.sessionId === dataset.school.activeSessionId &&
        rc.termId === dataset.school.activeTermId &&
        rc.classId === effectiveClassId &&
        rc.studentId === studentId &&
        (rc.status === 'Approved' ||
          rc.status === 'Report Card Generated' ||
          rc.status === 'Published')
    );
  };

  const activeClassWorkflow = useMemo(
    () =>
      findClassWorkflow(
        dataset.classWorkflows,
        dataset.school.activeSessionId,
        dataset.school.activeTermId,
        effectiveClassId
      ),
    [
      dataset.classWorkflows,
      dataset.school.activeSessionId,
      dataset.school.activeTermId,
      effectiveClassId,
    ]
  );

  const subjectLockInfo = useMemo(
    () =>
      isSubjectLockedForTeacher({
        classWorkflow: activeClassWorkflow,
        subjectId: effectiveSubjectId,
        corrections: dataset.corrections,
        sessionId: dataset.school.activeSessionId,
        termId: dataset.school.activeTermId,
        classId: effectiveClassId,
      }),
    [
      activeClassWorkflow,
      effectiveSubjectId,
      dataset.corrections,
      dataset.school.activeSessionId,
      dataset.school.activeTermId,
      effectiveClassId,
    ]
  );

  const getFieldEditState = (
    studentId: string,
    field: 'ca1' | 'ca2' | 'exam',
    assessment?: AssessmentRecord
  ) =>
    evaluateTeacherFieldEditability({
      assessment,
      classWorkflow: activeClassWorkflow,
      corrections: dataset.corrections,
      sessionId: dataset.school.activeSessionId,
      termId: dataset.school.activeTermId,
      classId: effectiveClassId,
      subjectId: effectiveSubjectId,
      studentId,
      field,
      canEnterCa,
      canEnterExam,
      hasFinalizedReportCard: hasFinalizedReportCard(studentId),
    });

  // A student row is locked only if ALL three score fields are non-editable.
  const isLockedStatus = (status?: AssessmentStatus, studentId?: string) => {
    if (
      status === 'Approved' ||
      status === 'Report Card Generated' ||
      status === 'Published' ||
      hasFinalizedReportCard(studentId)
    ) {
      return true;
    }
    if (!studentId) return false;
    const ex = getExisting(studentId);
    const e1 = getFieldEditState(studentId, 'ca1', ex);
    const e2 = getFieldEditState(studentId, 'ca2', ex);
    const ee = getFieldEditState(studentId, 'exam', ex);
    return !e1.editable && !e2.editable && !ee.editable;
  };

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

  const editableStudents = useMemo(
    () =>
      students.filter((stu) => {
        const ex = getExisting(stu.id);
        return !isLockedStatus(ex?.status, stu.id);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [students, dataset.assessments, dataset.reportCards, dataset.corrections, dataset.classWorkflows, dataset.school.activeSessionId, dataset.school.activeTermId, effectiveClassId, effectiveSubjectId, activeClassWorkflow]
  );

  const hasPreviouslySubmittedEditable = useMemo(
    () =>
      editableStudents.some((stu) => {
        const ex = getExisting(stu.id);
        return Boolean(
          ex &&
            ['Submitted', 'Resubmitted', 'Returned for correction', 'Verified'].includes(ex.status)
        );
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editableStudents, dataset.assessments, dataset.school.activeSessionId, dataset.school.activeTermId, effectiveClassId, effectiveSubjectId]
  );

  const effectiveSelectedIds = useMemo(() => {
    const editableSet = new Set(editableStudents.map((s) => s.id));
    return selectedStudentIds.filter((id) => editableSet.has(id));
  }, [selectedStudentIds, editableStudents]);

  const allEditableSelected =
    editableStudents.length > 0 &&
    editableStudents.every((s) => effectiveSelectedIds.includes(s.id));

  const toggleStudentSelection = (id: string) => {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAllStudents = () => {
    if (allEditableSelected) {
      setSelectedStudentIds([]);
    } else {
      setSelectedStudentIds(editableStudents.map((s) => s.id));
    }
  };

  const maxForField = (f: 'ca1' | 'ca2' | 'exam') =>
    f === 'ca1' ? cfg.maxCa1 : f === 'ca2' ? cfg.maxCa2 : cfg.maxExam;

  const labelForField = (f: 'ca1' | 'ca2' | 'exam') =>
    f === 'ca1' ? 'CA 1' : f === 'ca2' ? 'CA 2' : 'EXAM';

  const applyBulkScoreValues = (
    field: 'ca1' | 'ca2' | 'exam',
    cleanVal: string,
    targetIds: string[]
  ) => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const sid of targetIds) {
        const cur = next[sid] ?? getValues(sid);
        next[sid] = { ...cur, [field]: cleanVal };
      }
      return next;
    });
    const skipped = editableStudents.length - targetIds.length;
    setFeedback(
      `Applied ${labelForField(field)} = ${cleanVal} to ${targetIds.length} selected student${targetIds.length === 1 ? '' : 's'}${skipped > 0 ? ` (${skipped} not selected, left unchanged)` : ''}. Save or Submit to commit to the database.`
    );
    setBulkValue('');
    setPendingBulkOverwrite(null);
  };

  const handleBulkApplyClick = () => {
    setError('');
    setFeedback('');
    if (bulkField !== 'exam' && !canEnterCa) {
      setError('You do not have permission to enter CA scores.');
      return;
    }
    if (bulkField === 'exam' && !canEnterExam) {
      setError('You do not have permission to enter Examination scores.');
      return;
    }
    if (effectiveSelectedIds.length === 0) {
      setError('Select at least one student checkbox before applying a bulk score.');
      return;
    }
    const parsed = parseStrictWholeScore(bulkValue, maxForField(bulkField), labelForField(bulkField));
    if (parsed.empty) {
      setError(`Enter a whole number score (0–${maxForField(bulkField)}) to apply.`);
      return;
    }
    if (!parsed.valid || parsed.value === null) {
      setError(parsed.error || 'Enter a valid whole number.');
      return;
    }
    const existingCount = effectiveSelectedIds.filter((sid) => {
      const cur = getValues(sid)[bulkField];
      return cur.trim() !== '';
    }).length;
    if (existingCount > 0) {
      setPendingBulkOverwrite({
        field: bulkField,
        value: String(parsed.value),
        targetIds: [...effectiveSelectedIds],
        existingCount,
      });
      return;
    }
    applyBulkScoreValues(bulkField, String(parsed.value), effectiveSelectedIds);
  };

  const safeIdPart = (val: string) => val.replace(/[^a-zA-Z0-9_-]/g, '_');

  const commit = async (targetStatus: AssessmentStatus, onlySelected: boolean) => {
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

    const selectedSet = new Set(effectiveSelectedIds);
    if (onlySelected && selectedSet.size === 0) {
      setError('Select one or more students using the checkboxes first.');
      return;
    }

    const now = new Date().toISOString();
    const toSave: AssessmentRecord[] = [];
    const targetStudents = onlySelected
      ? students.filter((s) => selectedSet.has(s.id))
      : students;
    const lockedCount = targetStudents.filter((stu) => {
      const ex = getExisting(stu.id);
      return isLockedStatus(ex?.status, stu.id);
    }).length;
    const notIncludedCount = onlySelected ? editableStudents.length - effectiveSelectedIds.length : 0;

    for (const stu of targetStudents) {
      const existing = getExisting(stu.id);
      if (isLockedStatus(existing?.status, stu.id)) {
        continue;
      }
      const vals = getValues(stu.id);
      const pCa1 = parseStrictWholeScore(vals.ca1, cfg.maxCa1, 'CA 1');
      if (!pCa1.valid) {
        setError(`${stu.fullName}: ${pCa1.error}`);
        return;
      }
      const pCa2 = parseStrictWholeScore(vals.ca2, cfg.maxCa2, 'CA 2');
      if (!pCa2.valid) {
        setError(`${stu.fullName}: ${pCa2.error}`);
        return;
      }
      const pExam = parseStrictWholeScore(vals.exam, cfg.maxExam, 'Examination');
      if (!pExam.valid) {
        setError(`${stu.fullName}: ${pExam.error}`);
        return;
      }

      const ca1 = pCa1.value;
      const ca2 = pCa2.value;
      const exam = pExam.value;

      const check = validateAssessmentScores(ca1, ca2, exam, cfg.maxCa1, cfg.maxCa2, cfg.maxExam);
      if (!check.valid) {
        setError(`${stu.fullName}: ${check.error}`);
        return;
      }

      if (targetStatus === 'Submitted' && (ca1 === null || ca2 === null || exam === null)) {
        setError(`Complete CA 1, CA 2, and Exam (whole numbers) for ${stu.fullName} before submitting. Blank is not 0.`);
        return;
      }

      const maxTotal = cfg.maxCa1 + cfg.maxCa2 + cfg.maxExam;
      const g =
        check.totalScore !== null ? resolveGrade(check.totalScore, maxTotal, gradeBands) : null;

      const wasSubmittedOrLater = Boolean(
        existing &&
          ['Submitted', 'Resubmitted', 'Returned for correction', 'Verified'].includes(
            existing.status
          )
      );
      const scoresChanged = Boolean(
        !existing ||
          existing.ca1 !== ca1 ||
          existing.ca2 !== ca2 ||
          existing.exam !== exam
      );
      // Do not re-write unchanged Verified records when saving drafts; Firestore rules require any teacher write on a Verified record to transition to Draft or Resubmitted.
      if (targetStatus === 'Draft' && existing?.status === 'Verified' && !scoresChanged) {
        continue;
      }
      const resolvedStatus: AssessmentStatus =
        targetStatus === 'Submitted' && wasSubmittedOrLater
          ? 'Resubmitted'
          : targetStatus === 'Submitted'
          ? 'Submitted'
          : existing?.status === 'Returned for correction'
          ? 'Returned for correction'
          : 'Draft';

      const clearVerification =
        resolvedStatus === 'Draft' || resolvedStatus === 'Resubmitted' || resolvedStatus === 'Returned for correction';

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
        verifiedByUid: clearVerification ? undefined : existing?.verifiedByUid,
        verifiedByName: clearVerification ? undefined : existing?.verifiedByName,
        verifiedAt: clearVerification ? undefined : existing?.verifiedAt,
        updatedBy: actor.uid,
        updatedAt: now,
        submittedAt:
          resolvedStatus === 'Submitted' || resolvedStatus === 'Resubmitted'
            ? now
            : existing?.submittedAt,
      });
    }

    if (toSave.length === 0) {
      setError('No unlocked student records were ready to save.');
      return;
    }

    setIsSaving(true);
    try {
      const outcome = await onSaveAssessments(
        toSave,
        targetStatus === 'Submitted'
          ? `Submitted ${toSave.length} Subject Assessment${toSave.length === 1 ? '' : 's'}${onlySelected ? ' (Selective)' : ''}`
          : `Saved ${toSave.length} Assessment Draft${toSave.length === 1 ? '' : 's'}${onlySelected ? ' (Selective)' : ''}`
      );
      if (outcome === false || (typeof outcome === 'object' && outcome !== null && !outcome.ok)) {
        const msg =
          typeof outcome === 'object' && outcome !== null && outcome.error
            ? outcome.error
            : `0 of ${toSave.length} student records were saved. Your entered values remain on screen — please try again.`;
        setError(msg);
        return;
      }
      // Clear only drafts for saved students so unselected drafts stay untouched
      setDrafts((prev) => {
        const next = { ...prev };
        for (const r of toSave) {
          delete next[r.studentId];
        }
        return next;
      });
      if (onlySelected) {
        setSelectedStudentIds([]);
      }
      const actionVerb = targetStatus === 'Submitted' ? 'submitted' : 'saved';
      const parts = [
        `${toSave.length} student${toSave.length === 1 ? '' : 's'} ${actionVerb} successfully.`,
      ];
      if (notIncludedCount > 0) {
        parts.push(`${notIncludedCount} student${notIncludedCount === 1 ? '' : 's'} ${notIncludedCount === 1 ? 'was' : 'were'} not included.`);
      }
      if (lockedCount > 0) {
        parts.push(`${lockedCount} locked record${lockedCount === 1 ? '' : 's'} skipped.`);
      }
      setFeedback(parts.join(' '));
    } catch {
      setError(`0 of ${toSave.length} student records could be saved right now. Your entered values remain on screen.`);
    } finally {
      setIsSaving(false);
    }
  };

  const buildTemplateParams = () => {
    const activeSession = dataset.sessions.find((s) => s.id === dataset.school.activeSessionId);
    const activeTerm = dataset.terms.find((t) => t.id === dataset.school.activeTermId);
    const existingScoresByStudentNumber: Record<
      string,
      { ca1: number | null; ca2: number | null; exam: number | null }
    > = {};
    for (const stu of students) {
      const ex = getExisting(stu.id);
      if (ex) {
        existingScoresByStudentNumber[stu.studentNumber] = {
          ca1: ex.ca1,
          ca2: ex.ca2,
          exam: ex.exam,
        };
      }
    }
    return {
      schoolName: dataset.school.name,
      className: selectedClass
        ? formatClassFullLabel(selectedClass.name, selectedClass.arm, selectedClass.departmentCode)
        : effectiveClassId,
      sessionName: activeSession?.name ?? '',
      termName: activeTerm?.name ?? '',
      subjectLabel: selectedSubject
        ? `${selectedSubject.code} | ${selectedSubject.name}`
        : effectiveSubjectId,
      maxCa1: cfg.maxCa1,
      maxCa2: cfg.maxCa2,
      maxExam: cfg.maxExam,
      students,
      existingScoresByStudentNumber,
    };
  };

  const handleDownloadXlsxTemplate = () => {
    if (!effectiveClassId || !effectiveSubjectId || students.length === 0) {
      setError('Select a class and subject with active students first.');
      return;
    }
    const bytes = buildResultTemplateXlsx(buildTemplateParams());
    const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = `${selectedClass?.name ?? 'Class'}_${selectedSubject?.code ?? 'Subject'}_Template`
      .replace(/[^a-zA-Z0-9_-]+/g, '_');
    a.href = url;
    a.download = `${safeName}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback(`Downloaded Excel template for ${students.length} registered student${students.length === 1 ? '' : 's'}.`);
  };

  const handleDownloadCsvTemplate = () => {
    if (!effectiveClassId || !effectiveSubjectId || students.length === 0) {
      setError('Select a class and subject with active students first.');
      return;
    }
    const csv = buildResultTemplateCsv(buildTemplateParams());
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = `${selectedClass?.name ?? 'Class'}_${selectedSubject?.code ?? 'Subject'}_Template`
      .replace(/[^a-zA-Z0-9_-]+/g, '_');
    a.href = url;
    a.download = `${safeName}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback(`Downloaded CSV template for ${students.length} registered student${students.length === 1 ? '' : 's'}.`);
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setFeedback('');
    if (!effectiveClassId || !effectiveSubjectId) {
      setError('Select an authorized class and subject before importing scores.');
      return;
    }
    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith('.xlsm') || lowerName.endsWith('.xlsb')) {
      setError('Macro-enabled Excel files (.xlsm/.xlsb) are blocked for security. Upload a standard .xlsx or .csv file.');
      return;
    }
    if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.csv')) {
      setError('Unsupported file format. Please upload an official .xlsx or .csv result file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('File exceeds the 5 MB safety limit.');
      return;
    }
    try {
      const parsedRows = lowerName.endsWith('.xlsx')
        ? parseXlsxRows(new Uint8Array(await file.arrayBuffer()))
        : parseCsvRows(await file.text());

      const existingAssessments = dataset.assessments.filter(
        (a) =>
          a.sessionId === dataset.school.activeSessionId &&
          a.termId === dataset.school.activeTermId &&
          a.classId === effectiveClassId &&
          a.subjectId === effectiveSubjectId
      );
      const report = validateResultImportRows({
        rows: parsedRows,
        students,
        existingAssessments,
        expectedClassName: selectedClass
          ? formatClassFullLabel(selectedClass.name, selectedClass.arm, selectedClass.departmentCode)
          : undefined,
        expectedSubjectLabel: selectedSubject
          ? `${selectedSubject.code} | ${selectedSubject.name}`
          : undefined,
        maxCa1: cfg.maxCa1,
        maxCa2: cfg.maxCa2,
        maxExam: cfg.maxExam,
        canEnterCa,
        canEnterExam,
      });
      setImportFileName(file.name);
      setImportReport(report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read the uploaded file.');
    }
  };

  const handleConfirmImport = async () => {
    if (!importReport || isSaving) return;
    const validRows = importReport.rows.filter((r) => r.status === 'valid');
    if (validRows.length === 0) {
      setImportReport(null);
      setError('No valid rows to import.');
      return;
    }
    const now = new Date().toISOString();
    const maxTotal = cfg.maxCa1 + cfg.maxCa2 + cfg.maxExam;
    const toSave: AssessmentRecord[] = validRows
      .filter((row) => !isLockedStatus(getExisting(row.studentId)?.status, row.studentId))
      .map((row) => {
      const existing = getExisting(row.studentId);
      const combinedCa =
        row.ca1 !== null && row.ca2 !== null ? row.ca1 + row.ca2 : null;
      const totalScore =
        combinedCa !== null && row.exam !== null ? combinedCa + row.exam : null;
      const g = totalScore !== null ? resolveGrade(totalScore, maxTotal, gradeBands) : null;
      const generatedId = `as_${safeIdPart(dataset.school.activeTermId)}_${safeIdPart(effectiveSubjectId)}_${safeIdPart(row.studentId)}`;
      return {
        id: existing?.id ?? generatedId.slice(0, 128),
        schoolId: dataset.school.id,
        sessionId: dataset.school.activeSessionId,
        termId: dataset.school.activeTermId,
        classId: effectiveClassId,
        subjectId: effectiveSubjectId,
        studentId: row.studentId,
        teacherUid: existing?.teacherUid ?? actor.uid,
        ca1: row.ca1,
        ca2: row.ca2,
        exam: row.exam,
        maxCa1: cfg.maxCa1,
        maxCa2: cfg.maxCa2,
        maxExam: cfg.maxExam,
        combinedCa,
        totalScore,
        grade: g?.grade ?? null,
        gradeDescription: g?.description ?? null,
        status: existing?.status === 'Returned for correction' ? 'Returned for correction' : 'Draft',
        returnReason: existing?.returnReason,
        verifiedByUid: undefined,
        verifiedByName: undefined,
        verifiedAt: undefined,
        updatedBy: actor.uid,
        updatedAt: now,
        submittedAt: existing?.submittedAt,
      };
    });

    setIsSaving(true);
    try {
      const outcome = await onSaveAssessments(
        toSave,
        `Imported ${toSave.length} Score Rows (${importFileName || 'Excel/CSV'})`
      );
      if (outcome === false || (typeof outcome === 'object' && outcome !== null && !outcome.ok)) {
        const msg =
          typeof outcome === 'object' && outcome !== null && outcome.error
            ? outcome.error
            : 'Imported scores could not be saved to the database. Nothing was changed.';
        setError(msg);
        return;
      }
      setDrafts((prev) => {
        const next = { ...prev };
        for (const r of toSave) delete next[r.studentId];
        return next;
      });
      setFeedback(
        `Import complete: ${toSave.length} saved as Draft, ${importReport.invalidCount} rejected, ${importReport.skippedCount} skipped.`
      );
      setImportReport(null);
      setImportFileName('');
    } catch {
      setError('Failed to save imported scores. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-950">CA &amp; Examination Entry</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Enter whole numbers only (no decimals or leading zeros). Blank is not 0. Submitted scores remain editable before Class Master submission and lock automatically once forwarded to the Exam Officer.
          </p>
        </div>

        {authorizedClasses.length > 0 && !maintenance?.underMaintenance && (canEnterCa || canEnterExam) && editableStudents.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadXlsxTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              Download .xlsx Template
            </button>
            <button
              type="button"
              onClick={handleDownloadCsvTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              CSV
            </button>
            <input
              ref={importFileInputRef}
              type="file"
              accept=".xlsx,.csv"
              className="sr-only"
              onChange={handleImportFileChange}
              aria-label="Import results Excel or CSV file"
            />
            <button
              type="button"
              onClick={() => importFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0F2A44] text-white rounded-md hover:bg-[#163A5F]"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Import Results
            </button>
          </div>
        )}
      </div>

      {maintenance?.underMaintenance && (
        <MaintenanceNotice moduleLabel="CA and Examination Entry" reason={maintenance.reason} />
      )}
      <ActionNotice message={error} kind="error" duration="6s" onDismiss={() => setError('')} />
      <ActionNotice message={feedback} kind="success" duration="6s" onDismiss={() => setFeedback('')} />

      {(subjectLockInfo.locked || subjectLockInfo.hasReopenedField || subjectLockInfo.awaitingVerificationEditable) && (
        <div
          className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs ${
            subjectLockInfo.hasReopenedField || subjectLockInfo.awaitingVerificationEditable
              ? 'border-amber-300 bg-amber-50 text-amber-900'
              : 'border-slate-300 bg-slate-50 text-slate-700'
          }`}
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              {subjectLockInfo.hasReopenedField
                ? 'Specific Score Field Reopened for Correction'
                : subjectLockInfo.awaitingVerificationEditable
                ? 'Awaiting Exam Officer Verification — Editing Open (Audit-Logged)'
                : 'Subject Locked for Editing'}
            </p>
            <p className="mt-0.5">
              {subjectLockInfo.reason ||
                (subjectLockInfo.hasReopenedField
                  ? 'Only the specific field requested by the Exam Officer is highlighted and editable. All other fields remain locked.'
                  : 'This subject has been submitted to the Exam Officer and is currently locked for editing.')}
            </p>
          </div>
        </div>
      )}

      {authorizedClasses.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-600">
          No classes or subjects are currently assigned to your account. Ask your Principal or Class Master to assign you to approved class subjects before entering scores.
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
                setSelectedStudentIds([]);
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
                setSelectedStudentIds([]);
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
          Max Whole Marks: CA1 {cfg.maxCa1} · CA2 {cfg.maxCa2} · Exam {cfg.maxExam}
        </p>
      </div>

      {/* Bulk Selection Score Entry Toolbar */}
      {!maintenance?.underMaintenance && (canEnterCa || canEnterExam) && editableStudents.length > 0 && (
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={toggleSelectAllStudents}
              className="px-2.5 py-1.5 font-medium bg-white border border-slate-300 rounded hover:bg-slate-100 text-slate-800"
            >
              {allEditableSelected ? 'Deselect All' : `Select All (${editableStudents.length})`}
            </button>
            <span className="font-mono text-slate-700">
              <strong>{effectiveSelectedIds.length}</strong> selected
              {editableStudents.length !== students.length && (
                <span className="text-slate-500"> · {students.length - editableStudents.length} locked</span>
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label htmlFor="bulk-field" className="text-slate-600 font-medium">Bulk Apply:</label>
            <select
              id="bulk-field"
              value={bulkField}
              onChange={(e) => setBulkField(e.target.value as 'ca1' | 'ca2' | 'exam')}
              className="px-2 py-1.5 border border-slate-300 rounded bg-white text-xs"
            >
              {canEnterCa && <option value="ca1">CA 1 (0–{cfg.maxCa1})</option>}
              {canEnterCa && <option value="ca2">CA 2 (0–{cfg.maxCa2})</option>}
              {canEnterExam && <option value="exam">EXAM (0–{cfg.maxExam})</option>}
            </select>
            <input
              type="text"
              inputMode="numeric"
              aria-label="Bulk whole-number score value"
              value={bulkValue}
              onChange={(e) => setBulkValue(e.target.value)}
              placeholder={`0–${maxForField(bulkField)}`}
              className="w-20 px-2 py-1.5 border border-slate-300 rounded font-mono text-right bg-white"
            />
            <button
              type="button"
              disabled={effectiveSelectedIds.length === 0 || isSaving}
              onClick={handleBulkApplyClick}
              className="px-3 py-1.5 font-semibold bg-blue-900 text-white rounded hover:bg-blue-800 disabled:opacity-40"
            >
              Apply to Selected ({effectiveSelectedIds.length})
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600 uppercase">
            <tr>
              <th className="py-3 px-3 w-10 text-center">
                <input
                  type="checkbox"
                  aria-label="Select all editable students"
                  checked={allEditableSelected}
                  disabled={editableStudents.length === 0}
                  onChange={toggleSelectAllStudents}
                />
              </th>
              <th className="py-3 px-3 w-12">S/N</th>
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
              const ca1State = getFieldEditState(stu.id, 'ca1', ex);
              const ca2State = getFieldEditState(stu.id, 'ca2', ex);
              const examState = getFieldEditState(stu.id, 'exam', ex);
              const isRowLocked = !ca1State.editable && !ca2State.editable && !examState.editable;
              const rowDisabledBase =
                isSaving || Boolean(maintenance?.underMaintenance);
              const vals = getValues(stu.id);
              const p1 = parseStrictWholeScore(vals.ca1, cfg.maxCa1, 'CA 1');
              const p2 = parseStrictWholeScore(vals.ca2, cfg.maxCa2, 'CA 2');
              const pe = parseStrictWholeScore(vals.exam, cfg.maxExam, 'Exam');
              const ca1 = p1.valid ? p1.value : null;
              const ca2 = p2.valid ? p2.value : null;
              const exam = pe.valid ? pe.value : null;
              const allParsedValid = p1.valid && p2.valid && pe.valid;
              const check = allParsedValid
                ? validateAssessmentScores(ca1, ca2, exam, cfg.maxCa1, cfg.maxCa2, cfg.maxExam)
                : { valid: false, combinedCa: null, totalScore: null };
              const g =
                check.valid && check.totalScore !== null
                  ? resolveGrade(check.totalScore, cfg.maxCa1 + cfg.maxCa2 + cfg.maxExam, gradeBands)
                  : null;
              const isChecked = effectiveSelectedIds.includes(stu.id);
              const reopenedNote =
                (ca1State.isCorrectionReopen && ca1State.reason) ||
                (ca2State.isCorrectionReopen && ca2State.reason) ||
                (examState.isCorrectionReopen && examState.reason) ||
                '';

              return (
                <tr key={stu.id} className={isChecked ? 'bg-blue-50/40' : 'hover:bg-slate-50'}>
                  <td className="py-2.5 px-3 text-center">
                    <input
                      type="checkbox"
                      aria-label={`Select ${stu.fullName}`}
                      checked={isChecked}
                      disabled={isRowLocked || isSaving}
                      onChange={() => toggleStudentSelection(stu.id)}
                    />
                  </td>
                  <td className="py-2.5 px-3 font-mono text-xs text-slate-500">{idx + 1}</td>
                  <td className="py-2.5 px-4">
                    <p className="font-medium text-slate-900">{stu.fullName}</p>
                    <p className="text-xs font-mono text-slate-500">{stu.studentNumber}</p>
                    {ex?.returnReason && (
                      <p className="text-xs text-red-700 mt-0.5">Returned: {ex.returnReason}</p>
                    )}
                    {reopenedNote && (
                      <p className="text-[11px] font-medium text-amber-800 mt-0.5">{reopenedNote}</p>
                    )}
                    {(!p1.valid || !p2.valid || !pe.valid) && (
                      <p className="text-[11px] text-red-700 mt-0.5">
                        {p1.error || p2.error || pe.error}
                      </p>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <input
                      type="text"
                      inputMode="numeric"
                      disabled={rowDisabledBase || !ca1State.editable}
                      aria-label={`CA 1 for ${stu.fullName}`}
                      aria-invalid={!p1.valid}
                      value={vals.ca1}
                      onChange={(e) => setField(stu.id, 'ca1', e.target.value)}
                      placeholder="—"
                      className={`w-16 px-2 py-1 border rounded text-right font-mono tabular-nums text-sm disabled:bg-slate-100 ${
                        ca1State.isCorrectionReopen
                          ? 'border-amber-500 bg-amber-50 text-amber-950'
                          : !p1.valid
                          ? 'border-red-500 bg-red-50 text-red-900'
                          : 'border-slate-300'
                      }`}
                    />
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <input
                      type="text"
                      inputMode="numeric"
                      disabled={rowDisabledBase || !ca2State.editable}
                      aria-label={`CA 2 for ${stu.fullName}`}
                      aria-invalid={!p2.valid}
                      value={vals.ca2}
                      onChange={(e) => setField(stu.id, 'ca2', e.target.value)}
                      placeholder="—"
                      className={`w-16 px-2 py-1 border rounded text-right font-mono tabular-nums text-sm disabled:bg-slate-100 ${
                        ca2State.isCorrectionReopen
                          ? 'border-amber-500 bg-amber-50 text-amber-950'
                          : !p2.valid
                          ? 'border-red-500 bg-red-50 text-red-900'
                          : 'border-slate-300'
                      }`}
                    />
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                    {check.combinedCa !== null ? check.combinedCa : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <input
                      type="text"
                      inputMode="numeric"
                      disabled={rowDisabledBase || !examState.editable}
                      aria-label={`Examination score for ${stu.fullName}`}
                      aria-invalid={!pe.valid}
                      value={vals.exam}
                      onChange={(e) => setField(stu.id, 'exam', e.target.value)}
                      placeholder="—"
                      className={`w-16 px-2 py-1 border rounded text-right font-mono tabular-nums text-sm disabled:bg-slate-100 ${
                        examState.isCorrectionReopen
                          ? 'border-amber-500 bg-amber-50 text-amber-950'
                          : !pe.valid
                          ? 'border-red-500 bg-red-50 text-red-900'
                          : 'border-slate-300'
                      }`}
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

      {!maintenance?.underMaintenance && (canEnterCa || canEnterExam || canSubmit) && editableStudents.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">
            {effectiveSelectedIds.length > 0
              ? `${effectiveSelectedIds.length} selected · ${editableStudents.length - effectiveSelectedIds.length} unselected will remain unchanged.`
              : `No checkboxes selected — save/submit buttons apply to all ${editableStudents.length} editable students.`}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            {effectiveSelectedIds.length > 0 && (
              <>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void commit('Draft', true)}
                  className="px-3.5 py-2 text-xs font-semibold bg-white border border-blue-900 text-blue-900 rounded-md hover:bg-blue-50 disabled:opacity-60"
                >
                  Save Selected Drafts ({effectiveSelectedIds.length})
                </button>
                {canSubmit && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void commit('Submitted', true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-blue-900 text-white rounded-md hover:bg-blue-800 disabled:opacity-60"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    {hasPreviouslySubmittedEditable ? 'Re-submit Selected' : 'Submit Selected'} ({effectiveSelectedIds.length})
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void commit('Draft', false)}
              className="px-4 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSaving ? 'Saving...' : 'Save All Drafts'}
            </button>
            {canSubmit && effectiveSelectedIds.length === 0 && (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void commit('Submitted', false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                {isSaving
                  ? 'Submitting...'
                  : hasPreviouslySubmittedEditable
                  ? 'Re-submit Assessments'
                  : 'Submit Assessments'}
              </button>
            )}
          </div>
        </div>
      )}
      {!maintenance?.underMaintenance && (canEnterCa || canEnterExam || canSubmit) && students.length > 0 && editableStudents.length === 0 && (
        <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
          <Lock className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          <span>
            All student scores for this class/subject are locked. Saving drafts, bulk updates, Excel import, and resubmission are disabled. To request a change, use <strong>Corrections</strong>.
          </span>
        </div>
      )}

      {/* Bulk Overwrite Confirmation Modal */}
      {pendingBulkOverwrite && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="bulk-overwrite-title">
          <div className="bg-white rounded-lg border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
            <h3 id="bulk-overwrite-title" className="text-base font-bold text-slate-950">
              Overwrite Existing {labelForField(pendingBulkOverwrite.field)} Scores?
            </h3>
            <p className="text-sm text-slate-700">
              <strong>{pendingBulkOverwrite.existingCount}</strong> of the <strong>{pendingBulkOverwrite.targetIds.length}</strong> selected student(s) already have a saved or entered {labelForField(pendingBulkOverwrite.field)} score. Replace them with <strong>{pendingBulkOverwrite.value}</strong>?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingBulkOverwrite(null)}
                className="px-3.5 py-1.5 text-sm font-medium border border-slate-300 rounded text-slate-800 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  applyBulkScoreValues(
                    pendingBulkOverwrite.field,
                    pendingBulkOverwrite.value,
                    pendingBulkOverwrite.targetIds
                  )
                }
                className="px-3.5 py-1.5 text-sm font-semibold bg-blue-900 text-white rounded hover:bg-blue-800"
              >
                Confirm Overwrite
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Excel / CSV Import Preview Modal */}
      {importReport && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="import-preview-title">
          <div className="bg-white rounded-lg border border-slate-200 shadow-xl max-w-4xl w-full max-h-[85vh] flex flex-col">
            <div className="p-5 border-b border-slate-200 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 id="import-preview-title" className="text-base font-bold text-slate-950">
                  Import Preview — {importFileName}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Review valid, conflicting, invalid, and skipped rows before saving as Draft.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs font-mono">
                <span className="px-2 py-0.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded">
                  Valid: {importReport.validCount}
                </span>
                {importReport.conflictCount > 0 && (
                  <span className="px-2 py-0.5 bg-amber-50 border border-amber-200 text-amber-900 rounded">
                    Overwrites: {importReport.conflictCount}
                  </span>
                )}
                <span className="px-2 py-0.5 bg-red-50 border border-red-200 text-red-800 rounded">
                  Invalid: {importReport.invalidCount}
                </span>
                <span className="px-2 py-0.5 bg-slate-100 border border-slate-200 text-slate-700 rounded">
                  Skipped: {importReport.skippedCount}
                </span>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-3 flex-1">
              {importReport.fileError && (
                <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-800">
                  {importReport.fileError}
                </div>
              )}
              {importReport.warnings.map((w, i) => (
                <div key={i} className="p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900">
                  {w}
                </div>
              ))}
              {importReport.conflictCount > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900">
                  <strong>{importReport.conflictCount}</strong> valid row(s) differ from existing saved scores and will overwrite them if you confirm.
                </div>
              )}
              {importReport.rows.length > 0 && (
                <table className="w-full text-xs border border-slate-200">
                  <thead className="bg-slate-50 text-left text-slate-600 uppercase">
                    <tr>
                      <th className="py-2 px-2">Row</th>
                      <th className="py-2 px-2">Student ID</th>
                      <th className="py-2 px-2">Name</th>
                      <th className="py-2 px-2 text-right">CA1</th>
                      <th className="py-2 px-2 text-right">CA2</th>
                      <th className="py-2 px-2 text-right">EXAM</th>
                      <th className="py-2 px-2">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {importReport.rows.map((r) => (
                      <tr
                        key={`${r.rowNumber}-${r.studentNumber}`}
                        className={
                          r.status === 'invalid'
                            ? 'bg-red-50/70'
                            : r.hasConflict
                            ? 'bg-amber-50/60'
                            : ''
                        }
                      >
                        <td className="py-1.5 px-2 font-mono">{r.rowNumber}</td>
                        <td className="py-1.5 px-2 font-mono">{r.studentNumber}</td>
                        <td className="py-1.5 px-2 font-medium">{r.studentName}</td>
                        <td className="py-1.5 px-2 text-right font-mono">{r.ca1 ?? '—'}</td>
                        <td className="py-1.5 px-2 text-right font-mono">{r.ca2 ?? '—'}</td>
                        <td className="py-1.5 px-2 text-right font-mono">{r.exam ?? '—'}</td>
                        <td className="py-1.5 px-2">
                          {r.status === 'valid' ? (
                            <span className={r.hasConflict ? 'text-amber-900 font-medium' : 'text-emerald-800 font-medium'}>
                              {r.hasConflict
                                ? `Overwrite (${r.existingCa1 ?? '—'}/${r.existingCa2 ?? '—'}/${r.existingExam ?? '—'})`
                                : 'Ready'}
                            </span>
                          ) : (
                            <span className={r.status === 'invalid' ? 'text-red-800' : 'text-slate-500'}>
                              {r.reason}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="p-4 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setImportReport(null);
                  setImportFileName('');
                }}
                className="px-4 py-2 text-sm font-medium border border-slate-300 rounded text-slate-800 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(importReport.fileError) || importReport.validCount === 0 || isSaving}
                onClick={() => void handleConfirmImport()}
                className="px-4 py-2 text-sm font-semibold bg-[#0F2A44] text-white rounded hover:bg-[#163A5F] disabled:opacity-40"
              >
                {isSaving ? 'Saving...' : `Confirm & Save ${importReport.validCount} Valid Row${importReport.validCount === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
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
  onSubmitClassForApproval: (classId: string) => Promise<{ ok: boolean; error?: string }> | void;
  onVerifyClass?: (classId: string, rows: ClassResultSummaryRow[]) => Promise<{ ok: boolean; error?: string }> | void;
  onApproveClass: (
    classId: string,
    rows: ClassResultSummaryRow[],
    overrides: Record<string, { teacherRemark?: string; principalRemark?: string; reason?: string }>
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onReturnClass: (classId: string, reason: string) => Promise<{ ok: boolean; error?: string }> | void;
  onPublishSnapshots?: (classId: string) => Promise<{ ok: boolean; error?: string; count?: number }> | void;
}) {
  const [classId, setClassId] = useState(dataset.classes[0]?.id ?? '');
  useEffect(() => {
    if ((!classId || !dataset.classes.some((c) => c.id === classId)) && dataset.classes.length > 0) {
      setClassId(dataset.classes[0].id);
    }
  }, [classId, dataset.classes]);
  const [returnReason, setReturnReason] = useState('');
  const [overrides, setOverrides] = useState<
    Record<string, { teacherRemark?: string; principalRemark?: string; reason?: string }>
  >({});
  const [editingRemarksFor, setEditingRemarksFor] = useState<string | null>(null);
  const [previewCard, setPreviewCard] = useState<ReportCardSnapshot | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; kind: 'success' | 'error' } | null>(null);
  const [isWorking, setIsWorking] = useState(false);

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
  const readyToFinalize = summaries.filter((r) => r.overallStatus === 'Verified');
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
    const activeSig = findActivePrincipalSignature(dataset.signatures);
    const cmInfo = resolveClassMasterSignatureForClass(dataset, classId);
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
      className: schoolClass ? formatClassFullLabel(schoolClass.name, schoolClass.arm) : '',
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
      classMasterSignatureVersionId: cmInfo.signatureVersionId,
      classMasterSignatureDataUrl: cmInfo.signatureDataUrl,
      classMasterName: cmInfo.name,
      status: row.overallStatus,
      revisionNumber: 1,
      createdAt: new Date().toISOString(),
    });
  };

  if (previewCard) {
    const cmFallbackMap: Record<string, { name?: string; signatureDataUrl?: string }> = {};
    for (const c of dataset.classes) {
      const info = resolveClassMasterSignatureForClass(dataset, c.id);
      if (info.name || info.signatureDataUrl) {
        cmFallbackMap[c.id] = { name: info.name, signatureDataUrl: info.signatureDataUrl };
      }
    }
    return (
      <ReportCardSheet
        card={previewCard}
        subjectsCatalog={dataset.subjects}
        canPrintDownload={canPrintDownload}
        onClose={() => setPreviewCard(null)}
        classMasterFallbackMap={cmFallbackMap}
        gradingBandsFallback={gradeBands}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-[#0F2A44]">
          {mode === 'verify'
            ? 'Result Verification & Finalization (Exam Officer)'
            : mode === 'review'
            ? 'Class Result Monitoring & Submission'
            : 'Class Results & Verification'}
        </h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Workflow: Draft → Submitted → Verified (Exam Officer) → Report Card Generated → Issued (Exam Officer).
        </p>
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
                    {canPrintDownload || row.overallStatus === 'Published' ? (
                      <button
                        type="button"
                        disabled={!row.isComplete}
                        onClick={() => openDraftPreview(row)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-900 hover:underline disabled:opacity-40"
                      >
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        Preview
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                        <Lock className="w-3 h-3" aria-hidden="true" />
                        Unpublished
                      </span>
                    )}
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
              disabled={isWorking || !classId}
              onClick={async () => {
                if (isWorking) return;
                setIsWorking(true);
                setFeedback(null);
                try {
                  const res = await onReturnClass(
                    classId,
                    returnReason.trim() || 'Please review incomplete or flagged subject scores.'
                  );
                  if (res && !res.ok) {
                    setFeedback({
                      message: res.error || 'Could not return class results. Existing records were preserved.',
                      kind: 'error',
                    });
                    return;
                  }
                  setReturnReason('');
                  setFeedback({
                    message: 'Class results returned for correction and saved.',
                    kind: 'success',
                  });
                } finally {
                  setIsWorking(false);
                }
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium border border-red-300 text-red-700 rounded hover:bg-red-50 whitespace-nowrap disabled:opacity-40"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              {isWorking ? 'Saving...' : 'Return'}
            </button>
          </div>
        ) : (
          <div />
        )}

        <div className="flex flex-wrap gap-2">
          {canSubmitForApproval && !processingMaintenance?.underMaintenance && (
            <button
              type="button"
              disabled={completeCount === 0 || isWorking}
              onClick={async () => {
                if (isWorking) return;
                setIsWorking(true);
                setFeedback(null);
                try {
                  const res = await onSubmitClassForApproval(classId);
                  if (res && !res.ok) {
                    setFeedback({
                      message: res.error || 'Could not submit class results. Existing records were preserved.',
                      kind: 'error',
                    });
                    return;
                  }
                  setFeedback({
                    message: 'Completed class results submitted to the Exam Officer for verification.',
                    kind: 'success',
                  });
                } finally {
                  setIsWorking(false);
                }
              }}
              className="px-4 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 disabled:opacity-40"
            >
              {isWorking ? 'Submitting...' : `Submit for Verification (${completeCount})`}
            </button>
          )}
          {canVerify && onVerifyClass && !processingMaintenance?.underMaintenance && (
            <button
              type="button"
              disabled={submittedCount === 0 || isWorking}
              onClick={async () => {
                if (isWorking) return;
                const toVerify = summaries.filter((s) =>
                  ['Submitted', 'Resubmitted'].includes(s.overallStatus)
                );
                if (toVerify.length === 0) return;
                setIsWorking(true);
                setFeedback(null);
                try {
                  const res = await onVerifyClass(classId, toVerify);
                  if (res && !res.ok) {
                    setFeedback({
                      message:
                        res.error ||
                        'Verification could not be saved to the database. Existing records were preserved.',
                      kind: 'error',
                    });
                    return;
                  }
                  setFeedback({
                    message: `Verified ${toVerify.length} student result(s) in the database. You can now generate and publish report cards under Report Cards.`,
                    kind: 'success',
                  });
                } finally {
                  setIsWorking(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-indigo-700 text-white rounded-md hover:bg-indigo-800 disabled:opacity-40"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              {isWorking ? 'Verifying...' : `Verify Submitted (${submittedCount})`}
            </button>
          )}
          {canApprove && readyToFinalize.length > 0 && !processingMaintenance?.underMaintenance && (
            <button
              type="button"
              disabled={isWorking}
              onClick={async () => {
                if (isWorking) return;
                setIsWorking(true);
                setFeedback(null);
                try {
                  const res = await onApproveClass(classId, readyToFinalize, overrides);
                  if (res && !res.ok) {
                    setFeedback({
                      message:
                        res.error ||
                        'Finalization could not be saved to the database. Existing records were preserved.',
                      kind: 'error',
                    });
                    return;
                  }
                  setFeedback({
                    message: `Finalized ${readyToFinalize.length} verified student result(s) in the database. Ready to generate & publish report cards.`,
                    kind: 'success',
                  });
                } finally {
                  setIsWorking(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#0F2A44] text-white rounded-md hover:bg-[#163A5F] disabled:opacity-40"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              {isWorking ? 'Finalizing...' : `Finalize Verified (${readyToFinalize.length})`}
            </button>
          )}
        </div>
      </div>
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
  onGenerateReportCards?: (classId: string) => Promise<{ ok: boolean; error?: string; count?: number }> | void;
  onPublishSnapshots?: (classId: string) => Promise<{ ok: boolean; error?: string; count?: number }> | void;
}) {
  const [studentFilter, setStudentFilter] = useState(initialStudentFilter ?? 'all');
  const [classFilter, setClassFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedCard, setSelectedCard] = useState<ReportCardSnapshot | null>(null);
  const [batchCards, setBatchCards] = useState<{ cards: ReportCardSnapshot[]; label: string } | null>(null);
  const [actionMsg, setActionMsg] = useState<{ message: string; kind: 'success' | 'error' } | null>(null);
  const [isLifecycleWorking, setIsLifecycleWorking] = useState(false);

  // STRICT PRIVACY (Part 8): Only Exam Officer / System Owner can see unpublished report cards.
  // Principal, Class Master, and Subject Teacher may ONLY view Published report cards.
  const canViewUnpublished = canGenerate || canPublish || canPrintDownload;

  const filtered = useMemo(() => {
    const base = dataset.reportCards.filter((rc) => {
      if (!canViewUnpublished && rc.status !== 'Published') return false;
      if (studentFilter !== 'all' && rc.studentId !== studentFilter) return false;
      if (classFilter !== 'all' && rc.classId !== classFilter) return false;
      return true;
    });
    return [...base].sort((a, b) => {
      return a.studentName.trim().localeCompare(b.studentName.trim(), undefined, { sensitivity: 'base' });
    });
  }, [dataset.reportCards, studentFilter, classFilter, canViewUnpublished]);

  const approvedFiltered = filtered.filter((rc) =>
    ['Approved', 'Report Card Generated', 'Published'].includes(rc.status)
  );
  const readyToGenerateClasses = useMemo(() => {
    const issuedClassIds = new Set(
      dataset.reportCards
        .filter(
          (rc) =>
            rc.sessionId === dataset.school.activeSessionId &&
            rc.termId === dataset.school.activeTermId &&
            rc.status === 'Published' &&
            rc.isLatest !== false
        )
        .map((rc) => rc.classId)
    );
    const readyAssessments = dataset.assessments.filter(
      (a) =>
        a.sessionId === dataset.school.activeSessionId &&
        a.termId === dataset.school.activeTermId &&
        (a.status === 'Verified' || a.status === 'Approved') &&
        !issuedClassIds.has(a.classId)
    );
    const ids = new Set(readyAssessments.map((a) => a.classId));
    return dataset.classes.filter((c) => ids.has(c.id));
  }, [dataset.assessments, dataset.reportCards, dataset.classes, dataset.school.activeSessionId, dataset.school.activeTermId]);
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
    const cmFallbackMap: Record<string, { name?: string; signatureDataUrl?: string }> = {};
    for (const c of dataset.classes) {
      const info = resolveClassMasterSignatureForClass(dataset, c.id);
      if (info.name || info.signatureDataUrl) {
        cmFallbackMap[c.id] = { name: info.name, signatureDataUrl: info.signatureDataUrl };
      }
    }
    return (
      <BatchReportCardsView
        cards={batchCards.cards}
        subjectsCatalog={dataset.subjects}
        batchLabel={batchCards.label}
        onClose={() => setBatchCards(null)}
        classMasterFallbackMap={cmFallbackMap}
        gradingBandsFallback={dataset.gradingConfigs[0]?.bands ?? []}
      />
    );
  }

  if (selectedCard) {
    const cmFallbackMap: Record<string, { name?: string; signatureDataUrl?: string }> = {};
    for (const c of dataset.classes) {
      const info = resolveClassMasterSignatureForClass(dataset, c.id);
      if (info.name || info.signatureDataUrl) {
        cmFallbackMap[c.id] = { name: info.name, signatureDataUrl: info.signatureDataUrl };
      }
    }
    return (
      <ReportCardSheet
        card={selectedCard}
        subjectsCatalog={dataset.subjects}
        canPrintDownload={canPrintDownload}
        onClose={() => setSelectedCard(null)}
        classMasterFallbackMap={cmFallbackMap}
        gradingBandsFallback={dataset.gradingConfigs[0]?.bands ?? []}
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
      {actionMsg && (
        <ActionNotice
          message={actionMsg.message}
          kind={actionMsg.kind}
          duration={actionMsg.kind === 'error' ? '6s' : '4s'}
          onDismiss={() => setActionMsg(null)}
        />
      )}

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
                disabled={isLifecycleWorking}
                onClick={async () => {
                  if (isLifecycleWorking) return;
                  setIsLifecycleWorking(true);
                  setActionMsg(null);
                  try {
                    const res = await onGenerateReportCards(c.id);
                    if (res && !res.ok) {
                      setActionMsg({
                        message: res.error || `Could not generate report cards for ${c.name}.`,
                        kind: 'error',
                      });
                      return;
                    }
                    setActionMsg({
                      message: `Generated ${res?.count ?? ''} official report card snapshot(s) for ${c.name}.`.replace(/\s+/g, ' '),
                      kind: 'success',
                    });
                  } finally {
                    setIsLifecycleWorking(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0F2A44] text-white rounded hover:bg-[#163A5F] disabled:opacity-40"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                {isLifecycleWorking ? 'Working...' : `Generate Cards: ${c.name}`}
              </button>
            ))}
            {canPublish && !publicationMaintenance?.underMaintenance && onPublishSnapshots && generatedUnpublished.length > 0 && (() => {
              const targetClassId = classFilter !== 'all' ? classFilter : generatedUnpublished[0].classId;
              const targetClassName = dataset.classes.find((c) => c.id === targetClassId)?.name ?? 'Selected Class';
              const targetCount = generatedUnpublished.filter((rc) => rc.classId === targetClassId).length;
              return (
                <button
                  type="button"
                  disabled={isLifecycleWorking || targetCount === 0}
                  onClick={async () => {
                    if (isLifecycleWorking) return;
                    setIsLifecycleWorking(true);
                    setActionMsg(null);
                    try {
                      const res = await onPublishSnapshots(targetClassId);
                      if (res && !res.ok) {
                        setActionMsg({
                          message: res.error || 'Could not issue report cards. Existing records were preserved.',
                          kind: 'error',
                        });
                        return;
                      }
                      if (res?.error) {
                        setActionMsg({ message: res.error, kind: 'error' });
                        return;
                      }
                      setActionMsg({
                        message: `Issued ${res?.count ?? targetCount} report card(s) for ${targetClassName} to permanent academic history.`,
                        kind: 'success',
                      });
                    } finally {
                      setIsLifecycleWorking(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800 disabled:opacity-40"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  {isLifecycleWorking ? 'Issuing...' : `Issue ${targetClassName} Cards (${targetCount})`}
                </button>
              );
            })()}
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
          {canViewUnpublished
            ? 'No report cards have been generated yet. Verify submitted class results under Result Verification, then click Generate Cards above.'
            : 'No published report cards are available yet. Unpublished report cards are restricted until the Exam Officer publishes them.'}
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
                    <StatusText status={formatReportCardStatusLabel(rc.status)} className="text-xs" />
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
  onCreateCorrection,
  onExamOfficerReview,
  onReturnToTeacher,
  onDecideCorrection,
}: {
  dataset: SchoolDataset;
  actor: SchoolMember;
  canHandleCorrections: boolean;
  canAuthorize?: boolean;
  onCreateCorrection: (req: ResultCorrectionRequest) => void;
  onExamOfficerReview?: (req: ResultCorrectionRequest, note: string) => void;
  onReturnToTeacher?: (req: ResultCorrectionRequest, note: string) => void;
  onExamOfficerCorrect?: (
    req: ResultCorrectionRequest,
    outcome: 'Under Review' | 'Correction Rejected' | 'Awaiting Principal Approval' | 'Rejected',
    correctedValue: number,
    note: string
  ) => void;
  onDecideCorrection: (
    req: ResultCorrectionRequest,
    decision: 'Approved' | 'Rejected' | 'Correction Applied' | 'Correction Rejected',
    note: string
  ) => void;
}) {
  const isExamOfficerActor = canHandleCorrections;
  const isPrincipalOnly =
    (actor.roleTemplates.includes('principal') || actor.roleTemplates.includes('school_admin')) &&
    !isExamOfficerActor &&
    !actor.roleTemplates.includes('subject_teacher') &&
    !actor.roleTemplates.includes('class_master');
  const assignedPairs = useMemo(() => {
    const set = new Set<string>();
    for (const a of actor.assignedSubjectAssignments ?? []) {
      set.add(`${a.classId}__${a.subjectId}`);
    }
    for (const a of dataset.subjectAssignments ?? []) {
      if (a.teacherUid === actor.uid && a.isActive) {
        set.add(`${a.classId}__${a.subjectId}`);
      }
    }
    return set;
  }, [actor.assignedSubjectAssignments, actor.uid, dataset.subjectAssignments]);
  const classMasterIds = useMemo(
    () =>
      new Set([
        ...(actor.classMasterClassIds ?? []),
        ...dataset.classes.filter((c) => c.classMasterUid === actor.uid).map((c) => c.id),
      ]),
    [actor.classMasterClassIds, actor.uid, dataset.classes]
  );

  const approvedRecords = useMemo(
    () =>
      dataset.assessments.filter((a) => {
        const eligibleStatus =
          a.status === 'Verified' ||
          a.status === 'Approved' ||
          a.status === 'Report Card Generated' ||
          a.status === 'Published';
        if (!eligibleStatus) return false;
        if (isExamOfficerActor || isPrincipalOnly) return true;
        return assignedPairs.has(`${a.classId}__${a.subjectId}`) || classMasterIds.has(a.classId);
      }),
    [dataset.assessments, isExamOfficerActor, isPrincipalOnly, assignedPairs, classMasterIds]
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

  const visibleCorrections = useMemo(
    () =>
      filterCorrectionsForActor({
        corrections: dataset.corrections,
        actor,
        classes: dataset.classes,
        subjectAssignments: dataset.subjectAssignments,
      }),
    [dataset.corrections, actor, dataset.classes, dataset.subjectAssignments]
  );

  const filteredCorrections = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return visibleCorrections.filter((c) => {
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
  }, [visibleCorrections, filterClassId, filterSubjectId, filterStatus, filterQuery]);

  const handleRequest = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    if (!selectedRecord) {
      setError('Select an approved student record using the Class, Subject, or Student selectors.');
      return;
    }
    const max = selectedFieldMax;
    const parsed = parseStrictWholeScore(proposedValue, max, field.toUpperCase());
    if (parsed.empty || !parsed.valid || parsed.value === null) {
      setError(parsed.error || `Requested ${field.toUpperCase()} score must be a whole number between 0 and ${max}.`);
      return;
    }
    const rawVal = parsed.value;
    if (!reason.trim()) {
      setError('Provide a clear reason for requesting this score correction.');
      return;
    }
    const responsibleAsg = (dataset.subjectAssignments ?? []).find(
      (a) =>
        a.classId === selectedRecord.classId &&
        a.subjectId === selectedRecord.subjectId &&
        a.isActive
    );
    const responsibleMember = responsibleAsg
      ? dataset.members.find((m) => m.uid === responsibleAsg.teacherUid)
      : dataset.members.find(
          (m) =>
            m.status === 'Active' &&
            (m.assignedSubjectAssignments ?? []).some(
              (sa) => sa.classId === selectedRecord.classId && sa.subjectId === selectedRecord.subjectId
            )
        );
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
      assignedClassMasterUid: selectedClass?.classMasterUid,
      responsibleTeacherUid: responsibleMember?.uid ?? selectedRecord.teacherUid,
      responsibleTeacherName: responsibleMember?.displayName,
      status: 'Correction Requested',
    });
    setProposedValue('');
    setReason('');
    setFeedback('Correction request submitted via Class Master to the Exam Officer for review.');
  };

  const handleOfficerAction = (
    c: ResultCorrectionRequest,
    outcome: 'Under Review' | 'Correction Applied' | 'Correction Rejected'
  ) => {
    setError('');
    setFeedback('');
    if (outcome === 'Under Review') {
      const note = (officerNotes[c.id] ?? '').trim() || 'Marked under review by Exam Officer';
      onExamOfficerReview?.(c, note);
      setFeedback(`Correction request for ${c.studentName} marked Under Review.`);
      return;
    }
    const rawScoreStr = officerScores[c.id] !== undefined ? officerScores[c.id] : String(c.proposedValue);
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
    const parsedScore = parseStrictWholeScore(rawScoreStr, max, c.field.toUpperCase());
    if (outcome !== 'Correction Rejected' && (parsedScore.empty || !parsedScore.valid || parsedScore.value === null)) {
      setError(parsedScore.error || `Corrected ${c.field.toUpperCase()} score must be a whole number between 0 and ${max}.`);
      return;
    }
    const note =
      (officerNotes[c.id] ?? '').trim() ||
      (outcome === 'Correction Rejected' ? 'Insufficient evidence' : 'Score verified and applied by Exam Officer');
    const finalValue = outcome === 'Correction Rejected' ? c.proposedValue : (parsedScore.value ?? c.proposedValue);
    onDecideCorrection({ ...c, proposedValue: finalValue }, outcome, note);
    setFeedback(
      outcome === 'Correction Applied'
        ? `Correction applied for ${c.studentName} (${c.subjectName} — ${c.field.toUpperCase()}). Affected totals and snapshot version updated.`
        : `Correction request for ${c.studentName} rejected.`
    );
  };

  const pendingOfficerCount = visibleCorrections.filter((c) => {
    const st = normalizeCorrectionStatus(c.status);
    return st === 'Correction Requested' || st === 'Under Review';
  }).length;
  const appliedCount = visibleCorrections.filter(
    (c) => normalizeCorrectionStatus(c.status) === 'Correction Applied'
  ).length;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-950">Granular Result Corrections</h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Correct a single Student → Subject → Component (CA 1, CA 2, or Exam) without returning the entire class or affecting other scores.
        </p>
      </div>

      {/* Role Workflow Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <p className="font-semibold text-slate-950">1. Request Individual Change</p>
          <p className="text-slate-600 mt-0.5">
            Subject Teacher or Class Master selects one student, subject, and score component with evidence.
          </p>
        </div>
        <div className="bg-white border border-amber-200 rounded-md p-3.5">
          <p className="font-semibold text-amber-900">
            2. Exam Officer Reviews ({pendingOfficerCount} open)
          </p>
          <p className="text-slate-600 mt-0.5">
            Reviews the script, approves &amp; applies the exact change, or rejects with an audited note.
          </p>
        </div>
        <div className="bg-white border border-emerald-200 rounded-md p-3.5">
          <p className="font-semibold text-emerald-900">
            3. Audited &amp; Updated In Place ({appliedCount} applied)
          </p>
          <p className="text-slate-600 mt-0.5">
            Issued report cards are updated in place with the same permanent ID &amp; QR code while preserving full revision history.
          </p>
        </div>
      </div>

      <ActionNotice message={error} kind="error" duration="6s" onDismiss={() => setError('')} />
      <ActionNotice message={feedback} kind="success" duration="4s" onDismiss={() => setFeedback('')} />

      {/* Teacher / Class Master / Exam Officer Individual Correction Request Form */}
      {!isPrincipalOnly && (
      <form onSubmit={handleRequest} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-slate-950">Request Student Score Correction</h3>
          <span className="text-xs text-slate-500">
            {approvedRecords.length} eligible record{approvedRecords.length === 1 ? '' : 's'}
          </span>
        </div>

        {approvedRecords.length === 0 ? (
          <p className="text-sm text-slate-600 py-2">
            No verified or issued assessment records exist in your assigned scope yet. Unsubmitted scores can be edited directly under <strong>CA &amp; Exam Entry</strong>.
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
                  type="text"
                  inputMode="numeric"
                  required
                  value={proposedValue}
                  onChange={(e) => setProposedValue(e.target.value)}
                  placeholder={`Whole number 0–${selectedFieldMax}`}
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
                type="button"
                onClick={() => {
                  setProposedValue('');
                  setReason('');
                  setReqSearch('');
                  setError('');
                  setFeedback('');
                }}
                className="px-4 py-2 text-sm font-medium border border-slate-300 bg-white text-slate-700 rounded hover:bg-slate-50 whitespace-nowrap"
              >
                Cancel
              </button>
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
      )}

      {isPrincipalOnly && (
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs text-slate-700">
          Read-only monitoring view: correction requests are reviewed and applied by the school Exam Officer.
        </div>
      )}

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
          <option value="Correction Requested">Correction Requested</option>
          <option value="Under Review">Under Review</option>
          <option value="Correction Applied">Correction Applied</option>
          <option value="Correction Rejected">Correction Rejected</option>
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
                          Requested: {c.teacherRequestedValue}
                        </p>
                      )}
                      <p className="text-slate-500 mt-0.5 font-sans">By {c.requestedByName}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 max-w-xs space-y-1">
                      <p><strong>Reason:</strong> {c.reason}</p>
                      {c.correctedByName && (
                        <p className="text-blue-900">
                          <strong>Exam Officer ({c.correctedByName}):</strong> {c.examOfficerNote || 'Reviewed'}
                        </p>
                      )}
                      {c.appliedByName && (
                        <p className="text-emerald-800">
                          <strong>Applied by {c.appliedByName}:</strong> {c.decisionNote || 'Applied'}
                        </p>
                      )}
                      {c.republishedSnapshotId && (
                        <p className="text-[11px] text-emerald-700 font-medium">
                          Updated report card revision created (prior version preserved).
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusText status={normalized} className="text-xs" />
                    </td>
                    <td className="py-3 px-4 text-right">
                      {canOfficerAct ? (
                        <div className="flex flex-col items-end gap-1.5 min-w-[220px]">
                          <div className="flex items-center gap-1.5 w-full">
                            <input
                              type="text"
                              inputMode="numeric"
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
                              placeholder="Review note"
                              className="flex-1 min-w-[110px] px-2 py-1 border border-slate-300 rounded text-xs"
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            {normalized === 'Correction Requested' && onExamOfficerReview && (
                              <button
                                type="button"
                                onClick={() => handleOfficerAction(c, 'Under Review')}
                                className="px-2.5 py-1 text-xs font-medium border border-blue-300 text-blue-900 rounded hover:bg-blue-50 whitespace-nowrap"
                              >
                                Review
                              </button>
                            )}
                            {onReturnToTeacher && c.status !== 'Returned to Teacher' && (
                              <button
                                type="button"
                                onClick={() => {
                                  const note =
                                    (officerNotes[c.id] ?? '').trim() ||
                                    'Returned to Subject Teacher for score edit';
                                  onReturnToTeacher(c, note);
                                  setFeedback(`Correction for ${c.studentName} returned to Subject Teacher.`);
                                }}
                                className="px-2.5 py-1 text-xs font-medium border border-amber-400 text-amber-900 rounded hover:bg-amber-50 whitespace-nowrap"
                              >
                                Return to Teacher
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleOfficerAction(c, 'Correction Applied')}
                              className="px-2.5 py-1 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800 whitespace-nowrap"
                            >
                              Approve &amp; Apply
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOfficerAction(c, 'Correction Rejected')}
                              className="px-2.5 py-1 text-xs font-medium border border-red-300 text-red-700 rounded hover:bg-red-50 whitespace-nowrap"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      ) : normalized === 'Correction Requested' ? (
                        <span className="text-xs text-amber-800">Awaiting Exam Officer</span>
                      ) : normalized === 'Under Review' ? (
                        <span className="text-xs text-blue-900">Under Review</span>
                      ) : (
                        <span className="text-xs text-slate-500">
                          {c.appliedByName ?? c.authorizedByName ?? c.correctedByName ?? 'Completed'}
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
  const [sessionFilter, setSessionFilter] = useState(dataset.school.activeSessionId);
  const availableTerms = useMemo(
    () => dataset.terms.filter((t) => t.sessionId === sessionFilter),
    [dataset.terms, sessionFilter]
  );
  const [termFilter, setTermFilter] = useState(dataset.school.activeTermId);
  const effectiveTermId = availableTerms.some((t) => t.id === termFilter)
    ? termFilter
    : availableTerms.find((t) => t.isActive)?.id || availableTerms[0]?.id || dataset.school.activeTermId;

  const [classFilter, setClassFilter] = useState('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [assessmentTypeFilter, setAssessmentTypeFilter] = useState<'all' | 'ca1' | 'ca2' | 'exam'>('all');
  const [submissionStatusFilter, setSubmissionStatusFilter] = useState<string>('all');
  const [verificationStatusFilter, setVerificationStatusFilter] = useState<string>('all');

  const classes = useMemo(() => {
    const active = dataset.classes.filter((c) => c.isActive !== false && !c.isArchived);
    if (!scopedClassIds || scopedClassIds.length === 0) return active;
    return active.filter((c) => scopedClassIds.includes(c.id));
  }, [dataset.classes, scopedClassIds]);

  const rows = useMemo(() => {
    const list: {
      key: string;
      classId: string;
      className: string;
      subjectId: string;
      subjectLabel: string;
      teacherName: string;
      entered: number;
      ca1Entered: number;
      ca2Entered: number;
      examEntered: number;
      expected: number;
      submitted: number;
      verified: number;
      approved: number;
      returned: number;
      submissionStatus: string;
      verificationStatus: string;
    }[] = [];

    for (const cls of classes) {
      if (classFilter !== 'all' && cls.id !== classFilter) continue;
      const stuIds = new Set(
        dataset.students
          .filter((s) => s.classId === cls.id && s.status === 'Active')
          .map((s) => s.id)
      );
      const cw = findClassWorkflow(dataset.classWorkflows, sessionFilter, effectiveTermId, cls.id);
      for (const subId of cls.subjectIds) {
        if (subjectFilter !== 'all' && subId !== subjectFilter) continue;
        const sub = dataset.subjects.find((s) => s.id === subId && s.isActive !== false);
        if (!sub) continue;
        const recs = dataset.assessments.filter(
          (a) =>
            a.sessionId === sessionFilter &&
            a.termId === effectiveTermId &&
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
        const expected = stuIds.size;
        const entered = recs.filter((r) => r.ca1 !== null && r.ca2 !== null && r.exam !== null).length;
        const ca1Entered = recs.filter((r) => r.ca1 !== null).length;
        const ca2Entered = recs.filter((r) => r.ca2 !== null).length;
        const examEntered = recs.filter((r) => r.exam !== null).length;
        const submitted = recs.filter((r) =>
          ['Submitted', 'Resubmitted', 'Verified', 'Approved', 'Report Card Generated', 'Published'].includes(r.status)
        ).length;
        const verified = recs.filter((r) =>
          ['Verified', 'Approved', 'Report Card Generated', 'Published'].includes(r.status)
        ).length;
        const approved = recs.filter((r) =>
          ['Approved', 'Report Card Generated', 'Published'].includes(r.status)
        ).length;
        const returned = recs.filter((r) => r.status === 'Returned for correction').length;
        const published = recs.filter((r) => r.status === 'Published').length;

        const submissionStatus =
          returned > 0
            ? 'Returned'
            : expected > 0 && submitted === expected
            ? 'Submitted'
            : recs.length > 0
            ? 'Draft'
            : 'Pending';

        const verificationStatus =
          expected > 0 && published === expected
            ? 'Published'
            : expected > 0 && approved === expected
            ? 'Approved'
            : expected > 0 && verified === expected
            ? 'Verified'
            : cw?.status === 'Partially Submitted'
            ? 'Partially Submitted'
            : cw?.status === 'Under Verification'
            ? 'Under Verification'
            : 'Pending';

        if (submissionStatusFilter !== 'all' && submissionStatus !== submissionStatusFilter) continue;
        if (verificationStatusFilter !== 'all' && verificationStatus !== verificationStatusFilter) continue;

        list.push({
          key: `${cls.id}_${subId}`,
          classId: cls.id,
          className: `${cls.name}${cls.arm ? ` — ${cls.arm}` : ''}`,
          subjectId: subId,
          subjectLabel: `${sub.code} | ${sub.name}`,
          teacherName: teacher?.displayName ?? 'Unassigned',
          entered,
          ca1Entered,
          ca2Entered,
          examEntered,
          expected,
          submitted,
          verified,
          approved,
          returned,
          submissionStatus,
          verificationStatus,
        });
      }
    }
    return list;
  }, [
    classes,
    dataset,
    sessionFilter,
    effectiveTermId,
    classFilter,
    subjectFilter,
    submissionStatusFilter,
    verificationStatusFilter,
  ]);

  const resetFilters = () => {
    setSessionFilter(dataset.school.activeSessionId);
    setTermFilter(dataset.school.activeTermId);
    setClassFilter('all');
    setSubjectFilter('all');
    setAssessmentTypeFilter('all');
    setSubmissionStatusFilter('all');
    setVerificationStatusFilter('all');
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F2A44]">CA &amp; Exam Monitoring</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Live completion matrix tracking score entry, submissions, returned items, verification, and approval within your authorized scope.
          </p>
        </div>
        <span className="text-xs font-mono text-slate-600 bg-slate-100 px-2.5 py-1 rounded">
          {rows.length} row{rows.length === 1 ? '' : 's'}
        </span>
      </div>

      {/* Part E Filters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs">
        <div>
          <label className="block font-semibold text-slate-600 mb-1">Session</label>
          <select
            value={sessionFilter}
            onChange={(e) => setSessionFilter(e.target.value)}
            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
          >
            {dataset.sessions.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block font-semibold text-slate-600 mb-1">Term</label>
          <select
            value={effectiveTermId}
            onChange={(e) => setTermFilter(e.target.value)}
            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
          >
            {availableTerms.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block font-semibold text-slate-600 mb-1">Class</label>
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
          >
            <option value="all">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{formatClassFullLabel(c.name, c.arm, c.departmentCode)}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block font-semibold text-slate-600 mb-1">Subject</label>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
          >
            <option value="all">All Subjects</option>
            {dataset.subjects
              .filter((s) => s.isActive !== false)
              .map((s) => (
                <option key={s.id} value={s.id}>{s.code} | {s.name}</option>
              ))}
          </select>
        </div>
        <div>
          <label className="block font-semibold text-slate-600 mb-1">Assessment</label>
          <select
            value={assessmentTypeFilter}
            onChange={(e) => setAssessmentTypeFilter(e.target.value as 'all' | 'ca1' | 'ca2' | 'exam')}
            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
          >
            <option value="all">All Components</option>
            <option value="ca1">CA 1</option>
            <option value="ca2">CA 2</option>
            <option value="exam">Exam</option>
          </select>
        </div>
        <div>
          <label className="block font-semibold text-slate-600 mb-1">Submission</label>
          <select
            value={submissionStatusFilter}
            onChange={(e) => setSubmissionStatusFilter(e.target.value)}
            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
          >
            <option value="all">All</option>
            <option value="Pending">Pending</option>
            <option value="Draft">Draft</option>
            <option value="Submitted">Submitted</option>
            <option value="Returned">Returned</option>
          </select>
        </div>
        <div>
          <label className="block font-semibold text-slate-600 mb-1">Verification</label>
          <select
            value={verificationStatusFilter}
            onChange={(e) => setVerificationStatusFilter(e.target.value)}
            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
          >
            <option value="all">All</option>
            <option value="Pending">Pending</option>
            <option value="Partially Submitted">Partially Submitted</option>
            <option value="Under Verification">Under Verification</option>
            <option value="Verified">Verified</option>
            <option value="Approved">Approved</option>
            <option value="Published">Issued</option>
          </select>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={resetFilters}
          className="text-xs font-semibold text-blue-900 hover:underline"
        >
          Reset Filters
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead className="bg-slate-50 border-y border-slate-200 text-left text-xs uppercase tracking-wide text-slate-600">
            <tr>
              <th className="py-2.5 px-3 w-12">S/N</th>
              <th className="py-2.5 px-3">Class</th>
              <th className="py-2.5 px-3">Subject</th>
              <th className="py-2.5 px-3">Subject Teacher</th>
              <th className="py-2.5 px-3 text-right">
                {assessmentTypeFilter === 'ca1'
                  ? 'CA 1'
                  : assessmentTypeFilter === 'ca2'
                  ? 'CA 2'
                  : assessmentTypeFilter === 'exam'
                  ? 'Exam'
                  : 'Complete'}
              </th>
              <th className="py-2.5 px-3 text-right">Submitted</th>
              <th className="py-2.5 px-3 text-right">Returned</th>
              <th className="py-2.5 px-3">Submission</th>
              <th className="py-2.5 px-3">Verification</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r, idx) => {
              const metricValue =
                assessmentTypeFilter === 'ca1'
                  ? r.ca1Entered
                  : assessmentTypeFilter === 'ca2'
                  ? r.ca2Entered
                  : assessmentTypeFilter === 'exam'
                  ? r.examEntered
                  : r.entered;
              return (
                <tr key={r.key} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-3 font-mono text-xs text-slate-500">{idx + 1}</td>
                  <td className="py-2.5 px-3 font-medium text-[#0F2A44]">{r.className}</td>
                  <td className="py-2.5 px-3 text-slate-800">{r.subjectLabel}</td>
                  <td className="py-2.5 px-3 text-slate-600">{r.teacherName}</td>
                  <td className="py-2.5 px-3 text-right font-mono">
                    <span className={r.expected > 0 && metricValue === r.expected ? 'text-emerald-700 font-semibold' : 'text-amber-800'}>
                      {metricValue}/{r.expected}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono">{r.submitted}</td>
                  <td className="py-2.5 px-3 text-right font-mono text-red-700">{r.returned}</td>
                  <td className="py-2.5 px-3">
                    <StatusText status={r.submissionStatus} className="text-xs" />
                  </td>
                  <td className="py-2.5 px-3">
                    <StatusText status={r.verificationStatus} className="text-xs" />
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-500">
                  No class-subject records match the selected filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

