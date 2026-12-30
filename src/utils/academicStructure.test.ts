import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyClassMasterReassignment,
  canTeacherAccessClassSubject,
  getClassesUsingSubject,
  getClassMasterClasses,
  getEffectiveTeacherAssignments,
  getEligibleSubjectTeachers,
  getHistoricalDependencies,
  isDuplicateArm,
  isDuplicateClass,
  isDuplicateDepartment,
  isDuplicateSubject,
  makeSubjectAssignmentId,
  planBulkClassSubjectAssignments,
  planPermanentClassDeletion,
  planSafeClassArchival,
  syncClassMasterMembership,
  validateClassMasterAssignment,
  validateSubjectTeacherAssignment,
} from './academicStructure';
import type {
  AcademicArm,
  Department,
  School,
  SchoolClass,
  SchoolMember,
  Subject,
  SubjectTeacherAssignment,
} from '../types/smartreport';
import { ROLE_TEMPLATE_PERMISSIONS } from './permissions';

const now = '2026-01-10T00:00:00Z';

const school: School = {
  id: 'sch-1',
  name: 'Model College',
  code: 'MDL',
  address: 'Kano',
  contactEmail: 'info@mdl.edu',
  contactPhone: '08000000000',
  environment: 'testing',
  status: 'Active',
  activeSessionId: 'ses-1',
  activeTermId: 'trm-1',
  ownerUid: 'prn-1',
  createdAt: now,
  updatedAt: now,
};

const departments: Department[] = [
  { id: 'dep-sci', schoolId: 'sch-1', code: 'SCI', name: 'Science', isActive: true, createdAt: now },
  { id: 'dep-art', schoolId: 'sch-1', code: 'ART', name: 'Art', isActive: true, createdAt: now },
];

const arms: AcademicArm[] = [
  { id: 'arm-ss1', schoolId: 'sch-1', code: 'SS1', name: 'SS 1', isActive: true, createdAt: now },
];

const subjects: Subject[] = [
  { id: 'sub-eng', schoolId: 'sch-1', code: 'ENG', name: 'English Language', isShared: true, isActive: true, createdAt: now },
  { id: 'sub-bio', schoolId: 'sch-1', code: 'BIO', name: 'Biology', departmentIds: ['dep-sci'], isShared: false, isActive: true, createdAt: now },
  { id: 'sub-lit', schoolId: 'sch-1', code: 'LIT', name: 'Literature', departmentIds: ['dep-art'], isShared: false, isActive: true, createdAt: now },
];

const classes: SchoolClass[] = [
  {
    id: 'cls-sci-m1',
    schoolId: 'sch-1',
    name: 'Model One',
    code: 'SCI-M1',
    armId: 'arm-ss1',
    arm: 'SS 1',
    level: 'SS 1',
    departmentId: 'dep-sci',
    departmentCode: 'SCI',
    classMasterUid: 'cm-sci',
    subjectIds: ['sub-eng', 'sub-bio'],
    isActive: true,
    createdAt: now,
  },
  {
    id: 'cls-art-s1',
    schoolId: 'sch-1',
    name: 'SS One',
    code: 'ART-S1',
    armId: 'arm-ss1',
    arm: 'SS 1',
    level: 'SS 1',
    departmentId: 'dep-art',
    departmentCode: 'ART',
    classMasterUid: 'cm-art',
    subjectIds: ['sub-eng', 'sub-lit'],
    isActive: true,
    createdAt: now,
  },
];

const makeMember = (overrides: Partial<SchoolMember>): SchoolMember => ({
  uid: 'u-x',
  schoolId: 'sch-1',
  displayName: 'Staff Member',
  staffId: 'MDL-STF-001',
  roleLabel: 'Subject Teacher',
  roleTemplates: ['subject_teacher'],
  permissions: [...ROLE_TEMPLATE_PERMISSIONS.subject_teacher],
  assignedClassIds: [],
  assignedSubjectAssignments: [],
  classMasterClassIds: [],
  status: 'Active',
  activationMethod: 'google',
  createdAt: now,
  updatedAt: now,
  ...overrides,
});

