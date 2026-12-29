import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignCompetitionRanks,
  buildClassResultSummaries,
  canPerformCorrectionStep,
  canTransitionStatus,
  compareByName,
  deriveOverallStatus,
  findDuplicateStudentsInClass,
  formatApprovalStatusDisplay,
  formatClassFullLabel,
  formatClassWithArm,
  formatOrdinal,
  formatSubjectDisplay,
  generateActivationCode,
  generateNextStaffIds,
  generateNextStudentIds,
  normalizeCorrectionStatus,
  normalizeStudentNameForDuplicateCheck,
  parseBulkStudentLines,
  parseStrictWholeScore,
  resolveGrade,
  resolveRemarks,
  sortReportCardLines,
  sortSubjectsByPriority,
  validateAssessmentScores,
  validateGradeBands,
  validateRemarkBands,
} from './academicEngine';
import type { AssessmentRecord, GradeBand, RemarkBand, ReportCardSubjectLine, SchoolClass, Student, Subject } from '../types/smartreport';

const sampleGrades: GradeBand[] = [
  { label: 'A', minScore: 70, maxScore: 100, description: 'Distinction' },
  { label: 'B', minScore: 60, maxScore: 69, description: 'Very Good' },
  { label: 'C', minScore: 50, maxScore: 59, description: 'Credit' },
  { label: 'D', minScore: 45, maxScore: 49, description: 'Pass' },
  { label: 'E', minScore: 40, maxScore: 44, description: 'Fair' },
  { label: 'F', minScore: 0, maxScore: 39, description: 'Fail' },
];

const sampleRemarks: RemarkBand[] = [
  { minAverage: 70, maxAverage: 100, teacherRemark: 'Excellent performance', principalRemark: 'Excellent. Keep it up.' },
  { minAverage: 60, maxAverage: 69, teacherRemark: 'Very good performance', principalRemark: 'Very good progress.' },
  { minAverage: 50, maxAverage: 59, teacherRemark: 'Good performance', principalRemark: 'Continue improving.' },
  { minAverage: 40, maxAverage: 49, teacherRemark: 'Fair performance', principalRemark: 'More effort is required.' },
  { minAverage: 0, maxAverage: 39, teacherRemark: 'Needs improvement', principalRemark: 'Serious improvement is needed.' },
];

test('validateAssessmentScores calculates combined CA and total correctly', () => {
  const res = validateAssessmentScores(18, 17, 52, 20, 20, 60);
  assert.equal(res.valid, true);
  assert.equal(res.combinedCa, 35);
  assert.equal(res.totalScore, 87);
});

test('validateAssessmentScores rejects negative, over-max, and NaN scores', () => {
  assert.equal(validateAssessmentScores(-1, 10, 40, 20, 20, 60).valid, false);
  assert.equal(validateAssessmentScores(21, 10, 40, 20, 20, 60).valid, false);
  assert.equal(validateAssessmentScores(15, 25, 40, 20, 20, 60).valid, false);
  assert.equal(validateAssessmentScores(15, 15, 65, 20, 20, 60).valid, false);
  assert.equal(validateAssessmentScores(Number.NaN, 15, 40, 20, 20, 60).valid, false);
});

test('validateGradeBands accepts complete non-overlapping ranges and rejects overlaps or gaps', () => {
  assert.equal(validateGradeBands(sampleGrades).valid, true);
  const overlapping = [
    { label: 'A', minScore: 65, maxScore: 100, description: 'High' },
    { label: 'B', minScore: 0, maxScore: 69, description: 'Low' },
  ];
  assert.equal(validateGradeBands(overlapping).valid, false);
  const gapped = [
    { label: 'A', minScore: 70, maxScore: 100, description: 'High' },
    { label: 'F', minScore: 0, maxScore: 50, description: 'Low' },
  ];
  assert.equal(validateGradeBands(gapped).valid, false);
});

test('validateRemarkBands validates remark coverage', () => {
  assert.equal(validateRemarkBands(sampleRemarks).valid, true);
  assert.equal(
    validateRemarkBands([
      { minAverage: 50, maxAverage: 100, teacherRemark: 'Good', principalRemark: 'Keep going' },
    ]).valid,
    false
  );
});

test('resolveGrade maps boundary scores accurately', () => {
  assert.equal(resolveGrade(70, 100, sampleGrades).grade, 'A');
  assert.equal(resolveGrade(69.5, 100, sampleGrades).grade, 'B');
  assert.equal(resolveGrade(40, 100, sampleGrades).grade, 'E');
  assert.equal(resolveGrade(39, 100, sampleGrades).grade, 'F');
});

