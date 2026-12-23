import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildResetSummaryText,
  formatByteSize,
  isExplicitlyFlaggedTestRecord,
  isResetPhraseConfirmed,
  RESET_CONFIRMATION_PHRASE,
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