const principal = makeMember({
  uid: 'prn-1',
  displayName: 'Dr. Principal',
  roleLabel: 'Principal',
  roleTemplates: ['principal'],
  permissions: [...ROLE_TEMPLATE_PERMISSIONS.principal],
});

const cmSci = makeMember({
  uid: 'cm-sci',
  displayName: 'Class Master Science',
  roleLabel: 'Class Master',
  roleTemplates: ['class_master'],
  permissions: [...ROLE_TEMPLATE_PERMISSIONS.class_master],
  classMasterClassIds: ['cls-sci-m1'],
});

const teacherA = makeMember({ uid: 'tch-a', displayName: 'Teacher Alpha', staffId: 'MDL-TCH-001' });
const teacherB = makeMember({ uid: 'tch-b', displayName: 'Teacher Beta', staffId: 'MDL-TCH-002' });
const inactiveTeacher = makeMember({ uid: 'tch-off', displayName: 'Teacher Off', status: 'Suspended' });
const otherSchoolTeacher = makeMember({ uid: 'tch-other', schoolId: 'sch-2', displayName: 'Outsider' });

test('duplicate validation prevents duplicate departments, arms, subjects, and classes', () => {
  assert.equal(isDuplicateDepartment(departments, 'science', 'SC2').duplicate, true);
  assert.equal(isDuplicateDepartment(departments, 'Commercial', 'SCI').duplicate, true);
  assert.equal(isDuplicateDepartment(departments, 'Commercial', 'COM').duplicate, false);

  assert.equal(isDuplicateArm(arms, 'ss 1', 'S1').duplicate, true);
  assert.equal(isDuplicateArm(arms, 'Senior One', 'SS1').duplicate, true);
  assert.equal(isDuplicateArm(arms, 'SS 2', 'SS2').duplicate, false);

  assert.equal(isDuplicateSubject(subjects, 'english language', 'ENL').duplicate, true);
  assert.equal(isDuplicateSubject(subjects, 'Eng Lang', 'ENG').duplicate, true);
  assert.equal(isDuplicateSubject(subjects, 'Physics', 'PHY').duplicate, false);

  // Same arm can be reused across different departments without duplication
  assert.equal(
    isDuplicateClass(classes, 'Model One', 'ARB-M1', 'dep-arb', 'arm-ss1', 'SS 1').duplicate,
    false
  );
  assert.equal(
    isDuplicateClass(classes, 'Model One', 'SCI-M1', 'dep-sci', 'arm-ss1', 'SS 1').duplicate,
    true
  );
  // Shared subject appears across multiple classes without duplicating catalogue entries
  assert.equal(getClassesUsingSubject(classes, 'sub-eng').length, 2);
  assert.equal(getClassesUsingSubject(classes, 'sub-bio').length, 1);
});

