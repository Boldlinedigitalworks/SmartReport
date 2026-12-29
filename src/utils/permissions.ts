import type {
  MaintenanceModuleKey,
  RoleTemplate,
  SchoolMember,
  SchoolPermission,
  TeacherInvitation,
} from '../types/smartreport';

export type SelectableSchoolRole = Exclude<RoleTemplate, 'platform_owner' | 'school_admin'>;

export const ALL_PERMISSIONS: { key: SchoolPermission; label: string; group: string }[] = [
  { key: 'manage_school_profile', label: 'Edit school profile, arms & branding', group: 'Administration' },
  { key: 'manage_sessions_terms', label: 'Manage academic sessions & terms', group: 'Administration' },
  { key: 'manage_departments', label: 'Manage sections (e.g. SCI, ART, COM)', group: 'Administration' },
  { key: 'manage_classes_subjects', label: 'Manage classes, subjects & assignments', group: 'Administration' },
  { key: 'assign_subject_teachers', label: 'Assign Subject Teachers to approved subjects in own class', group: 'Workflow' },
  { key: 'manage_students', label: 'Add, import, edit & transfer students', group: 'Administration' },
  { key: 'manage_teachers', label: 'Invite & manage staff accounts', group: 'Administration' },
  { key: 'manage_permissions', label: 'Configure staff roles & responsibilities', group: 'Administration' },
  { key: 'configure_academics', label: 'Configure CA & EXAM settings, grades & remarks', group: 'Administration' },
  { key: 'upload_signature', label: 'Upload Principal signature', group: 'Administration' },
  { key: 'enter_ca', label: 'Enter CA 1 & CA 2 scores', group: 'Assessments' },
  { key: 'enter_exam', label: 'Enter Examination scores', group: 'Assessments' },
  { key: 'submit_assessments', label: 'Submit & resubmit assessments', group: 'Assessments' },
  { key: 'review_class_results', label: 'Review class completeness & remarks', group: 'Workflow' },
  { key: 'submit_class_for_approval', label: 'Submit completed class for verification', group: 'Workflow' },
  { key: 'verify_results', label: 'Verify submitted class results (Exam Officer)', group: 'Workflow' },
  { key: 'approve_results', label: 'Finalize verified class results (Exam Officer)', group: 'Workflow' },
  { key: 'return_results', label: 'Return results for correction', group: 'Workflow' },
  { key: 'generate_report_cards', label: 'Generate report cards (Exam Officer)', group: 'Report Cards' },
  { key: 'publish_report_cards', label: 'Publish generated report cards (Exam Officer)', group: 'Report Cards' },
  { key: 'print_download_report_cards', label: 'Print & download report cards (single & bulk)', group: 'Report Cards' },
  { key: 'handle_corrections', label: 'Review, approve & apply score corrections (Exam Officer)', group: 'Workflow' },
  { key: 'authorize_corrections', label: 'Finalize score corrections (Exam Officer)', group: 'Workflow' },
  { key: 'manage_exam_schedule', label: 'Manage examination schedule', group: 'Workflow' },
  { key: 'manage_timetable', label: 'Configure, generate, approve & publish timetables (Principal)', group: 'Administration' },
  { key: 'view_reports_analytics', label: 'View reports & analytics', group: 'Oversight' },
  { key: 'override_remarks', label: 'Override auto-generated remarks (audited)', group: 'Workflow' },
  { key: 'view_teacher_activity', label: 'View CA & exam monitoring', group: 'Oversight' },
  { key: 'view_audit_logs', label: 'View school audit logs', group: 'Oversight' },
];

export const SCHOOL_SELECTABLE_ROLES: Exclude<RoleTemplate, 'platform_owner' | 'school_admin'>[] = [
  'principal',
  'exam_officer',
  'class_master',
  'subject_teacher',
];

// Principal: governs school profile, staff, students (school-wide), departments, subjects,
// classes, timetables, CA/Exam settings, grade/overall remarks, and read-only exam monitoring.
// Routine exam verification, finalization, generation, preview during generation, and publication
// belong strictly to the Exam Officer.
const PRINCIPAL_PERMISSIONS: SchoolPermission[] = [
  'manage_school_profile',
  'manage_sessions_terms',
  'manage_departments',
  'manage_classes_subjects',
  'manage_students',
  'manage_timetable',
  'manage_teachers',
  'manage_permissions',
  'configure_academics',
  'upload_signature',
  'review_class_results',
  'override_remarks',
  'view_reports_analytics',
  'view_teacher_activity',
  'view_audit_logs',
];

