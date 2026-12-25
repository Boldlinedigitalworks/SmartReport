import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReportVerificationRecord,
  buildReportVerificationUrl,
  DEFAULT_PUBLIC_VERIFY_ORIGIN,
  formatSessionHeaderLabel,
  generateVerificationRef,
  isPrivateOrPreviewOrigin,
  maskStudentIdForVerification,
  resolvePublicVerificationOrigin,
} from './reportVerification';
import type { ReportCardSnapshot } from '../types/smartreport';

test('formatSessionHeaderLabel prevents duplicated ACADEMIC SESSION wording', () => {
  assert.equal(
    formatSessionHeaderLabel('2025/2026 Academic Session'),
    '2025/2026 ACADEMIC SESSION'
  );
  assert.equal(
    formatSessionHeaderLabel('2025/2026 ACADEMIC SESSION'),
    '2025/2026 ACADEMIC SESSION'
  );
  assert.equal(formatSessionHeaderLabel('2025/2026'), '2025/2026 ACADEMIC SESSION');
  assert.equal(formatSessionHeaderLabel(''), 'ACADEMIC SESSION');
});

test('maskStudentIdForVerification masks middle segment while preserving prefix and suffix', () => {
  assert.equal(maskStudentIdForVerification('STD-2026-0042'), 'STD-••••-0042');
  assert.equal(maskStudentIdForVerification('042'), '0•••');
});

test('generateVerificationRef produces sufficiently long opaque URL-safe tokens', () => {
  const a = generateVerificationRef();
  const b = generateVerificationRef();
  assert.ok(a.length >= 16);
  assert.notEqual(a, b);
  assert.match(buildReportVerificationUrl(a, 'https://example.org'), /\/verify\//);
});

test('buildReportVerificationRecord strictly omits scores, grades, and averages', () => {
  const snap: ReportCardSnapshot = {
    id: 'rc_1',
    schoolId: 'sch_1',
    environment: 'live',
    sessionId: 'ses_1',
    sessionName: '2025/2026 Academic Session',
    termId: 'trm_1',
    termName: 'First Term',
    classId: 'cls_1',
    className: 'SS 1 [SCI]',
    studentId: 'stu_1',
    studentName: 'Musa Ibrahim',
    studentNumber: 'DMH-2026-0042',
    schoolName: 'Demo High School',
    schoolAddress: '',
    schoolContact: '',
    subjects: [
      {
        subjectId: 's1',
        subjectName: 'Mathematics',
        subjectCode: 'MTH',
        ca1: 18,
        ca2: 17,
        maxCa1: 20,
        maxCa2: 20,
        maxExam: 60,
        combinedCa: 35,
        exam: 55,
        totalScore: 90,
        grade: 'A1',
        gradeDescription: 'Excellent',
      },
    ],
    aggregate: 90,
    average: 90,
    position: 1,
    positionDisplay: '1st',
    totalStudentsInClass: 25,
    teacherRemark: 'Great',
    principalRemark: 'Keep it up',
    nextTermResumptionDate: '2026-01-12',
    gradingConfigSnapshot: [],
    remarkConfigSnapshot: [],
    status: 'Published',
    verificationRef: 'srver_1234567890abcdef',
    revisionNumber: 1,
    createdAt: '2026-01-01',
    publishedAt: '2026-01-02',
  };

  const record = buildReportVerificationRecord({
    snapshot: snap,
    schoolCode: 'DMH',
    verificationRef: 'srver_1234567890abcdef',
    status: 'Valid',
    nowIso: '2026-01-02',
  });

  assert.equal(record.status, 'Valid');
  assert.equal(record.maskedStudentId, 'DMH-••••-0042');
  const keys = Object.keys(record);
  assert.equal(keys.includes('subjects'), false);
  assert.equal(keys.includes('average'), false);
  assert.equal(keys.includes('aggregate'), false);
  assert.equal(keys.includes('position'), false);
  assert.equal(keys.includes('studentNumber'), false);
});

test('resolvePublicVerificationOrigin never emits private preview or localhost origins', () => {
  assert.equal(isPrivateOrPreviewOrigin('https://ais-dev-abc123.europe-west1.run.app'), true);
  assert.equal(isPrivateOrPreviewOrigin('https://ais-pre-abc123.europe-west1.run.app'), true);
  assert.equal(isPrivateOrPreviewOrigin('http://localhost:3000'), true);
  assert.equal(isPrivateOrPreviewOrigin('https://portal.smartreport.workers.dev'), false);

  assert.equal(
    resolvePublicVerificationOrigin('https://ais-dev-abc123.europe-west1.run.app'),
    DEFAULT_PUBLIC_VERIFY_ORIGIN
  );
  assert.equal(
    resolvePublicVerificationOrigin('https://verify.myschool.edu.ng/'),
    'https://verify.myschool.edu.ng'
  );
  assert.equal(
    buildReportVerificationUrl('srver_abc123456789', 'https://ais-pre-xyz.run.app'),
    `${DEFAULT_PUBLIC_VERIFY_ORIGIN}/verify/srver_abc123456789`
  );
});