test('Class Master can assign eligible active Subject Teachers ONLY within assigned class and approved subjects', () => {
  const dataset = { school, classes, subjects };

  // Allowed: Science Class Master assigns active Subject Teacher to approved Biology in Model One
  assert.equal(
    validateSubjectTeacherAssignment({
      dataset,
      actor: cmSci,
      isPrincipalOrOwner: false,
      classId: 'cls-sci-m1',
      subjectId: 'sub-bio',
      targetTeacher: teacherA,
    }).allowed,
    true
  );

  // Denied: Science Class Master tries to assign teacher to Art class
  assert.equal(
    validateSubjectTeacherAssignment({
      dataset,
      actor: cmSci,
      isPrincipalOrOwner: false,
      classId: 'cls-art-s1',
      subjectId: 'sub-lit',
      targetTeacher: teacherA,
    }).allowed,
    false
  );

  // Denied: Science Class Master tries to assign Literature (not approved for Model One!)
  assert.equal(
    validateSubjectTeacherAssignment({
      dataset,
      actor: cmSci,
      isPrincipalOrOwner: false,
      classId: 'cls-sci-m1',
      subjectId: 'sub-lit',
      targetTeacher: teacherA,
    }).allowed,
    false
  );

  // Denied: Assigning inactive teacher or teacher from another school
  assert.equal(
    validateSubjectTeacherAssignment({
      dataset,
      actor: cmSci,
      isPrincipalOrOwner: false,
      classId: 'cls-sci-m1',
      subjectId: 'sub-bio',
      targetTeacher: inactiveTeacher,
    }).allowed,
    false
  );
  assert.equal(
    validateSubjectTeacherAssignment({
      dataset,
      actor: cmSci,
      isPrincipalOrOwner: false,
      classId: 'cls-sci-m1',
      subjectId: 'sub-bio',
      targetTeacher: otherSchoolTeacher,
    }).allowed,
    false
  );

  // Principal can oversee / correct any valid school class-subject assignment
  assert.equal(
    validateSubjectTeacherAssignment({
      dataset,
      actor: principal,
      isPrincipalOrOwner: true,
      classId: 'cls-art-s1',
      subjectId: 'sub-lit',
      targetTeacher: teacherB,
    }).allowed,
    true
  );

  assert.equal(getEligibleSubjectTeachers([principal, cmSci, teacherA, teacherB, inactiveTeacher]).length, 2);
  assert.deepEqual(
    getClassMasterClasses(classes, cmSci).map((c) => c.id),
    ['cls-sci-m1']
  );

  // When Principal restricts delegation (allowClassMasterSubjectAssignment: false), Class Master is blocked
  const restrictedDataset = {
    school: { ...school, allowClassMasterSubjectAssignment: false },
    classes,
    subjects,
  };
  assert.equal(
    validateSubjectTeacherAssignment({
      dataset: restrictedDataset,
      actor: cmSci,
      isPrincipalOrOwner: false,
      classId: 'cls-sci-m1',
      subjectId: 'sub-bio',
      targetTeacher: teacherA,
    }).allowed,
    false
  );
  // Principal retains full assignment authority even when delegation is disabled
  assert.equal(
    validateSubjectTeacherAssignment({
      dataset: restrictedDataset,
      actor: principal,
      isPrincipalOrOwner: true,
      classId: 'cls-sci-m1',
      subjectId: 'sub-bio',
      targetTeacher: teacherA,
    }).allowed,
    true
  );
});

test('Subject Teacher access strictly follows active assignments and revokes immediately', () => {
  const assignId = makeSubjectAssignmentId('cls-sci-m1', 'sub-eng', 'tch-a');
  const activeAssignment: SubjectTeacherAssignment = {
    id: assignId,
    schoolId: 'sch-1',
    classId: 'cls-sci-m1',
    subjectId: 'sub-eng',
    teacherUid: 'tch-a',
    teacherName: 'Teacher Alpha',
    assignedByUid: 'cm-sci',
    assignedByName: 'Class Master Science',
    isActive: true,
    assignedAt: now,
    updatedAt: now,
  };

  const teacherWithLegacy = makeMember({
    ...teacherA,
    assignedSubjectAssignments: [{ classId: 'cls-sci-m1', subjectId: 'sub-eng' }],
  });

  // Active assignment grants access to assigned subject only (NOT Biology or Art class)
  const dsActive = { classes, subjects, subjectAssignments: [activeAssignment] };
  assert.equal(canTeacherAccessClassSubject(dsActive, teacherWithLegacy, 'cls-sci-m1', 'sub-eng'), true);
  assert.equal(canTeacherAccessClassSubject(dsActive, teacherWithLegacy, 'cls-sci-m1', 'sub-bio'), false);
  assert.equal(canTeacherAccessClassSubject(dsActive, teacherWithLegacy, 'cls-art-s1', 'sub-eng'), false);

  // Revoking explicit assignment MUST immediately block access even if legacy array still lists it!
  const dsRevoked = {
    classes,
    subjects,
    subjectAssignments: [{ ...activeAssignment, isActive: false, revokedAt: now, revokedReason: 'Reassigned' }],
  };
  assert.equal(canTeacherAccessClassSubject(dsRevoked, teacherWithLegacy, 'cls-sci-m1', 'sub-eng'), false);
  assert.equal(getEffectiveTeacherAssignments(dsRevoked, teacherWithLegacy).length, 0);
});

