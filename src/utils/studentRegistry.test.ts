import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AcademicSession,
  Department,
  SchoolClass,
  Student,
} from '../types/smartreport';
import {
  buildStudentIdCounterId,
  extractMaxSerialForSectionYear,
  formatPermanentStudentId,
  generateNextStudentIds,
  validateAdmissionMetadata,
} from './academicEngine';
import {
  DEFAULT_STUDENT_REGISTRY_FILTERS,
  applyPromotionPatchToStudent,
  buildMasterRegistryCsv,
  buildPromotionPlan,
  escapeCsvCell,
  filterAndSortMasterRegistry,
  getRegistryFilterOptions,
  partitionPromotionBatches,
  resolveAdmissionClassLabel,
  resolveAdmissionSectionLabel,
  resolveAdmissionSessionLabel,
  validatePromotionRequest,
} from './studentRegistry';

const departments: Department[] = [
  { id: 'd-sci', schoolId: 's1', name: 'Science', code: 'SCI', isActive: true, createdAt: '2024-01-01T00:00:00Z' },
  { id: 'd-art', schoolId: 's1', name: 'Arts', code: 'ART', isActive: true, createdAt: '2024-01-01T00:00:00Z' },
  { id: 'd-com', schoolId: 's1', name: 'Commercial', code: 'COM', isActive: true, createdAt: '2024-01-01T00:00:00Z' },
  { id: 'd-gen', schoolId: 's1', name: 'General', code: 'GEN', isActive: true, createdAt: '2024-01-01T00:00:00Z' },
  { id: 'd-ara', schoolId: 's1', name: 'Arabic Studies', code: 'ARA', isActive: true, createdAt: '2024-01-01T00:00:00Z' },
  { id: 'd-old', schoolId: 's1', name: 'Legacy Vocational', code: 'VOC', isActive: false, createdAt: '2020-01-01T00:00:00Z' },
];

const classes: SchoolClass[] = [
  { id: 'c-ss1', schoolId: 's1', name: 'SS1', arm: 'A', level: 'SSS', subjectIds: [], isArchived: false, createdAt: '2024-01-01T00:00:00Z' },
  { id: 'c-ss2', schoolId: 's1', name: 'SS2', arm: 'A', level: 'SSS', subjectIds: [], isArchived: false, createdAt: '2024-01-01T00:00:00Z' },
  { id: 'c-jss1', schoolId: 's1', name: 'JSS1', arm: 'A', level: 'JSS', subjectIds: [], isArchived: false, createdAt: '2024-01-01T00:00:00Z' },
  { id: 'c-arch', schoolId: 's1', name: 'SS3-OLD', level: 'SSS', subjectIds: [], isArchived: true, createdAt: '2020-01-01T00:00:00Z' },
];

const sessions: AcademicSession[] = [
  { id: 'ses-2023', schoolId: 's1', name: '2023/2024', startDate: '2023-09-01', endDate: '2024-07-31', isActive: false, isClosed: true, createdAt: '2023-09-01T00:00:00Z' },
  { id: 'ses-2024', schoolId: 's1', name: '2024/2025', startDate: '2024-09-01', endDate: '2025-07-31', isActive: true, isClosed: false, createdAt: '2024-09-01T00:00:00Z' },
];

function makeStudent(overrides: Partial<Student> = {}): Student {
  return {
    id: 'stu-1',
    schoolId: 's1',
    studentNumber: 'GGASS-SCI-2024-001',
    fullName: 'Amina Bello',
    gender: 'Female',
    classId: 'c-ss1',
    status: 'Active',
    createdAt: '2026-01-10T10:00:00Z',
    updatedAt: '2026-01-10T10:00:00Z',
    admissionDate: '2024-09-12',
    admissionYear: 2024,
    admissionSessionId: 'ses-2024',
    admissionSessionName: '2024/2025',
    admissionSectionCode: 'SCI',
    admissionSectionName: 'Science',
    admissionClassId: 'c-ss1',
    admissionClassName: 'SS1 A',
    studentNumberSeq: 1,
    ...overrides,
  };
}

