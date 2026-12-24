import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRoleDashboardMetrics } from './dashboardMetrics';
import { ROLE_TEMPLATE_PERMISSIONS } from './permissions';
import type { SchoolDataset, SchoolMember } from '../types/smartreport';

function buildMinimalDataset(): SchoolDataset {
  return {
    school: {
      id: 'sch_1',
      name: 'Demo High',
      code: 'DMH',
      address: '',
      contactEmail: '',
      contactPhone: '',
      environment: 'live',
      status: 'Active',
      activeSessionId: 'ses_1',
      activeTermId: 'trm_1',
      ownerUid: 'u_principal',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    members: [
      {
        uid: 'u_principal',
        schoolId: 'sch_1',
        displayName: 'Principal One',
        staffId: 'DMH-001',
        email: 'p@example.com',
        emailVerified: true,
        roleLabel: 'Principal',
        roleTemplates: ['principal'],
        permissions: ROLE_TEMPLATE_PERMISSIONS.principal,
        assignedClassIds: [],
        assignedSubjectAssignments: [],
        classMasterClassIds: [],
        status: 'Active',
        activationMethod: 'google',
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
      {
        uid: 'u_teacher',
        schoolId: 'sch_1',
        displayName: 'Teacher One',
        staffId: 'DMH-002',
        email: 't@example.com',
        emailVerified: false,
        roleLabel: 'Subject Teacher',
        roleTemplates: ['subject_teacher'],
        permissions: ROLE_TEMPLATE_PERMISSIONS.subject_teacher,
        assignedClassIds: ['cls_1'],
        assignedSubjectAssignments: [
          { classId: 'cls_1', subjectId: 'sub_math' },
        ],
        classMasterClassIds: [],
        status: 'Active',
        activationMethod: 'email_password',
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
    ],
    invitations: [],
    sessions: [],
    terms: [],
    departments: [{ id: 'd1', schoolId: 'sch_1', code: 'SCI', name: 'Science', createdAt: '2026-01-01' }],
    arms: [],
    classes: [
      { id: 'cls_1', schoolId: 'sch_1', name: 'SS 1', code: 'SS1', level: 'Senior Secondary', subjectIds: ['sub_math'], createdAt: '2026-01-01' },
      { id: 'cls_2', schoolId: 'sch_1', name: 'SS 2', code: 'SS2', level: 'Senior Secondary', subjectIds: ['sub_eng'], createdAt: '2026-01-01' },
    ],
    subjects: [
      { id: 'sub_math', schoolId: 'sch_1', code: 'MTH', name: 'Mathematics', createdAt: '2026-01-01' },
      { id: 'sub_eng', schoolId: 'sch_1', code: 'ENG', name: 'English', createdAt: '2026-01-01' },
    ],
    subjectAssignments: [],
    students: [
      { id: 'st_1', schoolId: 'sch_1', classId: 'cls_1', studentNumber: '001', fullName: 'Student A', gender: 'Male', status: 'Active', createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      { id: 'st_2', schoolId: 'sch_1', classId: 'cls_1', studentNumber: '002', fullName: 'Student B', gender: 'Female', status: 'Active', createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      { id: 'st_3', schoolId: 'sch_1', classId: 'cls_2', studentNumber: '003', fullName: 'Student C', gender: 'Male', status: 'Active', createdAt: '2026-01-01', updatedAt: '2026-01-01' },
    ],
    examSchedules: [],
    timetableConfigs: [],
    timetables: [],
    notifications: [],
    assessmentConfigs: [],
    gradingConfigs: [],
    remarkConfigs: [],
    assessments: [
      {
        id: 'a1',
        schoolId: 'sch_1',
        sessionId: 'ses_1',
        termId: 'trm_1',
        classId: 'cls_1',
        subjectId: 'sub_math',
        studentId: 'st_1',
        teacherUid: 'u_teacher',
        maxCa1: 20,
        maxCa2: 20,
        maxExam: 60,
        ca1: 15,
        ca2: 15,
        exam: 45,
        combinedCa: 30,
        totalScore: 75,
        grade: 'A',
        gradeDescription: 'Very Good',
        status: 'Submitted',
        updatedBy: 'Teacher One',
        updatedAt: '2026-01-01',
      },
    ],
    reportCards: [],
    corrections: [],
    signatures: [],
    auditLogs: [],
  };
}

test('Subject Teacher dashboard excludes school-wide counts and scopes strictly to assigned subjects', () => {
  const ds = buildMinimalDataset();
  const teacher = ds.members[1];
  const res = computeRoleDashboardMetrics(ds, teacher);
  const allCards = [...res.primaryCards, ...res.secondaryCards];
  const labels = allCards.map((c) => c.label);

  assert.equal(res.isSchoolWide, false);
  assert.equal(labels.includes('Total Staff'), false);
  assert.equal(labels.includes('Sections'), false);
  assert.equal(labels.includes('Active Students'), false);

  const byId = new Map(allCards.map((c) => [c.id, c.value]));
  assert.equal(byId.get('st_classes'), 1);
  assert.equal(byId.get('st_subjects'), 1);
  assert.equal(byId.get('st_students'), 2);
  assert.equal(byId.get('st_entered'), 1);
  assert.equal(byId.get('st_pending'), 1);
  assert.equal(byId.get('st_submitted'), 1);
});

test('Principal dashboard shows school-wide metrics including Sections instead of Departments', () => {
  const ds = buildMinimalDataset();
  const principal: SchoolMember = ds.members[0];
  const res = computeRoleDashboardMetrics(ds, principal);
  const allCards = [...res.primaryCards, ...res.secondaryCards];
  const labels = allCards.map((c) => c.label);

  assert.equal(res.isSchoolWide, true);
  assert.equal(labels.includes('Sections'), true);
  assert.equal(labels.includes('Departments'), false);
  const byId = new Map(allCards.map((c) => [c.id, c.value]));
  assert.equal(byId.get('active_students'), 3);
  assert.equal(byId.get('classes_count'), 2);
  assert.equal(byId.get('total_staff'), 2);
});