test('competition ranking assigns ties equally and skips ranks (1st, 2nd, 2nd, 4th)', () => {
  const ranked = assignCompetitionRanks([
    { name: 'A', aggregate: 850, isComplete: true },
    { name: 'B', aggregate: 820, isComplete: true },
    { name: 'C', aggregate: 820, isComplete: true },
    { name: 'D', aggregate: 790, isComplete: true },
    { name: 'E', aggregate: 900, isComplete: false },
  ]);
  const byName = new Map(ranked.map((r) => [r.name, r]));
  assert.equal(byName.get('A')?.positionDisplay, '1st');
  assert.equal(byName.get('B')?.positionDisplay, '2nd');
  assert.equal(byName.get('C')?.positionDisplay, '2nd');
  assert.equal(byName.get('D')?.positionDisplay, '4th');
  assert.equal(byName.get('E')?.position, null);
  assert.equal(byName.get('E')?.positionDisplay, 'Pending');
});

test('formatOrdinal formats teen exceptions properly', () => {
  assert.equal(formatOrdinal(1), '1st');
  assert.equal(formatOrdinal(2), '2nd');
  assert.equal(formatOrdinal(3), '3rd');
  assert.equal(formatOrdinal(11), '11th');
  assert.equal(formatOrdinal(12), '12th');
  assert.equal(formatOrdinal(13), '13th');
  assert.equal(formatOrdinal(21), '21st');
});

test('resolveRemarks selects overall remark based on student average', () => {
  assert.equal(resolveRemarks(78.4, sampleRemarks).teacherRemark, 'Excellent performance');
  assert.equal(resolveRemarks(54.2, sampleRemarks).principalRemark, 'Continue improving.');
  assert.equal(resolveRemarks(31.0, sampleRemarks).teacherRemark, 'Needs improvement');
});

test('buildClassResultSummaries aggregates complete subjects and omits incomplete from ranking', () => {
  const schoolClass: SchoolClass = {
    id: 'cls-1',
    schoolId: 'sch-1',
    name: 'SS 2 Science',
    level: 'Senior Secondary',
    subjectIds: ['sub-1', 'sub-2'],
    createdAt: '2026-01-01T00:00:00Z',
  };
  const subjects: Subject[] = [
    { id: 'sub-1', schoolId: 'sch-1', name: 'Mathematics', code: 'MTH', createdAt: '2026-01-01T00:00:00Z' },
    { id: 'sub-2', schoolId: 'sch-1', name: 'English', code: 'ENG', createdAt: '2026-01-01T00:00:00Z' },
  ];
  const students: Student[] = [
    { id: 'stu-1', schoolId: 'sch-1', studentNumber: 'KMG-2026-001', fullName: 'Isyaku Ibrahim Tofa', gender: 'Male', classId: 'cls-1', status: 'Active', createdAt: '', updatedAt: '' },
    { id: 'stu-2', schoolId: 'sch-1', studentNumber: 'KMG-2026-002', fullName: 'Amina Bello Kano', gender: 'Female', classId: 'cls-1', status: 'Active', createdAt: '', updatedAt: '' },
  ];
  const makeRec = (id: string, studentId: string, subjectId: string, ca1: number, ca2: number, exam: number): AssessmentRecord => ({
    id,
    schoolId: 'sch-1',
    sessionId: 'ses-1',
    termId: 'trm-1',
    classId: 'cls-1',
    subjectId,
    studentId,
    teacherUid: 't-1',
    ca1,
    ca2,
    exam,
    maxCa1: 20,
    maxCa2: 20,
    maxExam: 60,
    combinedCa: ca1 + ca2,
    totalScore: ca1 + ca2 + exam,
    grade: 'A',
    gradeDescription: 'Distinction',
    status: 'Submitted',
    updatedBy: 't-1',
    updatedAt: '',
  });
  const assessments: AssessmentRecord[] = [
    makeRec('a1', 'stu-1', 'sub-1', 18, 17, 50), // 85
    makeRec('a2', 'stu-1', 'sub-2', 16, 15, 44), // 75 => agg 160, avg 80
    makeRec('a3', 'stu-2', 'sub-1', 19, 19, 55), // incomplete (missing sub-2)
  ];

  const rows = buildClassResultSummaries({
    schoolClass,
    students,
    subjects,
    assessments,
    sessionId: 'ses-1',
    termId: 'trm-1',
    gradeBands: sampleGrades,
    remarkBands: sampleRemarks,
  });

  assert.equal(rows.length, 2);
  assert.equal(rows[0].studentId, 'stu-1');
  assert.equal(rows[0].aggregate, 160);
  assert.equal(rows[0].average, 80);
  assert.equal(rows[0].positionDisplay, '1st');
  assert.equal(rows[1].studentId, 'stu-2');
  assert.equal(rows[1].isComplete, false);
  assert.equal(rows[1].position, null);
});