// Exam Officer: primary examination administrator. Independently verifies submitted results,
// handles post-approval corrections, finalizes, generates, previews during generation,
// publishes, and prints/downloads official report cards without waiting for Principal approval.
const EXAM_OFFICER_PERMISSIONS: SchoolPermission[] = [
  'review_class_results',
  'verify_results',
  'approve_results',
  'return_results',
  'generate_report_cards',
  'publish_report_cards',
  'print_download_report_cards',
  'handle_corrections',
  'authorize_corrections',
  'manage_exam_schedule',
  'view_reports_analytics',
  'view_teacher_activity',
  'view_audit_logs',
];

export const ROLE_TEMPLATE_PERMISSIONS: Record<Exclude<RoleTemplate, 'platform_owner'>, SchoolPermission[]> = {
  // Legacy key kept only for safe fallback mapping to Principal permissions.
  school_admin: PRINCIPAL_PERMISSIONS,
  // Subject Teacher: enters CA/Exam for assigned subjects & requests corrections.
  subject_teacher: ['enter_ca', 'enter_exam', 'submit_assessments'],
  // Class Master: registers students & assigns Subject Teachers in assigned classes, monitors completeness, submits class for verification.
  class_master: [
    'manage_students',
    'assign_subject_teachers',
    'review_class_results',
    'submit_class_for_approval',
    'view_teacher_activity',
  ],
  exam_officer: EXAM_OFFICER_PERMISSIONS,
  principal: PRINCIPAL_PERMISSIONS,
};

export const ROLE_TEMPLATE_LABELS: Record<RoleTemplate, string> = {
  platform_owner: 'System Administrator (System Owner)',
  school_admin: 'Principal',
  principal: 'Principal',
  exam_officer: 'Exam Officer',
  class_master: 'Class Master',
  subject_teacher: 'Subject Teacher',
};

export const OFFICIAL_FIVE_ROLES: { key: Exclude<RoleTemplate, 'school_admin'>; title: string; summary: string }[] = [
  {
    key: 'platform_owner',
    title: 'System Administrator (System Owner)',
    summary: 'Approves school registrations, manages platform maintenance, test environment, releases, rollbacks, and platform audit logs.',
  },
  {
    key: 'principal',
    title: 'Principal',
    summary: 'Manages school configuration, staff, school-wide students, sections, subjects, timetables, CA/Exam settings, and monitors examination and attendance progress read-only.',
  },
  {
    key: 'exam_officer',
    title: 'Exam Officer',
    summary: 'Manages examination schedules, monitors submissions, verifies & finalizes results, resolves corrections, and generates, previews, & publishes report cards.',
  },
  {
    key: 'class_master',
    title: 'Class Master',
    summary: 'Registers students, takes daily attendance, assigns eligible Subject Teachers within assigned classes, monitors class completeness, and tracks student academic history.',
  },
  {
    key: 'subject_teacher',
    title: 'Subject Teacher',
    summary: 'Enters CA 1, CA 2, and Examination scores for assigned subjects, submits results, requests corrections, and views history.',
  },
];

export const ROLE_DASHBOARD_META: Record<
  Exclude<RoleTemplate, 'platform_owner'>,
  { title: string; subtitle: string }
> = {
  school_admin: {
    title: 'Principal Dashboard',
    subtitle: 'School configuration, staff & student governance, sections, classes, timetables, and read-only examination and attendance monitoring.',
  },
  principal: {
    title: 'Principal Dashboard',
    subtitle: 'School configuration, staff & student governance, sections, classes, timetables, and read-only examination and attendance monitoring.',
  },
  exam_officer: {
    title: 'Exam Officer Dashboard',
    subtitle: 'Result verification, finalization, examination schedules, score corrections, and report card generation & publication.',
  },
  class_master: {
    title: 'Class Master Dashboard',
    subtitle: 'Take daily attendance, register students in assigned classes, supervise class result completeness, and monitor submissions.',
  },
  subject_teacher: {
    title: 'Subject Teacher Dashboard',
    subtitle: 'Enter and submit CA 1, CA 2, and Examination scores for assigned subjects and classes.',
  },
};

