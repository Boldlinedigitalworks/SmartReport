import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AssessmentRecord,
  ClassWorkflowRecord,
  ResultCorrectionRequest,
  SchoolDataset,
  SchoolMember,
} from '../types/smartreport';
import {
  buildAutomaticPermissionsForRoles,
  buildClassMasterSubjectRows,
  buildSchoolExamControlRows,
  buildSubjectTeacherDashboardRows,
  computeSchoolExamControlSummary,
  evaluateClassApprovalGate,
  evaluateClassSubmissionReadiness,
  evaluateClassVerificationGate,
  evaluateTeacherFieldEditability,
  filterCorrectionsForActor,
  findActiveClassMasterSignature,
  findActivePrincipalSignature,
  formatApprovedByLine,
  formatReportCardStatusLabel,
  formatWorkflowStatusLabel,
  makeClassWorkflowId,
  resolveClassMasterSignatureForClass,
  resolveReportCardApprover,
  validateBulkPublicationSelection,
} from './examWorkflow';
import {
  formatReportCardClassLabel,
  resolveReportCardGradingScale,
} from './academicEngine';

function makeBaseDataset(): SchoolDataset {
  const school = {
    id: 'sch_1',
    name: 'Test Academy',
    code: 'TST',
    address: '1 Test Road',
    contactEmail: 'admin@test.edu',
    contactPhone: '08000000000',
    environment: 'testing' as const,
    status: 'Active' as const,
    activeSessionId: 'ses_2026',
    activeTermId: 'trm_1',
    ownerUid: 'u_prn',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  const members: SchoolMember[] = [
    {
      uid: 'u_prn',
      schoolId: 'sch_1',
      displayName: 'Grace Principal',
      staffId: 'TST-PRN-001',
      roleLabel: 'Principal',
      roleTemplates: ['principal'],
      permissions: buildAutomaticPermissionsForRoles(['principal']),
      assignedClassIds: [],
      assignedSubjectAssignments: [],
      classMasterClassIds: [],
      status: 'Active',
      activationMethod: 'google',
      isApprovedPrincipal: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      uid: 'u_eo',
      schoolId: 'sch_1',
      displayName: 'Sani ExamOfficer',
      staffId: 'TST-EXM-001',
      roleLabel: 'Exam Officer + Subject Teacher',
      roleTemplates: ['exam_officer', 'subject_teacher'],
      permissions: buildAutomaticPermissionsForRoles(['exam_officer', 'subject_teacher']),
      assignedClassIds: ['cls_1'],
      assignedSubjectAssignments: [{ classId: 'cls_1', subjectId: 'sub_math' }],
      classMasterClassIds: [],
      status: 'Active',
      activationMethod: 'qr_invite',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      uid: 'u_cm',
      schoolId: 'sch_1',
      displayName: 'Amina ClassMaster',
      staffId: 'TST-CLS-001',
      roleLabel: 'Subject Teacher + Class Master',
      roleTemplates: ['subject_teacher', 'class_master'],
      permissions: buildAutomaticPermissionsForRoles(['subject_teacher', 'class_master']),
      assignedClassIds: ['cls_2'],
      assignedSubjectAssignments: [{ classId: 'cls_2', subjectId: 'sub_eng' }],
      classMasterClassIds: ['cls_1'],
      status: 'Active',
      activationMethod: 'qr_invite',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      uid: 'u_st',
      schoolId: 'sch_1',
      displayName: 'Bello SubjectTeacher',
      staffId: 'TST-TCH-001',
      roleLabel: 'Subject Teacher',
      roleTemplates: ['subject_teacher'],
      permissions: buildAutomaticPermissionsForRoles(['subject_teacher']),
      assignedClassIds: ['cls_1'],
      assignedSubjectAssignments: [{ classId: 'cls_1', subjectId: 'sub_eng' }],
      classMasterClassIds: [],
      status: 'Active',
      activationMethod: 'qr_invite',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ];

  return {
    school,
    members,
    invitations: [],
    sessions: [
      { id: 'ses_2026', schoolId: 'sch_1', name: '2025/2026', startDate: '2025-09-01', endDate: '2026-07-31', isActive: true, isClosed: false, createdAt: '2026-01-01T00:00:00Z' },
    ],
    terms: [
      { id: 'trm_1', schoolId: 'sch_1', sessionId: 'ses_2026', name: 'First Term', startDate: '2025-09-01', endDate: '2025-12-15', nextTermResumptionDate: '2026-01-12', isActive: true, isClosed: false, createdAt: '2026-01-01T00:00:00Z' },
      { id: 'trm_2', schoolId: 'sch_1', sessionId: 'ses_2026', name: 'Second Term', startDate: '2026-01-10', endDate: '2026-04-10', nextTermResumptionDate: '2026-04-27', isActive: false, isClosed: false, createdAt: '2026-01-01T00:00:00Z' },
    ],
    departments: [],
    arms: [],
    classes: [
      { id: 'cls_1', schoolId: 'sch_1', name: 'SS 1 Science', code: 'SS1S', level: 'SS 1', subjectIds: ['sub_eng', 'sub_math'], classMasterUid: 'u_cm', isActive: true, createdAt: '2026-01-01T00:00:00Z' },
      { id: 'cls_2', schoolId: 'sch_1', name: 'SS 2 Arts', code: 'SS2A', level: 'SS 2', subjectIds: ['sub_eng'], isActive: true, createdAt: '2026-01-01T00:00:00Z' },
    ],
    subjects: [
      { id: 'sub_eng', schoolId: 'sch_1', code: 'ENG', name: 'English Language', isActive: true, createdAt: '2026-01-01T00:00:00Z' },
      { id: 'sub_math', schoolId: 'sch_1', code: 'MTH', name: 'Mathematics', isActive: true, createdAt: '2026-01-01T00:00:00Z' },
    ],
    subjectAssignments: [
      { id: 'cls_1__sub_eng__u_st', schoolId: 'sch_1', classId: 'cls_1', subjectId: 'sub_eng', teacherUid: 'u_st', teacherName: 'Bello SubjectTeacher', isActive: true, assignedByUid: 'u_prn', assignedByName: 'Grace Principal', assignedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
      { id: 'cls_1__sub_math__u_eo', schoolId: 'sch_1', classId: 'cls_1', subjectId: 'sub_math', teacherUid: 'u_eo', teacherName: 'Sani ExamOfficer', isActive: true, assignedByUid: 'u_prn', assignedByName: 'Grace Principal', assignedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
      { id: 'cls_2__sub_eng__u_cm', schoolId: 'sch_1', classId: 'cls_2', subjectId: 'sub_eng', teacherUid: 'u_cm', teacherName: 'Amina ClassMaster', isActive: true, assignedByUid: 'u_prn', assignedByName: 'Grace Principal', assignedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
    ],
    students: [
      { id: 'stu_1', schoolId: 'sch_1', studentNumber: 'TST-2026-001', fullName: 'Ada Student', gender: 'Female', classId: 'cls_1', status: 'Active', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
      { id: 'stu_2', schoolId: 'sch_1', studentNumber: 'TST-2026-002', fullName: 'Musa Student', gender: 'Male', classId: 'cls_2', status: 'Active', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
    ],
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
    classWorkflows: [],
  };
}

function makeAssessment(overrides: Partial<AssessmentRecord>): AssessmentRecord {
  return {
    id: overrides.id ?? 'as_1',
    schoolId: 'sch_1',
    sessionId: 'ses_2026',
    termId: 'trm_1',
    classId: 'cls_1',
    subjectId: 'sub_eng',
    studentId: 'stu_1',
    teacherUid: 'u_st',
    ca1: 15,
    ca2: 16,
    exam: 50,
    maxCa1: 20,
    maxCa2: 20,
    maxExam: 60,
    combinedCa: 31,
    totalScore: 81,
    grade: 'A1',
    gradeDescription: 'Excellent',
    status: 'Submitted',
    updatedBy: 'u_st',
    updatedAt: '2026-01-02T00:00:00Z',
    submittedAt: '2026-01-02T00:00:00Z',
    ...overrides,
  };
}

test('Part B: Automatic permissions enforce strict role boundaries', () => {
  const stPerms = buildAutomaticPermissionsForRoles(['subject_teacher']);
  assert.equal(stPerms.includes('manage_students'), false);
  assert.equal(stPerms.includes('view_teacher_activity'), false);
  assert.equal(stPerms.includes('submit_class_for_approval'), false);
  assert.equal(stPerms.includes('enter_ca'), true);

  const cmPerms = buildAutomaticPermissionsForRoles(['subject_teacher', 'class_master']);
  assert.equal(cmPerms.includes('manage_students'), true);
  assert.equal(cmPerms.includes('view_teacher_activity'), true);
  assert.equal(cmPerms.includes('submit_class_for_approval'), true);
  assert.equal(cmPerms.includes('verify_results'), false);

  const eoPerms = buildAutomaticPermissionsForRoles(['exam_officer', 'subject_teacher']);
  assert.equal(eoPerms.includes('manage_students'), false);
  assert.equal(eoPerms.includes('submit_class_for_approval'), false);
  assert.equal(eoPerms.includes('verify_results'), true);
  assert.equal(eoPerms.includes('publish_report_cards'), true);

  const prnPerms = buildAutomaticPermissionsForRoles(['principal']);
  assert.equal(prnPerms.includes('manage_students'), true);
  assert.equal(prnPerms.includes('verify_results'), false);
  assert.equal(prnPerms.includes('approve_results'), false);
  assert.equal(prnPerms.includes('publish_report_cards'), false);
  assert.equal(prnPerms.includes('submit_class_for_approval'), false);

  // Explicit monitoring override allowed
  const stWithMonitoring = buildAutomaticPermissionsForRoles(['subject_teacher'], {
    includeMonitoring: true,
  });
  assert.equal(stWithMonitoring.includes('view_teacher_activity'), true);
});

test('Test 1 & 2: Subject Teacher edits before verification (including awaiting verification), locked once Under Verification / Verified / Issued', () => {
  const assessment = makeAssessment({ status: 'Submitted' });

  // Before class submission: editable!
  const before = evaluateTeacherFieldEditability({
    assessment,
    sessionId: 'ses_2026',
    termId: 'trm_1',
    classId: 'cls_1',
    subjectId: 'sub_eng',
    studentId: 'stu_1',
    field: 'exam',
    canEnterCa: true,
    canEnterExam: true,
  });
  assert.equal(before.editable, true);

  // While awaiting verification (EO has not started verification yet): editable exception!
  const awaitingCw: ClassWorkflowRecord = {
    id: makeClassWorkflowId('ses_2026', 'trm_1', 'cls_1'),
    schoolId: 'sch_1',
    sessionId: 'ses_2026',
    termId: 'trm_1',
    classId: 'cls_1',
    status: 'Partially Submitted',
    isPartial: true,
    submittedByUid: 'u_cm',
    submittedByName: 'Amina ClassMaster',
    submittedAt: '2026-01-03T00:00:00Z',
    submittedSubjectIds: ['sub_eng'],
    outstandingSubjectIds: ['sub_math'],
    updatedAt: '2026-01-03T00:00:00Z',
  };

  const whileAwaiting = evaluateTeacherFieldEditability({
    assessment,
    classWorkflow: awaitingCw,
    sessionId: 'ses_2026',
    termId: 'trm_1',
    classId: 'cls_1',
    subjectId: 'sub_eng',
    studentId: 'stu_1',
    field: 'exam',
    canEnterCa: true,
    canEnterExam: true,
  });
  assert.equal(whileAwaiting.editable, true);
  assert.equal(whileAwaiting.isPreVerificationEdit, true);

  // Once Exam Officer begins verification / verifies / issues: strictly locked!
  const verifyingCw: ClassWorkflowRecord = {
    ...awaitingCw,
    status: 'Under Verification',
  };
  const duringVerification = evaluateTeacherFieldEditability({
    assessment,
    classWorkflow: verifyingCw,
    sessionId: 'ses_2026',
    termId: 'trm_1',
    classId: 'cls_1',
    subjectId: 'sub_eng',
    studentId: 'stu_1',
    field: 'exam',
    canEnterCa: true,
    canEnterExam: true,
  });
  assert.equal(duringVerification.editable, false);

  // Outstanding subject remains editable for supplementary submission
  const outstanding = evaluateTeacherFieldEditability({
    classWorkflow: awaitingCw,
    sessionId: 'ses_2026',
    termId: 'trm_1',
    classId: 'cls_1',
    subjectId: 'sub_math',
    studentId: 'stu_1',
    field: 'ca1',
    canEnterCa: true,
    canEnterExam: true,
  });
  assert.equal(outstanding.editable, true);
});

test('Test 7 & 8: Correction request reopens ONLY the targeted score component once under verification', () => {
  const cw: ClassWorkflowRecord = {
    id: makeClassWorkflowId('ses_2026', 'trm_1', 'cls_1'),
    schoolId: 'sch_1',
    sessionId: 'ses_2026',
    termId: 'trm_1',
    classId: 'cls_1',
    status: 'Under Verification',
    isPartial: false,
    submittedByUid: 'u_cm',
    submittedByName: 'Amina ClassMaster',
    submittedAt: '2026-01-03T00:00:00Z',
    submittedSubjectIds: ['sub_eng', 'sub_math'],
    outstandingSubjectIds: [],
    updatedAt: '2026-01-03T00:00:00Z',
  };
  const corr: ResultCorrectionRequest = {
    id: 'cor_1',
    schoolId: 'sch_1',
    sessionId: 'ses_2026',
    termId: 'trm_1',
    classId: 'cls_1',
    subjectId: 'sub_eng',
    studentId: 'stu_1',
    studentName: 'Ada Student',
    subjectName: 'ENG | English Language',
    field: 'ca2',
    originalValue: 16,
    proposedValue: 18,
    reason: 'Script recount',
    requestedByUid: 'u_eo',
    requestedByName: 'Sani ExamOfficer',
    requestedAt: '2026-01-04T00:00:00Z',
    status: 'Correction Requested',
    isExamOfficerInitiated: true,
  };

  // Targeted field ca2 is reopened
  const ca2Check = evaluateTeacherFieldEditability({
    assessment: makeAssessment({}),
    classWorkflow: cw,
    corrections: [corr],
    sessionId: 'ses_2026',
    termId: 'trm_1',
    classId: 'cls_1',
    subjectId: 'sub_eng',
    studentId: 'stu_1',
    field: 'ca2',
    canEnterCa: true,
    canEnterExam: true,
  });
  assert.equal(ca2Check.editable, true);
  assert.equal(ca2Check.isCorrectionReopen, true);

  // Unrelated field ca1 & exam stay locked
  const ca1Check = evaluateTeacherFieldEditability({
    assessment: makeAssessment({}),
    classWorkflow: cw,
    corrections: [corr],
    sessionId: 'ses_2026',
    termId: 'trm_1',
    classId: 'cls_1',
    subjectId: 'sub_eng',
    studentId: 'stu_1',
    field: 'ca1',
    canEnterCa: true,
    canEnterExam: true,
  });
  assert.equal(ca1Check.editable, false);

  // Unrelated subject stays locked
  const otherSub = evaluateTeacherFieldEditability({
    assessment: makeAssessment({ subjectId: 'sub_math' }),
    classWorkflow: cw,
    corrections: [corr],
    sessionId: 'ses_2026',
    termId: 'trm_1',
    classId: 'cls_1',
    subjectId: 'sub_math',
    studentId: 'stu_1',
    field: 'ca2',
    canEnterCa: true,
    canEnterExam: true,
  });
  assert.equal(otherSub.editable, false);
});

test('Test 4, 5, 6, 9, 10, 11: Partial submission, supplementary, verification gate, separate approval & bulk publication', () => {
  const ds = makeBaseDataset();
  // Only English submitted for SS 1 Science; Math is outstanding
  ds.assessments = [makeAssessment({ subjectId: 'sub_eng', status: 'Submitted' })];

  const cmRowsPartial = buildClassMasterSubjectRows({
    dataset: ds,
    schoolClass: ds.classes[0],
  });
  const readiness = evaluateClassSubmissionReadiness(cmRowsPartial);
  assert.equal(readiness.canSubmit, true);
  assert.equal(readiness.isPartial, true);
  assert.deepEqual(readiness.submittedSubjectIds, ['sub_eng']);
  assert.deepEqual(readiness.outstandingSubjectIds, ['sub_math']);

  // Record partial class submission
  ds.classWorkflows = [
    {
      id: makeClassWorkflowId('ses_2026', 'trm_1', 'cls_1'),
      schoolId: 'sch_1',
      sessionId: 'ses_2026',
      termId: 'trm_1',
      classId: 'cls_1',
      status: 'Partially Submitted',
      isPartial: true,
      submittedByUid: 'u_cm',
      submittedByName: 'Amina ClassMaster',
      submittedAt: '2026-01-03T00:00:00Z',
      submittedSubjectIds: ['sub_eng'],
      outstandingSubjectIds: ['sub_math'],
      updatedAt: '2026-01-03T00:00:00Z',
    },
  ];

  // Partial class MUST block verification & approval
  const partialControl = buildSchoolExamControlRows({ dataset: ds });
  const cls1Partial = partialControl.find((r) => r.classId === 'cls_1')!;
  assert.equal(cls1Partial.classSubmissionStatus, 'Partially Submitted');
  assert.equal(evaluateClassVerificationGate(cls1Partial).allowed, false);
  assert.equal(evaluateClassApprovalGate(cls1Partial).allowed, false);

  // Add supplementary Math submission
  ds.assessments.push(makeAssessment({ id: 'as_2', subjectId: 'sub_math', teacherUid: 'u_eo', status: 'Submitted' }));
  ds.classWorkflows[0].isPartial = false;
  ds.classWorkflows[0].status = 'Supplementary Submissions';
  ds.classWorkflows[0].submittedSubjectIds = ['sub_eng', 'sub_math'];
  ds.classWorkflows[0].outstandingSubjectIds = [];

  const fullControl = buildSchoolExamControlRows({ dataset: ds });
  const cls1Full = fullControl.find((r) => r.classId === 'cls_1')!;
  assert.equal(evaluateClassVerificationGate(cls1Full).allowed, true);
  // Approval still blocked until verified!
  assert.equal(evaluateClassApprovalGate(cls1Full).allowed, false);

  // Mark Verified -> now Approval allowed, Publication still blocked
  ds.assessments = ds.assessments.map((a) => ({ ...a, status: 'Verified' }));
  ds.classWorkflows[0].status = 'Verified';
  const verifiedControl = buildSchoolExamControlRows({ dataset: ds });
  const cls1Verified = verifiedControl.find((r) => r.classId === 'cls_1')!;
  assert.equal(evaluateClassApprovalGate(cls1Verified).allowed, true);
  assert.equal(cls1Verified.canPublish, false);

  // Mark Approved -> now Ready for Publication!
  ds.assessments = ds.assessments.map((a) => ({ ...a, status: 'Approved', approvedByName: 'Sani ExamOfficer', approvedAt: '2026-01-05T00:00:00Z' }));
  ds.classWorkflows[0].status = 'Approved';
  const approvedControl = buildSchoolExamControlRows({ dataset: ds });
  const cls1Approved = approvedControl.find((r) => r.classId === 'cls_1')!;
  assert.equal(cls1Approved.canPublish, true);

  // Bulk publication validation rejects unapproved cls_2 and accepts cls_1
  const bulkCheck = validateBulkPublicationSelection(approvedControl, ['cls_1', 'cls_2']);
  assert.equal(bulkCheck.eligible.length, 1);
  assert.equal(bulkCheck.eligible[0].classId, 'cls_1');
  assert.equal(bulkCheck.rejected.length, 1);
  assert.equal(bulkCheck.rejected[0].classId, 'cls_2');

  // KPI summary check
  const summary = computeSchoolExamControlSummary(approvedControl);
  assert.equal(summary.totalClasses, 2);
  assert.equal(summary.readyForPublication, 1);

  // Report card remains locked post-approval
  const postApprovalEdit = evaluateTeacherFieldEditability({
    assessment: ds.assessments[0],
    classWorkflow: ds.classWorkflows[0],
    sessionId: 'ses_2026',
    termId: 'trm_1',
    classId: 'cls_1',
    subjectId: 'sub_eng',
    studentId: 'stu_1',
    field: 'ca1',
    canEnterCa: true,
    canEnterExam: true,
  });
  assert.equal(postApprovalEdit.editable, false);
});

test('Test 12 & 13: Report card shows Approved for issued cards (matching QR) & shows actual School Exam Officer', () => {
  assert.equal(formatReportCardStatusLabel('Verified'), 'Verified');
  assert.equal(formatReportCardStatusLabel('Approved'), 'Approved');
  assert.equal(formatReportCardStatusLabel('Report Card Generated'), 'Approved');
  assert.equal(formatReportCardStatusLabel('Published'), 'Approved');
  assert.equal(formatWorkflowStatusLabel('Published'), 'Issued');
  assert.equal(formatWorkflowStatusLabel('PUBLISHED'), 'ISSUED');

  const approver = resolveReportCardApprover({
    approvedByName: 'Sani ExamOfficer',
    approvedAt: '2026-01-05T10:30:00Z',
    status: 'Approved',
  });
  assert.equal(approver.approverName, 'Sani ExamOfficer');
  assert.equal(approver.designation, 'School Exam Officer');
  assert.ok(approver.approvedDate);
});

test('filterCorrectionsForActor enforces strict role-based privacy scoping', () => {
  const ds = makeBaseDataset();
  const c1: ResultCorrectionRequest = {
    id: 'cor_1',
    schoolId: 'sch_1',
    sessionId: 'ses_2026',
    termId: 'trm_1',
    classId: 'cls_1',
    subjectId: 'sub_eng',
    studentId: 'stu_1',
    studentName: 'Ada Student',
    subjectName: 'ENG | English Language',
    field: 'ca1',
    originalValue: 15,
    proposedValue: 17,
    reason: 'Typo',
    requestedByUid: 'u_st',
    requestedByName: 'Musa Teacher',
    responsibleTeacherUid: 'u_st',
    requestedAt: '2026-01-04T00:00:00Z',
    status: 'Correction Requested',
  };
  const c2: ResultCorrectionRequest = {
    ...c1,
    id: 'cor_2',
    classId: 'cls_2',
    subjectId: 'sub_math',
    requestedByUid: 'u_other',
    requestedByName: 'Other Teacher',
    responsibleTeacherUid: 'u_other',
  };

  const stMember = ds.members.find((m) => m.uid === 'u_st')!;
  const cmMember = ds.members.find((m) => m.uid === 'u_cm')!;
  const eoMember = ds.members.find((m) => m.uid === 'u_eo')!;

  const stVisible = filterCorrectionsForActor({
    corrections: [c1, c2],
    actor: stMember,
    classes: ds.classes,
    subjectAssignments: ds.subjectAssignments,
  });
  assert.deepEqual(stVisible.map((x) => x.id), ['cor_1']);

  const cmVisible = filterCorrectionsForActor({
    corrections: [c1, c2],
    actor: cmMember,
    classes: ds.classes,
    subjectAssignments: ds.subjectAssignments,
  });
  assert.deepEqual(cmVisible.map((x) => x.id), ['cor_1']);

  const eoVisible = filterCorrectionsForActor({
    corrections: [c1, c2],
    actor: eoMember,
    classes: ds.classes,
    subjectAssignments: ds.subjectAssignments,
  });
  assert.deepEqual(eoVisible.map((x) => x.id), ['cor_1', 'cor_2']);
});

test('Test 14: Combined-role Subject Teacher dashboard is strictly scoped to own assignments and active term', () => {
  const ds = makeBaseDataset();
  ds.assessments = [
    makeAssessment({ id: 'as_t1', termId: 'trm_1', status: 'Submitted' }),
    makeAssessment({ id: 'as_t2', termId: 'trm_2', status: 'Approved' }),
  ];
  const stMember = ds.members.find((m) => m.uid === 'u_st')!;
  const dash = buildSubjectTeacherDashboardRows({
    dataset: ds,
    actor: stMember,
    sessionId: 'ses_2026',
    termId: 'trm_1',
  });
  assert.equal(dash.rows.length, 1);
  assert.equal(dash.rows[0].subjectId, 'sub_eng');
  assert.equal(dash.rows[0].submissionStatus, 'Submitted to Class Master');
  assert.equal(dash.rows[0].approvedCount, 0); // term 2 must NOT leak into term 1!
});

test('Report card redesign: Class Master signature isolation, clean class label, grading scale match & single-line footer', () => {
  // Clean class label strips [SCI] and normalizes em-dash
  assert.equal(formatReportCardClassLabel('Model One — SS 1 [SCI]'), 'Model One - SS 1');
  assert.equal(formatReportCardClassLabel('Model One - SS 1'), 'Model One - SS 1');
  assert.equal(formatReportCardClassLabel('JSS 2 [ART]'), 'JSS 2');

  // Single-line Approved By footer
  assert.equal(
    formatApprovedByLine({
      approvedByName: 'Mal Isyaku Ibrahim Tofa',
      approvedAt: '2026-12-25T10:00:00Z',
      status: 'Published',
    }),
    'APPROVED BY: Mal Isyaku Ibrahim Tofa | School Exam Officer | 25 Dec 2026'
  );

  // Grading scale matches real subject line remark/description and sorts descending
  const scale = resolveReportCardGradingScale(
    [
      { label: 'F', minScore: 0, maxScore: 39, description: 'Needs Improvement', remark: 'Fail' },
      { label: 'A', minScore: 70, maxScore: 100, description: 'Distinction', remark: 'Excellent' },
    ],
    [{ grade: 'F', gradeDescription: 'Needs Improvement', gradeRemark: 'Work Harder' }]
  );
  assert.deepEqual(scale, [
    { label: 'A', minScore: 70, maxScore: 100, remark: 'Excellent' },
    { label: 'F', minScore: 0, maxScore: 39, remark: 'Work Harder' },
  ]);

  // Principal and Class Master signatures stay strictly isolated
  const ds = makeBaseDataset();
  ds.signatures = [
    {
      id: 'sig_prn',
      schoolId: 'sch_1',
      version: 1,
      principalName: 'Grace Principal',
      storageType: 'inline_data_url',
      dataUrl: 'data:image/png;base64,PRN',
      mimeType: 'image/png',
      byteSize: 100,
      isActive: true,
      uploadedBy: 'u_prn',
      uploadedByName: 'Grace Principal',
      uploadedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'sig_cm',
      schoolId: 'sch_1',
      version: 1,
      principalName: 'Amina ClassMaster',
      role: 'class_master',
      ownerUid: 'u_cm',
      storageType: 'inline_data_url',
      dataUrl: 'data:image/png;base64,CM',
      mimeType: 'image/png',
      byteSize: 100,
      isActive: true,
      uploadedBy: 'u_cm',
      uploadedByName: 'Amina ClassMaster',
      uploadedAt: '2026-01-02T00:00:00Z',
    },
  ];
  assert.equal(findActivePrincipalSignature(ds.signatures)?.id, 'sig_prn');
  assert.equal(findActiveClassMasterSignature(ds.signatures, 'u_cm')?.id, 'sig_cm');
  assert.equal(findActiveClassMasterSignature(ds.signatures, 'u_st'), undefined);

  const cmResolved = resolveClassMasterSignatureForClass(ds, 'cls_1');
  assert.equal(cmResolved.name, 'Amina ClassMaster');
  assert.equal(cmResolved.signatureDataUrl, 'data:image/png;base64,CM');
});
