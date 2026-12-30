import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildResetSummaryText,
  computeLivePlatformActivities,
  formatByteSize,
  isDocOwnedBySchool,
  isExplicitlyFlaggedTestRecord,
  isResetPhraseConfirmed,
  isSchoolNameConfirmed,
  RESET_CONFIRMATION_PHRASE,
  resolveResetSubcollections,
  resolveResetTopCollections,
  SCHOOL_SUBCOLLECTIONS,
  validateIndividualResetPreconditions,
} from './dataManagement';
import { buildSchoolPath, parseAppRoute, VALID_OWNER_SECTIONS } from './routing';
import { MAX_IMAGE_UPLOAD_BYTES, validateImageUpload } from './security';

test('MAX_IMAGE_UPLOAD_BYTES is 2 MB', () => {
  assert.equal(MAX_IMAGE_UPLOAD_BYTES, 2 * 1024 * 1024);
});

test('validateImageUpload accepts PNG/JPEG/WebP up to 2 MB and rejects larger or invalid types', () => {
  const makeFakeFile = (type: string, size: number) => ({ type, size }) as File;

  assert.deepEqual(validateImageUpload(makeFakeFile('image/png', 100 * 1024)), { valid: true });
  assert.deepEqual(validateImageUpload(makeFakeFile('image/jpeg', 1.8 * 1024 * 1024)), { valid: true });
  assert.deepEqual(validateImageUpload(makeFakeFile('image/webp', 2 * 1024 * 1024)), { valid: true });

  const tooBig = validateImageUpload(makeFakeFile('image/png', 2 * 1024 * 1024 + 1));
  assert.equal(tooBig.valid, false);
  assert.match(tooBig.error ?? '', /2 MB/);

  const badType = validateImageUpload(makeFakeFile('image/svg+xml', 1024));
  assert.equal(badType.valid, false);
});

test('Owner routing excludes testing and releases while redirecting legacy paths cleanly', () => {
  assert.equal(VALID_OWNER_SECTIONS.has('data_management'), true);
  assert.equal((VALID_OWNER_SECTIONS as Set<string>).has('testing'), false);
  assert.equal((VALID_OWNER_SECTIONS as Set<string>).has('releases'), false);

  assert.deepEqual(parseAppRoute('/owner/testing'), {
    kind: 'owner',
    section: 'data_management',
  });
  assert.deepEqual(parseAppRoute('/owner/releases'), {
    kind: 'owner',
    section: 'maintenance',
  });
  assert.deepEqual(parseAppRoute('/school/testing/test_sch_123/overview', '?role=teacher'), {
    kind: 'owner',
    section: 'overview',
  });
  assert.deepEqual(parseAppRoute('/school/live/sch_001/students'), {
    kind: 'school',
    env: 'live',
    schoolId: 'sch_001',
    section: 'students',
  });
  assert.equal(buildSchoolPath('live', 'sch_001', 'overview'), '/school/live/sch_001/overview');
  assert.equal(buildSchoolPath('testing', 'sch_001', 'overview'), '/school/live/sch_001/overview');
});

test('isResetPhraseConfirmed requires exact RESET SMARTREPORT phrase', () => {
  assert.equal(RESET_CONFIRMATION_PHRASE, 'RESET SMARTREPORT');
  assert.equal(isResetPhraseConfirmed('RESET SMARTREPORT'), true);
  assert.equal(isResetPhraseConfirmed('  RESET SMARTREPORT  '), true);
  assert.equal(isResetPhraseConfirmed('reset smartreport'), false);
  assert.equal(isResetPhraseConfirmed('RESET'), false);
  assert.equal(isResetPhraseConfirmed(''), false);
});

test('isExplicitlyFlaggedTestRecord checks explicit markers only and never guesses by name/email/date', () => {
  // Explicit markers match
  assert.equal(isExplicitlyFlaggedTestRecord({ isTestData: true }), true);
  assert.equal(isExplicitlyFlaggedTestRecord({ testBatchId: 'batch_001' }), true);
  assert.equal(isExplicitlyFlaggedTestRecord({ testSessionId: 'sess_abc' }), true);

  // Ambiguous names/emails/dates MUST NEVER match
  assert.equal(
    isExplicitlyFlaggedTestRecord({
      name: 'Test School',
      email: 'demo@test.com',
      fullName: 'Dummy Student',
      createdAt: '2020-01-01T00:00:00Z',
    }),
    false
  );
  assert.equal(isExplicitlyFlaggedTestRecord({ isTestData: false, testBatchId: '   ' }), false);
  assert.equal(isExplicitlyFlaggedTestRecord(null), false);
});

test('formatByteSize and buildResetSummaryText format human-readable output', () => {
  assert.equal(formatByteSize(512), '512 B');
  assert.equal(formatByteSize(2048), '2.0 KB');
  assert.equal(formatByteSize(2 * 1024 * 1024), '2.00 MB');

  assert.match(
    buildResetSummaryText({
      liveSchoolsDeleted: 2,
      testingSchoolsDeleted: 1,
      totalDocumentsDeleted: 45,
      errorsCount: 0,
    }),
    /Live Schools only/
  );
  assert.match(
    buildResetSummaryText({
      liveSchoolsDeleted: 1,
      testingSchoolsDeleted: 0,
      totalDocumentsDeleted: 10,
      errorsCount: 2,
    }),
    /Partial failure: 2/
  );
});

