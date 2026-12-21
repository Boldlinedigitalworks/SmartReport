import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDayScheduleSlots,
  buildDefaultTimetableConfig,
  canTransitionTimetableStatus,
  generateTimetableEntries,
  revalidateTimetablesAfterAcademicChange,
  splitStandardAndFridaySchedules,
  validateTimetable,
} from './timetableEngine';
import type {
  School,
  SchoolClass,
  SchoolDataset,
  SchoolMember,
  Subject,
  SubjectTeacherAssignment,
  TimetableRecord,
} from '../types/smartreport';
import { ROLE_TEMPLATE_PERMISSIONS } from './permissions';

const now = '2026-01-10T00:00:00Z';

function makeBaseDataset(): SchoolDataset {
  const school: School = {
    id: 'sch_test',
    name: 'Test Grammar College',
    code: 'TGC',
    address: 'Kano',
    contactEmail: 'info@tgc.edu',
    contactPhone: '08000000000',
    environment: 'testing',
    status: 'Active',
    activeSessionId: 'ses_1',
    activeTermId: 'trm_1',
    ownerUid: 'prn_1',
    createdAt: now,
    updatedAt: now,
  };
  const members: SchoolMember[] = [
    {
      uid: 'prn_1',
      schoolId: 'sch_test',
      displayName: 'Principal One',
      staffId: 'TGC-001',
      roleLabel: 'Principal',
      roleTemplates: ['principal'],
      permissions: ROLE_TEMPLATE_PERMISSIONS.principal,
      assignedClassIds: [],
      assignedSubjectAssignments: [],
      classMasterClassIds: [],
      status: 'Active',
      activationMethod: 'google',
      createdAt: now,
      updatedAt: now,
    },
    {
      uid: 'tch_1',
      schoolId: 'sch_test',
      displayName: 'Teacher Math',
      staffId: 'TGC-002',
      roleLabel: 'Subject Teacher',
      roleTemplates: ['subject_teacher'],
      permissions: ROLE_TEMPLATE_PERMISSIONS.subject_teacher,
      assignedClassIds: ['cls_1', 'cls_2'],
      assignedSubjectAssignments: [],
      classMasterClassIds: [],
      status: 'Active',
      activationMethod: 'qr_invite',
      createdAt: now,
      updatedAt: now,
    },
    {
      uid: 'tch_2',
      schoolId: 'sch_test',
      displayName: 'Teacher Eng',
      staffId: 'TGC-003',
      roleLabel: 'Subject Teacher',
      roleTemplates: ['subject_teacher'],
      permissions: ROLE_TEMPLATE_PERMISSIONS.subject_teacher,
      assignedClassIds: ['cls_1', 'cls_2'],
      assignedSubjectAssignments: [],
      classMasterClassIds: [],
      status: 'Active',
      activationMethod: 'qr_invite',
      createdAt: now,
      updatedAt: now,
    },
  ];
  const subjects: Subject[] = [
    { id: 'sub_mth', schoolId: 'sch_test', code: 'MTH', name: 'Mathematics', isActive: true, createdAt: now },
    { id: 'sub_eng', schoolId: 'sch_test', code: 'ENG', name: 'English Language', isActive: true, createdAt: now },
    { id: 'sub_bio', schoolId: 'sch_test', code: 'BIO', name: 'Biology', isActive: true, createdAt: now },
  ];
  const classes: SchoolClass[] = [
    {
      id: 'cls_1',
      schoolId: 'sch_test',
      name: 'Model One',
      code: 'SCI-M1',
      arm: 'SS 1',
      level: 'SS 1',
      departmentCode: 'SCI',
      subjectIds: ['sub_mth', 'sub_eng'],
      isActive: true,
      createdAt: now,
    },
    {
      id: 'cls_2',
      schoolId: 'sch_test',
      name: 'SS One',
      code: 'ART-S1',
      arm: 'SS 1',
      level: 'SS 1',
      departmentCode: 'ART',
      subjectIds: ['sub_mth', 'sub_eng'],
      isActive: true,
      createdAt: now,
    },
  ];
  const subjectAssignments: SubjectTeacherAssignment[] = [
    {
      id: 'cls_1__sub_mth__tch_1',
      schoolId: 'sch_test',
      classId: 'cls_1',
      subjectId: 'sub_mth',
      teacherUid: 'tch_1',
      teacherName: 'Teacher Math',
      assignedByUid: 'prn_1',
      assignedByName: 'Principal One',
      isActive: true,
      assignedAt: now,
      updatedAt: now,
    },
    {
      id: 'cls_2__sub_mth__tch_1',
      schoolId: 'sch_test',
      classId: 'cls_2',
      subjectId: 'sub_mth',
      teacherUid: 'tch_1',
      teacherName: 'Teacher Math',
      assignedByUid: 'prn_1',
      assignedByName: 'Principal One',
      isActive: true,
      assignedAt: now,
      updatedAt: now,
    },
    {
      id: 'cls_1__sub_eng__tch_2',
      schoolId: 'sch_test',
      classId: 'cls_1',
      subjectId: 'sub_eng',
      teacherUid: 'tch_2',
      teacherName: 'Teacher Eng',
      assignedByUid: 'prn_1',
      assignedByName: 'Principal One',
      isActive: true,
      assignedAt: now,
      updatedAt: now,
    },
    {
      id: 'cls_2__sub_eng__tch_2',
      schoolId: 'sch_test',
      classId: 'cls_2',
      subjectId: 'sub_eng',
      teacherUid: 'tch_2',
      teacherName: 'Teacher Eng',
      assignedByUid: 'prn_1',
      assignedByName: 'Principal One',
      isActive: true,
      assignedAt: now,
      updatedAt: now,
    },
  ];

  return {
    school,
    members,
    invitations: [],
    sessions: [],
    terms: [],
    departments: [],
    arms: [],
    classes,
    subjects,
    subjectAssignments,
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
  };
}