export const MAINTENANCE_MODULES: { key: MaintenanceModuleKey; label: string; description: string }[] = [
  {
    key: 'school_login',
    label: 'School User Login',
    description: 'Central sign-in access for principals, exam officers, class masters, and subject teachers.',
  },
  {
    key: 'school_registration',
    label: 'School Registration',
    description: 'Public registration requests for new schools.',
  },
  {
    key: 'staff_activation',
    label: 'Staff Account Activation',
    description: 'QR invitation and activation-code onboarding for newly invited staff and principals.',
  },
  {
    key: 'teacher_activities',
    label: 'Teacher Activities',
    description: 'Staff activity tracking, invitations, and subject assignments.',
  },
  {
    key: 'student_management',
    label: 'Student Management',
    description: 'Student registration, bulk import, edits, sorting, and transfers.',
  },
  {
    key: 'assessment_entry',
    label: 'CA and Examination Entry',
    description: 'Entering and saving CA 1, CA 2, and Examination scores.',
  },
  {
    key: 'result_processing',
    label: 'Result Processing',
    description: 'Calculating aggregates, averages, rankings, and class submissions.',
  },
  {
    key: 'result_verification',
    label: 'Result Verification',
    description: 'Exam Officer verification of submitted class results.',
  },
  {
    key: 'report_card_generation',
    label: 'Report-Card Generation',
    description: 'Generating previews, bulk prints, and PDF downloads of approved student report cards.',
  },
  {
    key: 'report_card_publication',
    label: 'Report-Card Publication',
    description: 'Publishing generated report cards to permanent academic history.',
  },
];

export type SchoolNavSectionId =
  | 'overview'
  | 'school_profile'
  | 'sessions'
  | 'departments'
  | 'subjects'
  | 'classes'
  | 'class_subjects'
  | 'teachers'
  | 'students'
  | 'promotions'
  | 'attendance'
  | 'academics'
  | 'timetable'
  | 'exam_schedule'
  | 'monitoring'
  | 'assessments'
  | 'my_submissions'
  | 'approvals'
  | 'verification'
  | 'report_cards'
  | 'student_history'
  | 'corrections'
  | 'reports_analytics'
  | 'signature'
  | 'audit'
  | 'notifications'
  | 'profile';

export interface RoleMenuItem {
  id: SchoolNavSectionId;
  label: string;
  badgeCount?: number;
}

