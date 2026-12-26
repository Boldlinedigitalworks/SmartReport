import type {
  AssessmentRecord,
  AssessmentStatus,
  ClassWorkflowRecord,
  ClassWorkflowStatus,
  ReportCardSnapshot,
  ResultCorrectionRequest,
  RoleTemplate,
  SchoolClass,
  SchoolDataset,
  SchoolMember,
  SchoolPermission,
  SubjectWorkflowStatus,
} from '../types/smartreport';
import { formatClassFullLabel, normalizeCorrectionStatus } from './academicEngine';
import { getEffectiveTeacherAssignments } from './academicStructure';
import {
  formatRoleTemplatesLabel,
  ROLE_TEMPLATE_PERMISSIONS,
  sortAndDedupeRoleTemplates,
} from './permissions';

export const VERIFICATION_READY_CLASS_MESSAGE =
  'Your class results have been verified by the Exam Officer and are ready for final approval.';

export function sanitizeWorkflowIdPart(val: string): string {
  return (val || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function makeClassWorkflowId(
  sessionId: string,
  termId: string,
  classId: string
): string {
  return `cw_${sanitizeWorkflowIdPart(sessionId)}__${sanitizeWorkflowIdPart(termId)}__${sanitizeWorkflowIdPart(classId)}`.slice(
    0,
    128
  );
}

export function matchesAcademicPeriod(
  record: { sessionId: string; termId: string },
  sessionId: string,
  termId: string
): boolean {
  if (!sessionId || !termId) return false;
  return record.sessionId === sessionId && record.termId === termId;
}

export function findClassWorkflow(
  workflows: ClassWorkflowRecord[] | undefined,
  sessionId: string,
  termId: string,
  classId: string
): ClassWorkflowRecord | undefined {
  if (!workflows || !sessionId || !termId || !classId) return undefined;
  return workflows.find(
    (w) => w.sessionId === sessionId && w.termId === termId && w.classId === classId
  );
}

export function isUnresolvedCorrectionStatus(status: ResultCorrectionRequest['status']): boolean {
  const norm = normalizeCorrectionStatus(status);
  return (
    norm === 'Correction Requested' ||
    norm === 'Under Review' ||
    norm === 'Pending Exam Officer' ||
    norm === 'Awaiting Principal Approval'
  );
}

export function isUnresolvedCorrection(req: ResultCorrectionRequest): boolean {
  return (
    req.status === 'Correction Requested' ||
    req.status === 'Returned to Teacher' ||
    req.status === 'Resubmitted to Class Master' ||
    req.status === 'Forwarded to Exam Officer' ||
    isUnresolvedCorrectionStatus(req.status)
  );
}

export function getActiveCorrectionForAssessment(params: {
  corrections: ResultCorrectionRequest[] | undefined;
  sessionId: string;
  termId: string;
  classId: string;
  subjectId: string;
  studentId: string;
}): ResultCorrectionRequest | undefined {
  const { corrections, sessionId, termId, classId, subjectId, studentId } = params;
  if (!corrections || corrections.length === 0) return undefined;
  return corrections.find(
    (c) =>
      c.sessionId === sessionId &&
      c.termId === termId &&
      c.classId === classId &&
      c.subjectId === subjectId &&
      c.studentId === studentId &&
      Boolean(c.isExamOfficerInitiated) &&
      (c.status === 'Correction Requested' || c.status === 'Returned to Teacher')
  );
}

/**
 * Automatic individual permission selection for Part B.
 * Strictly maps official responsibilities without granting unrelated permissions:
 * - Subject Teacher alone: NO manage_students, NO view_teacher_activity, NO attendance
 * - Class Master: manage_students (assigned class only), view_teacher_activity (assigned class only), attendance
 * - Exam Officer: exam verification/approval/publication + school-wide view_teacher_activity (NO manage_students, NO attendance)
 * - Principal: governance + school-wide manage_students + monitoring (NO routine exam verification/approval/publication, NO attendance)
 */
export function buildAutomaticPermissionsForRoles(
  templates: RoleTemplate[],
  options?: { includeMonitoring?: boolean }
): SchoolPermission[] {
  const ordered = sortAndDedupeRoleTemplates(templates);
  const perms = new Set<SchoolPermission>();
  for (const tpl of ordered) {
    const base = ROLE_TEMPLATE_PERMISSIONS[tpl] ?? [];
    for (const p of base) {
      perms.add(p);
    }
  }
  const hasPrincipal = ordered.includes('principal');
  const hasExamOfficer = ordered.includes('exam_officer');
  const hasClassMaster = ordered.includes('class_master');

  // Strict non-grant guards
  if (!hasPrincipal && !hasClassMaster) {
    perms.delete('manage_students');
  }
  if (!hasPrincipal && !hasExamOfficer && !hasClassMaster && options?.includeMonitoring !== true) {
    perms.delete('view_teacher_activity');
  }
  if (hasPrincipal && !hasExamOfficer) {
    perms.delete('verify_results');
    perms.delete('approve_results');
    perms.delete('return_results');
    perms.delete('generate_report_cards');
    perms.delete('publish_report_cards');
    perms.delete('print_download_report_cards');
  }
  if (hasPrincipal && !hasClassMaster) {
    perms.delete('submit_class_for_approval');
    perms.delete('assign_subject_teachers');
  }
  if (options?.includeMonitoring === true) {
    perms.add('view_teacher_activity');
  } else if (options?.includeMonitoring === false) {
    perms.delete('view_teacher_activity');
  }
  return Array.from(perms);
}

export function isClassAwaitingVerification(classWorkflow?: ClassWorkflowRecord): boolean {
  if (!classWorkflow?.submittedAt) return false;
  return (
    classWorkflow.status === 'Submitted to Exam Officer' ||
    classWorkflow.status === 'Partially Submitted' ||
    classWorkflow.status === 'Supplementary Submissions' ||
    classWorkflow.status === 'Ready for Verification'
  );
}

/**
 * Checks whether a Subject Teacher may edit a specific assessment record/component.
 * Rules:
 * - Before Class Master submits the class: editable & resubmittable.
 * - Editing exception (AWAITING VERIFICATION): When Class Master has submitted the class
 *   and Exam Officer has NOT yet started verification / verified / approved / issued it,
 *   the assigned Subject Teacher MAY still edit & resubmit their own assigned subject scores
 *   (audit-logged). They still cannot edit another teacher's subject or another class.
 * - While Exam Officer has verified/approved/issued the record or class: locked!
 * - Exception during active verification: if Exam Officer issued/approved a specific correction
 *   request targeting this exact (session, term, class, subject, student, component), ONLY
 *   that single component is unlocked!
 * - After final class Approval or Issuance: ALWAYS permanently locked for ordinary editing.
 */
export function evaluateTeacherFieldEditability(params: {
  assessment?: Pick<
    AssessmentRecord,
    'status' | 'classId' | 'subjectId' | 'studentId' | 'sessionId' | 'termId' | 'lockedByClassSubmissionAt'
  >;
  classWorkflow?: ClassWorkflowRecord;
  corrections?: ResultCorrectionRequest[];
  sessionId: string;
  termId: string;
  classId: string;
  subjectId: string;
  studentId: string;
  field: 'ca1' | 'ca2' | 'exam';
  canEnterCa: boolean;
  canEnterExam: boolean;
  hasFinalizedReportCard?: boolean;
}): { editable: boolean; reason?: string; isCorrectionReopen?: boolean; isPreVerificationEdit?: boolean; correctionId?: string } {
  const {
    assessment,
    classWorkflow,
    corrections,
    sessionId,
    termId,
    classId,
    subjectId,
    studentId,
    field,
    canEnterCa,
    canEnterExam,
    hasFinalizedReportCard,
  } = params;

  const hasPerm = field === 'exam' ? canEnterExam : canEnterCa;
  if (!hasPerm) {
    return {
      editable: false,
      reason: field === 'exam' ? 'No exam entry permission.' : 'No CA entry permission.',
    };
  }

  // Hard permanent lock once approved or issued (NO ordinary post-issuance editing)
  if (
    hasFinalizedReportCard ||
    assessment?.status === 'Approved' ||
    assessment?.status === 'Report Card Generated' ||
    assessment?.status === 'Published' ||
    classWorkflow?.status === 'Approved' ||
    classWorkflow?.status === 'Ready for Publication' ||
    classWorkflow?.status === 'Published'
  ) {
    return {
      editable: false,
      reason: 'Locked after Exam Officer approval/issuance. Use Corrections for authorized changes.',
    };
  }

  // Check if an explicit Exam Officer correction request reopens this exact field
  const activeCorr = getActiveCorrectionForAssessment({
    corrections,
    sessionId,
    termId,
    classId,
    subjectId,
    studentId,
  });
  if (activeCorr && activeCorr.field === field) {
    return {
      editable: true,
      isCorrectionReopen: true,
      correctionId: activeCorr.id,
      reason: `Reopened for Exam Officer correction (${field.toUpperCase()}): ${activeCorr.reason}`,
    };
  }

  // Lock once Exam Officer has verified the record or started verification
  if (assessment?.status === 'Verified' || classWorkflow?.status === 'Verified') {
    return {
      editable: false,
      reason: activeCorr
        ? `Locked after verification. Only ${activeCorr.field.toUpperCase()} is reopened for correction.`
        : 'Locked after Exam Officer verification. Request changes via Corrections.',
    };
  }

  const classSubmitted = Boolean(classWorkflow?.submittedAt);
  const subjectSubmittedInClass = Boolean(
    assessment?.lockedByClassSubmissionAt ||
      (classSubmitted && classWorkflow?.submittedSubjectIds?.includes(subjectId))
  );
  const isOutstandingSubject = Boolean(
    classSubmitted && classWorkflow?.outstandingSubjectIds?.includes(subjectId)
  );

  // Outstanding subject after partial submission remains editable for supplementary submission
  if (isOutstandingSubject) {
    return { editable: true };
  }

  // IMPORTANT EDITING EXCEPTION: Class Master submitted and class is AWAITING VERIFICATION
  if (subjectSubmittedInClass && isClassAwaitingVerification(classWorkflow)) {
    return {
      editable: true,
      isPreVerificationEdit: true,
      reason: 'Class is awaiting Exam Officer verification — your edits will be audit-logged.',
    };
  }

  // If class is actively Under Verification (Exam Officer reviewing) and not reopened for this field
  if (subjectSubmittedInClass) {
    return {
      editable: false,
      reason: activeCorr
        ? `Locked during verification. Only ${activeCorr.field.toUpperCase()} is reopened for correction.`
        : 'Locked while Exam Officer is verifying this class.',
    };
  }

  // Before class submission: editable & resubmittable
  return { editable: true };
}

export function isSubjectLockedForTeacher(params: {
  classWorkflow?: ClassWorkflowRecord;
  subjectId: string;
  corrections?: ResultCorrectionRequest[];
  sessionId: string;
  termId: string;
  classId: string;
}): { locked: boolean; reason?: string; hasReopenedField: boolean; awaitingVerificationEditable?: boolean } {
  const { classWorkflow, subjectId, corrections, sessionId, termId, classId } = params;
  if (!classWorkflow) {
    return { locked: false, hasReopenedField: false };
  }
  if (
    classWorkflow.status === 'Approved' ||
    classWorkflow.status === 'Ready for Publication' ||
    classWorkflow.status === 'Published'
  ) {
    const label = classWorkflow.status === 'Published' ? 'Issued' : classWorkflow.status;
    return {
      locked: true,
      hasReopenedField: false,
      reason: `Class results are ${label} and locked. Use Corrections for authorized changes.`,
    };
  }
  const hasReopenedField = Boolean(
    corrections?.some(
      (c) =>
        c.sessionId === sessionId &&
        c.termId === termId &&
        c.classId === classId &&
        c.subjectId === subjectId &&
        Boolean(c.isExamOfficerInitiated) &&
        (c.status === 'Correction Requested' || c.status === 'Returned to Teacher')
    )
  );
  if (classWorkflow.status === 'Verified') {
    return {
      locked: !hasReopenedField,
      hasReopenedField,
      reason: hasReopenedField
        ? 'Only the specific student score approved by the Exam Officer is unlocked for correction.'
        : 'Locked after Exam Officer verification. Request changes through Corrections.',
    };
  }
  if (
    classWorkflow.submittedAt &&
    classWorkflow.submittedSubjectIds.includes(subjectId) &&
    !classWorkflow.outstandingSubjectIds.includes(subjectId)
  ) {
    if (isClassAwaitingVerification(classWorkflow)) {
      return {
        locked: false,
        hasReopenedField,
        awaitingVerificationEditable: true,
        reason:
          'Awaiting Exam Officer verification. You may still edit your assigned subject scores before verification begins (changes are audit-logged).',
      };
    }
    return {
      locked: !hasReopenedField,
      hasReopenedField,
      reason: hasReopenedField
        ? 'Only the specific student score requested by the Exam Officer is unlocked for correction.'
        : 'Locked while Exam Officer is verifying this subject.',
    };
  }
  return { locked: false, hasReopenedField };
}

/**
 * Enforces private, role-based visibility of Correction requests and history.
 * - Exam Officer (handle/authorize corrections or verify results): full authorized school queue
 * - Principal (read-only monitoring via view_audit_logs): school-wide read-only monitoring
 * - Class Master: ONLY assigned class(es) or own created requests
 * - Subject Teacher: ONLY own created requests, assigned responsibleTeacherUid, or active assigned (class, subject)
 */
export function filterCorrectionsForActor(params: {
  corrections: ResultCorrectionRequest[];
  actor: Pick<SchoolMember, 'uid' | 'roleTemplates' | 'permissions' | 'classMasterClassIds' | 'assignedSubjectAssignments'>;
  classes: SchoolClass[];
  subjectAssignments?: SchoolDataset['subjectAssignments'];
}): ResultCorrectionRequest[] {
  const { corrections, actor, classes, subjectAssignments = [] } = params;
  const perms = new Set(actor.permissions ?? []);
  const roles = new Set(actor.roleTemplates ?? []);

  const canSeeAll =
    perms.has('handle_corrections') ||
    perms.has('authorize_corrections') ||
    perms.has('verify_results') ||
    perms.has('view_audit_logs') ||
    roles.has('exam_officer') ||
    roles.has('principal') ||
    roles.has('school_admin');

  if (canSeeAll) {
    return corrections;
  }

  const classMasterIds = new Set<string>([
    ...(actor.classMasterClassIds ?? []),
    ...classes.filter((c) => c.classMasterUid === actor.uid).map((c) => c.id),
  ]);

  const assignedSubjectKeys = new Set<string>();
  for (const a of actor.assignedSubjectAssignments ?? []) {
    assignedSubjectKeys.add(`${a.classId}__${a.subjectId}`);
  }
  for (const a of subjectAssignments) {
    if (a.teacherUid === actor.uid && a.isActive) {
      assignedSubjectKeys.add(`${a.classId}__${a.subjectId}`);
    }
  }

  return corrections.filter((c) => {
    if (c.requestedByUid === actor.uid) return true;
    if (c.responsibleTeacherUid === actor.uid) return true;
    if (classMasterIds.has(c.classId)) return true;
    if (assignedSubjectKeys.has(`${c.classId}__${c.subjectId}`)) return true;
    return false;
  });
}

export interface SubjectTeacherDashboardRow {
  sn: number;
  classId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  studentCount: number;
  completeCount: number;
  submittedCount: number;
  draftCount: number;
  returnedCount: number;
  verifiedCount: number;
  approvedCount: number;
  publishedCount: number;
  submissionStatus: SubjectWorkflowStatus;
  lastUpdated: string | null;
  isLocked: boolean;
  isSupplementary: boolean;
  hasActiveCorrection: boolean;
}

export function buildSubjectTeacherDashboardRows(params: {
  dataset: SchoolDataset;
  actor: SchoolMember;
  sessionId?: string;
  termId?: string;
}): {
  rows: SubjectTeacherDashboardRow[];
  summary: {
    assignedSubjects: number;
    pendingEntry: number;
    drafts: number;
    submitted: number;
    returned: number;
    correctionRequests: number;
    lockedSubjects: number;
  };
} {
  const { dataset, actor } = params;
  const sessionId = params.sessionId ?? dataset.school.activeSessionId;
  const termId = params.termId ?? dataset.school.activeTermId;
  const assignments = getEffectiveTeacherAssignments(dataset, actor);
  const seen = new Set<string>();

  const rows: SubjectTeacherDashboardRow[] = [];
  for (const asg of assignments) {
    const key = `${asg.classId}__${asg.subjectId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const cls = dataset.classes.find((c) => c.id === asg.classId && c.isActive !== false && !c.isArchived);
    const sub = dataset.subjects.find((s) => s.id === asg.subjectId && s.isActive !== false);
    if (!cls || !sub || !cls.subjectIds.includes(sub.id)) continue;

    const students = dataset.students.filter(
      (s) => s.schoolId === dataset.school.id && s.classId === cls.id && s.status === 'Active'
    );
    const stuIds = new Set(students.map((s) => s.id));
    const recs = dataset.assessments.filter(
      (a) =>
        a.schoolId === dataset.school.id &&
        matchesAcademicPeriod(a, sessionId, termId) &&
        a.classId === cls.id &&
        a.subjectId === sub.id &&
        stuIds.has(a.studentId)
    );
    const cw = findClassWorkflow(dataset.classWorkflows, sessionId, termId, cls.id);
    const lockInfo = isSubjectLockedForTeacher({
      classWorkflow: cw,
      subjectId: sub.id,
      corrections: dataset.corrections,
      sessionId,
      termId,
      classId: cls.id,
    });
    const isSupplementary = Boolean(
      cw?.submittedAt &&
        (cw.outstandingSubjectIds.includes(sub.id) ||
          cw.supplementarySubmissions?.some((ss) => ss.subjectId === sub.id))
    );

    const completeCount = recs.filter(
      (r) => r.ca1 !== null && r.ca2 !== null && r.exam !== null
    ).length;
    const draftCount = recs.filter((r) => r.status === 'Draft').length;
    const returnedCount = recs.filter((r) => r.status === 'Returned for correction').length;
    const submittedCount = recs.filter((r) =>
      ['Submitted', 'Resubmitted', 'Verified', 'Approved', 'Report Card Generated', 'Published'].includes(
        r.status
      )
    ).length;
    const verifiedCount = recs.filter((r) => r.status === 'Verified').length;
    const approvedCount = recs.filter((r) =>
      ['Approved', 'Report Card Generated'].includes(r.status)
    ).length;
    const publishedCount = recs.filter((r) => r.status === 'Published').length;
    const totalStudents = students.length;

    let submissionStatus: SubjectWorkflowStatus = 'Draft';
    if (lockInfo.hasReopenedField) {
      submissionStatus = 'Correction Requested';
    } else if (totalStudents > 0 && publishedCount === totalStudents) {
      submissionStatus = 'Published';
    } else if (totalStudents > 0 && approvedCount + publishedCount === totalStudents) {
      submissionStatus = 'Approved';
    } else if (totalStudents > 0 && verifiedCount + approvedCount + publishedCount === totalStudents) {
      submissionStatus = 'Verified';
    } else if (returnedCount > 0) {
      submissionStatus = 'Returned to Teacher';
    } else if (cw?.status === 'Under Verification' && cw.submittedSubjectIds.includes(sub.id)) {
      submissionStatus = 'Under Verification';
    } else if (
      cw?.supplementarySubmissions?.some((ss) => ss.subjectId === sub.id) &&
      !cw.submittedSubjectIds.includes(sub.id)
    ) {
      submissionStatus = 'Supplementary Submission';
    } else if (cw?.submittedAt && cw.submittedSubjectIds.includes(sub.id)) {
      submissionStatus = 'Submitted to Exam Officer';
    } else if (totalStudents > 0 && submittedCount === totalStudents) {
      submissionStatus = isSupplementary ? 'Supplementary Submission' : 'Submitted to Class Master';
    } else if (cw?.submittedAt && cw.outstandingSubjectIds.includes(sub.id) && recs.length === 0) {
      submissionStatus = 'Outstanding Subject';
    } else {
      submissionStatus = 'Draft';
    }

    const lastUpdated =
      recs
        .map((r) => r.submittedAt || r.updatedAt)
        .filter(Boolean)
        .sort()
        .reverse()[0] ?? null;

    rows.push({
      sn: rows.length + 1,
      classId: cls.id,
      className: formatClassFullLabel(cls.name, cls.arm, cls.departmentCode),
      subjectId: sub.id,
      subjectCode: sub.code,
      subjectName: sub.name,
      studentCount: totalStudents,
      completeCount,
      submittedCount,
      draftCount,
      returnedCount,
      verifiedCount,
      approvedCount,
      publishedCount,
      submissionStatus,
      lastUpdated,
      isLocked: lockInfo.locked,
      isSupplementary,
      hasActiveCorrection: lockInfo.hasReopenedField,
    });
  }

  rows.sort((a, b) => {
    const cCmp = a.className.localeCompare(b.className, undefined, { sensitivity: 'base' });
    return cCmp !== 0 ? cCmp : a.subjectName.localeCompare(b.subjectName, undefined, { sensitivity: 'base' });
  });
  rows.forEach((r, idx) => {
    r.sn = idx + 1;
  });

  const summary = {
    assignedSubjects: rows.length,
    pendingEntry: rows.filter((r) => r.completeCount < r.studentCount).length,
    drafts: rows.filter((r) => r.submissionStatus === 'Draft' || r.submissionStatus === 'Outstanding Subject').length,
    submitted: rows.filter((r) =>
      [
        'Submitted to Class Master',
        'Submitted to Exam Officer',
        'Supplementary Submission',
        'Under Verification',
        'Verified',
        'Approved',
        'Published',
      ].includes(r.submissionStatus)
    ).length,
    returned: rows.filter((r) => r.submissionStatus === 'Returned to Teacher').length,
    correctionRequests: rows.filter((r) => r.hasActiveCorrection).length,
    lockedSubjects: rows.filter((r) => r.isLocked).length,
  };

  return { rows, summary };
}

export interface ClassMasterSubjectRow {
  sn: number;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  teacherNames: string[];
  teacherUids: string[];
  studentCount: number;
  completeCount: number;
  draftCount: number;
  submittedCount: number;
  returnedCount: number;
  verifiedCount: number;
  approvedCount: number;
  publishedCount: number;
  submissionStatus: SubjectWorkflowStatus;
  isCompleteAndSubmitted: boolean;
  isLocked: boolean;
  isOutstanding: boolean;
  isSupplementary: boolean;
  isForwardedToExamOfficer: boolean;
  hasActiveCorrection: boolean;
  lastUpdated: string | null;
}

export function buildClassMasterSubjectRows(params: {
  dataset: SchoolDataset;
  schoolClass: SchoolClass;
  sessionId?: string;
  termId?: string;
}): ClassMasterSubjectRow[] {
  const { dataset, schoolClass } = params;
  const sessionId = params.sessionId ?? dataset.school.activeSessionId;
  const termId = params.termId ?? dataset.school.activeTermId;
  const cw = findClassWorkflow(dataset.classWorkflows, sessionId, termId, schoolClass.id);

  const students = dataset.students.filter(
    (s) => s.schoolId === dataset.school.id && s.classId === schoolClass.id && s.status === 'Active'
  );
  const stuIds = new Set(students.map((s) => s.id));
  const studentCount = students.length;

  const approvedSubjects = dataset.subjects
    .filter((s) => schoolClass.subjectIds.includes(s.id) && s.isActive !== false)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  return approvedSubjects.map((sub, idx) => {
    const activeAssignments = (dataset.subjectAssignments ?? []).filter(
      (a) =>
        a.schoolId === dataset.school.id &&
        a.classId === schoolClass.id &&
        a.subjectId === sub.id &&
        a.isActive
    );
    const teacherMap = new Map<string, string>();
    for (const a of activeAssignments) {
      teacherMap.set(a.teacherUid, a.teacherName);
    }
    if (teacherMap.size === 0) {
      for (const m of dataset.members) {
        if (
          m.status === 'Active' &&
          m.assignedSubjectAssignments?.some(
            (sa) => sa.classId === schoolClass.id && sa.subjectId === sub.id
          )
        ) {
          teacherMap.set(m.uid, m.displayName);
        }
      }
    }

    const recs = dataset.assessments.filter(
      (a) =>
        a.schoolId === dataset.school.id &&
        matchesAcademicPeriod(a, sessionId, termId) &&
        a.classId === schoolClass.id &&
        a.subjectId === sub.id &&
        stuIds.has(a.studentId)
    );
    const completeCount = recs.filter(
      (r) => r.ca1 !== null && r.ca2 !== null && r.exam !== null
    ).length;
    const draftCount = recs.filter((r) => r.status === 'Draft').length;
    const returnedCount = recs.filter((r) => r.status === 'Returned for correction').length;
    const submittedCount = recs.filter((r) =>
      ['Submitted', 'Resubmitted', 'Verified', 'Approved', 'Report Card Generated', 'Published'].includes(
        r.status
      )
    ).length;
    const verifiedCount = recs.filter((r) => r.status === 'Verified').length;
    const approvedCount = recs.filter((r) =>
      ['Approved', 'Report Card Generated'].includes(r.status)
    ).length;
    const publishedCount = recs.filter((r) => r.status === 'Published').length;

    const isCompleteAndSubmitted = studentCount > 0 && completeCount === studentCount && submittedCount === studentCount;
    const isForwardedToExamOfficer = Boolean(cw?.submittedAt && cw.submittedSubjectIds.includes(sub.id));
    const isOutstanding = Boolean(
      (cw?.submittedAt && cw.outstandingSubjectIds.includes(sub.id)) ||
        (!isCompleteAndSubmitted && !isForwardedToExamOfficer)
    );
    const isSupplementaryRecord = Boolean(
      cw?.supplementarySubmissions?.some((ss) => ss.subjectId === sub.id)
    );
    const isSupplementary = Boolean(
      cw?.submittedAt && (isSupplementaryRecord || (cw.outstandingSubjectIds.includes(sub.id) && isCompleteAndSubmitted))
    );
    const isLocked = Boolean(
      isForwardedToExamOfficer ||
        cw?.status === 'Approved' ||
        cw?.status === 'Ready for Publication' ||
        cw?.status === 'Published'
    );
    const hasActiveCorrection = Boolean(
      dataset.corrections.some(
        (c) =>
          c.schoolId === dataset.school.id &&
          matchesAcademicPeriod(c, sessionId, termId) &&
          c.classId === schoolClass.id &&
          c.subjectId === sub.id &&
          isUnresolvedCorrection(c)
      )
    );

    let submissionStatus: SubjectWorkflowStatus = 'Draft';
    if (studentCount > 0 && publishedCount === studentCount) {
      submissionStatus = 'Published';
    } else if (studentCount > 0 && approvedCount + publishedCount === studentCount) {
      submissionStatus = 'Approved';
    } else if (hasActiveCorrection) {
      submissionStatus = 'Correction Requested';
    } else if (studentCount > 0 && verifiedCount + approvedCount + publishedCount === studentCount) {
      submissionStatus = 'Verified';
    } else if (returnedCount > 0) {
      submissionStatus = 'Returned to Teacher';
    } else if (cw?.status === 'Under Verification' && isForwardedToExamOfficer) {
      submissionStatus = 'Under Verification';
    } else if (isSupplementaryRecord && !isForwardedToExamOfficer) {
      submissionStatus = 'Supplementary Submission';
    } else if (isForwardedToExamOfficer) {
      submissionStatus = 'Submitted to Exam Officer';
    } else if (isCompleteAndSubmitted) {
      submissionStatus = isSupplementary ? 'Supplementary Submission' : 'Ready for Class Submission';
    } else if (cw?.submittedAt && cw.outstandingSubjectIds.includes(sub.id)) {
      submissionStatus = 'Outstanding Subject';
    } else if (draftCount > 0 || recs.length > 0) {
      submissionStatus = 'Draft';
    } else {
      submissionStatus = 'Outstanding Subject';
    }

    const lastUpdated =
      recs
        .map((r) => r.submittedAt || r.updatedAt)
        .filter(Boolean)
        .sort()
        .reverse()[0] ?? null;

    return {
      sn: idx + 1,
      subjectId: sub.id,
      subjectCode: sub.code,
      subjectName: sub.name,
      teacherNames: Array.from(teacherMap.values()),
      teacherUids: Array.from(teacherMap.keys()),
      studentCount,
      completeCount,
      draftCount,
      submittedCount,
      returnedCount,
      verifiedCount,
      approvedCount,
      publishedCount,
      submissionStatus,
      isCompleteAndSubmitted,
      isLocked,
      isOutstanding,
      isSupplementary,
      isForwardedToExamOfficer,
      hasActiveCorrection,
      lastUpdated,
    };
  });
}

export function evaluateClassSubmissionReadiness(
  subjectRows: ClassMasterSubjectRow[]
): {
  canSubmit: boolean;
  isPartial: boolean;
  submittedSubjectIds: string[];
  outstandingSubjectIds: string[];
  readyToForwardIds: string[];
  reason?: string;
} {
  if (subjectRows.length === 0) {
    return {
      canSubmit: false,
      isPartial: false,
      submittedSubjectIds: [],
      outstandingSubjectIds: [],
      readyToForwardIds: [],
      reason: 'No approved subjects are assigned to this class yet.',
    };
  }
  const alreadyForwardedIds = subjectRows
    .filter((r) => r.isForwardedToExamOfficer)
    .map((r) => r.subjectId);
  const readyToForwardIds = subjectRows
    .filter((r) => r.isCompleteAndSubmitted && !r.isForwardedToExamOfficer)
    .map((r) => r.subjectId);
  const submittedSubjectIds = Array.from(new Set([...alreadyForwardedIds, ...readyToForwardIds]));
  const outstandingSubjectIds = subjectRows
    .filter((r) => !submittedSubjectIds.includes(r.subjectId))
    .map((r) => r.subjectId);

  if (readyToForwardIds.length === 0) {
    return {
      canSubmit: false,
      isPartial: outstandingSubjectIds.length > 0,
      submittedSubjectIds,
      outstandingSubjectIds,
      readyToForwardIds,
      reason:
        outstandingSubjectIds.length > 0
          ? 'No newly submitted subjects are ready to forward to the Exam Officer yet.'
          : 'All required subjects have already been submitted to the Exam Officer.',
    };
  }

  return {
    canSubmit: true,
    isPartial: outstandingSubjectIds.length > 0,
    submittedSubjectIds,
    outstandingSubjectIds,
    readyToForwardIds,
  };
}

export interface SchoolExamControlRow {
  sn: number;
  classId: string;
  className: string;
  studentCount: number;
  requiredSubjectsCount: number;
  submittedSubjectsCount: number;
  outstandingSubjectsCount: number;
  outstandingSubjectNames: string[];
  classSubmissionStatus: ClassWorkflowStatus;
  verificationStatus: ClassWorkflowStatus;
  isPartial: boolean;
  hasSupplementary: boolean;
  unresolvedCorrectionsCount: number;
  canVerify: boolean;
  canApprove: boolean;
  canPublish: boolean;
  workflowRecord?: ClassWorkflowRecord;
  subjectRows: ClassMasterSubjectRow[];
}

export function buildSchoolExamControlRows(params: {
  dataset: SchoolDataset;
  sessionId?: string;
  termId?: string;
}): SchoolExamControlRow[] {
  const { dataset } = params;
  const sessionId = params.sessionId ?? dataset.school.activeSessionId;
  const termId = params.termId ?? dataset.school.activeTermId;

  const activeClasses = dataset.classes
    .filter((c) => c.schoolId === dataset.school.id && c.isActive !== false && !c.isArchived)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  return activeClasses.map((cls, idx) => {
    const cw = findClassWorkflow(dataset.classWorkflows, sessionId, termId, cls.id);
    const subjectRows = buildClassMasterSubjectRows({
      dataset,
      schoolClass: cls,
      sessionId,
      termId,
    });
    const studentCount = dataset.students.filter(
      (s) => s.schoolId === dataset.school.id && s.classId === cls.id && s.status === 'Active'
    ).length;

    const requiredSubjectsCount = subjectRows.length;
    const submittedRows = subjectRows.filter(
      (r) => r.isForwardedToExamOfficer || r.isCompleteAndSubmitted
    );
    const submittedSubjectsCount = submittedRows.length;
    const outstandingRows = subjectRows.filter(
      (r) => !r.isForwardedToExamOfficer && !r.isCompleteAndSubmitted
    );
    const outstandingSubjectsCount = outstandingRows.length;

    const unresolvedCorrectionsCount = dataset.corrections.filter(
      (c) =>
        c.schoolId === dataset.school.id &&
        matchesAcademicPeriod(c, sessionId, termId) &&
        c.classId === cls.id &&
        isUnresolvedCorrection(c)
    ).length;

    const hasSupplementary = Boolean(
      (cw?.supplementarySubmissions?.length ?? 0) > 0 ||
        subjectRows.some((r) => r.isSupplementary)
    );

    const allPublished =
      requiredSubjectsCount > 0 &&
      studentCount > 0 &&
      (cw?.status === 'Published' ||
        subjectRows.every((r) => r.publishedCount === studentCount));
    const allApproved =
      requiredSubjectsCount > 0 &&
      studentCount > 0 &&
      !allPublished &&
      (cw?.status === 'Approved' ||
        cw?.status === 'Ready for Publication' ||
        subjectRows.every((r) => r.approvedCount + r.publishedCount === studentCount));
    const allVerified =
      requiredSubjectsCount > 0 &&
      studentCount > 0 &&
      !allPublished &&
      !allApproved &&
      (cw?.status === 'Verified' ||
        subjectRows.every((r) => r.verifiedCount + r.approvedCount + r.publishedCount === studentCount));

    const isPartial = Boolean(
      cw?.isPartial && outstandingSubjectsCount > 0
    );

    let classSubmissionStatus: ClassWorkflowStatus = 'Awaiting Submission';
    if (allPublished) {
      classSubmissionStatus = 'Published';
    } else if (allApproved) {
      classSubmissionStatus = 'Ready for Publication';
    } else if (unresolvedCorrectionsCount > 0) {
      classSubmissionStatus = 'Correction Requested';
    } else if (isPartial) {
      classSubmissionStatus = 'Partially Submitted';
    } else if (hasSupplementary && outstandingSubjectsCount === 0 && cw?.submittedAt) {
      classSubmissionStatus = 'Supplementary Submissions';
    } else if (requiredSubjectsCount > 0 && outstandingSubjectsCount === 0 && cw?.submittedAt) {
      classSubmissionStatus = 'Submitted to Exam Officer';
    } else if (submittedSubjectsCount > 0 && outstandingSubjectsCount > 0 && !cw?.submittedAt) {
      classSubmissionStatus = 'Draft';
    } else if (requiredSubjectsCount > 0 && outstandingSubjectsCount === 0 && !cw?.submittedAt) {
      classSubmissionStatus = 'Ready for Verification';
    }

    let verificationStatus: ClassWorkflowStatus = 'Awaiting Submission';
    if (allPublished) {
      verificationStatus = 'Published';
    } else if (allApproved) {
      verificationStatus = 'Approved';
    } else if (allVerified) {
      verificationStatus = 'Verified';
    } else if (unresolvedCorrectionsCount > 0) {
      verificationStatus = 'Correction Requested';
    } else if (cw?.status === 'Under Verification') {
      verificationStatus = 'Under Verification';
    } else if (isPartial) {
      verificationStatus = 'Partially Submitted';
    } else if (requiredSubjectsCount > 0 && outstandingSubjectsCount === 0 && submittedSubjectsCount === requiredSubjectsCount) {
      verificationStatus = 'Ready for Verification';
    } else if (cw?.submittedAt) {
      verificationStatus = 'Under Verification';
    }

    const canVerify =
      !allPublished &&
      !allApproved &&
      !allVerified &&
      requiredSubjectsCount > 0 &&
      studentCount > 0 &&
      outstandingSubjectsCount === 0 &&
      unresolvedCorrectionsCount === 0;

    const canApprove =
      !allPublished &&
      !allApproved &&
      allVerified &&
      outstandingSubjectsCount === 0 &&
      unresolvedCorrectionsCount === 0;

    const hasUnpublishedCards = dataset.reportCards.some(
      (rc) =>
        rc.schoolId === dataset.school.id &&
        matchesAcademicPeriod(rc, sessionId, termId) &&
        rc.classId === cls.id &&
        (rc.status === 'Approved' || rc.status === 'Report Card Generated')
    );

    const canPublish =
      !allPublished && (allApproved || hasUnpublishedCards) && unresolvedCorrectionsCount === 0;

    return {
      sn: idx + 1,
      classId: cls.id,
      className: formatClassFullLabel(cls.name, cls.arm, cls.departmentCode),
      studentCount,
      requiredSubjectsCount,
      submittedSubjectsCount,
      outstandingSubjectsCount,
      outstandingSubjectNames: outstandingRows.map((r) => `${r.subjectCode} | ${r.subjectName}`),
      classSubmissionStatus,
      verificationStatus,
      isPartial,
      hasSupplementary,
      unresolvedCorrectionsCount,
      canVerify,
      canApprove,
      canPublish,
      workflowRecord: cw,
      subjectRows,
    };
  });
}

export function computeSchoolExamControlSummary(rows: SchoolExamControlRow[]) {
  return {
    totalClasses: rows.length,
    awaitingSubmission: rows.filter(
      (r) =>
        r.classSubmissionStatus === 'Awaiting Submission' ||
        r.classSubmissionStatus === 'Draft'
    ).length,
    partiallySubmitted: rows.filter((r) => r.classSubmissionStatus === 'Partially Submitted').length,
    readyForVerification: rows.filter((r) => r.verificationStatus === 'Ready for Verification').length,
    underVerification: rows.filter((r) => r.verificationStatus === 'Under Verification').length,
    correctionRequested: rows.filter((r) => r.unresolvedCorrectionsCount > 0).length,
    supplementarySubmissions: rows.filter((r) => r.hasSupplementary).length,
    verified: rows.filter((r) => r.verificationStatus === 'Verified').length,
    approved: rows.filter(
      (r) => r.verificationStatus === 'Approved' || r.classSubmissionStatus === 'Ready for Publication'
    ).length,
    readyForPublication: rows.filter((r) => r.canPublish).length,
    published: rows.filter((r) => r.verificationStatus === 'Published').length,
  };
}

export function evaluateClassVerificationGate(
  row: SchoolExamControlRow
): { allowed: boolean; reason?: string } {
  if (row.verificationStatus === 'Published') {
    return { allowed: false, reason: 'This class has already been issued and locked.' };
  }
  if (row.verificationStatus === 'Approved') {
    return { allowed: false, reason: 'This class has already received final approval.' };
  }
  if (row.requiredSubjectsCount === 0) {
    return { allowed: false, reason: 'No approved subjects are assigned to this class.' };
  }
  if (row.studentCount === 0) {
    return { allowed: false, reason: 'No active students are registered in this class.' };
  }
  if (row.outstandingSubjectsCount > 0) {
    return {
      allowed: false,
      reason: `Cannot complete verification while ${row.outstandingSubjectsCount} subject(s) remain outstanding: ${row.outstandingSubjectNames.slice(0, 3).join(', ')}.`,
    };
  }
  if (row.unresolvedCorrectionsCount > 0) {
    return {
      allowed: false,
      reason: `Cannot verify while ${row.unresolvedCorrectionsCount} correction request(s) remain unresolved.`,
    };
  }
  return { allowed: true };
}

export function evaluateClassApprovalGate(
  row: SchoolExamControlRow
): { allowed: boolean; reason?: string } {
  if (row.verificationStatus === 'Published') {
    return { allowed: false, reason: 'This class is already issued and permanently locked.' };
  }
  if (row.verificationStatus === 'Approved') {
    return { allowed: false, reason: 'This class has already been approved.' };
  }
  if (row.outstandingSubjectsCount > 0) {
    return {
      allowed: false,
      reason: `Cannot approve a partial class. ${row.outstandingSubjectsCount} subject(s) are still outstanding.`,
    };
  }
  if (row.unresolvedCorrectionsCount > 0) {
    return {
      allowed: false,
      reason: `Cannot approve while ${row.unresolvedCorrectionsCount} correction request(s) remain unresolved.`,
    };
  }
  if (row.verificationStatus !== 'Verified') {
    return {
      allowed: false,
      reason: 'Complete Exam Officer verification first before granting final class approval.',
    };
  }
  return { allowed: true };
}

export function validateBulkPublicationSelection(
  rows: SchoolExamControlRow[],
  selectedClassIds: string[]
): {
  eligible: SchoolExamControlRow[];
  rejected: Array<{ classId: string; className: string; reason: string }>;
  totalStudents: number;
} {
  const uniqueIds = Array.from(new Set(selectedClassIds));
  const eligible: SchoolExamControlRow[] = [];
  const rejected: Array<{ classId: string; className: string; reason: string }> = [];

  for (const cid of uniqueIds) {
    const row = rows.find((r) => r.classId === cid);
    if (!row) {
      rejected.push({ classId: cid, className: cid, reason: 'Class not found in active session/term.' });
      continue;
    }
    if (row.verificationStatus === 'Published') {
      rejected.push({ classId: cid, className: row.className, reason: 'Already issued (duplicate issuance prevented).' });
      continue;
    }
    if (row.unresolvedCorrectionsCount > 0) {
      rejected.push({ classId: cid, className: row.className, reason: `${row.unresolvedCorrectionsCount} unresolved correction(s).` });
      continue;
    }
    if (row.outstandingSubjectsCount > 0) {
      rejected.push({ classId: cid, className: row.className, reason: `${row.outstandingSubjectsCount} subject(s) still outstanding.` });
      continue;
    }
    if (!row.canPublish) {
      rejected.push({ classId: cid, className: row.className, reason: 'Not approved yet. Only approved classes may be issued.' });
      continue;
    }
    eligible.push(row);
  }

  return {
    eligible,
    rejected,
    totalStudents: eligible.reduce((sum, r) => sum + r.studentCount, 0),
  };
}

/**
 * Canonical display mapping for stored workflow/report-card status strings.
 * Keeps stored Firestore enum `'Published'` unchanged for backward compatibility
 * while displaying `'Issued'` / `'ISSUED'` everywhere in the UI.
 */
export function formatWorkflowStatusLabel(status: string): string {
  if (status === 'Published') return 'Issued';
  if (status === 'PUBLISHED') return 'ISSUED';
  if (status === 'Ready for Publication') return 'Ready to Issue';
  return status;
}

/**
 * Part H: Report Card Status Display — issued/published report cards display
 * `'Approved'` (`APPROVED` on the card) to match the QR verification badge.
 */
export function formatReportCardStatusLabel(status: AssessmentStatus): string {
  if (status === 'Published' || status === 'Approved' || status === 'Report Card Generated') {
    return 'Approved';
  }
  if (status === 'Verified') return 'Verified';
  return status;
}

/**
 * Part H: Resolve approving School Exam Officer identity from the actual approval record.
 * Never hardcodes or falls back to the currently logged-in user or Principal.
 */
export function resolveReportCardApprover(
  card: Pick<ReportCardSnapshot, 'approvedByName' | 'approvedAt' | 'verifiedByName' | 'verifiedAt' | 'status'>
): { approverName: string; designation: string; approvedDate: string | null } {
  const approverName = card.approvedByName?.trim() || card.verifiedByName?.trim() || 'Not Yet Approved';
  const rawDate = card.approvedAt || card.verifiedAt || null;
  let approvedDate: string | null = null;
  if (rawDate) {
    const parsed = new Date(rawDate);
    approvedDate = Number.isNaN(parsed.getTime())
      ? rawDate
      : parsed.toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
  }
  return {
    approverName,
    designation: 'School Exam Officer',
    approvedDate,
  };
}

/**
 * Formats the report-card approval footer statement in a single line, e.g.:
 * "APPROVED BY: Mal Isyaku Ibrahim Tofa | School Exam Officer | 25 Dec 2026"
 */
export function formatApprovedByLine(
  card: Pick<ReportCardSnapshot, 'approvedByName' | 'approvedAt' | 'verifiedByName' | 'verifiedAt' | 'status'>
): string {
  const approver = resolveReportCardApprover(card);
  const parts = [approver.approverName, approver.designation];
  if (approver.approvedDate) parts.push(approver.approvedDate);
  return `APPROVED BY: ${parts.join(' | ')}`;
}

/**
 * Returns the active Principal signature, ignoring Class Master signature records.
 */
export function findActivePrincipalSignature(
  signatures: SchoolDataset['signatures'] | undefined
) {
  return signatures?.find((s) => s.isActive && s.role !== 'class_master');
}

/**
 * Returns the active signature uploaded by a specific Class Master.
 */
export function findActiveClassMasterSignature(
  signatures: SchoolDataset['signatures'] | undefined,
  classMasterUid?: string
) {
  if (!classMasterUid) return undefined;
  return signatures?.find(
    (s) => s.isActive && s.role === 'class_master' && s.ownerUid === classMasterUid
  );
}

/**
 * Resolves the assigned Class Master's display name and active signature for a given class.
 */
export function resolveClassMasterSignatureForClass(
  dataset: Pick<SchoolDataset, 'classes' | 'members' | 'signatures'>,
  classId: string
): { uid?: string; name?: string; signatureVersionId?: string; signatureDataUrl?: string } {
  const cls = dataset.classes.find((c) => c.id === classId);
  const cmMember =
    (cls?.classMasterUid
      ? dataset.members.find((m) => m.uid === cls.classMasterUid)
      : undefined) ||
    dataset.members.find(
      (m) => m.status === 'Active' && (m.classMasterClassIds ?? []).includes(classId)
    );
  const sig = findActiveClassMasterSignature(dataset.signatures, cmMember?.uid);
  return {
    uid: cmMember?.uid,
    name: cmMember?.displayName?.trim() || undefined,
    signatureVersionId: sig?.id,
    signatureDataUrl: sig?.dataUrl,
  };
}

/**
 * Part L: Principal Staff Directory view-model builder with exact column data.
 */
export function buildStaffDirectoryRowMeta(
  dataset: SchoolDataset,
  member: SchoolMember
): {
  responsibilities: string;
  assignedClasses: string[];
  assignedSubjects: string[];
} {
  const effectiveAssignments = getEffectiveTeacherAssignments(dataset, member);
  const cmClassIds = Array.from(
    new Set([
      ...(member.classMasterClassIds ?? []),
      ...dataset.classes.filter((c) => c.classMasterUid === member.uid).map((c) => c.id),
    ])
  );
  const assignedClasses = cmClassIds
    .map((cid) => dataset.classes.find((c) => c.id === cid))
    .filter((c): c is SchoolClass => Boolean(c))
    .map((c) => formatClassFullLabel(c.name, c.arm, c.departmentCode));

  const assignedSubjects = Array.from(
    new Set(
      effectiveAssignments
        .map((a) => {
          const c = dataset.classes.find((cls) => cls.id === a.classId);
          const s = dataset.subjects.find((sub) => sub.id === a.subjectId);
          if (!s) return '';
          return c ? `${s.code} (${c.code || c.name})` : s.code;
        })
        .filter(Boolean)
    )
  );

  return {
    responsibilities: formatRoleTemplatesLabel(member.roleTemplates ?? []),
    assignedClasses,
    assignedSubjects,
  };
}