test('formatPermanentStudentId uses min 3 digits and expands naturally past 999', () => {
  assert.equal(
    formatPermanentStudentId({ schoolCode: 'ggass', sectionCode: 'sci', admissionYear: 2024, serial: 1 }),
    'GGASS-SCI-2024-001'
  );
  assert.equal(
    formatPermanentStudentId({ schoolCode: 'GGASS', sectionCode: 'ART', admissionYear: 2024, serial: 42 }),
    'GGASS-ART-2024-042'
  );
  assert.equal(
    formatPermanentStudentId({ schoolCode: 'GGASS', sectionCode: 'ARA', admissionYear: 2024, serial: 999 }),
    'GGASS-ARA-2024-999'
  );
  assert.equal(
    formatPermanentStudentId({ schoolCode: 'GGASS', sectionCode: 'SCI', admissionYear: 2024, serial: 1000 }),
    'GGASS-SCI-2024-1000'
  );
  assert.equal(
    formatPermanentStudentId({ schoolCode: 'GGASS', sectionCode: 'SCI', admissionYear: 2021, serial: 1001 }),
    'GGASS-SCI-2021-1001'
  );
});

test('formatPermanentStudentId rejects invalid section, year, or serial', () => {
  assert.throws(() =>
    formatPermanentStudentId({ schoolCode: 'GGASS', sectionCode: '   ', admissionYear: 2024, serial: 1 })
  );
  assert.throws(() =>
    formatPermanentStudentId({ schoolCode: 'GGASS', sectionCode: 'SCI', admissionYear: 1940, serial: 1 })
  );
  assert.throws(() =>
    formatPermanentStudentId({ schoolCode: 'GGASS', sectionCode: 'SCI', admissionYear: 2024, serial: 0 })
  );
});

test('buildStudentIdCounterId scopes independently by section and admission year', () => {
  assert.equal(buildStudentIdCounterId('sci', 2024), 'SCI_2024');
  assert.equal(buildStudentIdCounterId('ART', 2024), 'ART_2024');
  assert.equal(buildStudentIdCounterId('ara', 2021), 'ARA_2021');
  assert.notEqual(buildStudentIdCounterId('SCI', 2024), buildStudentIdCounterId('ART', 2024));
  assert.notEqual(buildStudentIdCounterId('SCI', 2024), buildStudentIdCounterId('SCI', 2025));
});

test('extractMaxSerialForSectionYear ignores legacy class-based IDs and other sections/years', () => {
  const existing = [
    'GGASS-SS1-0099', // legacy format
    'GGASS-SCI-2023-088', // different year
    'GGASS-ART-2024-050', // different section
    'GGASS-SCI-2024-001',
    'GGASS-SCI-2024-014',
    'GGASS-SCI-2024-1005', // expanded 4-digit serial
    'OTHER-SCI-2024-9999', // different school
    'GGASS-SCI-2024-ABC', // non-numeric suffix
  ];
  assert.equal(extractMaxSerialForSectionYear(existing, 'GGASS', 'SCI', 2024), 1005);
  assert.equal(extractMaxSerialForSectionYear(existing, 'GGASS', 'ART', 2024), 50);
  assert.equal(extractMaxSerialForSectionYear(existing, 'GGASS', 'ARA', 2024), 0);
});

test('legacy generateNextStudentIds remains intact and unchanged for backward compatibility', () => {
  const ids = generateNextStudentIds(['GGASS-2026-001', 'GGASS-2026-002'], 'GGASS', 2, 2026);
  assert.deepEqual(ids, ['GGASS-2026-003', 'GGASS-2026-004']);
});