test('8-stage status transition state machine prevents illegal shortcuts', () => {
  assert.equal(canTransitionStatus('Draft', 'Submitted'), true);
  assert.equal(canTransitionStatus('Draft', 'Verified'), false);
  assert.equal(canTransitionStatus('Draft', 'Approved'), false);
  assert.equal(canTransitionStatus('Draft', 'Published'), false);
  assert.equal(canTransitionStatus('Submitted', 'Returned for correction'), true);
  assert.equal(canTransitionStatus('Returned for correction', 'Resubmitted'), true);
  assert.equal(canTransitionStatus('Submitted', 'Verified'), true);
  assert.equal(canTransitionStatus('Resubmitted', 'Verified'), true);
  assert.equal(canTransitionStatus('Submitted', 'Approved'), false);
  assert.equal(canTransitionStatus('Verified', 'Approved'), true);
  assert.equal(canTransitionStatus('Verified', 'Report Card Generated'), true);
  assert.equal(canTransitionStatus('Approved', 'Published'), false);
  assert.equal(canTransitionStatus('Approved', 'Report Card Generated'), true);
  assert.equal(canTransitionStatus('Report Card Generated', 'Published'), true);
  assert.equal(canTransitionStatus('Published', 'Draft'), false);
});

test('deriveOverallStatus reflects the lowest active stage in the 8-stage pipeline', () => {
  assert.equal(deriveOverallStatus(['Approved', 'Verified'], true), 'Verified');
  assert.equal(deriveOverallStatus(['Verified', 'Verified'], true), 'Verified');
  assert.equal(deriveOverallStatus(['Approved', 'Approved'], true), 'Approved');
  assert.equal(
    deriveOverallStatus(['Report Card Generated', 'Report Card Generated'], true),
    'Report Card Generated'
  );
  assert.equal(deriveOverallStatus(['Published', 'Published'], true), 'Published');
  assert.equal(deriveOverallStatus(['Published', 'Published'], false), 'Draft');
});

test('generateNextStudentIds continues continuously past highest existing ID', () => {
  const existing = ['KMG-2026-001', 'KMG-2026-005', 'KMG-2026-003'];
  const next = generateNextStudentIds(existing, 'KMG', 3, 2026);
  assert.deepEqual(next, ['KMG-2026-006', 'KMG-2026-007', 'KMG-2026-008']);
  const largeSchoolNext = generateNextStudentIds(['KMG-2026-040'], 'KMG', 2, 2026, 5000);
  assert.deepEqual(largeSchoolNext, ['KMG-2026-5001', 'KMG-2026-5002']);
});

test('generateNextStaffIds generates continuous serial Staff IDs', () => {
  const existing = ['KMG-STF-001', 'KMG-STF-004', 'KMG-REG-001'];
  assert.deepEqual(generateNextStaffIds(existing, 'kmg', 2, 'STF'), [
    'KMG-STF-005',
    'KMG-STF-006',
  ]);
});

test('generateActivationCode creates formatted school-prefixed single-use code', () => {
  const code = generateActivationCode('kmg');
  assert.match(code, /^KMG-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
});

test('parseBulkStudentLines skips headers, handles serial numbers and gender', () => {
  const raw = [
    'Name, Gender, Class',
    '1, Isyaku Ibrahim Tofa, Male, SS 2 Science',
    'Amina Bello Kano, F',
    'Sadiq Abdullahi',
  ].join('\n');
  const rows = parseBulkStudentLines(raw);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].fullName, 'Isyaku Ibrahim Tofa');
  assert.equal(rows[0].gender, 'Male');
  assert.equal(rows[1].fullName, 'Amina Bello Kano');
  assert.equal(rows[1].gender, 'Female');
  assert.equal(rows[2].fullName, 'Sadiq Abdullahi');
  assert.equal(rows[2].gender, 'Not specified');
});