test('syncClassMasterMembership updates previous and new Class Master cleanly', () => {
  const { changedMembers, nextMembers } = syncClassMasterMembership(
    [cmSci, teacherA],
    'cls-sci-m1',
    'cm-sci',
    'tch-a',
    now
  );
  assert.equal(changedMembers.length, 2);
  assert.deepEqual(nextMembers.find((m) => m.uid === 'cm-sci')?.classMasterClassIds, []);
  assert.deepEqual(nextMembers.find((m) => m.uid === 'tch-a')?.classMasterClassIds, ['cls-sci-m1']);
});

test('getHistoricalDependencies protects departments, arms, classes, and subjects with records', () => {
  const ds = {
    classes,
    students: [{ id: 'stu-1', schoolId: 'sch-1', studentNumber: 'MDL-001', fullName: 'A', gender: 'Male' as const, classId: 'cls-sci-m1', status: 'Active' as const, createdAt: now, updatedAt: now }],
    assessments: [],
    reportCards: [],
    subjectAssignments: [],
  };
  assert.equal(getHistoricalDependencies(ds, 'department', 'dep-sci').hasDependencies, true);
  assert.equal(getHistoricalDependencies(ds, 'arm', 'arm-ss1').hasDependencies, true);
  assert.equal(getHistoricalDependencies(ds, 'class', 'cls-sci-m1').hasDependencies, true);
  assert.equal(getHistoricalDependencies(ds, 'subject', 'sub-eng').hasDependencies, true);
  assert.equal(getHistoricalDependencies(ds, 'subject', 'sub-unused').hasDependencies, false);
});

test('validateClassMasterAssignment blocks duplicate Class Master per teacher and per class', () => {
  const clsSciM1 = classes[0];
  const clsArtS1 = classes[1];

  // cmSci is already Class Master of cls-sci-m1; clsArtS1 has cmArt as Class Master.
  // Rule 1: One teacher cannot hold Class Master role for two different classes.
  const teacherTwice = validateClassMasterAssignment({
    classes: [{ ...clsArtS1, classMasterUid: undefined }],
    members: [{ ...cmSci, classMasterClassIds: ['cls-sci-m1'] }],
    classId: clsArtS1.id,
    teacherUid: cmSci.uid,
  });
  assert.equal(teacherTwice.allowed, false);
  assert.equal(teacherTwice.conflictType, 'teacher_already_assigned');

  // Rule 2: Two different teachers cannot share Class Master role on the same class.
  const sharedClass = validateClassMasterAssignment({
    classes,
    members: [cmSci, teacherA],
    classId: clsSciM1.id,
    teacherUid: teacherA.uid,
  });
  assert.equal(sharedClass.allowed, false);
  assert.equal(sharedClass.conflictType, 'class_already_assigned');

  // Re-assigning the same teacher to the same class is idempotent (allowed).
  const samePair = validateClassMasterAssignment({
    classes,
    members: [cmSci],
    classId: clsSciM1.id,
    teacherUid: cmSci.uid,
  });
  assert.equal(samePair.allowed, true);

  // Unassigning frees both the class and the teacher.
  const freed = validateClassMasterAssignment({
    classes: [{ ...clsSciM1, classMasterUid: undefined }],
    members: [teacherA],
    classId: clsSciM1.id,
    teacherUid: teacherA.uid,
  });
  assert.equal(freed.allowed, true);

  // syncClassMasterMembership strips stale duplicate classId from any third member too.
  const staleThird = { ...teacherA, uid: 'tch-stale', classMasterClassIds: ['cls-sci-m1'] };
  const synced = syncClassMasterMembership([cmSci, staleThird, teacherA], 'cls-sci-m1', 'cm-sci', 'tch-a', now);
  assert.deepEqual(synced.nextMembers.find((m) => m.uid === 'cm-sci')?.classMasterClassIds, []);
  assert.deepEqual(synced.nextMembers.find((m) => m.uid === 'tch-stale')?.classMasterClassIds, []);
  assert.deepEqual(synced.nextMembers.find((m) => m.uid === 'tch-a')?.classMasterClassIds, ['cls-sci-m1']);
});

