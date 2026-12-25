import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCustomRoleTemplatesToMember,
  applyRolePresetToMember,
  buildRoleOrderedMenu,
  canRemoveSchoolMember,
  canToggleMemberStatus,
  countApprovedPrincipals,
  formatRoleTemplatesLabel,
  getActiveExamOfficer,
  hasClassMasterAttendanceAccess,
  MAINTENANCE_MODULES,
  mergeRoleTemplatesPermissions,
  OFFICIAL_FIVE_ROLES,
  resolveRolePresetKey,
  resolveStaffDisplayRole,
  ROLE_TEMPLATE_PERMISSIONS,
  STAFF_ROLE_ASSIGN_OPTIONS,
  STAFF_ROLE_PRESET_OPTIONS,
  validateExamOfficerAssignment,
} from './permissions';
import type { SchoolMember, TeacherInvitation } from '../types/smartreport';

const makeMember = (overrides: Partial<SchoolMember> = {}): SchoolMember => ({
  uid: 'u-1',
  schoolId: 'sch-1',
  displayName: 'Isyaku Ibrahim Tofa',
  staffId: 'KMG-STF-001',
  email: 'isyaku@school.edu.ng',
  emailVerified: true,
  roleLabel: 'Subject Teacher',
  roleTemplates: ['subject_teacher'],
  permissions: [...ROLE_TEMPLATE_PERMISSIONS.subject_teacher],
  assignedClassIds: [],
  assignedSubjectAssignments: [],
  classMasterClassIds: [],
  status: 'Active',
  activationMethod: 'google',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...overrides,
});

test('OFFICIAL_FIVE_ROLES contains exactly 5 official roles and never uses Class Teacher', () => {
  assert.equal(OFFICIAL_FIVE_ROLES.length, 5);
  for (const role of OFFICIAL_FIVE_ROLES) {
    assert.equal(role.title.toLowerCase().includes('class teacher'), false);
    assert.equal(role.summary.toLowerCase().includes('class teacher'), false);
  }
  assert.equal(
    OFFICIAL_FIVE_ROLES.some((r) => r.title === 'Subject Teacher'),
    true
  );
  assert.equal(MAINTENANCE_MODULES.length, 10);
});

test('strict separation of duties between Principal and Exam Officer', () => {
  const principalPerms = ROLE_TEMPLATE_PERMISSIONS.principal;
  const examOfficerPerms = ROLE_TEMPLATE_PERMISSIONS.exam_officer;

  // Principal has school-wide student registration & monitoring, NOT routine exam approval/verification/card generation/publication
  assert.equal(principalPerms.includes('manage_students'), true);
  assert.equal(principalPerms.includes('view_reports_analytics'), true);
  assert.equal(principalPerms.includes('approve_results'), false);
  assert.equal(principalPerms.includes('verify_results'), false);
  assert.equal(principalPerms.includes('generate_report_cards'), false);
  assert.equal(principalPerms.includes('publish_report_cards'), false);
  assert.equal(principalPerms.includes('print_download_report_cards'), false);
  assert.equal(principalPerms.includes('manage_exam_schedule'), false);

  // Class Master registers students in assigned classes
  const classMasterPerms = ROLE_TEMPLATE_PERMISSIONS.class_master;
  assert.equal(classMasterPerms.includes('manage_students'), true);
  assert.equal(classMasterPerms.includes('submit_class_for_approval'), true);

  // Exam Officer independently verifies, finalizes, authorizes corrections, generates, prints & publishes report cards
  assert.equal(examOfficerPerms.includes('verify_results'), true);
  assert.equal(examOfficerPerms.includes('approve_results'), true);
  assert.equal(examOfficerPerms.includes('authorize_corrections'), true);
  assert.equal(examOfficerPerms.includes('generate_report_cards'), true);
  assert.equal(examOfficerPerms.includes('publish_report_cards'), true);
  assert.equal(examOfficerPerms.includes('print_download_report_cards'), true);
  assert.equal(examOfficerPerms.includes('manage_exam_schedule'), true);
});