test('validateAdmissionMetadata accepts active configured and custom departments (ARA) and backdated years', () => {
  const ok = validateAdmissionMetadata({
    admissionDate: '2021-09-14',
    admissionYear: 2021,
    admissionSectionCode: 'ara',
    configuredDepartments: departments,
    currentYear: 2026,
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedSectionCode, 'ARA');
  assert.equal(ok.normalizedSectionName, 'Arabic Studies');
  assert.equal(ok.normalizedYear, 2021);
  assert.equal(ok.normalizedDate, '2021-09-14');
});

test('validateAdmissionMetadata rejects unconfigured/inactive departments and date-year mismatch', () => {
  const inactive = validateAdmissionMetadata({
    admissionYear: 2024,
    admissionSectionCode: 'VOC',
    configuredDepartments: departments,
    currentYear: 2026,
  });
  assert.equal(inactive.valid, false);

  const unknown = validateAdmissionMetadata({
    admissionYear: 2024,
    admissionSectionCode: 'XYZ',
    configuredDepartments: departments,
    currentYear: 2026,
  });
  assert.equal(unknown.valid, false);

  const mismatch = validateAdmissionMetadata({
    admissionDate: '2023-09-10',
    admissionYear: 2024,
    admissionSectionCode: 'SCI',
    configuredDepartments: departments,
    currentYear: 2026,
  });
  assert.equal(mismatch.valid, false);

  const badCalendar = validateAdmissionMetadata({
    admissionDate: '2024-02-30',
    admissionYear: 2024,
    admissionSectionCode: 'SCI',
    configuredDepartments: departments,
    currentYear: 2026,
  });
  assert.equal(badCalendar.valid, false);
});

test('Master Registry combined filters, search, sorting, and legacy unrecorded records work together', () => {
  const students: Student[] = [
    makeStudent({
      id: 's1',
      studentNumber: 'GGASS-SCI-2024-001',
      fullName: 'Amina Bello',
      gender: 'Female',
      classId: 'c-ss2', // promoted from SS1
      admissionClassId: 'c-ss1',
      admissionClassName: 'SS1 A',
      admissionSectionCode: 'SCI',
      admissionYear: 2024,
      admissionSessionId: 'ses-2024',
      admissionSessionName: '2024/2025',
      status: 'Active',
    }),
    makeStudent({
      id: 's2',
      studentNumber: 'GGASS-ART-2023-004',
      fullName: 'Yusuf Ibrahim',
      gender: 'Male',
      classId: 'c-ss2',
      admissionClassId: 'c-ss1',
      admissionClassName: 'SS1 A',
      admissionSectionCode: 'ART',
      admissionSectionName: 'Arts',
      admissionYear: 2023,
      admissionSessionId: 'ses-2023',
      admissionSessionName: '2023/2024',
      status: 'Active',
    }),
    makeStudent({
      id: 's3',
      studentNumber: 'GGASS-SS1-0012',
      fullName: 'Zainab Musa',
      gender: 'Female',
      classId: 'c-ss1',
      status: 'Inactive',
      admissionDate: undefined,
      admissionYear: undefined,
      admissionSessionId: undefined,
      admissionSessionName: undefined,
      admissionSectionCode: undefined,
      admissionSectionName: undefined,
      admissionClassId: undefined,
      admissionClassName: undefined,
    }),
  ];

  // Legacy labels fall back cleanly without mutating stored IDs
  assert.equal(resolveAdmissionSectionLabel(students[2], departments), 'Legacy / Unrecorded');
  assert.equal(resolveAdmissionClassLabel(students[2], classes), 'Legacy / Unrecorded');
  assert.equal(resolveAdmissionSessionLabel(students[2], sessions), 'Legacy / Unrecorded');
  assert.equal(students[2].studentNumber, 'GGASS-SS1-0012');

  const opts = getRegistryFilterOptions(students, classes, departments, sessions);
  assert.equal(opts.hasUnrecordedAdmission, true);
  assert.deepEqual(opts.admissionYears, [2024, 2023]);

  // Combined 10-filter + search query
  const filtered = filterAndSortMasterRegistry(
    students,
    {
      search: 'amina',
      sectionId: 'all',
      classLevel: 'all',
      streamArm: 'all',
      currentClassId: 'c-ss2',
      admissionClassId: 'c-ss1',
      admissionSectionCode: 'SCI',
      admissionYear: '2024',
      admissionSession: '2024/2025',
      gender: 'Female',
      status: 'Active',
    },
    'id',
    classes,
    sessions,
    departments
  );
  assert.deepEqual(filtered.map((s) => s.id), ['s1']);

  // Search by Student ID
  const byId = filterAndSortMasterRegistry(
    students,
    { ...DEFAULT_STUDENT_REGISTRY_FILTERS, search: 'ART-2023' },
    'name',
    classes,
    sessions
  );
  assert.deepEqual(byId.map((s) => s.id), ['s2']);

  // Unrecorded filter isolates legacy records
  const unrecorded = filterAndSortMasterRegistry(
    students,
    {
      ...DEFAULT_STUDENT_REGISTRY_FILTERS,
      admissionSectionCode: 'unrecorded',
      admissionYear: 'unrecorded',
      admissionClassId: 'unrecorded',
      admissionSession: 'unrecorded',
    },
    'name',
    classes,
    sessions
  );
  assert.deepEqual(unrecorded.map((s) => s.id), ['s3']);

  // Sort by admission year descending keeps unrecorded last
  const sortedDesc = filterAndSortMasterRegistry(
    students,
    DEFAULT_STUDENT_REGISTRY_FILTERS,
    'admission_year_desc',
    classes,
    sessions
  );
  assert.deepEqual(sortedDesc.map((s) => s.id), ['s1', 's2', 's3']);
});

test('escapeCsvCell and buildMasterRegistryCsv follow RFC-4180 and neutralize formula injection', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('+2348000000'), "'+2348000000");
  assert.equal(escapeCsvCell('-100'), "'-100");
  assert.equal(escapeCsvCell('@evil'), "'@evil");
  assert.equal(escapeCsvCell('Bello, "Amina"'), '"Bello, ""Amina"""');

  const csv = buildMasterRegistryCsv(
    [makeStudent({ fullName: '=CMD|calc', studentNumber: 'GGASS-SCI-2024-001' })],
    classes,
    departments,
    sessions
  );
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('Student ID'));
  assert.ok(lines[0].includes('Current Section'));
  assert.ok(lines[0].includes('Current Class Level'));
  assert.ok(lines[0].includes('Current Arm'));
  assert.ok(lines[0].includes('Admission Academic Session'));
  assert.ok(lines[1].includes("'=CMD|calc"));
  assert.ok(lines[1].includes('GGASS-SCI-2024-001'));
});

