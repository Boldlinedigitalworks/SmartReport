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
  MAINTENANCE_MODULES,
  mergeRoleTemplatesPermissions,
  OFFICIAL_FIVE_ROLES,
  resolveRolePresetKey,
  resolveStaffDisplayRole,
  ROLE_TEMPLATE_PERMISSIONS,
} from './permissions';
import type { SchoolMember } from '../types/smartreport';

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

  // Principal MUST NOT add/manage students, verify, generate, publish, print/download report cards, or manage exam schedule
  assert.equal(principalPerms.includes('approve_results'), true);
  assert.equal(principalPerms.includes('manage_students'), false);
  assert.equal(principalPerms.includes('verify_results'), false);
  assert.equal(principalPerms.includes('generate_report_cards'), false);
  assert.equal(principalPerms.includes('publish_report_cards'), false);
  assert.equal(principalPerms.includes('print_download_report_cards'), false);
  assert.equal(principalPerms.includes('manage_exam_schedule'), false);

  // Class Master registers students in assigned classes
  const classMasterPerms = ROLE_TEMPLATE_PERMISSIONS.class_master;
  assert.equal(classMasterPerms.includes('manage_students'), true);
  assert.equal(classMasterPerms.includes('submit_class_for_approval'), true);

  // Exam Officer MUST NOT approve final results, and manages exam schedule
  assert.equal(examOfficerPerms.includes('verify_results'), true);
  assert.equal(examOfficerPerms.includes('generate_report_cards'), true);
  assert.equal(examOfficerPerms.includes('publish_report_cards'), true);
  assert.equal(examOfficerPerms.includes('print_download_report_cards'), true);
  assert.equal(examOfficerPerms.includes('manage_exam_schedule'), true);
  assert.equal(examOfficerPerms.includes('approve_results'), false);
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
  assert.equal(principalMenu.some((m) => m.id === 'approvals'), true);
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
  assert.equal(mergedMenu.some((m) => m.id === 'assessments'), true);
  assert.equal(mergedMenu.some((m) => m.id === 'approvals'), false);

  const examMasterMenu = buildRoleOrderedMenu(
    ['exam_officer', 'class_master'],
    mergeRoleTemplatesPermissions(['exam_officer', 'class_master']),
    false
  );
  assert.equal(examMasterMenu.find((m) => m.id === 'classes')?.label, 'My Assigned Class');
  assert.equal(examMasterMenu.some((m) => m.id === 'departments' && m.label === 'Subjects & Subject Teachers'), true);
  assert.equal(examMasterMenu.some((m) => m.id === 'verification'), true);
  assert.equal(examMasterMenu.some((m) => m.id === 'approvals' && m.label === 'Class Result Review'), true);
  assert.equal(examMasterMenu.some((m) => m.id === 'student_history'), true);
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
    'Exam Officer & Subject Teacher'
  );
});

test('applyRolePresetToMember updates role, permissions, and flags cleanly', () => {
  const teacher = makeMember({ uid: 'u-2', staffId: 'KMG-STF-002' });
  const examCombo = applyRolePresetToMember(
    teacher,
    'exam_officer_teacher',
    '2026-02-01T00:00:00Z'
  );
  assert.equal(examCombo.roleLabel, 'Exam Officer & Subject Teacher');
  assert.deepEqual(examCombo.roleTemplates, ['exam_officer', 'subject_teacher']);
  assert.equal(resolveRolePresetKey(examCombo), 'exam_officer_teacher');
  assert.equal(examCombo.permissions.includes('print_download_report_cards'), true);
  assert.equal(examCombo.permissions.includes('verify_results'), true);
  assert.equal(examCombo.permissions.includes('enter_ca'), true);
  assert.equal(examCombo.permissions.includes('approve_results'), false);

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
  assert.equal(tripleRole.roleLabel, 'Exam Officer, Class Master & Subject Teacher');
  assert.equal(resolveRolePresetKey(tripleRole), 'exam_officer_class_master_teacher');
  assert.equal(tripleRole.permissions.includes('verify_results'), true);
  assert.equal(tripleRole.permissions.includes('manage_students'), true);
  assert.equal(tripleRole.permissions.includes('assign_subject_teachers'), true);
  assert.equal(tripleRole.permissions.includes('enter_ca'), true);
  assert.equal(tripleRole.permissions.includes('approve_results'), false);

  const doubleExamMaster = applyRolePresetToMember(teacher, 'exam_officer_class_master');
  assert.equal(doubleExamMaster.roleLabel, 'Exam Officer & Class Master');
  assert.equal(resolveRolePresetKey(doubleExamMaster), 'exam_officer_class_master');
  assert.equal(doubleExamMaster.permissions.includes('approve_results'), false);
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