test('correction workflow enforces Exam Officer direct resolution with no Principal approval gate', () => {
  assert.equal(normalizeCorrectionStatus('Pending'), 'Correction Requested');
  assert.equal(normalizeCorrectionStatus('Pending Exam Officer'), 'Correction Requested');
  assert.equal(normalizeCorrectionStatus('Awaiting Principal Approval'), 'Under Review');
  assert.equal(canPerformCorrectionStep('Pending', 'exam_officer_review'), true);
  assert.equal(canPerformCorrectionStep('Pending', 'exam_officer_correct'), true);
  assert.equal(canPerformCorrectionStep('Pending Exam Officer', 'exam_officer_correct'), true);
  assert.equal(canPerformCorrectionStep('Pending Exam Officer', 'exam_officer_reject'), true);
  assert.equal(canPerformCorrectionStep('Pending Exam Officer', 'principal_accept'), false);
  assert.equal(canPerformCorrectionStep('Awaiting Principal Approval', 'principal_accept'), false);
  assert.equal(canPerformCorrectionStep('Awaiting Principal Approval', 'principal_reject'), false);
  assert.equal(canPerformCorrectionStep('Awaiting Principal Approval', 'exam_officer_correct'), true);
  assert.equal(canPerformCorrectionStep('Correction Applied', 'exam_officer_correct'), false);
  assert.equal(canPerformCorrectionStep('Approved', 'principal_reject'), false);
  assert.equal(canPerformCorrectionStep('Rejected', 'exam_officer_correct'), false);
});

test('formatApprovalStatusDisplay shows Approved instead of Published on report cards', () => {
  assert.equal(formatApprovalStatusDisplay('Published'), 'Approved');
  assert.equal(formatApprovalStatusDisplay('Approved'), 'Approved');
  assert.equal(formatApprovalStatusDisplay('Submitted'), 'Submitted');
});

test('formatClassWithArm, formatClassFullLabel and formatSubjectDisplay format labels cleanly', () => {
  assert.equal(formatClassWithArm('SS 2', 'sci'), 'SS 2 (SCI)');
  assert.equal(formatClassWithArm('JSS 1', ''), 'JSS 1');
  assert.equal(formatClassWithArm('JSS 1'), 'JSS 1');
  assert.equal(formatClassFullLabel('Model Science', 'SS 2', 'sci'), 'Model Science - SS 2');
  assert.equal(formatClassFullLabel('SS 2 Science', 'SS 2', 'SCI'), 'SS 2 Science');
  assert.equal(formatSubjectDisplay('phy', 'Physics', 'sci'), 'PHY | Physics [SCI]');
  assert.equal(formatSubjectDisplay('mth', 'Mathematics'), 'MTH | Mathematics');
});

test('compareByName sorts student and staff names alphabetically ignoring case', () => {
  const names = ['Zainab Umar', 'aminu Bello', 'Isyaku Ibrahim Tofa', 'Bala Musa'];
  const sorted = [...names].sort(compareByName);
  assert.deepEqual(sorted, ['aminu Bello', 'Bala Musa', 'Isyaku Ibrahim Tofa', 'Zainab Umar']);
});

test('sortSubjectsByPriority orders English, Mathematics, 4 default core subjects, then remaining alphabetically', () => {
  const input = [
    { code: 'YRB', name: 'Yoruba' },
    { code: 'PHY', name: 'Physics' },
    { code: 'GOV', name: 'Government' },
    { code: 'AGR', name: 'Agricultural Science' },
    { code: 'ECO', name: 'Economics' },
    { code: 'MTH', name: 'Mathematics' },
    { code: 'BIO', name: 'Biology' },
    { code: 'CHE', name: 'Chemistry' },
    { code: 'ENG', name: 'English Language' },
    { code: 'ARB', name: 'Arabic Studies' },
  ];
  const ordered = sortSubjectsByPriority(input).map((s) => s.code);
  assert.deepEqual(ordered, [
    'ENG',
    'MTH',
    'BIO',
    'CHE',
    'ECO',
    'GOV',
    'AGR',
    'ARB',
    'PHY',
    'YRB',
  ]);
});