export function buildRoleOrderedMenu(
  roleTemplates: RoleTemplate[] | undefined,
  permissions: SchoolPermission[] | undefined,
  isPlatformOwner: boolean
): RoleMenuItem[] {
  const templates = new Set<RoleTemplate>(roleTemplates ?? []);
  if (templates.has('school_admin')) {
    templates.delete('school_admin');
    templates.add('principal');
  }
  const hasPrincipal =
    isPlatformOwner || templates.has('principal') || hasPermission(permissions, 'manage_school_profile');
  const hasExamOfficer =
    isPlatformOwner || templates.has('exam_officer') || hasPermission(permissions, 'verify_results');
  const hasClassMaster =
    templates.has('class_master') ||
    hasClassMasterAttendanceAccess(permissions);
  const canManageAttendance = hasClassMasterAttendanceAccess(permissions);
  const hasSubjectTeacher =
    templates.has('subject_teacher') || hasPermission(permissions, 'enter_ca') || hasPermission(permissions, 'enter_exam');
  const canViewMonitoring = hasPermission(permissions, 'view_teacher_activity');

  const items: RoleMenuItem[] = [];
  const added = new Set<SchoolNavSectionId>();
  const push = (id: SchoolNavSectionId, label: string) => {
    if (added.has(id)) return;
    added.add(id);
    items.push({ id, label });
  };

  push('overview', 'Dashboard');

  if (hasPrincipal) {
    push('school_profile', 'School Configuration');
    push('sessions', 'Academic Sessions');
    push('subjects', 'All Subject');
    push('classes', 'All Classes');
    push('class_subjects', 'Class Subject Setup');
    push('teachers', 'Staffs');
    push('students', 'Students');
    push('promotions', 'Student Promotion');
    if (canManageAttendance) {
      push('attendance', 'Attendance');
    }
    push('academics', 'CA & EXAM Settings');
    push('timetable', 'Timetable Management');
    push('exam_schedule', 'Examination Schedule');
    push('monitoring', 'CA & Exam Monitoring');
    if (hasExamOfficer) {
      push('verification', 'Result Verification');
    }
    push('report_cards', 'Report Cards');
    push('student_history', 'Student Academic History');
    push('reports_analytics', 'Reports & Analytics');
    if (hasSubjectTeacher) {
      push('assessments', 'CA & Exam Entry');
      push('my_submissions', 'My Result Submissions');
      push('corrections', 'Corrections');
    }
    push('audit', 'Audit & History');
    push('notifications', 'Notifications');
    push('profile', 'My Profile');
    return items;
  }

  if (hasExamOfficer) {
    push('classes', hasClassMaster ? 'My Assigned Class' : 'Classes & Subjects');
    push('students', 'Students');
    if (canManageAttendance) {
      push('attendance', 'Attendance');
    }
    if (hasClassMaster) {
      push('departments', 'Subjects & Subject Teachers');
    }
    push('timetable', 'School Timetables');
    push('exam_schedule', 'Examination Schedule');
    push('monitoring', 'CA & Exam Monitoring');
    push('verification', 'Examination Control');
    if (hasClassMaster) {
      push('approvals', 'Class Results Control');
    }
    if (hasSubjectTeacher) {
      push('assessments', 'CA & Exam Entry');
      push('my_submissions', 'My Result Submissions');
    }
    push('corrections', 'Corrections');
    push('report_cards', 'Report Cards');
    if (hasClassMaster || hasSubjectTeacher) {
      push('student_history', 'Student Academic History');
    }
    push('reports_analytics', 'Reports & Analytics');
    push('audit', 'Audit & History');
    push('notifications', 'Notifications');
    push('profile', 'My Profile');
    return items;
  }

  if (hasClassMaster) {
    push('classes', 'My Assigned Class');
    push('students', 'Students');
    push('promotions', 'Student Promotion');
    if (canManageAttendance) {
      push('attendance', 'Attendance');
    }
    push('departments', 'Subjects & Subject Teachers');
    push('timetable', hasSubjectTeacher ? 'Class & My Timetable' : 'Class Timetable');
    if (canViewMonitoring) {
      push('monitoring', 'CA & Exam Monitoring');
    }
    push('approvals', 'Class Results Control');
    if (hasSubjectTeacher) {
      push('assessments', 'CA & Exam Entry');
      push('my_submissions', 'My Result Submissions');
      push('corrections', 'Corrections');
    }
    push('report_cards', 'Report Cards');
    push('student_history', 'Student Academic History');
    push('notifications', 'Notifications');
    push('profile', 'My Profile');
    return items;
  }

  // Subject Teacher (default school role)
  push('classes', 'My Subjects & Classes');
  push('students', 'Students');
  push('timetable', 'My Timetable');
  if (canViewMonitoring) {
    push('monitoring', 'CA & Exam Monitoring');
  }
  push('assessments', 'CA & Exam Entry');
  push('my_submissions', 'My Result Submissions');
  push('corrections', 'Corrections');
  push('student_history', 'Student Academic History');
  push('notifications', 'Notifications');
  push('profile', 'My Profile');
  return items;
}

export function hasPermission(permissions: SchoolPermission[] | undefined, required: SchoolPermission): boolean {
  return Boolean(permissions && permissions.includes(required));
}

export function hasAnyPermission(
  permissions: SchoolPermission[] | undefined,
  required: SchoolPermission[]
): boolean {
  if (!permissions) return false;
  return required.some((perm) => permissions.includes(perm));
}

/**
 * Attendance management is strictly restricted to users holding effective
 * Class Master permissions — never exact role labels and never automatic Principal access.
 */
export function hasClassMasterAttendanceAccess(
  permissions: SchoolPermission[] | undefined
): boolean {
  return (
    hasPermission(permissions, 'submit_class_for_approval') ||
    hasPermission(permissions, 'assign_subject_teachers')
  );
}

