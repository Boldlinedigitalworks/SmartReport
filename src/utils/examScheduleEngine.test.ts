import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExamScheduleItem, SchoolDataset } from '../types/smartreport';
import {
  buildSmartCoordinatedProposal,
  detectExamScheduleConflicts,
  detectSharedSubjectsAcrossClasses,
  getActiveInvigilatorOptions,
} from './examScheduleEngine';

function makeDataset(): SchoolDataset {
  const now = '2026-01-10T08:00:00Z';
  return {
    school: {
      id: 'sch_1',
      name: 'Smart High',
      code: 'SMH',
      address: '',
      contactEmail: 'info@smh.edu',
      contactPhone: '0800',
      environment: 'live',
      status: 'Active',
      ownerUid: 'u_prn',
      activeSessionId: 'ses_1',
      activeTermId: 'trm_1',
      configuredArms: ['SS 1'],
      createdAt: now,
      updatedAt: now,
    },
    members: [
      {
        uid: 'u_t1',
        schoolId: 'sch_1',
        displayName: 'Bello Musa',
        staffId: 'SMH-001',
        roleLabel: 'Subject Teacher',
        roleTemplates: ['subject_teacher'],
        permissions: ['enter_ca', 'enter_exam', 'submit_assessments'],
        status: 'Active',
        activationMethod: 'email_password',
        assignedClassIds: ['cls_sci', 'cls_art'],
        assignedSubjectAssignments: [{ classId: 'cls_sci', subjectId: 'sub_mth_shared' }],
        classMasterClassIds: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        uid: 'u_t2',
        schoolId: 'sch_1',
        displayName: 'Amina Yusuf',
        staffId: 'SMH-002',
        roleLabel: 'Class Master',
        roleTemplates: ['class_master'],
        permissions: ['manage_students', 'submit_class_for_approval'],
        status: 'Active',
        activationMethod: 'email_password',
        assignedClassIds: ['cls_sci'],
        assignedSubjectAssignments: [],
        classMasterClassIds: ['cls_sci'],
        createdAt: now,
        updatedAt: now,
      },
      {
        uid: 'u_susp',
        schoolId: 'sch_1',
        displayName: 'Suspended Staff',
        staffId: 'SMH-003',
        roleLabel: 'Subject Teacher',
        roleTemplates: ['subject_teacher'],
        permissions: [],
        status: 'Suspended',
        activationMethod: 'email_password',
        assignedClassIds: [],
        assignedSubjectAssignments: [],
        classMasterClassIds: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
    invitations: [],
    sessions: [
      {
        id: 'ses_1',
        schoolId: 'sch_1',
        name: '2025/2026',
        startDate: '2025-09-08',
        isActive: true,
        isClosed: false,
        createdAt: now,
      },
    ],
    terms: [
      {
        id: 'trm_1',
        schoolId: 'sch_1',
        sessionId: 'ses_1',
        name: 'First Term',
        startDate: '2025-09-08',
        endDate: '2025-12-12',
        nextTermResumptionDate: '2026-01-12',
        isActive: true,
        isClosed: false,
        createdAt: now,
      },
    ],
    departments: [
      { id: 'dep_sci', schoolId: 'sch_1', name: 'Science', code: 'SCI', isActive: true, createdAt: now },
      { id: 'dep_art', schoolId: 'sch_1', name: 'Arts', code: 'ART', isActive: true, createdAt: now },
    ],
    arms: [{ id: 'arm_1', schoolId: 'sch_1', name: 'SS 1', code: 'SS1', isActive: true, createdAt: now }],
    classes: [
      {
        id: 'cls_sci',
        schoolId: 'sch_1',
        name: 'SS 1 Science',
        code: 'SS1S',
        level: 'SSS',
        arm: 'SS 1',
        departmentId: 'dep_sci',
        departmentCode: 'SCI',
        subjectIds: ['sub_mth_shared', 'sub_same_name_a'],
        isActive: true,
        createdAt: now,
      },
      {
        id: 'cls_art',
        schoolId: 'sch_1',
        name: 'SS 1 Arts',
        code: 'SS1A',
        level: 'SSS',
        arm: 'SS 1',
        departmentId: 'dep_art',
        departmentCode: 'ART',
        subjectIds: ['sub_mth_shared', 'sub_same_name_b'],
        isActive: true,
        createdAt: now,
      },
    ],
    subjects: [
      { id: 'sub_mth_shared', schoolId: 'sch_1', name: 'Mathematics', code: 'MTH', isActive: true, createdAt: now },
      // Deliberately identical names with DIFFERENT subjectIds — must NOT be treated as shared!
      { id: 'sub_same_name_a', schoolId: 'sch_1', name: 'General Studies', code: 'GST1', isActive: true, createdAt: now },
      { id: 'sub_same_name_b', schoolId: 'sch_1', name: 'General Studies', code: 'GST2', isActive: true, createdAt: now },
    ],
    subjectAssignments: [],
    students: [],
    examSchedules: [],
    timetableConfigs: [],
    timetables: [],
    notifications: [],
    assessmentConfigs: [],
    gradingConfigs: [],
    remarkConfigs: [],
    assessments: [],
    reportCards: [],
    corrections: [],
    signatures: [],
    auditLogs: [],
    attendanceRegisters: [],
    attendanceRecords: [],
    classWorkflows: [],
  };
}

test('getActiveInvigilatorOptions lists only Active registered staff', () => {
  const ds = makeDataset();
  const opts = getActiveInvigilatorOptions(ds.members);
  assert.deepEqual(opts.map((o) => o.uid), ['u_t2', 'u_t1']);
  assert.equal(opts.some((o) => o.uid === 'u_susp'), false);
});

test('detectSharedSubjectsAcrossClasses uses real subjectId links and never name similarity', () => {
  const ds = makeDataset();
  const groups = detectSharedSubjectsAcrossClasses(ds);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].subjectId, 'sub_mth_shared');
  assert.equal(groups[0].hasMultipleSections, true);
  assert.deepEqual(groups[0].sectionLabels, ['Arts', 'Science']);
  assert.equal(groups[0].classes.length, 2);
});

