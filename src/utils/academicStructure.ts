import type {
  AcademicArm,
  Department,
  SchoolClass,
  SchoolDataset,
  SchoolMember,
  SectionDepartment,
  Subject,
  SubjectTeacherAssignment,
} from '../types/smartreport';
import { compareByName, formatClassFullLabel } from './academicEngine';
import { formatRoleTemplatesLabel, ROLE_TEMPLATE_PERMISSIONS } from './permissions';

export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

export function normalizeName(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Deterministic ID matching Firestore security rules:
 * `${classId}__${subjectId}__${teacherUid}`
 */
export function makeSubjectAssignmentId(
  classId: string,
  subjectId: string,
  teacherUid: string
): string {
  return `${classId}__${subjectId}__${teacherUid}`;
}

export function isEntityActive(entity: { isActive?: boolean }): boolean {
  return entity.isActive !== false;
}

export function isDuplicateDepartment(
  departments: Department[],
  name: string,
  code: string,
  excludeId?: string
): { duplicate: boolean; field?: 'name' | 'code'; message?: string } {
  const n = normalizeName(name);
  const c = normalizeCode(code);
  for (const d of departments) {
    if (excludeId && d.id === excludeId) continue;
    if (normalizeCode(d.code) === c && c.length > 0) {
      return {
        duplicate: true,
        field: 'code',
        message: `Department abbreviation "${c}" is already used by "${d.name}".`,
      };
    }
    if (normalizeName(d.name) === n && n.length > 0) {
      return {
        duplicate: true,
        field: 'name',
        message: `Department name "${d.name}" already exists.`,
      };
    }
  }
  return { duplicate: false };
}

export function isDuplicateArm(
  arms: AcademicArm[],
  name: string,
  code: string,
  excludeId?: string
): { duplicate: boolean; field?: 'name' | 'code'; message?: string } {
  const n = normalizeName(name);
  const c = normalizeCode(code);
  for (const a of arms) {
    if (excludeId && a.id === excludeId) continue;
    if (normalizeCode(a.code) === c && c.length > 0) {
      return {
        duplicate: true,
        field: 'code',
        message: `Arm/Level abbreviation "${c}" is already used by "${a.name}".`,
      };
    }
    if (normalizeName(a.name) === n && n.length > 0) {
      return {
        duplicate: true,
        field: 'name',
        message: `Arm/Level "${a.name}" already exists. Reuse it across departments instead of duplicating.`,
      };
    }
  }
  return { duplicate: false };
}

export function isDuplicateSubject(
  subjects: Subject[],
  name: string,
  code: string,
  excludeId?: string
): { duplicate: boolean; field?: 'name' | 'code'; message?: string } {
  const n = normalizeName(name);
  const c = normalizeCode(code);
  for (const s of subjects) {
    if (excludeId && s.id === excludeId) continue;
    if (normalizeCode(s.code) === c && c.length > 0) {
      return {
        duplicate: true,
        field: 'code',
        message: `Subject code "${c}" is already registered for "${s.name}". Reuse the existing central catalogue entry.`,
      };
    }
    if (normalizeName(s.name) === n && n.length > 0) {
      return {
        duplicate: true,
        field: 'name',
        message: `Subject "${s.name}" (${s.code}) already exists in the central catalogue. Reuse it across classes instead of duplicating.`,
      };
    }
  }
  return { duplicate: false };
}

export function isDuplicateClass(
  classes: SchoolClass[],
  name: string,
  _code?: string,
  departmentId?: string,
  armId?: string,
  arm?: string,
  excludeId?: string,
  options?: {
    classLevel?: string;
    streamArm?: string;
    sectionDepartmentId?: string;
    allowSameLevelCode?: boolean;
  }
): { duplicate: boolean; message?: string; field?: 'code' | 'name' | 'arm' } {
  const n = normalizeName(name);
  const targetDeptKey = (departmentId ?? '').trim();
  const targetTrackKey = (options?.sectionDepartmentId ?? '').trim();
  const targetLevel = normalizeName(options?.classLevel ?? name);
  const targetStreamArm = normalizeName(options?.streamArm ?? '');

  for (const cls of classes) {
    if (excludeId && cls.id === excludeId) continue;
    if (cls.isArchived) continue;
    const clsDeptKey = (cls.departmentId ?? '').trim();
    const clsTrackKey = (cls.sectionDepartmentId ?? '').trim();
    // Same Section AND same nested Department is required for a conflict.
    // Abbreviations are NEVER globally unique and may be reused across Sections, Departments, or levels.
    if (clsDeptKey !== targetDeptKey || clsTrackKey !== targetTrackKey) continue;

    const clsLevel = normalizeName(cls.classLevel ?? cls.name);
    const clsStreamArm = normalizeName(cls.streamArm ?? '');
    const targetCode = normalizeCode(_code ?? '');
    const clsCode = normalizeCode(cls.code ?? '');
    const hasDistinctCode =
      targetCode.length > 0 && clsCode.length > 0 && targetCode !== clsCode;
    const hasDistinctArmTemplate = Boolean(armId && cls.armId && armId !== cls.armId);

    // Same ARM under the same Section/Department is allowed for distinct classes
    // (e.g. SAS1A vs SAS2A with distinct abbreviations or distinct level templates).
    if (hasDistinctCode || hasDistinctArmTemplate) continue;

    // If either record uses explicit streamArm/classLevel metadata, compare exact (Section, Department, Class Level, Arm).
    if (options?.classLevel !== undefined || cls.classLevel !== undefined || cls.streamArm !== undefined) {
      if (clsLevel === targetLevel && clsStreamArm === targetStreamArm) {
        return {
          duplicate: true,
          field: targetStreamArm ? 'arm' : 'name',
          message: targetStreamArm
            ? `Arm "${options?.streamArm ?? cls.streamArm}" already exists under "${options?.classLevel ?? cls.classLevel ?? cls.name}" in this Section/Department.`
            : `Class "${options?.classLevel ?? cls.classLevel ?? cls.name}" already exists in this Section/Department.`,
        };
      }
    }

    // Legacy fallback duplicate check (same section, same department, same arm template, same display name).
    const sameArm = armId
      ? cls.armId === armId
      : normalizeName(cls.arm ?? cls.level ?? '') === normalizeName(arm ?? '');
    if (normalizeName(cls.name) === n && sameArm && clsStreamArm === targetStreamArm) {
      return {
        duplicate: true,
        field: 'name',
        message: `A class named "${cls.name}" already exists for this Section and Department.`,
      };
    }
  }
  return { duplicate: false };
}

export interface HistoricalDependencyReport {
  hasDependencies: boolean;
  reasons: string[];
  classCount: number;
  studentCount: number;
  assessmentCount: number;
  reportCardCount: number;
  assignmentCount: number;
  examScheduleCount?: number;
  timetableCount?: number;
}

export function getHistoricalDependencies(
  dataset: Pick<
    SchoolDataset,
    'classes' | 'students' | 'assessments' | 'reportCards' | 'subjectAssignments'
  > &
    Partial<Pick<SchoolDataset, 'examSchedules' | 'timetables'>>,
  entityType: 'department' | 'arm' | 'class' | 'subject',
  entityId: string
): HistoricalDependencyReport {
  const reasons: string[] = [];
  let classCount = 0;
  let studentCount = 0;
  let assessmentCount = 0;
  let reportCardCount = 0;
  let assignmentCount = 0;
  let examScheduleCount = 0;
  let timetableCount = 0;

  if (entityType === 'department') {
    const linkedClasses = dataset.classes.filter((c) => c.departmentId === entityId);
    classCount = linkedClasses.length;
    if (classCount > 0) reasons.push(`${classCount} class(es) linked`);
    const clsIds = new Set(linkedClasses.map((c) => c.id));
    assessmentCount = dataset.assessments.filter((a) => clsIds.has(a.classId)).length;
    reportCardCount = dataset.reportCards.filter((rc) => clsIds.has(rc.classId)).length;
    if (assessmentCount > 0) reasons.push(`${assessmentCount} assessment record(s)`);
    if (reportCardCount > 0) reasons.push(`${reportCardCount} report card snapshot(s)`);
  } else if (entityType === 'arm') {
    const linkedClasses = dataset.classes.filter((c) => c.armId === entityId);
    classCount = linkedClasses.length;
    if (classCount > 0) reasons.push(`${classCount} class(es) using this arm`);
    const clsIds = new Set(linkedClasses.map((c) => c.id));
    assessmentCount = dataset.assessments.filter((a) => clsIds.has(a.classId)).length;
    reportCardCount = dataset.reportCards.filter((rc) => clsIds.has(rc.classId)).length;
    if (assessmentCount > 0) reasons.push(`${assessmentCount} assessment record(s)`);
    if (reportCardCount > 0) reasons.push(`${reportCardCount} report card snapshot(s)`);
  } else if (entityType === 'class') {
    studentCount = dataset.students.filter((s) => s.classId === entityId).length;
    assessmentCount = dataset.assessments.filter((a) => a.classId === entityId).length;
    reportCardCount = dataset.reportCards.filter((rc) => rc.classId === entityId).length;
    assignmentCount = dataset.subjectAssignments.filter((a) => a.classId === entityId).length;
    examScheduleCount = (dataset.examSchedules ?? []).filter((e) => e.classId === entityId).length;
    timetableCount = (dataset.timetables ?? []).filter((tt) =>
      tt.entries?.some((entry) => entry.classId === entityId)
    ).length;
    if (studentCount > 0) reasons.push(`${studentCount} student record(s)`);
    if (assessmentCount > 0) reasons.push(`${assessmentCount} assessment record(s)`);
    if (reportCardCount > 0) reasons.push(`${reportCardCount} report card snapshot(s)`);
    if (assignmentCount > 0) reasons.push(`${assignmentCount} subject assignment(s)`);
    if (examScheduleCount > 0) reasons.push(`${examScheduleCount} exam schedule(s)`);
    if (timetableCount > 0) reasons.push(`${timetableCount} timetable(s) referencing this class`);
  } else if (entityType === 'subject') {
    classCount = dataset.classes.filter((c) => c.subjectIds.includes(entityId)).length;
    assessmentCount = dataset.assessments.filter((a) => a.subjectId === entityId).length;
    reportCardCount = dataset.reportCards.filter((rc) =>
      rc.subjects.some((line) => line.subjectId === entityId)
    ).length;
    assignmentCount = dataset.subjectAssignments.filter((a) => a.subjectId === entityId).length;
    if (classCount > 0) reasons.push(`${classCount} class(es) studying this subject`);
    if (assessmentCount > 0) reasons.push(`${assessmentCount} assessment record(s)`);
    if (reportCardCount > 0) reasons.push(`${reportCardCount} report card snapshot(s)`);
    if (assignmentCount > 0) reasons.push(`${assignmentCount} teacher assignment(s)`);
  }

  return {
    hasDependencies: reasons.length > 0,
    reasons,
    classCount,
    studentCount,
    assessmentCount,
    reportCardCount,
    assignmentCount,
    examScheduleCount,
    timetableCount,
  };
}

export interface SafeClassArchivalPlan {
  impact: HistoricalDependencyReport;
  archivedClass: SchoolClass;
  updatedAssignments: SubjectTeacherAssignment[];
  updatedMembers: SchoolMember[];
  auditSummary: string;
}

/**
 * Plans safe archival/deactivation of an entire class without destroying any
 * student records, assessments, report cards, or historical references.
 */
export function planSafeClassArchival(
  dataset: Pick<
    SchoolDataset,
    'classes' | 'members' | 'students' | 'assessments' | 'reportCards' | 'subjectAssignments'
  > &
    Partial<Pick<SchoolDataset, 'examSchedules' | 'timetables'>>,
  classId: string,
  actor: { uid: string; displayName: string },
  reason: string,
  now = new Date().toISOString()
): SafeClassArchivalPlan | null {
  const target = dataset.classes.find((c) => c.id === classId);
  if (!target) return null;

  const impact = getHistoricalDependencies(dataset, 'class', classId);
  const trimmedReason = reason.trim() || 'Archived from All Classes management';

  const archivedClass: SchoolClass = {
    ...target,
    isActive: false,
    isArchived: true,
    archivedAt: now,
    archivedByUid: actor.uid,
    archivedByName: actor.displayName,
    archiveReason: trimmedReason,
    classMasterUid: undefined,
    updatedAt: now,
  };

  const updatedAssignments = dataset.subjectAssignments
    .filter((a) => a.classId === classId && a.isActive)
    .map((a) => ({
      ...a,
      isActive: false,
      revokedAt: now,
      revokedByUid: actor.uid,
      revokedByName: actor.displayName,
      revokeReason: `Class archived: ${trimmedReason}`,
      updatedAt: now,
    }));

  const updatedMembers = dataset.members
    .filter(
      (m) =>
        (m.classMasterClassIds ?? []).includes(classId) ||
        m.assignedClassIds.includes(classId)
    )
    .map((m) => ({
      ...m,
      classMasterClassIds: (m.classMasterClassIds ?? []).filter((id) => id !== classId),
      assignedClassIds: m.assignedClassIds.filter((id) => id !== classId),
      updatedAt: now,
    }));

  const summaryParts = [
    `Students preserved: ${impact.studentCount}`,
    `Assessments preserved: ${impact.assessmentCount}`,
    `Report cards preserved: ${impact.reportCardCount}`,
    `Subject assignments deactivated: ${updatedAssignments.length}`,
    `Timetables referencing class: ${impact.timetableCount ?? 0}`,
    `Exam schedules referencing class: ${impact.examScheduleCount ?? 0}`,
    `Reason: ${trimmedReason}`,
  ];

  return {
    impact,
    archivedClass,
    updatedAssignments,
    updatedMembers,
    auditSummary: summaryParts.join(' · '),
  };
}

export interface PermanentClassDeletionPlan {
  impact: HistoricalDependencyReport;
  targetClass: SchoolClass;
  updatedAssignments: SubjectTeacherAssignment[];
  updatedMembers: SchoolMember[];
  auditSummary: string;
}

/**
 * Plans permanent removal of a class record (rather than archiving) so the
 * class name/level/arm can be recreated cleanly, while preparing safe cleanup
 * of active subject assignments and staff member class links.
 */
export function planPermanentClassDeletion(
  dataset: Pick<
    SchoolDataset,
    'classes' | 'members' | 'students' | 'assessments' | 'reportCards' | 'subjectAssignments'
  > &
    Partial<Pick<SchoolDataset, 'examSchedules' | 'timetables'>>,
  classId: string,
  actor: { uid: string; displayName: string },
  reason: string,
  now = new Date().toISOString()
): PermanentClassDeletionPlan | null {
  const target = dataset.classes.find((c) => c.id === classId);
  if (!target) return null;

  const impact = getHistoricalDependencies(dataset, 'class', classId);
  const trimmedReason = reason.trim() || 'Permanently deleted from All Classes management';

  const updatedAssignments = dataset.subjectAssignments
    .filter((a) => a.classId === classId && a.isActive)
    .map((a) => ({
      ...a,
      isActive: false,
      revokedAt: now,
      revokedByUid: actor.uid,
      revokedByName: actor.displayName,
      revokedReason: `Class deleted: ${trimmedReason}`,
      updatedAt: now,
    }));

  const updatedMembers = dataset.members
    .filter(
      (m) =>
        (m.classMasterClassIds ?? []).includes(classId) ||
        m.assignedClassIds.includes(classId)
    )
    .map((m) => ({
      ...m,
      classMasterClassIds: (m.classMasterClassIds ?? []).filter((id) => id !== classId),
      assignedClassIds: m.assignedClassIds.filter((id) => id !== classId),
      updatedAt: now,
    }));

  const summaryParts = [
    `Students linked: ${impact.studentCount}`,
    `Assessments linked: ${impact.assessmentCount}`,
    `Report cards linked: ${impact.reportCardCount}`,
    `Subject assignments deactivated: ${updatedAssignments.length}`,
    `Timetables referencing class: ${impact.timetableCount ?? 0}`,
    `Exam schedules referencing class: ${impact.examScheduleCount ?? 0}`,
    `Reason: ${trimmedReason}`,
  ];

  return {
    impact,
    targetClass: target,
    updatedAssignments,
    updatedMembers,
    auditSummary: summaryParts.join(' · '),
  };
}

/**
 * Returns active staff eligible to serve as Subject Teachers, sorted alphabetically.
 */
export function getEligibleSubjectTeachers(members: SchoolMember[]): SchoolMember[] {
  return members
    .filter(
      (m) =>
        m.status === 'Active' &&
        !m.isCommonStaff &&
        (m.roleTemplates.includes('subject_teacher') ||
          m.permissions.includes('enter_ca') ||
          m.permissions.includes('enter_exam'))
    )
    .sort((a, b) => compareByName(a.displayName, b.displayName));
}

/**
 * Returns effective active class-subject assignments for a teacher.
 * Explicit `subjectAssignments` records (including `isActive: false` revocations)
 * ALWAYS take precedence over legacy `member.assignedSubjectAssignments`.
 */
export function getEffectiveTeacherAssignments(
  dataset: Pick<SchoolDataset, 'subjectAssignments' | 'classes' | 'subjects'>,
  member: Pick<SchoolMember, 'uid' | 'status' | 'assignedSubjectAssignments'>
): { classId: string; subjectId: string; source: 'assignment_record' | 'legacy_member' }[] {
  if (member.status !== 'Active') return [];

  const activeClassMap = new Map(
    dataset.classes.filter((c) => isEntityActive(c)).map((c) => [c.id, c])
  );
  const activeSubjectIds = new Set(
    dataset.subjects.filter((s) => isEntityActive(s)).map((s) => s.id)
  );

  const explicitRecords = dataset.subjectAssignments.filter((a) => a.teacherUid === member.uid);
  const explicitKeySet = new Set(explicitRecords.map((a) => `${a.classId}__${a.subjectId}`));

  const results: { classId: string; subjectId: string; source: 'assignment_record' | 'legacy_member' }[] = [];
  const seen = new Set<string>();

  for (const rec of explicitRecords) {
    if (!rec.isActive) continue;
    const cls = activeClassMap.get(rec.classId);
    if (!cls || !cls.subjectIds.includes(rec.subjectId) || !activeSubjectIds.has(rec.subjectId)) {
      continue;
    }
    const key = `${rec.classId}__${rec.subjectId}`;
    if (!seen.has(key)) {
      seen.add(key);
      results.push({ classId: rec.classId, subjectId: rec.subjectId, source: 'assignment_record' });
    }
  }

  for (const legacy of member.assignedSubjectAssignments ?? []) {
    const key = `${legacy.classId}__${legacy.subjectId}`;
    // If an explicit record exists (even if revoked!), do NOT resurrect legacy assignment
    if (explicitKeySet.has(key) || seen.has(key)) continue;
    const cls = activeClassMap.get(legacy.classId);
    if (!cls || !cls.subjectIds.includes(legacy.subjectId) || !activeSubjectIds.has(legacy.subjectId)) {
      continue;
    }
    seen.add(key);
    results.push({ classId: legacy.classId, subjectId: legacy.subjectId, source: 'legacy_member' });
  }

  return results;
}

/**
 * Checks whether a member is currently authorized to enter scores for (classId, subjectId).
 */
export function canTeacherAccessClassSubject(
  dataset: Pick<SchoolDataset, 'subjectAssignments' | 'classes' | 'subjects'>,
  member: SchoolMember,
  classId: string,
  subjectId: string
): boolean {
  if (member.status !== 'Active') return false;
  if (!member.permissions.includes('enter_ca') && !member.permissions.includes('enter_exam')) {
    return false;
  }
  return getEffectiveTeacherAssignments(dataset, member).some(
    (a) => a.classId === classId && a.subjectId === subjectId
  );
}

/**
 * Returns active SubjectTeacherAssignment records for a class-subject pair (sorted by teacher name).
 */
export function getActiveAssignmentsForClassSubject(
  assignments: SubjectTeacherAssignment[],
  classId: string,
  subjectId: string
): SubjectTeacherAssignment[] {
  return assignments
    .filter((a) => a.classId === classId && a.subjectId === subjectId && a.isActive)
    .sort((a, b) => compareByName(a.teacherName, b.teacherName));
}

/**
 * Validates whether a Class Master (or Principal) is allowed to assign a target teacher
 * to a specific class & subject.
 */
export function validateSubjectTeacherAssignment(params: {
  dataset: Pick<SchoolDataset, 'school' | 'classes' | 'subjects'>;
  actor: SchoolMember;
  isPrincipalOrOwner: boolean;
  classId: string;
  subjectId: string;
  targetTeacher: SchoolMember | undefined;
}): { allowed: boolean; reason?: string } {
  const { dataset, actor, isPrincipalOrOwner, classId, subjectId, targetTeacher } = params;
  if (actor.status !== 'Active') {
    return { allowed: false, reason: 'Your account is not active.' };
  }
  const cls = dataset.classes.find((c) => c.id === classId);
  if (!cls || cls.schoolId !== dataset.school.id) {
    return { allowed: false, reason: 'Selected class does not belong to this school.' };
  }
  if (!isEntityActive(cls)) {
    return { allowed: false, reason: 'Cannot assign teachers to an inactive class.' };
  }
  const subject = dataset.subjects.find((s) => s.id === subjectId);
  if (!subject || subject.schoolId !== dataset.school.id || !isEntityActive(subject)) {
    return { allowed: false, reason: 'Selected subject is inactive or not in this school catalogue.' };
  }
  if (!cls.subjectIds.includes(subjectId)) {
    return {
      allowed: false,
      reason: 'This subject has not been approved for this class by the Principal.',
    };
  }
  if (!isPrincipalOrOwner) {
    if (dataset.school.allowClassMasterSubjectAssignment === false) {
      return {
        allowed: false,
        reason: 'The Principal has disabled Class Master subject-teacher assignment delegation. Contact the Principal.',
      };
    }
    if (!actor.permissions.includes('assign_subject_teachers')) {
      return { allowed: false, reason: 'You do not have permission to assign Subject Teachers.' };
    }
    const assignedToActor =
      actor.classMasterClassIds.includes(classId) || cls.classMasterUid === actor.uid;
    if (!assignedToActor) {
      return {
        allowed: false,
        reason: 'You may only assign Subject Teachers within your own assigned class(es).',
      };
    }
  }
  if (!targetTeacher || targetTeacher.schoolId !== dataset.school.id) {
    return { allowed: false, reason: 'Selected staff member does not belong to this school.' };
  }
  if (targetTeacher.status !== 'Active' || targetTeacher.isCommonStaff) {
    return { allowed: false, reason: 'Only active authorized school staff can be assigned.' };
  }
  const isEligible =
    targetTeacher.roleTemplates.includes('subject_teacher') ||
    targetTeacher.permissions.includes('enter_ca') ||
    targetTeacher.permissions.includes('enter_exam');
  if (!isEligible) {
    return {
      allowed: false,
      reason: 'This staff member is not authorized to serve as a Subject Teacher.',
    };
  }
  return { allowed: true };
}

export interface ClassMasterValidationResult {
  allowed: boolean;
  reason?: string;
  conflictType?: 'teacher_already_assigned' | 'class_already_assigned';
  conflictClass?: SchoolClass;
  conflictMember?: SchoolMember;
}

/**
 * Returns all class IDs for which a staff member currently holds the Class Master role,
 * checking both the member record and class records so stale mirrors never bypass uniqueness.
 */
export function getMemberClassMasterClassIds(
  classes: SchoolClass[],
  members: SchoolMember[],
  memberUid: string
): string[] {
  const member = members.find((m) => m.uid === memberUid);
  const ids = new Set<string>(member?.classMasterClassIds ?? []);
  for (const c of classes) {
    if (c.classMasterUid === memberUid) ids.add(c.id);
  }
  return [...ids];
}

/**
 * Returns the staff member currently holding the Class Master role for a class, if any.
 */
export function getClassMasterForClass(
  classes: SchoolClass[],
  members: SchoolMember[],
  classId: string
): SchoolMember | undefined {
  const cls = classes.find((c) => c.id === classId);
  if (cls?.classMasterUid) {
    const direct = members.find((m) => m.uid === cls.classMasterUid);
    if (direct) return direct;
  }
  return members.find((m) => (m.classMasterClassIds ?? []).includes(classId));
}

/**
 * Enforces strict Class Master uniqueness:
 * 1. One staff member cannot hold the Class Master role for more than one class.
 * 2. Two different staff members cannot share the Class Master role on the same class.
 */
export function validateClassMasterAssignment(params: {
  classes: SchoolClass[];
  members: SchoolMember[];
  classId: string;
  teacherUid: string;
  allowReassign?: boolean;
}): ClassMasterValidationResult {
  const { classes, members, classId, teacherUid, allowReassign = false } = params;
  const targetClass = classes.find((c) => c.id === classId);
  const targetMember = members.find((m) => m.uid === teacherUid);
  const classLabel = targetClass
    ? formatClassFullLabel(targetClass.name, targetClass.arm, targetClass.departmentCode)
    : classId;
  const teacherLabel = targetMember?.displayName ?? teacherUid;

  // Rule 1: prevent a different teacher from sharing the Class Master role on the same class
  const currentMaster = getClassMasterForClass(classes, members, classId);
  if (currentMaster && currentMaster.uid !== teacherUid) {
    if (allowReassign) {
      return {
        allowed: true,
        conflictType: 'class_already_assigned',
        conflictMember: currentMaster,
        conflictClass: targetClass,
        reason: `Saving will replace ${currentMaster.displayName} as Class Master of ${classLabel}.`,
      };
    }
    return {
      allowed: false,
      conflictType: 'class_already_assigned',
      conflictMember: currentMaster,
      conflictClass: targetClass,
      reason: `${classLabel} already has ${currentMaster.displayName} as Class Master. Two teachers cannot share the Class Master role on the same class. Unassign ${currentMaster.displayName} first.`,
    };
  }
  if (targetClass?.classMasterUid && targetClass.classMasterUid !== teacherUid) {
    if (allowReassign) {
      return {
        allowed: true,
        conflictType: 'class_already_assigned',
        conflictClass: targetClass,
        reason: `Saving will replace the current Class Master of ${classLabel}.`,
      };
    }
    return {
      allowed: false,
      conflictType: 'class_already_assigned',
      conflictClass: targetClass,
      reason: `${classLabel} already has another Class Master assigned. Unassign the current Class Master first.`,
    };
  }

  // Rule 2: prevent one teacher from holding Class Master role for two different classes
  const otherClassIds = getMemberClassMasterClassIds(classes, members, teacherUid).filter(
    (id) => id !== classId
  );
  if (otherClassIds.length > 0) {
    const otherClass = classes.find((c) => c.id === otherClassIds[0]);
    const otherLabel = otherClass
      ? formatClassFullLabel(otherClass.name, otherClass.arm, otherClass.departmentCode)
      : otherClassIds[0];
    if (allowReassign) {
      return {
        allowed: true,
        conflictType: 'teacher_already_assigned',
        conflictClass: otherClass,
        conflictMember: targetMember,
        reason: `Saving will move ${teacherLabel} from ${otherLabel} to ${classLabel}.`,
      };
    }
    return {
      allowed: false,
      conflictType: 'teacher_already_assigned',
      conflictClass: otherClass,
      conflictMember: targetMember,
      reason: `${teacherLabel} is already Class Master of ${otherLabel}. One teacher cannot take the Class Master role for more than one class.`,
    };
  }

  return { allowed: true };
}

/**
 * Synchronizes `classMasterClassIds` on member documents when the Principal changes
 * a class's assigned Class Master. Also strips `classId` from any stale other member
 * so two members can never share the same class.
 */
export function syncClassMasterMembership(
  members: SchoolMember[],
  classId: string,
  previousMasterUid: string | undefined,
  nextMasterUid: string | undefined,
  nowIso: string = new Date().toISOString()
): { nextMembers: SchoolMember[]; changedMembers: SchoolMember[] } {
  const changedMembers: SchoolMember[] = [];
  const nextMembers = members.map((m) => {
    let changed = false;
    let classMasterClassIds = m.classMasterClassIds ?? [];
    if (nextMasterUid && m.uid === nextMasterUid) {
      if (classMasterClassIds.length !== 1 || classMasterClassIds[0] !== classId) {
        classMasterClassIds = [classId];
        changed = true;
      }
    } else if (
      (previousMasterUid && previousMasterUid !== nextMasterUid && m.uid === previousMasterUid) ||
      classMasterClassIds.includes(classId)
    ) {
      if (classMasterClassIds.includes(classId)) {
        classMasterClassIds = classMasterClassIds.filter((id) => id !== classId);
        changed = true;
      }
    }
    if (!changed) return m;
    const updated: SchoolMember = { ...m, classMasterClassIds, updatedAt: nowIso };
    changedMembers.push(updated);
    return updated;
  });
  return { nextMembers, changedMembers };
}

/**
 * Atomically reassigns a class's Class Master (e.g. moving a teacher from SAS1 to SAS2
 * or replacing a class's previous Class Master) while maintaining strict 1-teacher-per-class
 * and 1-class-per-teacher uniqueness across both `classes` and `members`.
 */
export function applyClassMasterReassignment(params: {
  classes: SchoolClass[];
  members: SchoolMember[];
  targetClass: SchoolClass;
  previousMasterUid?: string;
  nowIso?: string;
}): {
  nextClasses: SchoolClass[];
  clearedClasses: SchoolClass[];
  nextMembers: SchoolMember[];
  changedMembers: SchoolMember[];
  movedFromClasses: SchoolClass[];
} {
  const {
    classes,
    members,
    targetClass,
    previousMasterUid,
    nowIso = new Date().toISOString(),
  } = params;
  const nextMasterUid = targetClass.classMasterUid;
  const clearedClasses: SchoolClass[] = [];
  const movedFromClasses: SchoolClass[] = [];
  let targetInserted = false;

  const nextClasses = classes.map((c) => {
    if (c.id === targetClass.id) {
      targetInserted = true;
      return targetClass;
    }
    if (nextMasterUid && c.classMasterUid === nextMasterUid) {
      const cleared: SchoolClass = { ...c, updatedAt: nowIso };
      delete cleared.classMasterUid;
      clearedClasses.push(cleared);
      movedFromClasses.push(c);
      return cleared;
    }
    return c;
  });
  if (!targetInserted) {
    nextClasses.push(targetClass);
  }

  const { nextMembers, changedMembers } = syncClassMasterMembership(
    members,
    targetClass.id,
    previousMasterUid,
    nextMasterUid,
    nowIso
  );

  return { nextClasses, clearedClasses, nextMembers, changedMembers, movedFromClasses };
}

/**
 * Returns the classes assigned to a Class Master.
 */
export function getClassMasterClasses(
  classes: SchoolClass[],
  member: Pick<SchoolMember, 'uid' | 'classMasterClassIds'>
): SchoolClass[] {
  const assignedIds = new Set(member.classMasterClassIds ?? []);
  return classes
    .filter((c) => assignedIds.has(c.id) || c.classMasterUid === member.uid)
    .sort((a, b) => compareByName(a.name, b.name));
}

/**
 * Returns classes that currently include a subject from the central catalogue.
 */
export function getClassesUsingSubject(classes: SchoolClass[], subjectId: string): SchoolClass[] {
  return classes
    .filter((c) => c.subjectIds.includes(subjectId))
    .sort((a, b) => compareByName(a.name, b.name));
}

export interface BulkAssignmentPlanResult {
  valid: boolean;
  error?: string;
  targetClass?: SchoolClass;
  approvedSubjectIds: string[];
  updatedMembers: SchoolMember[];
  createdOrReactivatedAssignments: SubjectTeacherAssignment[];
  nextMembers: SchoolMember[];
  nextAssignments: SubjectTeacherAssignment[];
  affectedTeacherUids: string[];
  newPairsCount: number;
}

/**
 * Plans an atomic bulk assignment of multiple staff members to one class and one or more
 * approved teaching subjects. Never touches Class Master assignments so Class Master
 * uniqueness is always preserved. Grants `subject_teacher` role/permissions only when a
 * selected staff member does not already hold score-entry permissions.
 */
export function planBulkClassSubjectAssignments(params: {
  dataset: Pick<SchoolDataset, 'school' | 'classes' | 'subjects' | 'members' | 'subjectAssignments'>;
  classId: string;
  subjectIds: string[];
  teacherUids: string[];
  actorUid: string;
  actorName: string;
  nowIso?: string;
}): BulkAssignmentPlanResult {
  const { dataset, classId, actorUid, actorName } = params;
  const now = params.nowIso ?? new Date().toISOString();

  const targetClass = dataset.classes.find((c) => c.id === classId);
  if (!targetClass || targetClass.schoolId !== dataset.school.id || !isEntityActive(targetClass)) {
    return {
      valid: false,
      error: 'Select an active class belonging to this school.',
      approvedSubjectIds: [],
      updatedMembers: [],
      createdOrReactivatedAssignments: [],
      nextMembers: dataset.members,
      nextAssignments: dataset.subjectAssignments,
      affectedTeacherUids: [],
      newPairsCount: 0,
    };
  }

  const classApprovedSet = new Set(targetClass.subjectIds ?? []);
  const activeSubjectIds = new Set(
    dataset.subjects.filter((s) => s.schoolId === dataset.school.id && isEntityActive(s)).map((s) => s.id)
  );
  const approvedSubjectIds = Array.from(new Set(params.subjectIds)).filter(
    (id) => classApprovedSet.has(id) && activeSubjectIds.has(id)
  );
  if (approvedSubjectIds.length === 0) {
    return {
      valid: false,
      error: 'Select at least one approved subject linked to this class in Class Subject Setup.',
      targetClass,
      approvedSubjectIds: [],
      updatedMembers: [],
      createdOrReactivatedAssignments: [],
      nextMembers: dataset.members,
      nextAssignments: dataset.subjectAssignments,
      affectedTeacherUids: [],
      newPairsCount: 0,
    };
  }

  const uniqueTeacherUids = Array.from(new Set(params.teacherUids));
  const selectedMembers = uniqueTeacherUids
    .map((uid) => dataset.members.find((m) => m.uid === uid))
    .filter(
      (m): m is SchoolMember =>
        Boolean(m && m.schoolId === dataset.school.id && m.status === 'Active' && !m.isCommonStaff)
    );

  if (selectedMembers.length === 0) {
    return {
      valid: false,
      error: 'Select at least one active staff member to assign.',
      targetClass,
      approvedSubjectIds,
      updatedMembers: [],
      createdOrReactivatedAssignments: [],
      nextMembers: dataset.members,
      nextAssignments: dataset.subjectAssignments,
      affectedTeacherUids: [],
      newPairsCount: 0,
    };
  }

  const assignmentsById = new Map(dataset.subjectAssignments.map((a) => [a.id, a]));
  const updatedMembers: SchoolMember[] = [];
  const updatedMemberMap = new Map<string, SchoolMember>();
  const createdOrReactivatedAssignments: SubjectTeacherAssignment[] = [];
  const affectedTeacherUids: string[] = [];
  let newPairsCount = 0;

  for (const member of selectedMembers) {
    const existingEffective = getEffectiveTeacherAssignments(
      {
        subjectAssignments: dataset.subjectAssignments,
        classes: dataset.classes,
        subjects: dataset.subjects,
      },
      member
    );
    const pairKeySet = new Set(existingEffective.map((p) => `${p.classId}__${p.subjectId}`));
    let memberAssignmentsAdded = false;

    for (const subjectId of approvedSubjectIds) {
      const pairKey = `${classId}__${subjectId}`;
      const assignmentId = makeSubjectAssignmentId(classId, subjectId, member.uid);
      const existingRec = assignmentsById.get(assignmentId);
      if (!existingRec || !existingRec.isActive) {
        const nextRec: SubjectTeacherAssignment = {
          id: assignmentId,
          schoolId: dataset.school.id,
          classId,
          subjectId,
          teacherUid: member.uid,
          teacherName: member.displayName,
          assignedByUid: actorUid,
          assignedByName: actorName,
          isActive: true,
          assignedAt: existingRec?.assignedAt ?? now,
          updatedAt: now,
        };
        assignmentsById.set(assignmentId, nextRec);
        createdOrReactivatedAssignments.push(nextRec);
        newPairsCount += 1;
        memberAssignmentsAdded = true;
      }
      pairKeySet.add(pairKey);
    }

    const nextPairs = [...pairKeySet].map((key) => {
      const [cid, sid] = key.split('__');
      return { classId: cid, subjectId: sid };
    });
    const nextClassIds = Array.from(new Set(nextPairs.map((p) => p.classId)));

    // Grant Subject Teacher role/permissions only if missing, preserving any other roles
    const hasTeachingRole =
      member.roleTemplates.includes('subject_teacher') ||
      (member.permissions.includes('enter_ca') && member.permissions.includes('enter_exam'));
    const nextRoleTemplates = hasTeachingRole
      ? member.roleTemplates
      : Array.from(new Set([...member.roleTemplates, 'subject_teacher' as const]));
    const nextPermissions = hasTeachingRole
      ? member.permissions
      : Array.from(
          new Set([...member.permissions, ...ROLE_TEMPLATE_PERMISSIONS.subject_teacher])
        );
    const nextRoleLabel = hasTeachingRole
      ? member.roleLabel
      : formatRoleTemplatesLabel(nextRoleTemplates);

    const updatedMember: SchoolMember = {
      ...member,
      roleTemplates: nextRoleTemplates,
      permissions: nextPermissions,
      roleLabel: nextRoleLabel,
      assignedSubjectAssignments: nextPairs,
      assignedClassIds: nextClassIds,
      updatedAt: now,
    };

    const roleChanged = !hasTeachingRole;
    const mirrorChanged =
      nextPairs.length !== (member.assignedSubjectAssignments?.length ?? 0) ||
      nextClassIds.length !== (member.assignedClassIds?.length ?? 0);

    if (memberAssignmentsAdded || roleChanged || mirrorChanged) {
      updatedMembers.push(updatedMember);
      updatedMemberMap.set(updatedMember.uid, updatedMember);
      affectedTeacherUids.push(updatedMember.uid);
    }
  }

  return {
    valid: true,
    targetClass,
    approvedSubjectIds,
    updatedMembers,
    createdOrReactivatedAssignments,
    nextMembers: dataset.members.map((m) => updatedMemberMap.get(m.uid) ?? m),
    nextAssignments: [...assignmentsById.values()],
    affectedTeacherUids,
    newPairsCount,
  };
}

// ---------- Class Levels, Dynamic Arms & Reusable Abbreviations Helpers ----------

export interface ResolvedClassParts {
  departmentId: string;
  sectionCode: string;
  sectionName: string;
  sectionDepartmentId: string;
  sectionDepartmentName: string;
  sectionDepartmentCode: string;
  classLevel: string;
  streamArm: string;
  code: string;
  isArmless: boolean;
}

/**
 * Resolves a SchoolClass into clear Section / Department / Class Level / Arm parts
 * with full backward compatibility for legacy classes that lack nested department or arm metadata.
 */
export function resolveClassParts(
  cls: Pick<
    SchoolClass,
    | 'name'
    | 'code'
    | 'classLevel'
    | 'streamArm'
    | 'arm'
    | 'level'
    | 'departmentId'
    | 'departmentCode'
    | 'sectionDepartmentId'
    | 'sectionDepartmentName'
    | 'sectionDepartmentCode'
  >,
  departments: Department[] = []
): ResolvedClassParts {
  const dept = cls.departmentId
    ? departments.find((d) => d.id === cls.departmentId)
    : cls.departmentCode
    ? departments.find(
        (d) => normalizeCode(d.code) === normalizeCode(cls.departmentCode ?? '')
      )
    : undefined;

  const track = cls.sectionDepartmentId
    ? dept?.tracks?.find((t) => t.id === cls.sectionDepartmentId)
    : undefined;

  const sectionCode = (dept?.code ?? cls.departmentCode ?? '').trim().toUpperCase();
  const sectionName = (dept?.name ?? '').trim() || sectionCode || 'General';
  const sectionDepartmentId = track?.id ?? (cls.sectionDepartmentId ?? '').trim();
  const sectionDepartmentName = (track?.name ?? cls.sectionDepartmentName ?? '').trim();
  const sectionDepartmentCode = (track?.code ?? cls.sectionDepartmentCode ?? '').trim().toUpperCase();
  const classLevel = (cls.classLevel ?? '').trim() || (cls.name ?? '').trim();
  const streamArm = (cls.streamArm ?? '').trim();
  const code = (cls.code ?? '').trim().toUpperCase();

  return {
    departmentId: dept?.id ?? cls.departmentId ?? '',
    sectionCode,
    sectionName,
    sectionDepartmentId,
    sectionDepartmentName,
    sectionDepartmentCode,
    classLevel,
    streamArm,
    code,
    isArmless: streamArm.length === 0,
  };
}

/**
 * Returns true when another class in a different Section or nested Department shares the same
 * abbreviation (or identical display name), indicating the UI should show Section/Department context.
 */
export function hasAmbiguousAbbreviation(
  cls: SchoolClass,
  allClasses: SchoolClass[]
): boolean {
  const myCode = cls.code ? normalizeCode(cls.code) : '';
  const myName = normalizeName(cls.name);
  const myDept = (cls.departmentId ?? '').trim();
  const myTrack = (cls.sectionDepartmentId ?? '').trim();

  for (const other of allClasses) {
    if (other.id === cls.id) continue;
    const otherDept = (other.departmentId ?? '').trim();
    const otherTrack = (other.sectionDepartmentId ?? '').trim();
    if (otherDept === myDept && otherTrack === myTrack) continue;
    const otherCode = other.code ? normalizeCode(other.code) : '';
    if (myCode && otherCode && myCode === otherCode) return true;
    if (myName && normalizeName(other.name) === myName) return true;
  }
  return false;
}

/**
 * Formats an unambiguous human-readable class label showing Section / [Department] / Class Level / [Arm]
 * (plus abbreviation when present), e.g.:
 *   "Science / SAS / SS 1 / Arm A (SS1A)"
 *   "Science / Model Science / Model One (MDL)"
 *   "Science / Model One / Arm A (MDL)"
 */
export function formatClassHierarchyLabel(
  cls: Pick<
    SchoolClass,
    | 'name'
    | 'code'
    | 'classLevel'
    | 'streamArm'
    | 'arm'
    | 'level'
    | 'departmentId'
    | 'departmentCode'
    | 'sectionDepartmentId'
    | 'sectionDepartmentName'
    | 'sectionDepartmentCode'
  >,
  departments: Department[] = []
): string {
  const parts = resolveClassParts(cls, departments);
  const segments: string[] = [];
  if (parts.sectionName && (parts.sectionCode || parts.departmentId)) {
    segments.push(parts.sectionName);
  }
  if (parts.sectionDepartmentName) {
    segments.push(parts.sectionDepartmentName);
  }
  const baseName = parts.classLevel || cls.name;
  if (baseName) segments.push(baseName);
  if (parts.streamArm) {
    const armDisplay = /^arm\s+/i.test(parts.streamArm)
      ? parts.streamArm
      : `Arm ${parts.streamArm}`;
    segments.push(armDisplay);
  }
  const core = segments.length ? segments.join(' / ') : cls.name;
  return parts.code ? `${core} (${parts.code})` : core;
}

/**
 * Compact label for tight tables and mobile cards that automatically appends Section
 * context when the class shares an abbreviation/name with another Section, or when
 * explicit classLevel/streamArm metadata is present.
 */
export function formatClassCompactLabel(
  cls: SchoolClass,
  departments: Department[] = [],
  allClasses: SchoolClass[] = []
): string {
  const parts = resolveClassParts(cls, departments);
  const base = parts.streamArm
    ? `${parts.classLevel} ${parts.streamArm}`
    : formatClassFullLabel(cls.name, cls.arm, cls.departmentCode);
  const showSection =
    Boolean(parts.sectionCode || parts.departmentId) &&
    (allClasses.length > 0 ? hasAmbiguousAbbreviation(cls, allClasses) : Boolean(cls.classLevel));
  if (showSection && parts.sectionName) {
    return `${base} — ${parts.sectionName}`;
  }
  return base;
}

/**
 * Parses a dynamic arm list entered as comma, semicolon, pipe, or newline separated text.
 * Preserves user ordering, trims whitespace, deduplicates case-insensitively, with NO hardcoded arm cap.
 */
export function parseArmLabels(raw: string): string[] {
  const parts = raw
    .split(/[,;|\r\n]+/)
    .map((item) => item.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of parts) {
    const key = normalizeName(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * Builds the canonical display name for a Class Level + optional Arm/Stream.
 * Examples:
 *   buildClassDisplayName("Model One", "A")  => "Model One A"
 *   buildClassDisplayName("SS 1", "B")       => "SS 1B"
 *   buildClassDisplayName("Model One", "")   => "Model One"
 */
export function buildClassDisplayName(classLevel: string, streamArm?: string): string {
  const lvl = classLevel.trim().replace(/\s+/g, ' ');
  const arm = (streamArm ?? '').trim().replace(/\s+/g, ' ');
  if (!arm) return lvl;
  // Compact formatting for single-letter arms appended to numbered levels like "SS 1" + "A" -> "SS 1A"
  if (/^[A-Za-z0-9]$/.test(arm) && /\d$/.test(lvl)) {
    return `${lvl}${arm.toUpperCase()}`;
  }
  return `${lvl} ${arm}`;
}

export interface ClassLevelOption {
  levelKey: string;
  classLevel: string;
  code: string;
  hasArms: boolean;
  classes: SchoolClass[];
}

/**
 * Groups active classes for a selected Section/Department into Class Level options
 * for cascading Section -> Class Level -> Arm selectors.
 */
export function getClassLevelOptionsForSection(
  classes: SchoolClass[],
  departmentId: string,
  departments: Department[] = [],
  options?: { includeArchived?: boolean }
): ClassLevelOption[] {
  const map = new Map<string, ClassLevelOption>();
  for (const cls of classes) {
    if (!options?.includeArchived && cls.isArchived) continue;
    const parts = resolveClassParts(cls, departments);
    if (departmentId !== 'all' && parts.departmentId !== departmentId) continue;
    const levelKey = normalizeName(parts.classLevel);
    const existing = map.get(levelKey);
    if (existing) {
      existing.classes.push(cls);
      if (parts.streamArm) existing.hasArms = true;
      if (!existing.code && parts.code) existing.code = parts.code;
    } else {
      map.set(levelKey, {
        levelKey,
        classLevel: parts.classLevel,
        code: parts.code,
        hasArms: Boolean(parts.streamArm),
        classes: [cls],
      });
    }
  }
  return Array.from(map.values())
    .map((opt) => ({
      ...opt,
      classes: [...opt.classes].sort((a, b) => {
        const pa = resolveClassParts(a, departments);
        const pb = resolveClassParts(b, departments);
        return compareByName(pa.streamArm || a.name, pb.streamArm || b.name);
      }),
    }))
    .sort((a, b) => compareByName(a.classLevel, b.classLevel));
}

/**
 * Validates adding a single dynamic arm to an existing Class Level within the same Section.
 */
export function validateAddArmToLevel(params: {
  existingClasses: SchoolClass[];
  baseClass: SchoolClass;
  newArmLabel: string;
  departments?: Department[];
}): { valid: boolean; error?: string; cleanedArm?: string; displayName?: string } {
  const cleanedArm = params.newArmLabel.trim().replace(/\s+/g, ' ');
  if (!cleanedArm) {
    return { valid: false, error: 'Enter an arm name (for example: A, B, C, or Gold).' };
  }
  const parts = resolveClassParts(params.baseClass, params.departments ?? []);
  const displayName = buildClassDisplayName(parts.classLevel, cleanedArm);
  const dup = isDuplicateClass(
    params.existingClasses,
    displayName,
    parts.code || undefined,
    params.baseClass.departmentId,
    params.baseClass.armId,
    params.baseClass.arm,
    undefined,
    {
      classLevel: parts.classLevel,
      streamArm: cleanedArm,
      sectionDepartmentId: params.baseClass.sectionDepartmentId,
      allowSameLevelCode: true,
    }
  );
  if (dup.duplicate) {
    return { valid: false, error: dup.message ?? 'That arm already exists under this class level.' };
  }
  return { valid: true, cleanedArm, displayName };
}

/**
 * Resolves a school's Arms / Levels list from persisted `arms` subcollection records
 * or legacy `school.configuredArms`. Crucially, when `school.configuredArms` is an
 * explicit array (including `[]` after the Principal deletes all arms), it is honored
 * as-is and NEVER silently replaced with `defaultArms`.
 */
export function resolveSchoolArms(params: {
  armsRaw: AcademicArm[];
  configuredArms?: string[];
  schoolId: string;
  schoolCreatedAt: string;
  defaultArms: string[];
}): { arms: AcademicArm[]; configuredArms: string[] } {
  const configuredArms = Array.isArray(params.configuredArms)
    ? params.configuredArms
    : [...params.defaultArms];

  if (params.armsRaw.length > 0) {
    return { arms: params.armsRaw, configuredArms };
  }

  const arms: AcademicArm[] = configuredArms
    .map((label) => label.trim())
    .filter(Boolean)
    .map((label) => ({
      id: `arm_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      schoolId: params.schoolId,
      name: label,
      code: label.toUpperCase().replace(/\s+/g, ''),
      isActive: true,
      createdAt: params.schoolCreatedAt,
    }));

  return { arms, configuredArms };
}

/**
 * Checks whether a nested Department (track) duplicates another within the SAME Section only.
 * Identical Department names/abbreviations (e.g. "SAS") are explicitly allowed across DIFFERENT Sections.
 */
export function isDuplicateSectionDepartment(
  tracks: SectionDepartment[],
  name: string,
  code: string,
  excludeId?: string
): { duplicate: boolean; field?: 'name' | 'code'; message?: string } {
  const n = normalizeName(name);
  const c = normalizeCode(code);
  for (const t of tracks) {
    if (excludeId && t.id === excludeId) continue;
    if (c && normalizeCode(t.code) === c) {
      return {
        duplicate: true,
        field: 'code',
        message: `Department abbreviation "${c}" already exists in this Section.`,
      };
    }
    if (n && normalizeName(t.name) === n) {
      return {
        duplicate: true,
        field: 'name',
        message: `Department "${t.name}" already exists in this Section.`,
      };
    }
  }
  return { duplicate: false };
}

/**
 * Resolves which Section(s) have explicitly configured a given ARM label in `defaultArmLabels`.
 * Returns `uniqueSectionId` only when exactly one active Section maps to that ARM.
 * Zero hardcoded arm names — driven solely by each school's own configuration.
 */
export function resolveSectionForArm(
  sections: Department[],
  armLabel: string
): { uniqueSectionId?: string; matchingSections: Department[]; ambiguous: boolean } {
  const target = normalizeName(armLabel);
  if (!target) return { matchingSections: [], ambiguous: false };
  const matches = sections.filter(
    (s) =>
      s.isActive !== false &&
      Array.isArray(s.defaultArmLabels) &&
      s.defaultArmLabels.some((lbl) => normalizeName(lbl) === target)
  );
  if (matches.length === 1) {
    return { uniqueSectionId: matches[0].id, matchingSections: matches, ambiguous: false };
  }
  return { matchingSections: matches, ambiguous: matches.length > 1 };
}

/**
 * Validates that a chosen Section does not conflict with an ARM exclusively mapped
 * to a different active Section in the school's configuration.
 * Classes without an ARM are always allowed under any Section selected by the Principal.
 */
export function validateArmSectionCompatibility(
  sections: Department[],
  selectedSectionId: string,
  armLabel?: string
): { valid: boolean; error?: string } {
  const trimmed = (armLabel ?? '').trim();
  if (!trimmed) return { valid: true };
  const resolution = resolveSectionForArm(sections, trimmed);
  if (resolution.uniqueSectionId && selectedSectionId && resolution.uniqueSectionId !== selectedSectionId) {
    const mapped = resolution.matchingSections[0];
    return {
      valid: false,
      error: `Arm "${trimmed}" is mapped to Section "${mapped.name}" (${mapped.code}). Select "${mapped.name}" or update the Section's mapped arms first.`,
    };
  }
  return { valid: true };
}

