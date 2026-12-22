import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStudentHistorySummaries,
  getSharedSubjectOptions,
} from './academicHistory';
import type {
  AcademicSession,
  AcademicTerm,
  AssessmentRecord,
  SchoolClass,
  Student,
  Subject,
} from '../types/smartreport';

const sessions: AcademicSession[] = [
  { id: 'ses-1', schoolId: 'sch-1', name: '2025/2026', startDate: '', endDate: '', isActive: true, isClosed: false, createdAt: '' },
];
const terms: AcademicTerm[] = [
  { id: 'trm-1', schoolId: 'sch-1', sessionId: 'ses-1', name: 'First Term', startDate: '', endDate: '', nextTermResumptionDate: '', isActive: true, isClosed: false, createdAt: '' },
];
const classes: SchoolClass[] = [
  { id: 'cls-2', schoolId: 'sch-1', name: 'SS 2', arm: 'Model One', level: 'SSS', subjectIds: ['sub-eng', 'sub-mth', 'sub-phy'], createdAt: '' },
  { id: 'cls-1', schoolId: 'sch-1', name: 'SS 1', arm: 'Model One', level: 'SSS', subjectIds: ['sub-eng', 'sub-mth', 'sub-bio'], createdAt: '' },
];
const subjects: Subject[] = [
  { id: 'sub-phy', schoolId: 'sch-1', name: 'Physics', code: 'PHY', createdAt: '' },
  { id: 'sub-mth', schoolId: 'sch-1', name: 'Mathematics', code: 'MTH', isCore: true, createdAt: '' },
  { id: 'sub-eng', schoolId: 'sch-1', name: 'English Language', code: 'ENG', isCore: true, createdAt: '' },
  { id: 'sub-bio', schoolId: 'sch-1', name: 'Biology', code: 'BIO', createdAt: '' },
];
const students: Student[] = [
  { id: 's-1', schoolId: 'sch-1', studentNumber: 'STD-001', fullName: 'Zainab Musa', gender: 'Female', classId: 'cls-2', status: 'Active', createdAt: '', updatedAt: '' },
  { id: 's-2', schoolId: 'sch-1', studentNumber: 'STD-002', fullName: 'Bala Ibrahim', gender: 'Male', classId: 'cls-1', status: 'Active', createdAt: '', updatedAt: '' },
  { id: 's-3', schoolId: 'sch-1', studentNumber: 'STD-003', fullName: 'Amina Bello', gender: 'Female', classId: 'cls-1', status: 'Active', createdAt: '', updatedAt: '' },
];
const assessments: AssessmentRecord[] = [
  {
    id: 'a-1', schoolId: 'sch-1', sessionId: 'ses-1', termId: 'trm-1', classId: 'cls-1', subjectId: 'sub-eng', studentId: 's-2',
    teacherUid: 't-1', ca1: 12, ca2: 14, exam: 44, maxCa1: 20, maxCa2: 20, maxExam: 60, combinedCa: 26, totalScore: 70,
    grade: 'B', gradeDescription: 'Good', status: 'Approved', updatedBy: 't-1', updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'a-2', schoolId: 'sch-1', sessionId: 'ses-1', termId: 'trm-1', classId: 'cls-1', subjectId: 'sub-eng', studentId: 's-3',
    teacherUid: 't-1', ca1: 16, ca2: 18, exam: 52, maxCa1: 20, maxCa2: 20, maxExam: 60, combinedCa: 34, totalScore: 86,
    grade: 'A', gradeDescription: 'Excellent', status: 'Approved', updatedBy: 't-1', updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'a-3', schoolId: 'sch-1', sessionId: 'ses-1', termId: 'trm-1', classId: 'cls-2', subjectId: 'sub-eng', studentId: 's-1',
    teacherUid: 't-1', ca1: 18, ca2: 19, exam: 55, maxCa1: 20, maxCa2: 20, maxExam: 60, combinedCa: 37, totalScore: 92,
    grade: 'A', gradeDescription: 'Excellent', status: 'Published', updatedBy: 't-1', updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'a-4', schoolId: 'sch-1', sessionId: 'ses-1', termId: 'trm-1', classId: 'cls-1', subjectId: 'sub-bio', studentId: 's-3',
    teacherUid: 't-1', ca1: 15, ca2: 15, exam: 50, maxCa1: 20, maxCa2: 20, maxExam: 60, combinedCa: 30, totalScore: 80,
    grade: 'A', gradeDescription: 'Excellent', status: 'Approved', updatedBy: 't-1', updatedAt: '2026-01-01T00:00:00Z',
  },
];

test('getSharedSubjectOptions orders English and Maths first and marks multi-class subjects as general', () => {
  const options = getSharedSubjectOptions(classes, subjects);
  assert.equal(options[0].subject.code, 'ENG');
  assert.equal(options[0].isGeneralAcrossClasses, true);
  assert.equal(options[0].classCount, 2);
  assert.equal(options[1].subject.code, 'MTH');
  assert.equal(options[1].isGeneralAcrossClasses, true);
  assert.equal(options[1].classCount, 2);
  const phy = options.find((o) => o.subject.code === 'PHY');
  assert.equal(phy?.isGeneralAcrossClasses, false);
  assert.equal(phy?.classCount, 1);
});

test('buildStudentHistorySummaries returns all students sorted by class then name by default', () => {
  const rows = buildStudentHistorySummaries({
    students,
    classes,
    subjects,
    sessions,
    terms,
    reportCards: [],
    assessments,
  });

  assert.equal(rows.length, 3);
  // SS 1 students come before SS 2, alphabetically inside SS 1
  assert.equal(rows[0].student.fullName, 'Amina Bello');
  assert.equal(rows[1].student.fullName, 'Bala Ibrahim');
  assert.equal(rows[2].student.fullName, 'Zainab Musa');
  assert.equal(rows[0].cumulativeAverage, 83);
  assert.equal(rows[2].latestStatus, 'Published');
});

test('buildStudentHistorySummaries filters across all classes for a shared general subject ranked by score', () => {
  const rows = buildStudentHistorySummaries({
    students,
    classes,
    subjects,
    sessions,
    terms,
    reportCards: [],
    assessments,
    subjectFilter: 'sub-eng',
  });

  assert.equal(rows.length, 3);
  assert.equal(rows[0].student.fullName, 'Zainab Musa');
  assert.equal(rows[0].subjectLatestTotal, 92);
  assert.equal(rows[1].student.fullName, 'Amina Bello');
  assert.equal(rows[1].subjectLatestTotal, 86);
  assert.equal(rows[2].student.fullName, 'Bala Ibrahim');
  assert.equal(rows[2].subjectLatestTotal, 70);

  // Biology is only in SS 1, so SS 2 student is excluded
  const bioRows = buildStudentHistorySummaries({
    students,
    classes,
    subjects,
    sessions,
    terms,
    reportCards: [],
    assessments,
    subjectFilter: 'sub-bio',
  });
  assert.equal(bioRows.length, 2);
  assert.equal(bioRows.some((r) => r.student.fullName === 'Zainab Musa'), false);
});