test('applyClassMasterReassignment moves a Class Master directly from one class to another while enforcing uniqueness', () => {
  const sas1 = classes[0];
  const sas2 = classes[1];
  const cmArt: SchoolMember = {
    ...cmSci,
    uid: 'cm-art',
    displayName: 'Art Master',
    classMasterClassIds: [sas2.id],
  };

  const allowed = validateClassMasterAssignment({
    classes,
    members: [cmSci, cmArt],
    classId: sas2.id,
    teacherUid: cmSci.uid,
    allowReassign: true,
  });
  assert.equal(allowed.allowed, true);

  // Move cmSci from sas1 to sas2 (replacing cmArt on sas2)
  const targetUpdated = { ...sas2, classMasterUid: cmSci.uid };
  const result = applyClassMasterReassignment({
    classes,
    members: [cmSci, cmArt],
    targetClass: targetUpdated,
    previousMasterUid: sas2.classMasterUid,
    nowIso: now,
  });

  // sas1 is cleared; sas2 now points to cmSci
  assert.equal(result.nextClasses.find((c) => c.id === sas1.id)?.classMasterUid, undefined);
  assert.equal(result.nextClasses.find((c) => c.id === sas2.id)?.classMasterUid, cmSci.uid);
  assert.equal(result.clearedClasses.length, 1);
  assert.equal(result.clearedClasses[0].id, sas1.id);
  assert.equal(result.movedFromClasses.length, 1);
  assert.equal(result.movedFromClasses[0].id, sas1.id);

  // cmSci holds only sas2; replaced cmArt holds no class
  assert.deepEqual(result.nextMembers.find((m) => m.uid === cmSci.uid)?.classMasterClassIds, [sas2.id]);
  assert.deepEqual(result.nextMembers.find((m) => m.uid === cmArt.uid)?.classMasterClassIds, []);
});

test('one Subject Teacher can be assigned multiple subjects in the same class and across classes', () => {
  const clsSciM1 = classes[0];
  const multiAssignments = [
    {
      id: 'cls-sci-m1__sub-eng__tch-a',
      schoolId: 'sch-1',
      classId: clsSciM1.id,
      subjectId: 'sub-eng',
      teacherUid: teacherA.uid,
      teacherName: teacherA.displayName,
      assignedByUid: cmSci.uid,
      assignedByName: cmSci.displayName,
      isActive: true,
      assignedAt: now,
      updatedAt: now,
    },
    {
      id: 'cls-sci-m1__sub-bio__tch-a',
      schoolId: 'sch-1',
      classId: clsSciM1.id,
      subjectId: 'sub-bio',
      teacherUid: teacherA.uid,
      teacherName: teacherA.displayName,
      assignedByUid: cmSci.uid,
      assignedByName: cmSci.displayName,
      isActive: true,
      assignedAt: now,
      updatedAt: now,
    },
  ];
  const ds = { classes, subjects, subjectAssignments: multiAssignments };
  const effective = getEffectiveTeacherAssignments(ds, teacherA);
  assert.equal(effective.length, 2);
  assert.equal(canTeacherAccessClassSubject(ds, teacherA, clsSciM1.id, 'sub-eng'), true);
  assert.equal(canTeacherAccessClassSubject(ds, teacherA, clsSciM1.id, 'sub-bio'), true);
});