export function resolvePrimaryRoleTemplate(
  roleTemplates: RoleTemplate[] | undefined,
  permissions: SchoolPermission[] | undefined
): Exclude<RoleTemplate, 'platform_owner' | 'school_admin'> {
  if (roleTemplates?.includes('principal') || roleTemplates?.includes('school_admin')) return 'principal';
  if (roleTemplates?.includes('exam_officer')) return 'exam_officer';
  if (roleTemplates?.includes('class_master')) return 'class_master';
  if (roleTemplates?.includes('subject_teacher')) return 'subject_teacher';

  if (hasPermission(permissions, 'manage_school_profile')) {
    return 'principal';
  }
  if (hasPermission(permissions, 'verify_results') || hasPermission(permissions, 'print_download_report_cards')) {
    return 'exam_officer';
  }
  if (hasPermission(permissions, 'submit_class_for_approval')) return 'class_master';
  return 'subject_teacher';
}

export type StaffRolePresetKey =
  | 'principal'
  | 'exam_officer'
  | 'exam_officer_class_master'
  | 'exam_officer_teacher'
  | 'exam_officer_class_master_teacher'
  | 'class_master'
  | 'class_master_teacher'
  | 'subject_teacher'
  | 'unassigned';

export const APPROVED_ROLE_PRESET_KEYS: StaffRolePresetKey[] = [
  'principal',
  'exam_officer_teacher',
  'exam_officer_class_master_teacher',
  'class_master_teacher',
  'subject_teacher',
];

export const STAFF_ROLE_PRESET_OPTIONS: { key: StaffRolePresetKey; label: string }[] = [
  { key: 'principal', label: 'Principal' },
  { key: 'exam_officer_teacher', label: 'Exam Officer + Subject Teacher' },
  { key: 'exam_officer_class_master_teacher', label: 'Exam Officer + Subject Teacher + Class Master' },
  { key: 'class_master_teacher', label: 'Subject Teacher + Class Master' },
  { key: 'subject_teacher', label: 'Subject Teacher' },
];

export const STAFF_ROLE_ASSIGN_OPTIONS: { key: StaffRolePresetKey; label: string }[] = [
  ...STAFF_ROLE_PRESET_OPTIONS,
];

export const ROLE_PRESET_TEMPLATES: Record<StaffRolePresetKey, RoleTemplate[]> = {
  principal: ['principal'],
  exam_officer: ['exam_officer'],
  exam_officer_class_master: ['exam_officer', 'class_master'],
  exam_officer_teacher: ['exam_officer', 'subject_teacher'],
  exam_officer_class_master_teacher: ['exam_officer', 'class_master', 'subject_teacher'],
  class_master: ['class_master'],
  class_master_teacher: ['class_master', 'subject_teacher'],
  subject_teacher: ['subject_teacher'],
  unassigned: [],
};

const ROLE_ORDER: Exclude<RoleTemplate, 'platform_owner' | 'school_admin'>[] = [
  'principal',
  'exam_officer',
  'class_master',
  'subject_teacher',
];

const ROLE_DISPLAY_ORDER: Exclude<RoleTemplate, 'platform_owner' | 'school_admin'>[] = [
  'principal',
  'exam_officer',
  'subject_teacher',
  'class_master',
];

export function sortAndDedupeRoleTemplates(
  templates: RoleTemplate[]
): Exclude<RoleTemplate, 'platform_owner' | 'school_admin'>[] {
  const normalized = new Set<Exclude<RoleTemplate, 'platform_owner' | 'school_admin'>>();
  for (const tpl of templates) {
    if (tpl === 'platform_owner') continue;
    normalized.add(tpl === 'school_admin' ? 'principal' : tpl);
  }
  return ROLE_ORDER.filter((r) => normalized.has(r));
}

export function mergeRoleTemplatesPermissions(templates: RoleTemplate[]): SchoolPermission[] {
  const merged = new Set<SchoolPermission>();
  for (const tpl of sortAndDedupeRoleTemplates(templates)) {
    for (const perm of ROLE_TEMPLATE_PERMISSIONS[tpl]) {
      merged.add(perm);
    }
  }
  return [...merged];
}