test('buildRoleOrderedMenu returns exact role-ordered menus and merges multi-role users', () => {
  const principalMenu = buildRoleOrderedMenu(
    ['principal'],
    ROLE_TEMPLATE_PERMISSIONS.principal,
    false
  );
  assert.equal(principalMenu[0].label, 'Dashboard');
  assert.equal(principalMenu[principalMenu.length - 1].label, 'My Profile');
  assert.equal(principalMenu.some((m) => m.id === 'subjects' && m.label === 'All Subject'), true);
  assert.equal(principalMenu.some((m) => m.id === 'classes' && m.label === 'All Classes'), true);
  assert.equal(principalMenu.some((m) => m.id === 'class_subjects' && m.label === 'Class Subject Setup'), true);
  assert.equal(principalMenu.some((m) => m.id === 'teachers' && m.label === 'Staffs'), true);
  assert.equal(principalMenu.some((m) => m.id === 'monitoring'), true);
  assert.equal(principalMenu.some((m) => m.id === 'approvals'), false);
  assert.equal(principalMenu.some((m) => m.id === 'student_history'), true);
  assert.equal(principalMenu.some((m) => m.id === 'verification'), false);
  assert.equal(principalMenu.some((m) => m.id === 'signature'), false);
  assert.equal(principalMenu.some((m) => m.id === 'exam_schedule'), true);

  const examMenu = buildRoleOrderedMenu(
    ['exam_officer'],
    ROLE_TEMPLATE_PERMISSIONS.exam_officer,
    false
  );
  assert.equal(examMenu[0].label, 'Dashboard');
  assert.equal(examMenu[examMenu.length - 1].label, 'My Profile');
  assert.equal(examMenu.some((m) => m.id === 'verification'), true);
  assert.equal(examMenu.some((m) => m.id === 'approvals'), false);

  const teacherMenu = buildRoleOrderedMenu(
    ['subject_teacher'],
    ROLE_TEMPLATE_PERMISSIONS.subject_teacher,
    false
  );
  assert.equal(teacherMenu[0].label, 'Dashboard');
  assert.equal(teacherMenu[teacherMenu.length - 1].label, 'My Profile');
  assert.equal(teacherMenu.some((m) => m.id === 'assessments'), true);
  assert.equal(teacherMenu.some((m) => m.id === 'approvals'), false);

  const mergedMenu = buildRoleOrderedMenu(
    ['exam_officer', 'subject_teacher'],
    mergeRoleTemplatesPermissions(['exam_officer', 'subject_teacher']),
    false
  );
  assert.equal(mergedMenu.some((m) => m.id === 'verification'), true);
  assert.equal(mergedMenu.some((m) => m.id === 'exam_schedule'), true);
  assert.equal(mergedMenu.some((m) => m.id === 'report_cards'), true);
  assert.equal(mergedMenu.some((m) => m.id === 'assessments'), true);
  assert.equal(mergedMenu.some((m) => m.id === 'my_submissions'), true);
  assert.equal(mergedMenu.some((m) => m.id === 'corrections'), true);
  assert.equal(mergedMenu.some((m) => m.id === 'student_history'), true);
  assert.equal(mergedMenu.some((m) => m.id === 'approvals'), false);

  const examMasterMenu = buildRoleOrderedMenu(
    ['exam_officer', 'class_master'],
    mergeRoleTemplatesPermissions(['exam_officer', 'class_master']),
    false
  );
  assert.equal(examMasterMenu.find((m) => m.id === 'classes')?.label, 'My Assigned Class');
  assert.equal(examMasterMenu.some((m) => m.id === 'departments' && m.label === 'Subjects & Subject Teachers'), true);
  assert.equal(examMasterMenu.some((m) => m.id === 'verification'), true);
  assert.equal(examMasterMenu.some((m) => m.id === 'approvals' && m.label === 'Class Results Control'), true);
  assert.equal(examMasterMenu.some((m) => m.id === 'student_history'), true);

  const tripleMenu = buildRoleOrderedMenu(
    ['exam_officer', 'class_master', 'subject_teacher'],
    mergeRoleTemplatesPermissions(['exam_officer', 'class_master', 'subject_teacher']),
    false
  );
  for (const expectedId of [
    'classes',
    'students',
    'departments',
    'timetable',
    'exam_schedule',
    'monitoring',
    'verification',
    'approvals',
    'assessments',
    'my_submissions',
    'corrections',
    'report_cards',
    'student_history',
    'reports_analytics',
    'audit',
  ]) {
    assert.equal(
      tripleMenu.some((m) => m.id === expectedId),
      true,
      `Expected triple role menu to include ${expectedId}`
    );
  }
  assert.equal(tripleMenu.some((m) => m.id === 'teachers'), false);
  assert.equal(tripleMenu.some((m) => m.id === 'school_profile'), false);
});