test('planBulkClassSubjectAssignments assigns multiple staff to one class and subjects without duplicating Class Master', () => {
  const unassignedList = Array.from({ length: 10 }, (_, idx) =>
    makeMember({
      uid: `stf-${idx + 1}`,
      displayName: `Staff ${idx + 1}`,
      staffId: `TST-STF-${String(idx + 1).padStart(3, '0')}`,
      roleLabel: 'Unassigned',
      roleTemplates: [],
      permissions: [],
      assignedClassIds: [],
      assignedSubjectAssignments: [],
      classMasterClassIds: [],
    })
  );

  const plan = planBulkClassSubjectAssignments({
    dataset: {
      school,
      classes,
      subjects,
      members: [cmSci, ...unassignedList],
      subjectAssignments: [],
    },
    classId: 'cls-sci-m1',
    subjectIds: ['sub-eng', 'sub-bio', 'sub-unused'], // sub-unused is NOT approved for cls-sci-m1
    teacherUids: ['cm-sci', ...unassignedList.map((u) => u.uid)],
    actorUid: principal.uid,
    actorName: principal.displayName,
    nowIso: now,
  });

  assert.equal(plan.valid, true);
  assert.deepEqual(plan.approvedSubjectIds, ['sub-eng', 'sub-bio']);
  assert.equal(plan.updatedMembers.length, 11);
  assert.equal(plan.createdOrReactivatedAssignments.length, 22); // 11 staff * 2 approved subjects

  // Class Master role on cmSci stays strictly intact and unassigned staff do NOT become Class Master
  const updatedCm = plan.nextMembers.find((m) => m.uid === 'cm-sci');
  assert.ok(updatedCm?.roleTemplates.includes('class_master'));
  assert.ok(updatedCm?.roleTemplates.includes('subject_teacher'));
  assert.deepEqual(updatedCm?.classMasterClassIds, ['cls-sci-m1']);

  const firstUnassigned = plan.nextMembers.find((m) => m.uid === 'stf-1');
  assert.deepEqual(firstUnassigned?.roleTemplates, ['subject_teacher']);
  assert.deepEqual(firstUnassigned?.classMasterClassIds, []);
  assert.equal(firstUnassigned?.assignedSubjectAssignments.length, 2);

  // Re-running with identical selections is idempotent (0 new pairs created)
  const rerun = planBulkClassSubjectAssignments({
    dataset: {
      school,
      classes,
      subjects,
      members: plan.nextMembers,
      subjectAssignments: plan.nextAssignments,
    },
    classId: 'cls-sci-m1',
    subjectIds: ['sub-eng', 'sub-bio'],
    teacherUids: unassignedList.map((u) => u.uid),
    actorUid: principal.uid,
    actorName: principal.displayName,
    nowIso: now,
  });
  assert.equal(rerun.valid, true);
  assert.equal(rerun.newPairsCount, 0);
});

test('planBulkClassSubjectAssignments rejects empty approved subjects or empty staff list', () => {
  const noSubject = planBulkClassSubjectAssignments({
    dataset: { school, classes, subjects, members: [teacherA], subjectAssignments: [] },
    classId: 'cls-sci-m1',
    subjectIds: ['sub-unused'],
    teacherUids: [teacherA.uid],
    actorUid: principal.uid,
    actorName: principal.displayName,
  });
  assert.equal(noSubject.valid, false);

  const noStaff = planBulkClassSubjectAssignments({
    dataset: { school, classes, subjects, members: [teacherA], subjectAssignments: [] },
    classId: 'cls-sci-m1',
    subjectIds: ['sub-eng'],
    teacherUids: [],
    actorUid: principal.uid,
    actorName: principal.displayName,
  });
  assert.equal(noStaff.valid, false);
});

