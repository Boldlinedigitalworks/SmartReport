import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCodeUppercase,
  formatPersonName,
  formatReportCardUpper,
  getSerialNumber,
} from './formatting';
import {
  buildOwnerPath,
  buildSchoolPath,
  parseAppRoute,
} from './routing';
import {
  buildTargetedNotification,
  countUnreadNotificationsForMember,
  isNotificationVisibleToMember,
} from './notifications';

test('formatPersonName formats ordinary names to Title Case and preserves special forms', () => {
  assert.equal(formatPersonName('isyaku Ibrahim TOFA'), 'Isyaku Ibrahim Tofa');
  assert.equal(formatPersonName('  amina   yusuf  '), 'Amina Yusuf');
  assert.equal(formatPersonName('al-hassan musa'), 'Al-Hassan Musa');
  assert.equal(formatPersonName("maryam o'connor"), "Maryam O'Connor");
  assert.equal(formatPersonName('ahmed bin saeed'), 'Ahmed bin Saeed');
  assert.equal(formatPersonName('mcdonald peter'), 'McDonald Peter');
  assert.equal(formatPersonName('a.b. bello'), 'A.B. Bello');
});

test('formatCodeUppercase normalizes abbreviations and codes to uppercase', () => {
  assert.equal(formatCodeUppercase('eng'), 'ENG');
  assert.equal(formatCodeUppercase('sci'), 'SCI');
  assert.equal(formatCodeUppercase('ss1'), 'SS1');
  assert.equal(formatCodeUppercase(' sci-m1 '), 'SCI-M1');
  assert.equal(formatCodeUppercase('arb'), 'ARB');
});

test('formatReportCardUpper uppercases display text without mutating original strings', () => {
  const originalStudent = 'Isyaku Ibrahim Tofa';
  const originalSchool = 'Smart Secondary School';
  assert.equal(formatReportCardUpper(originalStudent), 'ISYAKU IBRAHIM TOFA');
  assert.equal(formatReportCardUpper(originalSchool), 'SMART SECONDARY SCHOOL');
  assert.equal(originalStudent, 'Isyaku Ibrahim Tofa');
  assert.equal(originalSchool, 'Smart Secondary School');
});

test('getSerialNumber calculates sequential numbers across pages', () => {
  assert.equal(getSerialNumber(0, 20, 0), 1);
  assert.equal(getSerialNumber(0, 20, 19), 20);
  assert.equal(getSerialNumber(1, 20, 0), 21);
  assert.equal(getSerialNumber(2, 10, 4), 25);
});

test('routing helpers parse and build persistent school and owner routes', () => {
  assert.deepEqual(parseAppRoute('/owner/testing'), { kind: 'owner', section: 'data_management' });
  assert.deepEqual(parseAppRoute('/owner/releases'), { kind: 'owner', section: 'maintenance' });
  assert.deepEqual(
    parseAppRoute('/school/live/sch_123/class_subjects'),
    { kind: 'school', env: 'live', schoolId: 'sch_123', section: 'class_subjects' }
  );
  assert.deepEqual(
    parseAppRoute('/school/testing/demo_01/assessments', '?role=subject_teacher'),
    { kind: 'owner', section: 'overview' }
  );
  assert.equal(buildOwnerPath('maintenance'), '/owner/maintenance');
  assert.equal(buildOwnerPath('data_management'), '/owner/data_management');
  assert.equal(buildSchoolPath('live', 'sch_123', 'subjects'), '/school/live/sch_123/subjects');
  assert.equal(
    buildSchoolPath('testing', 'demo_01', 'verification'),
    '/school/live/demo_01/verification'
  );
});

test('targeted notifications exclude sender and unrelated users', () => {
  const principal = { uid: 'uid_prn', schoolId: 'sch_1', roleTemplates: ['principal' as const] };
  const teacherA = { uid: 'uid_ta', schoolId: 'sch_1', roleTemplates: ['subject_teacher' as const] };
  const teacherB = { uid: 'uid_tb', schoolId: 'sch_1', roleTemplates: ['subject_teacher' as const] };
  const examOfficer = { uid: 'uid_exm', schoolId: 'sch_1', roleTemplates: ['exam_officer' as const] };
  const otherSchool = { uid: 'uid_other', schoolId: 'sch_2', roleTemplates: ['subject_teacher' as const] };

  // Principal assigns Subject Teacher A -> ONLY Teacher A should see it
  const assignNtf = buildTargetedNotification({
    id: 'ntf_1',
    schoolId: 'sch_1',
    title: 'New Subject Assignment',
    message: 'Assigned to MTH',
    category: 'staff',
    targetRoles: [],
    targetUid: teacherA.uid,
    targetSection: 'classes',
    actorUid: principal.uid,
    actorName: 'Principal',
  });

  assert.equal(isNotificationVisibleToMember(assignNtf, principal), false, 'Sender must not receive own alert');
  assert.equal(isNotificationVisibleToMember(assignNtf, teacherA), true, 'Target teacher must receive alert');
  assert.equal(isNotificationVisibleToMember(assignNtf, teacherB), false, 'Unrelated teacher must not receive alert');
  assert.equal(isNotificationVisibleToMember(assignNtf, examOfficer), false, 'Unrelated Exam Officer must not receive alert');
  assert.equal(isNotificationVisibleToMember(assignNtf, otherSchool), false, 'Other school must be isolated');

  // Principal approves results -> ONLY Exam Officer receives it, not Principal
  const approveNtf = buildTargetedNotification({
    id: 'ntf_2',
    schoolId: 'sch_1',
    title: 'Results Approved',
    message: 'Generate report cards',
    category: 'result_approval',
    targetRoles: ['exam_officer'],
    targetSection: 'report_cards',
    actorUid: principal.uid,
    actorName: 'Principal',
  });

  assert.equal(isNotificationVisibleToMember(approveNtf, principal), false);
  assert.equal(isNotificationVisibleToMember(approveNtf, examOfficer), true);
  assert.equal(isNotificationVisibleToMember(approveNtf, teacherA), false);

  assert.equal(countUnreadNotificationsForMember([assignNtf, approveNtf], teacherA), 1);
  assert.equal(countUnreadNotificationsForMember([assignNtf, approveNtf], examOfficer), 1);
  assert.equal(countUnreadNotificationsForMember([assignNtf, approveNtf], principal), 0);
});