test('resolveStaffDisplayRole strips System Owner and Class Teacher labels inside school views', () => {
  assert.equal(
    resolveStaffDisplayRole({
      roleLabel: 'System Owner (Full Access)',
      roleTemplates: ['platform_owner', 'principal'],
      permissions: ROLE_TEMPLATE_PERMISSIONS.principal,
    }),
    'Principal'
  );
  assert.equal(
    resolveStaffDisplayRole({
      roleLabel: 'Class Teacher',
      roleTemplates: ['subject_teacher'],
      permissions: ROLE_TEMPLATE_PERMISSIONS.subject_teacher,
    }),
    'Subject Teacher'
  );
  assert.equal(
    formatRoleTemplatesLabel(['exam_officer', 'subject_teacher']),
    'Exam Officer + Subject Teacher'
  );
});

test('applyRolePresetToMember updates role, permissions, and flags cleanly', () => {
  const teacher = makeMember({ uid: 'u-2', staffId: 'KMG-STF-002' });
  const examCombo = applyRolePresetToMember(
    teacher,
    'exam_officer_teacher',
    '2026-02-01T00:00:00Z'
  );
  assert.equal(examCombo.roleLabel, 'Exam Officer + Subject Teacher');
  assert.deepEqual(examCombo.roleTemplates, ['exam_officer', 'subject_teacher']);
  assert.equal(resolveRolePresetKey(examCombo), 'exam_officer_teacher');
  assert.equal(examCombo.permissions.includes('print_download_report_cards'), true);
  assert.equal(examCombo.permissions.includes('verify_results'), true);
  assert.equal(examCombo.permissions.includes('enter_ca'), true);
  assert.equal(examCombo.permissions.includes('approve_results'), true);

  const promoted = applyRolePresetToMember(
    makeMember({ isInitialRegistrant: true }),
    'principal',
    '2026-02-02T00:00:00Z'
  );
  assert.equal(promoted.roleLabel, 'Principal');
  assert.equal(promoted.isApprovedPrincipal, true);
  assert.equal(promoted.isInitialRegistrant, false);

  const tripleRole = applyCustomRoleTemplatesToMember(
    teacher,
    ['subject_teacher', 'class_master', 'exam_officer'],
    '2026-02-03T00:00:00Z'
  );
  assert.deepEqual(tripleRole.roleTemplates, ['exam_officer', 'class_master', 'subject_teacher']);
  assert.equal(tripleRole.roleLabel, 'Exam Officer + Subject Teacher + Class Master');
  assert.equal(resolveRolePresetKey(tripleRole), 'exam_officer_class_master_teacher');
  assert.equal(tripleRole.permissions.includes('verify_results'), true);
  assert.equal(tripleRole.permissions.includes('manage_students'), true);
  assert.equal(tripleRole.permissions.includes('assign_subject_teachers'), true);
  assert.equal(tripleRole.permissions.includes('enter_ca'), true);
  assert.equal(tripleRole.permissions.includes('approve_results'), true);

  const doubleExamMaster = applyRolePresetToMember(teacher, 'exam_officer_class_master');
  assert.equal(doubleExamMaster.roleLabel, 'Exam Officer + Class Master');
  assert.equal(resolveRolePresetKey(doubleExamMaster), 'exam_officer_class_master');
  assert.equal(doubleExamMaster.permissions.includes('approve_results'), true);
});

test('canToggleMemberStatus and canRemoveSchoolMember protect self and sole approved Principal', () => {
  const principal = makeMember({
    uid: 'p-1',
    roleLabel: 'Principal',
    roleTemplates: ['principal'],
    permissions: [...ROLE_TEMPLATE_PERMISSIONS.principal],
    isApprovedPrincipal: true,
  });
  const registrant = makeMember({
    uid: 'r-1',
    roleLabel: 'Temporary Common Staff (Onboarding)',
    roleTemplates: ['principal'],
    permissions: [...ROLE_TEMPLATE_PERMISSIONS.principal],
    isInitialRegistrant: true,
    isCommonStaff: true,
    isApprovedPrincipal: false,
  });
  const teacher = makeMember({ uid: 't-1', staffId: 'KMG-STF-010' });
  const all = [principal, registrant, teacher];

  assert.equal(countApprovedPrincipals(all), 1);
  assert.equal(canToggleMemberStatus('p-1', principal, all, true).allowed, false);
  assert.equal(canRemoveSchoolMember('p-1', principal, all, true).allowed, false);
  assert.equal(canToggleMemberStatus('owner-1', principal, all, true).allowed, false);
  assert.equal(canRemoveSchoolMember('owner-1', principal, all, true).allowed, false);
  assert.equal(canToggleMemberStatus('p-1', teacher, all, true).allowed, true);
  assert.equal(canRemoveSchoolMember('p-1', teacher, all, true).allowed, true);
  assert.equal(canRemoveSchoolMember('p-1', registrant, all, true).allowed, true);
  assert.equal(canToggleMemberStatus('t-1', registrant, all, false).allowed, false);
  assert.equal(canRemoveSchoolMember('t-1', registrant, all, false).allowed, false);
});

