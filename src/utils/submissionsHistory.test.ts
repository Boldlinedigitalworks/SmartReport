import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSubmissionHistoryBatches } from './submissionsHistory';
import type { AssessmentRecord } from '../types/smartreport';

const makeAssessment = (overrides: Partial<AssessmentRecord> = {}): AssessmentRecord => ({
  id: 'as-1',
  schoolId: 'sch-1',
  sessionId: 'ses-1',
  termId: 'trm-1',
  classId: 'cls-1',
  subjectId: 'sub-1',
  studentId: 'stu-1',
  teacherUid: 't-1',
  ca1: 15,
  ca2: 18,
  exam: 55,
  maxCa1: 20,
  maxCa2: 20,
  maxExam: 60,
  combinedCa: 33,
  totalScore: 88,
  grade: 'A',
  gradeDescription: 'Excellent',
  status: 'Submitted',
  updatedBy: 't-1',
  updatedAt: '2026-06-10T10:00:00Z',
  submittedAt: '2026-06-10T10:05:00Z',
  ...overrides,
});

test('buildSubmissionHistoryBatches excludes drafts by default and scopes to actor records', () => {
  const records = [
    makeAssessment({ id: 'a1', studentId: 'stu-1', status: 'Submitted', totalScore: 80 }),
    makeAssessment({ id: 'a2', studentId: 'stu-2', status: 'Verified', totalScore: 90, verifiedByName: 'Mal. Sadiq' }),
    makeAssessment({ id: 'a3', studentId: 'stu-1', subjectId: 'sub-2', status: 'Draft', totalScore: 70 }),
    makeAssessment({ id: 'a4', studentId: 'stu-1', teacherUid: 'other', updatedBy: 'other', subjectId: 'sub-3', status: 'Submitted' }),
  ];

  const batches = buildSubmissionHistoryBatches({
    assessments: records,
    sessions: [{ id: 'ses-1', schoolId: 'sch-1', name: '2025/2026', startDate: '', endDate: '', isActive: true, isClosed: false, createdAt: '' }],
    terms: [{ id: 'trm-1', schoolId: 'sch-1', sessionId: 'ses-1', name: 'First Term', startDate: '', endDate: '', nextTermResumptionDate: '', isActive: true, isClosed: false, createdAt: '' }],
    classes: [{ id: 'cls-1', schoolId: 'sch-1', name: 'SS 1', arm: 'Model One', level: 'SSS', subjectIds: ['sub-1', 'sub-2'], createdAt: '' }],
    subjects: [
      { id: 'sub-1', schoolId: 'sch-1', name: 'English Language', code: 'ENG', createdAt: '' },
      { id: 'sub-2', schoolId: 'sch-1', name: 'Mathematics', code: 'MTH', createdAt: '' },
    ],
    students: [
      { id: 'stu-1', schoolId: 'sch-1', studentNumber: 'STD-001', fullName: 'Amina Bello', gender: 'Female', classId: 'cls-1', status: 'Active', createdAt: '', updatedAt: '' },
      { id: 'stu-2', schoolId: 'sch-1', studentNumber: 'STD-002', fullName: 'Bala Musa', gender: 'Male', classId: 'cls-1', status: 'Active', createdAt: '', updatedAt: '' },
    ],
    actorUid: 't-1',
    assignedPairs: [{ classId: 'cls-1', subjectId: 'sub-1' }],
  });

  assert.equal(batches.length, 1);
  assert.equal(batches[0].subjectName, 'English Language');
  assert.equal(batches[0].totalRecords, 2);
  assert.equal(batches[0].averageScore, 85);
  assert.equal(batches[0].verifiedByName, 'Mal. Sadiq');
  assert.equal(batches[0].primaryStatus, 'Submitted');
});