test('planSafeClassArchival preserves students, assessments, and report cards while unlinking active roles', () => {
  const activeAssign: SubjectTeacherAssignment = {
    id: 'cls-sci-m1__sub-eng__tch-a',
    schoolId: 'sch-1',
    classId: 'cls-sci-m1',
    subjectId: 'sub-eng',
    teacherUid: teacherA.uid,
    teacherName: teacherA.displayName,
    assignedByUid: principal.uid,
    assignedByName: principal.displayName,
    isActive: true,
    assignedAt: now,
    updatedAt: now,
  };
  const plan = planSafeClassArchival(
    {
      classes,
      members: [cmSci, teacherA],
      students: [
        {
          id: 'stu-1',
          schoolId: 'sch-1',
          studentNumber: 'MDL-001',
          fullName: 'Amina Bello',
          gender: 'Female',
          classId: 'cls-sci-m1',
          status: 'Active',
          createdAt: now,
          updatedAt: now,
        },
      ],
      assessments: [
        {
          id: 'as-1',
          schoolId: 'sch-1',
          sessionId: 'ses-1',
          termId: 'trm-1',
          classId: 'cls-sci-m1',
          subjectId: 'sub-eng',
          studentId: 'stu-1',
          teacherUid: teacherA.uid,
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
          status: 'Approved',
          updatedBy: teacherA.uid,
          updatedAt: now,
        },
      ],
      reportCards: [],
      subjectAssignments: [activeAssign],
    },
    'cls-sci-m1',
    { uid: principal.uid, displayName: principal.displayName },
    'Class merged into SS 1A',
    now
  );

  assert.ok(plan);
  assert.equal(plan.archivedClass.isActive, false);
  assert.equal(plan.archivedClass.isArchived, true);
  assert.equal(plan.archivedClass.classMasterUid, undefined);
  assert.equal(plan.archivedClass.archivedByUid, principal.uid);
  assert.equal(plan.archivedClass.archiveReason, 'Class merged into SS 1A');
  assert.equal(plan.impact.studentCount, 1);
  assert.equal(plan.impact.assessmentCount, 1);
  assert.equal(plan.updatedAssignments.length, 1);
  assert.equal(plan.updatedAssignments[0].isActive, false);
  assert.deepEqual(
    plan.updatedMembers.find((m) => m.uid === cmSci.uid)?.classMasterClassIds,
    []
  );
  assert.equal(plan.auditSummary.includes('Students preserved: 1'), true);
  assert.equal(plan.auditSummary.includes('Assessments preserved: 1'), true);
});

test('planPermanentClassDeletion unlinks assignments and members and isDuplicateClass ignores archived classes', () => {
  const testNow = '2026-12-30T10:00:00Z';
  const targetCls = classes.find((c) => c.id === 'cls-sci-m1')!;
  const activeAssign: SubjectTeacherAssignment = {
    id: makeSubjectAssignmentId('cls-sci-m1', 'sub-eng', teacherA.uid),
    schoolId: 'sch-1',
    classId: 'cls-sci-m1',
    subjectId: 'sub-eng',
    teacherUid: teacherA.uid,
    teacherName: teacherA.displayName,
    isActive: true,
    assignedByUid: cmSci.uid,
    assignedByName: cmSci.displayName,
    assignedAt: testNow,
    updatedAt: testNow,
  };
  const plan = planPermanentClassDeletion(
    {
      classes,
      members: [{ ...cmSci, classMasterClassIds: ['cls-sci-m1'], assignedClassIds: ['cls-sci-m1'] }, teacherA],
      students: [],
      assessments: [],
      reportCards: [],
      subjectAssignments: [activeAssign],
    },
    'cls-sci-m1',
    { uid: cmSci.uid, displayName: cmSci.displayName },
    'Recreating class with same name',
    testNow
  );

  assert.ok(plan);
  assert.equal(plan.targetClass.id, 'cls-sci-m1');
  assert.equal(plan.updatedAssignments.length, 1);
  assert.equal(plan.updatedAssignments[0].isActive, false);
  assert.equal(plan.updatedAssignments[0].revokedReason, 'Class deleted: Recreating class with same name');
  assert.deepEqual(
    plan.updatedMembers.find((m) => m.uid === cmSci.uid)?.classMasterClassIds,
    []
  );
  assert.deepEqual(
    plan.updatedMembers.find((m) => m.uid === cmSci.uid)?.assignedClassIds,
    []
  );

  // Legacy archived class must not block recreating the same class name.
  const dup = isDuplicateClass(
    [{ ...targetCls, isArchived: true }],
    targetCls.name,
    targetCls.code,
    targetCls.departmentId,
    targetCls.armId,
    targetCls.arm
  );
  assert.equal(dup.duplicate, false);
});