export function formatRoleTemplatesLabel(templates: RoleTemplate[]): string {
  const cleanedSet = new Set(sortAndDedupeRoleTemplates(templates));
  if (cleanedSet.size === 0) return 'Unassigned';
  const ordered = ROLE_DISPLAY_ORDER.filter((r) => cleanedSet.has(r));
  return ordered.map((t) => ROLE_TEMPLATE_LABELS[t]).join(' + ');
}

export function resolveStaffDisplayRole(
  member: Pick<SchoolMember, 'roleLabel' | 'roleTemplates' | 'permissions'> | undefined
): string {
  const raw = member?.roleLabel?.trim() ?? '';
  const cleaned = raw
    .replace(/\s*\(Full Access\)/gi, '')
    .replace(/Class Teacher/gi, 'Subject Teacher')
    .trim();
  if (cleaned && !/system owner/i.test(cleaned) && !/platform owner/i.test(cleaned)) {
    return cleaned;
  }
  if ((member?.roleTemplates?.length ?? 0) === 0 && (member?.permissions?.length ?? 0) === 0) {
    return 'Unassigned';
  }
  const primary = resolvePrimaryRoleTemplate(member?.roleTemplates, member?.permissions);
  return ROLE_TEMPLATE_LABELS[primary];
}

export function resolveRolePresetKey(
  member: Pick<SchoolMember, 'roleTemplates' | 'permissions'>
): StaffRolePresetKey {
  const tpls = member.roleTemplates ?? [];
  const perms = member.permissions ?? [];
  if (tpls.length === 0 && perms.length === 0) return 'unassigned';
  if (tpls.includes('principal') || tpls.includes('school_admin')) return 'principal';
  const hasExam = tpls.includes('exam_officer');
  const hasMaster = tpls.includes('class_master');
  const hasTeacher = tpls.includes('subject_teacher');
  if (hasExam && hasMaster && hasTeacher) return 'exam_officer_class_master_teacher';
  if (hasExam && hasMaster) return 'exam_officer_class_master';
  if (hasExam && hasTeacher) return 'exam_officer_teacher';
  if (hasExam) return 'exam_officer';
  if (hasMaster && hasTeacher) return 'class_master_teacher';
  if (hasMaster) return 'class_master';
  if (hasTeacher) return 'subject_teacher';
  const fallback = resolvePrimaryRoleTemplate(tpls, perms);
  return fallback;
}

export function countApprovedPrincipals(
  members: Pick<SchoolMember, 'isApprovedPrincipal' | 'roleTemplates' | 'isInitialRegistrant' | 'status'>[]
): number {
  return members.filter(
    (m) =>
      m.status !== 'Suspended' &&
      (m.isApprovedPrincipal || (m.roleTemplates.includes('principal') && !m.isInitialRegistrant))
  ).length;
}

export function canToggleMemberStatus(
  actorUid: string,
  target: SchoolMember,
  allMembers: SchoolMember[],
  canManage: boolean
): { allowed: boolean; reason?: string } {
  if (!canManage) {
    return { allowed: false, reason: 'You do not have permission to manage staff status.' };
  }
  if (target.uid === actorUid) {
    return { allowed: false, reason: 'You cannot deactivate your own account.' };
  }
  if (
    target.status === 'Active' &&
    target.isApprovedPrincipal &&
    countApprovedPrincipals(allMembers) <= 1
  ) {
    return {
      allowed: false,
      reason: 'Assign another approved Principal before deactivating this account.',
    };
  }
  return { allowed: true };
}

export function canRemoveSchoolMember(
  actorUid: string,
  target: SchoolMember,
  allMembers: SchoolMember[],
  canManage: boolean
): { allowed: boolean; reason?: string } {
  if (!canManage) {
    return { allowed: false, reason: 'You do not have permission to remove staff members.' };
  }
  if (target.uid === actorUid) {
    return { allowed: false, reason: 'You cannot remove your own account.' };
  }
  if (target.isApprovedPrincipal && countApprovedPrincipals(allMembers) <= 1) {
    return {
      allowed: false,
      reason: 'Assign another approved Principal before removing this account.',
    };
  }
  return { allowed: true };
}