test('buildDayScheduleSlots inserts configurable break and supports separate Friday schedule', () => {
  const cfg = buildDefaultTimetableConfig({
    id: 'ttc_1',
    schoolId: 'sch_test',
    sessionId: 'ses_1',
    termId: 'trm_1',
    actorUid: 'prn_1',
    actorName: 'Principal One',
    nowIso: now,
  });
  const mon = buildDayScheduleSlots({
    day: 'Monday',
    openingTime: '08:00',
    teachingPeriods: 8,
    periodDurationMinutes: 40,
    breakRules: [{ id: 'b1', name: 'BREAK FAST', afterPeriod: 4, startTime: '10:40', endTime: '11:00', durationMinutes: 20 }],
  });
  assert.equal(mon.slots.length, 9);
  assert.equal(mon.slots[4].isBreak, true);
  assert.equal(mon.slots[4].breakName, 'BREAK FAST');
  assert.equal(mon.slots[4].startTime, '10:40');
  assert.equal(mon.slots[5].periodNumber, 5);
  assert.equal(mon.slots[5].startTime, '11:00');

  const split = splitStandardAndFridaySchedules(cfg);
  assert.equal(split.standardDays.length, 4);
  assert.equal(split.fridaySchedule?.day, 'Friday');
  assert.equal(split.fridaySchedule?.teachingPeriods, 6);
});

test('generateTimetableEntries creates conflict-free schedule respecting teacher & class constraints', () => {
  const ds = makeBaseDataset();
  const cfg = buildDefaultTimetableConfig({
    id: 'ttc_1',
    schoolId: 'sch_test',
    sessionId: 'ses_1',
    termId: 'trm_1',
    actorUid: 'prn_1',
    actorName: 'Principal One',
    nowIso: now,
  });
  const entries = generateTimetableEntries({ dataset: ds, config: cfg });
  assert.equal(entries.length > 0, true);
  const res = validateTimetable({ dataset: ds, config: cfg, entries });
  assert.equal(res.errorCount, 0);
  assert.equal(res.warningCount, 0);
});