test('buildSubmissionHistoryBatches highlights Returned for correction and supports draft toggle + search', () => {
  const records = [
    makeAssessment({ id: 'r1', studentId: 'stu-1', status: 'Approved', totalScore: 76 }),
    makeAssessment({ id: 'r2', studentId: 'stu-2', status: 'Returned for correction', returnReason: 'Check Exam sheet', totalScore: 44 }),
    makeAssessment({ id: 'r3', studentId: 'stu-1', subjectId: 'sub-2', status: 'Draft', totalScore: 60 }),
  ];

  const withDrafts = buildSubmissionHistoryBatches({
    assessments: records,
    sessions: [{ id: 'ses-1', schoolId: 'sch-1', name: '2025/2026', startDate: '', endDate: '', isActive: true, isClosed: false, createdAt: '' }],
    terms: [{ id: 'trm-1', schoolId: 'sch-1', sessionId: 'ses-1', name: 'First Term', startDate: '', endDate: '', nextTermResumptionDate: '', isActive: true, isClosed: false, createdAt: '' }],
    classes: [{ id: 'cls-1', schoolId: 'sch-1', name: 'SS 1', arm: 'Model One', level: 'SSS', subjectIds: ['sub-1', 'sub-2'], createdAt: '' }],
    subjects: [
      { id: 'sub-1', schoolId: 'sch-1', name: 'English Language', code: 'ENG', createdAt: '' },
      { id: 'sub-2', schoolId: 'sch-1', name: 'Mathematics', code: 'MTH', createdAt: '' },
    ],
    students: [
      { id: 'stu-1', schoolId: 'sch-1', studentNumber: 'STD-001', fullName: 'Amina Bello', gender: 'Female', classId: 'cls-1', status: 'Active', createdAt: '', updatedAt: '' },
      { id: 'stu-2', schoolId: 'sch-1', studentNumber: 'STD-002', fullName: 'Bala Musa', gender: 'Male', classId: 'cls-1', status: 'Active', createdAt: '', updatedAt: '' },
    ],
    actorUid: 't-1',
    assignedPairs: [],
    includeDrafts: true,
  });

  assert.equal(withDrafts.length, 2);
  const eng = withDrafts.find((b) => b.subjectCode === 'ENG');
  assert.equal(eng?.primaryStatus, 'Returned for correction');
  assert.equal(eng?.returnReason, 'Check Exam sheet');

  const filtered = buildSubmissionHistoryBatches({
    assessments: records,
    sessions: [{ id: 'ses-1', schoolId: 'sch-1', name: '2025/2026', startDate: '', endDate: '', isActive: true, isClosed: false, createdAt: '' }],
    terms: [{ id: 'trm-1', schoolId: 'sch-1', sessionId: 'ses-1', name: 'First Term', startDate: '', endDate: '', nextTermResumptionDate: '', isActive: true, isClosed: false, createdAt: '' }],
    classes: [{ id: 'cls-1', schoolId: 'sch-1', name: 'SS 1', arm: 'Model One', level: 'SSS', subjectIds: ['sub-1', 'sub-2'], createdAt: '' }],
    subjects: [
      { id: 'sub-1', schoolId: 'sch-1', name: 'English Language', code: 'ENG', createdAt: '' },
      { id: 'sub-2', schoolId: 'sch-1', name: 'Mathematics', code: 'MTH', createdAt: '' },
    ],
    students: [
      { id: 'stu-1', schoolId: 'sch-1', studentNumber: 'STD-001', fullName: 'Amina Bello', gender: 'Female', classId: 'cls-1', status: 'Active', createdAt: '', updatedAt: '' },
      { id: 'stu-2', schoolId: 'sch-1', studentNumber: 'STD-002', fullName: 'Bala Musa', gender: 'Male', classId: 'cls-1', status: 'Active', createdAt: '', updatedAt: '' },
    ],
    actorUid: 't-1',
    assignedPairs: [],
    includeDrafts: true,
    search: 'mathematics',
  });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].subjectCode, 'MTH');
  assert.equal(filtered[0].primaryStatus, 'Draft');
});