export function applyCustomRoleTemplatesToMember(
  member: SchoolMember,
  templates: RoleTemplate[],
  nowIso: string = new Date().toISOString()
): SchoolMember {
  const sorted = sortAndDedupeRoleTemplates(templates);
  if (sorted.length === 0) {
    return {
      ...member,
      roleTemplates: [],
      roleLabel: 'Unassigned',
      permissions: [],
      isApprovedPrincipal: false,
      assignedClassIds: [],
      assignedSubjectAssignments: [],
      classMasterClassIds: [],
      updatedAt: nowIso,
    };
  }
  const includesPrincipal = sorted.includes('principal');
  return {
    ...member,
    roleTemplates: sorted,
    roleLabel: formatRoleTemplatesLabel(sorted),
    permissions: mergeRoleTemplatesPermissions(sorted),
    isApprovedPrincipal: includesPrincipal,
    isInitialRegistrant: includesPrincipal ? false : member.isInitialRegistrant,
    updatedAt: nowIso,
  };
}

export function applyRolePresetToMember(
  member: SchoolMember,
  preset: StaffRolePresetKey,
  nowIso: string = new Date().toISOString()
): SchoolMember {
  return applyCustomRoleTemplatesToMember(member, ROLE_PRESET_TEMPLATES[preset], nowIso);
}

/**
 * Finds the active staff member currently holding the Exam Officer role
 * (alone or combined with Class Master and/or Subject Teacher).
 */
export function getActiveExamOfficer(
  members: Pick<SchoolMember, 'uid' | 'displayName' | 'staffId' | 'roleTemplates' | 'status'>[],
  excludeUid?: string
): Pick<SchoolMember, 'uid' | 'displayName' | 'staffId' | 'roleTemplates' | 'status'> | undefined {
  return members.find(
    (m) =>
      m.uid !== excludeUid &&
      m.status !== 'Suspended' &&
      (m.roleTemplates ?? []).includes('exam_officer')
  );
}

/**
 * Finds a pending invitation that already reserves the single Exam Officer role in a school.
 */
export function getPendingExamOfficerInvite(
  invitations:
    | Pick<TeacherInvitation, 'id' | 'teacherName' | 'staffId' | 'roleTemplates' | 'status'>[]
    | undefined,
  excludeInviteId?: string
):
  | Pick<TeacherInvitation, 'id' | 'teacherName' | 'staffId' | 'roleTemplates' | 'status'>
  | undefined {
  if (!invitations) return undefined;
  return invitations.find(
    (inv) =>
      inv.id !== excludeInviteId &&
      inv.status === 'Pending' &&
      (inv.roleTemplates ?? []).includes('exam_officer')
  );
}

/**
 * Enforces the school rule that ONLY ONE Exam Officer may exist at any time,
 * whether assigned alone or combined with Subject Teacher and/or Class Master.
 */
export function validateExamOfficerAssignment(params: {
  members: Pick<SchoolMember, 'uid' | 'displayName' | 'staffId' | 'roleTemplates' | 'status'>[];
  invitations?: Pick<
    TeacherInvitation,
    'id' | 'teacherName' | 'staffId' | 'roleTemplates' | 'status'
  >[];
  targetUid?: string;
  targetInviteId?: string;
  nextRoleTemplates: RoleTemplate[];
}): { allowed: boolean; holderName?: string; holderStaffId?: string; reason?: string } {
  if (!params.nextRoleTemplates.includes('exam_officer')) {
    return { allowed: true };
  }
  const activeHolder = getActiveExamOfficer(params.members, params.targetUid);
  if (activeHolder) {
    return {
      allowed: false,
      holderName: activeHolder.displayName,
      holderStaffId: activeHolder.staffId,
      reason: `${activeHolder.displayName} (${activeHolder.staffId}) already holds the Exam Officer role in this school. Only one Exam Officer is permitted — remove or change their Exam Officer role before assigning another.`,
    };
  }
  const pendingHolder = getPendingExamOfficerInvite(params.invitations, params.targetInviteId);
  if (pendingHolder) {
    return {
      allowed: false,
      holderName: pendingHolder.teacherName,
      holderStaffId: pendingHolder.staffId,
      reason: `A pending invitation for ${pendingHolder.teacherName} (${pendingHolder.staffId}) already reserves the Exam Officer role. Revoke that invitation before assigning another Exam Officer.`,
    };
  }
  return { allowed: true };
}