test('SCHOOL_SUBCOLLECTIONS includes attendance and student_id_counters and individual reset scopes map cleanly', () => {
  assert.equal(SCHOOL_SUBCOLLECTIONS.includes('attendance_registers'), true);
  assert.equal(SCHOOL_SUBCOLLECTIONS.includes('attendance_records'), true);
  assert.equal(SCHOOL_SUBCOLLECTIONS.includes('student_id_counters'), true);

  const acadSubs = resolveResetSubcollections({ academic: true, operational: false, configuration: false });
  assert.equal(acadSubs.includes('students'), true);
  assert.equal(acadSubs.includes('student_id_counters'), true);
  assert.equal(acadSubs.includes('attendance_registers'), true);
  assert.equal(acadSubs.includes('attendance_records'), true);
  assert.equal(acadSubs.includes('members'), false);
  assert.equal(acadSubs.includes('classes'), false);

  const acadTop = resolveResetTopCollections({ academic: true, operational: false, configuration: false });
  assert.deepEqual(acadTop, ['report_verifications']);

  const opTop = resolveResetTopCollections({ academic: false, operational: true, configuration: false });
  assert.equal(opTop.includes('user_school_links'), true);
  assert.equal(opTop.includes('staff_invitations'), true);
  assert.equal(opTop.includes('activation_codes'), true);
  assert.equal(opTop.includes('staff_id_index'), true);
  assert.equal(opTop.includes('report_verifications'), false);

  const cfgSubs = resolveResetSubcollections({ academic: false, operational: false, configuration: true });
  assert.equal(cfgSubs.includes('classes'), true);
  assert.equal(cfgSubs.includes('grading_configs'), true);
  assert.equal(cfgSubs.includes('students'), false);
  assert.equal(cfgSubs.includes('student_id_counters'), false);
});

test('Individual Live School reset enforces exact ownership, verified matching backup, and exact school name confirmation', () => {
  assert.equal(isDocOwnedBySchool({ schoolId: 'sch_A' }, 'sch_A'), true);
  assert.equal(isDocOwnedBySchool({ schoolId: 'sch_B' }, 'sch_A'), false);
  assert.equal(isDocOwnedBySchool({}, 'sch_A'), false);
  assert.equal(isDocOwnedBySchool(null, 'sch_A'), false);
  assert.equal(isDocOwnedBySchool({ schoolId: 'sch_A' }, ''), false);

  assert.equal(isSchoolNameConfirmed('Demo High', 'Demo High'), true);
  assert.equal(isSchoolNameConfirmed('  Demo High  ', 'Demo High'), true);
  assert.equal(isSchoolNameConfirmed('demo high', 'Demo High'), false);
  assert.equal(isSchoolNameConfirmed('', 'Demo High'), false);

  // Missing scope rejected
  assert.equal(
    validateIndividualResetPreconditions({
      schoolId: 'sch_A',
      schoolName: 'Demo High',
      scope: { academic: false, operational: false, configuration: false },
      typedSchoolName: 'Demo High',
      backupSchoolId: 'sch_A',
      backupChecksumHex: 'a'.repeat(64),
    }).valid,
    false
  );

  // Missing or mismatched backup rejected
  assert.equal(
    validateIndividualResetPreconditions({
      schoolId: 'sch_A',
      schoolName: 'Demo High',
      scope: { academic: true, operational: false, configuration: false },
      typedSchoolName: 'Demo High',
      backupSchoolId: 'sch_B',
      backupChecksumHex: 'a'.repeat(64),
    }).valid,
    false
  );

  // Wrong typed school name rejected
  assert.equal(
    validateIndividualResetPreconditions({
      schoolId: 'sch_A',
      schoolName: 'Demo High',
      scope: { academic: true, operational: false, configuration: false },
      typedSchoolName: 'Wrong Name',
      backupSchoolId: 'sch_A',
      backupChecksumHex: 'a'.repeat(64),
    }).valid,
    false
  );

  // Valid preconditions accepted
  assert.equal(
    validateIndividualResetPreconditions({
      schoolId: 'sch_A',
      schoolName: 'Demo High',
      scope: { academic: true, operational: false, configuration: false },
      typedSchoolName: 'Demo High',
      backupSchoolId: 'sch_A',
      backupChecksumHex: 'a'.repeat(64),
    }).valid,
    true
  );
});

test('computeLivePlatformActivities sums only real live operational activities and ignores database audit logs', () => {
  // Freshly set up school with 0 students/assessments/report cards shows 0 · 0
  const emptyLive = computeLivePlatformActivities({
    schools: [
      {
        assessments: 0,
        reportCards: 0,
        attendanceRegisters: 0,
        corrections: 0,
        timetables: 0,
        examSchedules: 0,
      },
    ],
    pendingRegistrations: 0,
    unreadMessages: 0,
  });
  assert.deepEqual(emptyLive, {
    schoolActivities: 0,
    platformActivities: 0,
    totalActivities: 0,
  });

  // Active usage counts real records only
  const activeLive = computeLivePlatformActivities({
    schools: [
      {
        assessments: 12,
        reportCards: 4,
        attendanceRegisters: 3,
        corrections: 1,
        timetables: 1,
        examSchedules: 2,
      },
    ],
    pendingRegistrations: 2,
    unreadMessages: 1,
  });
  assert.deepEqual(activeLive, {
    schoolActivities: 23,
    platformActivities: 3,
    totalActivities: 26,
  });
});