test('validatePromotionRequest enforces Class Master authorization, active destination, and distinct classes', () => {
  // Class Master authorized for SS1 -> SS2
  assert.equal(
    validatePromotionRequest({
      sourceClassId: 'c-ss1',
      destinationClassId: 'c-ss2',
      selectedStudentIds: ['s1'],
      classes,
      isSchoolWideManager: false,
      authorizedSourceClassIds: ['c-ss1'],
    }).valid,
    true
  );

  // Class Master NOT authorized for JSS1 -> SS1
  const unauthorized = validatePromotionRequest({
    sourceClassId: 'c-jss1',
    destinationClassId: 'c-ss1',
    selectedStudentIds: ['s1'],
    classes,
    isSchoolWideManager: false,
    authorizedSourceClassIds: ['c-ss1'],
  });
  assert.equal(unauthorized.valid, false);

  // School-wide Principal CAN transfer from any class
  assert.equal(
    validatePromotionRequest({
      sourceClassId: 'c-jss1',
      destinationClassId: 'c-ss1',
      selectedStudentIds: ['s1'],
      classes,
      isSchoolWideManager: true,
      authorizedSourceClassIds: [],
    }).valid,
    true
  );

  // Reject same class
  assert.equal(
    validatePromotionRequest({
      sourceClassId: 'c-ss1',
      destinationClassId: 'c-ss1',
      selectedStudentIds: ['s1'],
      classes,
      isSchoolWideManager: true,
      authorizedSourceClassIds: [],
    }).valid,
    false
  );

  // Reject archived destination
  assert.equal(
    validatePromotionRequest({
      sourceClassId: 'c-ss1',
      destinationClassId: 'c-arch',
      selectedStudentIds: ['s1'],
      classes,
      isSchoolWideManager: true,
      authorizedSourceClassIds: [],
    }).valid,
    false
  );

  // Reject empty selection
  assert.equal(
    validatePromotionRequest({
      sourceClassId: 'c-ss1',
      destinationClassId: 'c-ss2',
      selectedStudentIds: [],
      classes,
      isSchoolWideManager: true,
      authorizedSourceClassIds: [],
    }).valid,
    false
  );
});