test('detectExamScheduleConflicts catches duplicate, class, invigilator, and venue clashes while allowing shared coordinated exam', () => {
  const ds = makeDataset();
  const existing: ExamScheduleItem[] = [
    {
      id: 'ex_1',
      schoolId: 'sch_1',
      sessionId: 'ses_1',
      termId: 'trm_1',
      classId: 'cls_sci',
      subjectId: 'sub_same_name_a',
      examDate: '2026-03-16',
      startTime: '09:00',
      endTime: '11:00',
      venue: 'Main Hall',
      invigilatorUid: 'u_t1',
      invigilatorName: 'Bello Musa',
      createdBy: 'EO',
      createdAt: '2026-01-10T08:00:00Z',
    },
  ];

  // Clash on class, venue, and invigilator
  const clashes = detectExamScheduleConflicts({
    existing,
    proposed: [
      {
        id: 'ex_2',
        schoolId: 'sch_1',
        sessionId: 'ses_1',
        termId: 'trm_1',
        classId: 'cls_sci',
        subjectId: 'sub_mth_shared',
        examDate: '2026-03-16',
        startTime: '10:00',
        endTime: '12:00',
        venue: 'main hall',
        invigilatorUid: 'u_t1',
        invigilatorName: 'Bello Musa',
        createdBy: 'EO',
        createdAt: '2026-01-10T08:00:00Z',
      },
    ],
    dataset: ds,
  });
  const codes = new Set(clashes.map((c) => c.code));
  assert.equal(codes.has('CLASS_TIME_CLASH'), true);
  assert.equal(codes.has('VENUE_CLASH'), true);
  assert.equal(codes.has('INVIGILATOR_CLASH'), true);

  // Coordinated shared subject proposal in same hall/time with zero errors
  let n = 0;
  const proposal = buildSmartCoordinatedProposal({
    dataset: ds,
    subjectId: 'sub_mth_shared',
    classIds: ['cls_sci', 'cls_art'],
    examDate: '2026-03-18',
    startTime: '09:00',
    endTime: '11:00',
    sharedVenue: 'Assembly Hall',
    perClassOverrides: {
      cls_sci: { invigilatorUid: 'u_t2' },
      cls_art: { invigilatorUid: 'u_t2' },
    },
    examGroupId: 'exg_1',
    actorName: 'Exam Officer',
    makeId: (p) => `${p}_${++n}`,
  });
  assert.equal(proposal.items.length, 2);
  assert.equal(proposal.errorCount, 0);
  assert.equal(proposal.items[0].examGroupId, 'exg_1');
  assert.equal(proposal.items[1].examGroupId, 'exg_1');
});