test('sortSubjectsByPriority respects explicit isCore flags and custom sortOrder', () => {
  const input = [
    { code: 'MTH', name: 'Mathematics' },
    { code: 'ENG', name: 'English Language' },
    { code: 'PHY', name: 'Physics', isCore: true, sortOrder: 2 },
    { code: 'ARB', name: 'Arabic Studies', isCore: true, sortOrder: 1 },
    { code: 'BIO', name: 'Biology', isCore: true, sortOrder: 3 },
    { code: 'CHE', name: 'Chemistry', isCore: true, sortOrder: 4 },
    { code: 'ECO', name: 'Economics', isCore: true, sortOrder: 5 },
    { code: 'GEO', name: 'Geography' },
  ];
  const ordered = sortSubjectsByPriority(input).map((s) => s.code);
  assert.deepEqual(ordered, [
    'ENG',
    'MTH',
    'ARB',
    'PHY',
    'BIO',
    'CHE',
    'ECO',
    'GEO',
  ]);
});

test('sortReportCardLines preserves English, Mathematics, 4 core order using optional catalog metadata', () => {
  const mkLine = (subjectId: string, subjectCode: string, subjectName: string): ReportCardSubjectLine => ({
    subjectId,
    subjectCode,
    subjectName,
    ca1: 15,
    ca2: 15,
    exam: 50,
    maxCa1: 20,
    maxCa2: 20,
    maxExam: 60,
    combinedCa: 30,
    totalScore: 80,
    grade: 'A',
    gradeDescription: 'Distinction',
  });
  const lines = [
    mkLine('s-geo', 'GEO', 'Geography'),
    mkLine('s-mth', 'MTH', 'Mathematics'),
    mkLine('s-arb', 'ARB', 'Arabic Studies'),
    mkLine('s-eng', 'ENG', 'English Language'),
    mkLine('s-bio', 'BIO', 'Biology'),
  ];
  const catalog: Subject[] = [
    { id: 's-arb', schoolId: 'sch-1', name: 'Arabic Studies', code: 'ARB', isCore: true, sortOrder: 1, createdAt: '' },
    { id: 's-bio', schoolId: 'sch-1', name: 'Biology', code: 'BIO', isCore: true, sortOrder: 2, createdAt: '' },
  ];
  const ordered = sortReportCardLines(lines, catalog).map((l) => l.subjectCode);
  assert.deepEqual(ordered, ['ENG', 'MTH', 'ARB', 'BIO', 'GEO']);
});