test('buildPromotionPlan accurately handles partial class promotion (50 total / 35 moving / 15 remaining) and retry skips', () => {
  const ss1Students = Array.from({ length: 50 }, (_, idx) =>
    makeStudent({
      id: `stu-${idx + 1}`,
      studentNumber: `GGASS-SCI-2024-${String(idx + 1).padStart(3, '0')}`,
      classId: 'c-ss1',
    })
  );
  const alreadyMoved = makeStudent({
    id: 'stu-already',
    studentNumber: 'GGASS-SCI-2024-051',
    classId: 'c-ss2',
  });
  const selectedIds = [...ss1Students.slice(0, 35).map((s) => s.id), 'stu-already'];

  const plan = buildPromotionPlan({
    allStudents: [...ss1Students, alreadyMoved],
    sourceClassId: 'c-ss1',
    destinationClassId: 'c-ss2',
    selectedStudentIds: selectedIds,
  });

  assert.equal(plan.totalInSource, 50);
  assert.equal(plan.selectedStudents.length, 35);
  assert.equal(plan.remainingStudents.length, 15);
  assert.deepEqual(plan.alreadyInDestinationIds, ['stu-already']);
});

test('partitionPromotionBatches chunks cleanly within Firestore batch limits', () => {
  const ids = Array.from({ length: 800 }, (_, i) => `id-${i}`);
  const batches = partitionPromotionBatches(ids, 380);
  assert.equal(batches.length, 3);
  assert.deepEqual(
    batches.map((b) => b.length),
    [380, 380, 40]
  );
  // Clamps max size safely to 400
  const clamped = partitionPromotionBatches(ids, 999);
  assert.deepEqual(
    clamped.map((b) => b.length),
    [400, 400]
  );
});

test('applyPromotionPatchToStudent updates ONLY current class & promotion metadata, locking permanent ID and admission fields', () => {
  const original = makeStudent({
    id: 'stu-immut',
    studentNumber: 'GGASS-ARA-2022-007',
    admissionSectionCode: 'ARA',
    admissionSectionName: 'Arabic Studies',
    admissionClassId: 'c-jss1',
    admissionClassName: 'JSS1 A',
    admissionYear: 2022,
    admissionDate: '2022-09-05',
    admissionSessionId: 'ses-2022',
    admissionSessionName: '2022/2023',
    classId: 'c-ss1',
    createdAt: '2026-02-01T08:00:00Z',
  });

  const promoted = applyPromotionPatchToStudent(
    original,
    'c-ss2',
    '2026-12-29T10:00:00Z',
    'uid-master-1'
  );

  assert.equal(promoted.classId, 'c-ss2');
  assert.equal(promoted.updatedAt, '2026-12-29T10:00:00Z');
  assert.equal(promoted.lastPromotedAt, '2026-12-29T10:00:00Z');
  assert.equal(promoted.lastPromotedByUid, 'uid-master-1');

  // Permanent identity & historical admission metadata are strictly untouched
  assert.equal(promoted.studentNumber, 'GGASS-ARA-2022-007');
  assert.equal(promoted.admissionSectionCode, 'ARA');
  assert.equal(promoted.admissionSectionName, 'Arabic Studies');
  assert.equal(promoted.admissionClassId, 'c-jss1');
  assert.equal(promoted.admissionClassName, 'JSS1 A');
  assert.equal(promoted.admissionYear, 2022);
  assert.equal(promoted.admissionDate, '2022-09-05');
  assert.equal(promoted.admissionSessionId, 'ses-2022');
  assert.equal(promoted.admissionSessionName, '2022/2023');
  assert.equal(promoted.createdAt, '2026-02-01T08:00:00Z');
  // Original object not mutated
  assert.equal(original.classId, 'c-ss1');
});