test('zero-role staff resolve as Unassigned and clearing role removes permissions and assignments', () => {
  const unassigned = makeMember({
    uid: 'u-unassigned',
    staffId: 'KMG-STF-099',
    roleLabel: 'Unassigned',
    roleTemplates: [],
    permissions: [],
    assignedClassIds: [],
    assignedSubjectAssignments: [],
    classMasterClassIds: [],
  });

  assert.equal(formatRoleTemplatesLabel([]), 'Unassigned');
  assert.equal(resolveRolePresetKey(unassigned), 'unassigned');
  assert.equal(resolveStaffDisplayRole(unassigned), 'Unassigned');
  assert.equal(
    resolveStaffDisplayRole({ roleLabel: '', roleTemplates: [], permissions: [] }),
    'Unassigned'
  );

  const assignedTeacher = makeMember({
    uid: 'u-assigned',
    assignedClassIds: ['cls-1'],
    assignedSubjectAssignments: [{ classId: 'cls-1', subjectId: 'sub-1' }],
    classMasterClassIds: ['cls-1'],
  });
  const cleared = applyRolePresetToMember(assignedTeacher, 'unassigned', '2026-03-01T00:00:00Z');
  assert.deepEqual(cleared.roleTemplates, []);
  assert.deepEqual(cleared.permissions, []);
  assert.equal(cleared.roleLabel, 'Unassigned');
  assert.deepEqual(cleared.assignedClassIds, []);
  assert.deepEqual(cleared.assignedSubjectAssignments, []);
  assert.deepEqual(cleared.classMasterClassIds, []);
  assert.equal(cleared.isApprovedPrincipal, false);
  assert.equal(resolveRolePresetKey(cleared), 'unassigned');
});