test('validateTimetable detects double-booking, unauthorized teacher, unapproved subject, break overlap, and out-of-hours', () => {
  const ds = makeBaseDataset();
  const cfg = buildDefaultTimetableConfig({
    id: 'ttc_1',
    schoolId: 'sch_test',
    sessionId: 'ses_1',
    termId: 'trm_1',
    actorUid: 'prn_1',
    actorName: 'Principal One',
    nowIso: now,
  });
  const badEntries = [
    // Teacher double booked in two classes at Monday Period 1
    { id: 'e1', classId: 'cls_1', subjectId: 'sub_mth', teacherUid: 'tch_1', teacherName: 'Teacher Math', day: 'Monday' as const, periodNumber: 1, startTime: '08:00', endTime: '08:40' },
    { id: 'e2', classId: 'cls_2', subjectId: 'sub_mth', teacherUid: 'tch_1', teacherName: 'Teacher Math', day: 'Monday' as const, periodNumber: 1, startTime: '08:00', endTime: '08:40' },
    // Class double booked at Monday Period 1
    { id: 'e3', classId: 'cls_1', subjectId: 'sub_eng', teacherUid: 'tch_2', teacherName: 'Teacher Eng', day: 'Monday' as const, periodNumber: 1, startTime: '08:00', endTime: '08:40' },
    // Unapproved subject & unauthorized teacher
    { id: 'e4', classId: 'cls_1', subjectId: 'sub_bio', teacherUid: 'tch_2', teacherName: 'Teacher Eng', day: 'Monday' as const, periodNumber: 2, startTime: '08:40', endTime: '09:20' },
    // Lesson overlapping break
    { id: 'e5', classId: 'cls_2', subjectId: 'sub_eng', teacherUid: 'tch_2', teacherName: 'Teacher Eng', day: 'Monday' as const, periodNumber: 4, startTime: '10:30', endTime: '11:00' },
    // Outside working hours
    { id: 'e6', classId: 'cls_2', subjectId: 'sub_eng', teacherUid: 'tch_2', teacherName: 'Teacher Eng', day: 'Monday' as const, periodNumber: 8, startTime: '15:00', endTime: '15:40' },
  ];

  const res = validateTimetable({ dataset: ds, config: cfg, entries: badEntries });
  const codes = new Set(res.conflicts.map((c) => c.code));
  assert.equal(codes.has('TEACHER_DOUBLE_BOOKED'), true);
  assert.equal(codes.has('CLASS_DOUBLE_BOOKED'), true);
  assert.equal(codes.has('UNAPPROVED_SUBJECT'), true);
  assert.equal(codes.has('UNAUTHORIZED_TEACHER'), true);
  assert.equal(codes.has('LESSON_IN_BREAK'), true);
  assert.equal(codes.has('OUTSIDE_WORKING_HOURS'), true);
  assert.equal(res.errorCount >= 6, true);
});

test('workflow enforces strict Draft -> Generated -> Conflict Review -> Principal Review -> Approved -> Published order and blocks invalid approval', () => {
  assert.equal(canTransitionTimetableStatus('Draft', 'Published', 0).allowed, false);
  assert.equal(canTransitionTimetableStatus('Generated', 'Approved', 0).allowed, false);
  assert.equal(canTransitionTimetableStatus('Principal Review', 'Approved', 2).allowed, false);
  assert.equal(canTransitionTimetableStatus('Principal Review', 'Approved', 0).allowed, true);
  assert.equal(canTransitionTimetableStatus('Approved', 'Published', 1).allowed, false);
  assert.equal(canTransitionTimetableStatus('Approved', 'Published', 0).allowed, true);
  assert.equal(canTransitionTimetableStatus('Published', 'Superseded', 0).allowed, true);
});

test('revalidateTimetablesAfterAcademicChange flags published timetable when assignment revoked without overwriting status', () => {
  const ds = makeBaseDataset();
  const cfg = buildDefaultTimetableConfig({
    id: 'ttc_1',
    schoolId: 'sch_test',
    sessionId: 'ses_1',
    termId: 'trm_1',
    actorUid: 'prn_1',
    actorName: 'Principal One',
    nowIso: now,
  });
  const entries = generateTimetableEntries({ dataset: ds, config: cfg });
  const tt: TimetableRecord = {
    id: 'tt_v1',
    schoolId: 'sch_test',
    sessionId: 'ses_1',
    termId: 'trm_1',
    configId: cfg.id,
    versionNumber: 1,
    title: 'Term 1 Timetable v1',
    status: 'Published',
    isActivePublished: true,
    configSnapshot: cfg,
    entries,
    conflicts: [],
    errorCount: 0,
    warningCount: 0,
    createdByUid: 'prn_1',
    createdByName: 'Principal One',
    createdAt: now,
    updatedAt: now,
  };
  ds.timetables = [tt];

  // Revoke Teacher Math from Model One
  ds.subjectAssignments = ds.subjectAssignments.map((a) =>
    a.id === 'cls_1__sub_mth__tch_1' ? { ...a, isActive: false } : a
  );
  const reval = revalidateTimetablesAfterAcademicChange(ds, 'Subject Teacher assignment revoked');
  assert.equal(reval.impactedCount, 1);
  assert.equal(reval.changedTimetables[0].status, 'Published');
  assert.equal(reval.changedTimetables[0].isActivePublished, true);
  assert.equal(reval.changedTimetables[0].needsRevalidation, true);
  assert.equal(reval.changedTimetables[0].errorCount > 0, true);
});
