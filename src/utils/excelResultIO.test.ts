import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildResultTemplateCsv,
  buildResultTemplateXlsx,
  parseCsvRows,
  parseXlsxRows,
  validateResultImportRows,
} from './excelResultIO';
import type { AssessmentRecord, Student } from '../types/smartreport';

const sampleStudents: Student[] = [
  {
    id: 'stu-2',
    schoolId: 'sch-1',
    studentNumber: 'KMG-2026-002',
    fullName: 'Zainab Musa',
    gender: 'Female',
    classId: 'cls-1',
    status: 'Active',
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'stu-1',
    schoolId: 'sch-1',
    studentNumber: 'KMG-2026-001',
    fullName: 'Amina Bello',
    gender: 'Female',
    classId: 'cls-1',
    status: 'Active',
    createdAt: '',
    updatedAt: '',
  },
];

test('buildResultTemplateXlsx round-trips through parseXlsxRows with sorted students', () => {
  const bytes = buildResultTemplateXlsx({
    schoolName: 'Kano Model College',
    className: 'SS 2 [SCI]',
    subjectLabel: 'MTH | Mathematics',
    sessionName: '2026/2027',
    termName: 'First Term',
    maxCa1: 20,
    maxCa2: 20,
    maxExam: 60,
    students: sampleStudents,
  });

  assert.ok(bytes.byteLength > 500, 'Expected non-empty OOXML zip archive');
  const rows = parseXlsxRows(bytes);
  const headerIdx = rows.findIndex(
    (r) =>
      r[0]?.toLowerCase() === 's/n' &&
      r[1]?.toLowerCase() === 'student id'
  );
  assert.ok(headerIdx >= 0, 'Expected header row inside generated XLSX');
  assert.equal(rows[headerIdx + 1]?.[1], 'KMG-2026-001');
  assert.equal(rows[headerIdx + 1]?.[2], 'Amina Bello');
  assert.equal(rows[headerIdx + 2]?.[1], 'KMG-2026-002');
  assert.equal(rows[headerIdx + 2]?.[2], 'Zainab Musa');
});

test('validateResultImportRows accepts valid whole numbers, flags conflicts, rejects invalid/duplicate/formula/unknown rows', () => {
  const existing: AssessmentRecord[] = [
    {
      id: 'a-1',
      schoolId: 'sch-1',
      sessionId: 'ses-1',
      termId: 'trm-1',
      classId: 'cls-1',
      subjectId: 'sub-1',
      studentId: 'stu-1',
      teacherUid: 't-1',
      ca1: 12,
      ca2: 14,
      exam: 40,
      maxCa1: 20,
      maxCa2: 20,
      maxExam: 60,
      combinedCa: 26,
      totalScore: 66,
      grade: 'B',
      gradeDescription: 'Very Good',
      status: 'Draft',
      updatedBy: 't-1',
      updatedAt: '',
    },
  ];

  const rows: string[][] = [
    ['SmartReport Result Entry Template'],
    ['CLASS', 'SS 2 [SCI]'],
    ['SUBJECT: MTH | Mathematics'],
    ['S/N', 'Student ID', 'Student Name', 'CA1', 'CA2', 'EXAM'],
    ['1', 'KMG-2026-001', 'Amina Bello', '18', '17', '52'], // valid + conflict
    ['2', 'KMG-2026-002', 'Zainab Musa', '15.5', '10', '40'], // invalid decimal
    ['3', 'KMG-2026-999', 'Ghost Student', '10', '10', '30'], // unknown ID
    ['4', 'KMG-2026-002', 'Zainab Musa', '02', '10', '40'], // duplicate ID
    ['5', 'KMG-2026-002', 'Wrong Name', '__FORMULA__', '10', '40'], // formula rejected
  ];

  const result = validateResultImportRows({
    rows,
    students: sampleStudents,
    existingAssessments: existing,
    expectedClassName: 'SS 2 [SCI]',
    expectedSubjectLabel: 'MTH | Mathematics',
    maxCa1: 20,
    maxCa2: 20,
    maxExam: 60,
    canEnterCa: true,
    canEnterExam: true,
  });

  assert.equal(result.fileError, undefined);
  assert.equal(result.validCount, 1);
  assert.equal(result.conflictCount, 1);
  assert.equal(result.invalidCount, 4);
  const validRow = result.rows.find((r) => r.status === 'valid');
  assert.equal(validRow?.studentId, 'stu-1');
  assert.equal(validRow?.ca1, 18);
  assert.equal(validRow?.hasConflict, true);
});

test('validateResultImportRows skips locked records and rejects mismatched class header', () => {
  const lockedExisting: AssessmentRecord[] = [
    {
      id: 'a-lock',
      schoolId: 'sch-1',
      sessionId: 'ses-1',
      termId: 'trm-1',
      classId: 'cls-1',
      subjectId: 'sub-1',
      studentId: 'stu-1',
      teacherUid: 't-1',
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
      status: 'Published',
      updatedBy: 't-1',
      updatedAt: '',
    },
  ];

  const wrongClassRows: string[][] = [
    ['Class:', 'JSS 1 [A]'],
    ['S/N', 'Student ID', 'Student Name', 'CA1', 'CA2', 'EXAM'],
    ['1', 'KMG-2026-001', 'Amina Bello', '15', '15', '50'],
  ];
  const badClass = validateResultImportRows({
    rows: wrongClassRows,
    students: sampleStudents,
    existingAssessments: lockedExisting,
    expectedClassName: 'SS 2 [SCI]',
    expectedSubjectLabel: 'MTH | Mathematics',
    maxCa1: 20,
    maxCa2: 20,
    maxExam: 60,
    canEnterCa: true,
    canEnterExam: true,
  });
  assert.ok(badClass.fileError, 'Expected hard error for mismatched class template');

  const csv = buildResultTemplateCsv({
    schoolName: 'Kano Model College',
    className: 'SS 2 [SCI]',
    subjectLabel: 'MTH | Mathematics',
    sessionName: '2026/2027',
    termName: 'First Term',
    maxCa1: 20,
    maxCa2: 20,
    maxExam: 60,
    students: sampleStudents,
  });
  const parsed = parseCsvRows(csv);
  assert.ok(parsed.length >= 3);
  const csvReport = validateResultImportRows({
    rows: parsed,
    students: sampleStudents,
    existingAssessments: [],
    expectedClassName: 'SS 2 [SCI]',
    expectedSubjectLabel: 'MTH | Mathematics',
    maxCa1: 20,
    maxCa2: 20,
    maxExam: 60,
    canEnterCa: true,
    canEnterExam: true,
  });
  assert.equal(csvReport.fileError, undefined);

  const lockedResult = validateResultImportRows({
    rows: [
      ['S/N', 'Student ID', 'Student Name', 'CA1', 'CA2', 'EXAM'],
      ['1', 'KMG-2026-001', 'Amina Bello', '18', '18', '55'],
      ['2', 'KMG-2026-002', 'Zainab Musa', '16', '15', '48'],
    ],
    students: sampleStudents,
    existingAssessments: lockedExisting,
    expectedClassName: 'SS 2 [SCI]',
    expectedSubjectLabel: 'MTH | Mathematics',
    maxCa1: 20,
    maxCa2: 20,
    maxExam: 60,
    canEnterCa: true,
    canEnterExam: true,
  });
  assert.equal(lockedResult.skippedCount, 1);
  assert.equal(lockedResult.validCount, 1);
  const validRow = lockedResult.rows.find((r) => r.status === 'valid');
  assert.equal(validRow?.studentId, 'stu-2');
});