test('validateExamOfficerAssignment strictly allows at most one Exam Officer per school', () => {
  const existingEo = makeMember({
    uid: 'eo-1',
    displayName: 'Mal. Sadiq Abdullahi',
    staffId: 'KMG-STF-002',
    roleLabel: 'Exam Officer, Class Master & Subject Teacher',
    roleTemplates: ['exam_officer', 'class_master', 'subject_teacher'],
    permissions: mergeRoleTemplatesPermissions(['exam_officer', 'class_master', 'subject_teacher']),
  });
  const secondTeacher = makeMember({
    uid: 't-2',
    displayName: 'Mal. Bello Danjuma',
    staffId: 'KMG-STF-003',
    roleTemplates: ['subject_teacher'],
  });
  const suspendedEo = makeMember({
    uid: 'eo-old',
    displayName: 'Old Officer',
    staffId: 'KMG-STF-009',
    roleTemplates: ['exam_officer'],
    status: 'Suspended',
  });

  // Active holder found ignores suspended
  assert.equal(getActiveExamOfficer([suspendedEo, existingEo])?.uid, 'eo-1');

  // Assigning Exam Officer + Subject Teacher to a second staff member is blocked
  const blocked = validateExamOfficerAssignment({
    members: [existingEo, secondTeacher, suspendedEo],
    targetUid: 't-2',
    nextRoleTemplates: ['exam_officer', 'subject_teacher'],
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.holderName, 'Mal. Sadiq Abdullahi');
  assert.match(blocked.reason ?? '', /only one exam officer/i);

  // Current Exam Officer may change own combined roles (e.g., drop Class Master)
  const selfUpdate = validateExamOfficerAssignment({
    members: [existingEo, secondTeacher],
    targetUid: 'eo-1',
    nextRoleTemplates: ['exam_officer', 'subject_teacher'],
  });
  assert.equal(selfUpdate.allowed, true);

  // Assigning non-Exam-Officer roles to another staff member is always allowed
  const nonEo = validateExamOfficerAssignment({
    members: [existingEo, secondTeacher],
    targetUid: 't-2',
    nextRoleTemplates: ['class_master', 'subject_teacher'],
  });
  assert.equal(nonEo.allowed, true);

  // Once previous Exam Officer is suspended/removed, a new one can be assigned
  const afterSuspend = validateExamOfficerAssignment({
    members: [{ ...existingEo, status: 'Suspended' }, secondTeacher],
    targetUid: 't-2',
    nextRoleTemplates: ['exam_officer', 'subject_teacher'],
  });
  assert.equal(afterSuspend.allowed, true);

  // Pending Exam Officer invitation also blocks assigning a second Exam Officer
  const pendingInv: Pick<TeacherInvitation, 'id' | 'teacherName' | 'staffId' | 'roleTemplates' | 'status'> = {
    id: 'inv-1',
    teacherName: 'Halima Yusuf',
    staffId: 'KMG-STF-010',
    roleTemplates: ['exam_officer', 'subject_teacher'],
    status: 'Pending',
  };
  const blockedByPending = validateExamOfficerAssignment({
    members: [secondTeacher],
    invitations: [pendingInv],
    targetUid: 't-2',
    nextRoleTemplates: ['exam_officer'],
  });
  assert.equal(blockedByPending.allowed, false);
  assert.equal(blockedByPending.holderName, 'Halima Yusuf');

  // Exact 5 approved school-level role combinations appear in dropdowns
  assert.deepEqual(
    STAFF_ROLE_PRESET_OPTIONS.map((o) => o.label),
    [
      'Principal',
      'Exam Officer + Subject Teacher',
      'Exam Officer + Subject Teacher + Class Master',
      'Subject Teacher + Class Master',
      'Subject Teacher',
    ]
  );
  assert.equal(STAFF_ROLE_ASSIGN_OPTIONS.length, 5);

  // System Owner never appears in school-level role selectors
  for (const opt of [...STAFF_ROLE_PRESET_OPTIONS, ...STAFF_ROLE_ASSIGN_OPTIONS]) {
    assert.equal(/system owner|platform owner/i.test(opt.label), false);
    assert.equal((opt.key as string) === 'platform_owner', false);
  }
});

test('Attendance access is strictly granted by effective Class Master permissions across all 5 role combinations', () => {
  // 1. Principal -> NO
  const principalPerms = ROLE_TEMPLATE_PERMISSIONS.principal;
  assert.equal(hasClassMasterAttendanceAccess(principalPerms), false);
  assert.equal(buildRoleOrderedMenu(['principal'], principalPerms, false).some((m) => m.id === 'attendance'), false);

  // 2. Exam Officer + Subject Teacher -> NO
  const eoStPerms = mergeRoleTemplatesPermissions(['exam_officer', 'subject_teacher']);
  assert.equal(hasClassMasterAttendanceAccess(eoStPerms), false);
  assert.equal(buildRoleOrderedMenu(['exam_officer', 'subject_teacher'], eoStPerms, false).some((m) => m.id === 'attendance'), false);

  // 3. Exam Officer + Subject Teacher + Class Master -> YES
  const eoStCmPerms = mergeRoleTemplatesPermissions(['exam_officer', 'subject_teacher', 'class_master']);
  assert.equal(hasClassMasterAttendanceAccess(eoStCmPerms), true);
  assert.equal(buildRoleOrderedMenu(['exam_officer', 'subject_teacher', 'class_master'], eoStCmPerms, false).some((m) => m.id === 'attendance'), true);

  // 4. Subject Teacher + Class Master -> YES
  const stCmPerms = mergeRoleTemplatesPermissions(['subject_teacher', 'class_master']);
  assert.equal(hasClassMasterAttendanceAccess(stCmPerms), true);
  assert.equal(buildRoleOrderedMenu(['subject_teacher', 'class_master'], stCmPerms, false).some((m) => m.id === 'attendance'), true);

  // 5. Subject Teacher -> NO
  const stPerms = ROLE_TEMPLATE_PERMISSIONS.subject_teacher;
  assert.equal(hasClassMasterAttendanceAccess(stPerms), false);
  assert.equal(buildRoleOrderedMenu(['subject_teacher'], stPerms, false).some((m) => m.id === 'attendance'), false);

  // Role-label-only without effective permission -> NO
  assert.equal(hasClassMasterAttendanceAccess([]), false);
  assert.equal(buildRoleOrderedMenu(['class_master'], [], false).some((m) => m.id === 'attendance'), false);

  // Combined Principal + Class Master effective permission -> YES
  const pCmPerms = mergeRoleTemplatesPermissions(['principal', 'class_master']);
  assert.equal(hasClassMasterAttendanceAccess(pCmPerms), true);
  assert.equal(buildRoleOrderedMenu(['principal', 'class_master'], pCmPerms, false).some((m) => m.id === 'attendance'), true);
});