test('Grade Remarks (A–F) apply per subject while overall remarks stay driven by overall average', () => {
  const customGradeBands = [
    { label: 'A', minScore: 70, maxScore: 100, description: 'Distinction', remark: 'Outstanding Mastery' },
    { label: 'B', minScore: 60, maxScore: 69, description: 'Very Good', remark: 'Strong Understanding' },
    { label: 'C', minScore: 50, maxScore: 59, description: 'Credit', remark: 'Solid Progress' },
    { label: 'D', minScore: 45, maxScore: 49, description: 'Pass', remark: 'Satisfactory' },
    { label: 'E', minScore: 40, maxScore: 44, description: 'Fair', remark: 'Needs Extra Practice' },
    { label: 'F', minScore: 0, maxScore: 39, description: 'Needs Improvement', remark: 'Urgent Revision Needed' },
  ];
  const remarkBands = [
    {
      minAverage: 70,
      maxAverage: 100,
      teacherRemark: 'Consistently brilliant overall performance across all 9 subjects.',
      principalRemark: 'An exemplary term result. Keep soaring.',
    },
    {
      minAverage: 0,
      maxAverage: 69,
      teacherRemark: 'Needs improvement overall.',
      principalRemark: 'Aim higher next term.',
    },
  ];
  const subjects: Subject[] = Array.from({ length: 9 }, (_, i) => ({
    id: `sub-${i + 1}`,
    schoolId: 'sch-1',
    name: `Subject ${i + 1}`,
    code: `S0${i + 1}`,
    createdAt: '2026-01-01T00:00:00Z',
  }));
  const schoolClass = {
    id: 'cls-1',
    schoolId: 'sch-1',
    name: 'SS 1',
    level: 'SS 1',
    subjectIds: subjects.map((s) => s.id),
    createdAt: '2026-01-01T00:00:00Z',
  };
  const student = {
    id: 'stu-1',
    schoolId: 'sch-1',
    studentNumber: 'SMR-001',
    fullName: 'Zainab Musa',
    gender: 'Female' as const,
    classId: 'cls-1',
    status: 'Active' as const,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
  const assessments = subjects.map((s) => ({
    id: `as-${s.id}`,
    schoolId: 'sch-1',
    sessionId: 'ses-1',
    termId: 'trm-1',
    classId: 'cls-1',
    subjectId: s.id,
    studentId: 'stu-1',
    teacherUid: 't-1',
    ca1: 18,
    ca2: 17,
    exam: 50,
    maxCa1: 20,
    maxCa2: 20,
    maxExam: 60,
    combinedCa: 35,
    totalScore: 85,
    grade: 'A',
    gradeDescription: 'Distinction',
    status: 'Approved' as const,
    updatedBy: 't-1',
    updatedAt: '2026-01-01T00:00:00Z',
  }));

  const summary = buildClassResultSummaries({
    schoolClass,
    students: [student],
    subjects,
    assessments,
    sessionId: 'ses-1',
    termId: 'trm-1',
    gradeBands: customGradeBands,
    remarkBands,
  });
  assert.equal(summary.length, 1);
  assert.equal(summary[0].lines.length, 9);
  for (const line of summary[0].lines) {
    assert.equal(line.grade, 'A');
    assert.equal(line.gradeRemark, 'Outstanding Mastery');
  }
  // Overall remarks remain strictly driven by overall average, distinct from subject grade remark
  assert.equal(
    summary[0].teacherRemark,
    'Consistently brilliant overall performance across all 9 subjects.'
  );
  assert.equal(
    summary[0].principalRemark,
    'An exemplary term result. Keep soaring.'
  );
  assert.notEqual(summary[0].teacherRemark, summary[0].lines[0].gradeRemark);
  assert.notEqual(summary[0].principalRemark, summary[0].lines[0].gradeRemark);
});

test('parseStrictWholeScore rejects decimals, negatives, leading zeros, symbols, and treats blank as null', () => {
  assert.deepEqual(parseStrictWholeScore('', 20, 'CA1'), { empty: true, valid: true, value: null });
  assert.deepEqual(parseStrictWholeScore('   ', 20, 'CA1'), { empty: true, valid: true, value: null });
  assert.deepEqual(parseStrictWholeScore('0', 20, 'CA1'), { empty: false, valid: true, value: 0 });
  assert.deepEqual(parseStrictWholeScore('18', 20, 'CA1'), { empty: false, valid: true, value: 18 });
  assert.deepEqual(parseStrictWholeScore('60', 60, 'EXAM'), { empty: false, valid: true, value: 60 });

  for (const invalid of ['15.5', '15.0', '-5', '02', '010', '00', '21', '12a', '10+', '1e1', 'abc']) {
    const res = parseStrictWholeScore(invalid, 20, 'CA1');
    assert.equal(res.valid, false, `Expected "${invalid}" to be rejected`);
  }
  assert.equal(validateAssessmentScores(15.5, 10, 40, 20, 20, 60).valid, false);
});

test('findDuplicateStudentsInClass normalizes names and scopes checks to target class only', () => {
  const students: Student[] = [
    { id: '1', schoolId: 's', studentNumber: 'SCH-001', fullName: 'Amina Bello Kano', gender: 'Female', classId: 'cls-a', status: 'Active', createdAt: '', updatedAt: '' },
    { id: '2', schoolId: 's', studentNumber: 'SCH-002', fullName: 'Musa Ibrahim', gender: 'Male', classId: 'cls-b', status: 'Active', createdAt: '', updatedAt: '' },
  ];
  assert.equal(normalizeStudentNameForDuplicateCheck('  Amina   BELLO   kano '), 'amina bello kano');
  const sameClassMatch = findDuplicateStudentsInClass(students, 'cls-a', '  amina   bello kano ');
  assert.equal(sameClassMatch.length, 1);
  assert.equal(sameClassMatch[0].studentNumber, 'SCH-001');

  // Same name in a different class is NOT flagged
  assert.equal(findDuplicateStudentsInClass(students, 'cls-b', 'Amina Bello Kano').length, 0);
  // Different name in same class is NOT flagged
  assert.equal(findDuplicateStudentsInClass(students, 'cls-a', 'Musa Ibrahim').length, 0);
  // Editing a student's own name (e.g. fixing capitalization/spacing) excludes self
  assert.equal(findDuplicateStudentsInClass(students, 'cls-a', 'Amina Bello Kano', '1').length, 0);
  // Editing a different student to the same name in the same class IS still flagged
  assert.equal(findDuplicateStudentsInClass(students, 'cls-a', 'Amina Bello Kano', '2').length, 1);
});

