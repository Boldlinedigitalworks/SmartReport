import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTargetedNotification,
  countUnreadNotificationsForMember,
  isNotificationVisibleToMember,
  resolveNotificationRecipientsByRoles,
} from './notifications';
import { ROLE_TEMPLATE_PERMISSIONS } from './permissions';
import type { SchoolMember } from '../types/smartreport';

function makeMember(partial: Partial<SchoolMember> & { uid: string }): SchoolMember {
  return {
    schoolId: 'sch_1',
    displayName: partial.uid,
    staffId: partial.uid,
    email: '',
    emailVerified: false,
    roleLabel: 'Staff',
    roleTemplates: ['subject_teacher'],
    permissions: ROLE_TEMPLATE_PERMISSIONS.subject_teacher,
    assignedClassIds: [],
    assignedSubjectAssignments: [],
    classMasterClassIds: [],
    status: 'Active',
    activationMethod: 'email_password',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    ...partial,
  };
}

test('resolveNotificationRecipientsByRoles matches combined roles and effective permissions while excluding sender', () => {
  const combined = makeMember({
    uid: 'u_combo',
    roleTemplates: ['exam_officer', 'class_master', 'subject_teacher'],
    permissions: [
      ...ROLE_TEMPLATE_PERMISSIONS.exam_officer,
      ...ROLE_TEMPLATE_PERMISSIONS.class_master,
      ...ROLE_TEMPLATE_PERMISSIONS.subject_teacher,
    ],
  });
  const permOnlyExamOfficer = makeMember({
    uid: 'u_perm_eo',
    roleTemplates: ['subject_teacher'],
    permissions: ['verify_results', 'publish_report_cards'],
  });
  const suspendedEo = makeMember({
    uid: 'u_suspended',
    status: 'Suspended',
    roleTemplates: ['exam_officer'],
    permissions: ROLE_TEMPLATE_PERMISSIONS.exam_officer,
  });
  const otherSchoolEo = makeMember({
    uid: 'u_other_school',
    schoolId: 'sch_2',
    roleTemplates: ['exam_officer'],
    permissions: ROLE_TEMPLATE_PERMISSIONS.exam_officer,
  });

  const recipients = resolveNotificationRecipientsByRoles({
    members: [combined, permOnlyExamOfficer, suspendedEo, otherSchoolEo],
    schoolId: 'sch_1',
    targetRoles: ['exam_officer'],
    actorUid: 'u_combo',
  });

  assert.deepEqual(recipients, ['u_perm_eo']);

  const fromTeacher = resolveNotificationRecipientsByRoles({
    members: [combined, permOnlyExamOfficer, suspendedEo, otherSchoolEo],
    schoolId: 'sch_1',
    targetRoles: ['exam_officer'],
    actorUid: 'u_teacher_other',
  });
  assert.deepEqual(fromTeacher, ['u_combo', 'u_perm_eo']);
});

test('isNotificationVisibleToMember enforces school isolation, sender exclusion, and combined-role visibility', () => {
  const combo = makeMember({
    uid: 'u_combo',
    schoolId: 'sch_1',
    roleTemplates: ['class_master', 'exam_officer'],
    permissions: [
      ...ROLE_TEMPLATE_PERMISSIONS.class_master,
      ...ROLE_TEMPLATE_PERMISSIONS.exam_officer,
    ],
  });
  const otherSchool = makeMember({
    uid: 'u_other',
    schoolId: 'sch_2',
    roleTemplates: ['exam_officer'],
    permissions: ROLE_TEMPLATE_PERMISSIONS.exam_officer,
  });

  const ntf = buildTargetedNotification({
    id: 'n1',
    schoolId: 'sch_1',
    title: 'Submitted',
    message: 'SS1 submitted',
    category: 'result_submission',
    targetRoles: ['exam_officer'],
    actorUid: 'u_sender',
    actorName: 'Teacher',
  });

  assert.equal(isNotificationVisibleToMember(ntf, combo), true);
  assert.equal(isNotificationVisibleToMember(ntf, otherSchool), false);
  assert.equal(countUnreadNotificationsForMember([ntf], combo), 1);

  const selfNtf = buildTargetedNotification({
    id: 'n2',
    schoolId: 'sch_1',
    title: 'Self',
    message: 'Ignored',
    category: 'result_submission',
    targetRoles: ['exam_officer'],
    actorUid: 'u_combo',
    actorName: 'Combo',
  });
  assert.equal(isNotificationVisibleToMember(selfNtf, combo), false);
});
