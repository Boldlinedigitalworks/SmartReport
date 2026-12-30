import test from 'node:test';
import assert from 'node:assert/strict';
import type { AcademicSession, Department, SchoolClass, Student } from '../types/smartreport';
import {
  buildClassDisplayName,
  formatClassCompactLabel,
  formatClassHierarchyLabel,
  getClassLevelOptionsForSection,
  hasAmbiguousAbbreviation,
  isDuplicateClass,
  isDuplicateSectionDepartment,
  parseArmLabels,
  resolveClassParts,
  resolveSchoolArms,
  resolveSectionForArm,
  validateAddArmToLevel,
  validateArmSectionCompatibility,
} from './academicStructure';
import {
  DEFAULT_STUDENT_REGISTRY_FILTERS,
  applyPromotionPatchToStudent,
  buildMasterRegistryCsv,
  filterAndSortMasterRegistry,
  getRegistryFilterOptions,
  validatePromotionRequest,
} from './studentRegistry';
import {
  enqueueReleasedStudentSerial,
  parsePermanentStudentId,
  planStudentIdAllocation,
} from './academicEngine';

const departments: Department[] = [
  { id: 'd-sci', schoolId: 's1', name: 'Science', code: 'SCI', isActive: true, createdAt: '2024-01-01T00:00:00Z' },
  { id: 'd-art', schoolId: 's1', name: 'Arts', code: 'ART', isActive: true, createdAt: '2024-01-01T00:00:00Z' },
  { id: 'd-ara', schoolId: 's1', name: 'Arabic', code: 'ARA', isActive: true, createdAt: '2024-01-01T00:00:00Z' },
];

const sessions: AcademicSession[] = [
  {
    id: 'ses-2024',
    schoolId: 's1',
    name: '2024/2025',
    startDate: '2024-09-01',
    endDate: '2025-07-31',
    isActive: true,
    isClosed: false,
    createdAt: '2024-09-01T00:00:00Z',
  },
];

const baseClasses: SchoolClass[] = [
  {
    id: 'cls-sci-m1-a',
    schoolId: 's1',
    name: 'Model One A',
    level: 'SSS',
    code: 'MDL',
    classLevel: 'Model One',
    streamArm: 'A',
    departmentId: 'd-sci',
    departmentCode: 'SCI',
    subjectIds: [],
    createdAt: '2024-01-01T00:00:00Z',
  },
  {
    id: 'cls-sci-m1-b',
    schoolId: 's1',
    name: 'Model One B',
    level: 'SSS',
    code: 'MDL',
    classLevel: 'Model One',
    streamArm: 'B',
    departmentId: 'd-sci',
    departmentCode: 'SCI',
    subjectIds: [],
    createdAt: '2024-01-01T00:00:00Z',
  },
  {
    id: 'cls-art-m2',
    schoolId: 's1',
    name: 'Model Two',
    level: 'SSS',
    code: 'MDL',
    classLevel: 'Model Two',
    departmentId: 'd-art',
    departmentCode: 'ART',
    subjectIds: [],
    createdAt: '2024-01-01T00:00:00Z',
  },
  {
    id: 'cls-ara-m1',
    schoolId: 's1',
    name: 'Model One',
    level: 'SSS',
    code: 'MDL',
    classLevel: 'Model One',
    departmentId: 'd-ara',
    departmentCode: 'ARA',
    subjectIds: [],
    createdAt: '2024-01-01T00:00:00Z',
  },
  {
    id: 'cls-sci-ss1-a',
    schoolId: 's1',
    name: 'SS 1A',
    level: 'SSS',
    code: 'SS1',
    classLevel: 'SS 1',
    streamArm: 'A',
    departmentId: 'd-sci',
    departmentCode: 'SCI',
    subjectIds: [],
    createdAt: '2024-01-01T00:00:00Z',
  },
  {
    id: 'cls-sci-ss2-b',
    schoolId: 's1',
    name: 'SS 2B',
    level: 'SSS',
    code: 'SS2',
    classLevel: 'SS 2',
    streamArm: 'B',
    departmentId: 'd-sci',
    departmentCode: 'SCI',
    subjectIds: [],
    createdAt: '2024-01-01T00:00:00Z',
  },
];

function makeStudent(overrides: Partial<Student> = {}): Student {
  return {
    id: 'stu-1',
    schoolId: 's1',
    studentNumber: 'GGASS-SCI-2024-001',
    fullName: 'Amina Bello',
    gender: 'Female',
    classId: 'cls-sci-m1-a',
    status: 'Active',
    createdAt: '2026-01-10T10:00:00Z',
    updatedAt: '2026-01-10T10:00:00Z',
    admissionDate: '2024-09-10',
    admissionYear: 2024,
    admissionSessionId: 'ses-2024',
    admissionSessionName: '2024/2025',
    admissionSectionCode: 'SCI',
    admissionSectionName: 'Science',
    admissionClassId: 'cls-sci-m1-a',
    admissionClassName: 'Science / Model One / Arm A (MDL)',
    studentNumberSeq: 1,
    ...overrides,
  };
}

test('allows identical class abbreviations across different Sections/Departments', () => {
  // Adding Arts -> Model Two (MDL) when Science -> Model One (MDL) already exists
  const artCheck = isDuplicateClass(
    [baseClasses[0]],
    'Model Two',
    'MDL',
    'd-art',
    undefined,
    undefined,
    undefined,
    { classLevel: 'Model Two' }
  );
  assert.equal(artCheck.duplicate, false);

  // Adding Arabic -> Model One (MDL) when Science -> Model One (MDL) and Arts -> Model Two (MDL) exist
  const araCheck = isDuplicateClass(
    [baseClasses[0], baseClasses[2]],
    'Model One',
    'MDL',
    'd-ara',
    undefined,
    undefined,
    undefined,
    { classLevel: 'Model One' }
  );
  assert.equal(araCheck.duplicate, false);
});

test('allows duplicate class abbreviations across Class Levels and Sections while rejecting exact duplicates', () => {
  // Model One (MDL) and Model Two (MDL) inside the same Section are both valid
  const sameSectionDiffLevel = isDuplicateClass(
    baseClasses,
    'Model Two',
    'MDL',
    'd-sci',
    undefined,
    undefined,
    undefined,
    { classLevel: 'Model Two' }
  );
  assert.equal(sameSectionDiffLevel.duplicate, false);

  // Exact duplicate (Section, Department, Class Level, Arm) is rejected
  const exactDuplicate = isDuplicateClass(
    baseClasses,
    'Model One A',
    'MDL',
    'd-sci',
    undefined,
    undefined,
    undefined,
    { classLevel: 'Model One', streamArm: 'A' }
  );
  assert.equal(exactDuplicate.duplicate, true);
  assert.equal(exactDuplicate.field, 'arm');
});

test('supports unlimited dynamic arms sharing abbreviation within same Section and Class Level', () => {
  const newArmCheck = isDuplicateClass(
    baseClasses,
    'Model One C',
    'MDL',
    'd-sci',
    undefined,
    undefined,
    undefined,
    { classLevel: 'Model One', streamArm: 'C', allowSameLevelCode: true }
  );
  assert.equal(newArmCheck.duplicate, false);

  const dupArmCheck = isDuplicateClass(
    baseClasses,
    'Model One A',
    'MDL',
    'd-sci',
    undefined,
    undefined,
    undefined,
    { classLevel: 'Model One', streamArm: 'a', allowSameLevelCode: true }
  );
  assert.equal(dupArmCheck.duplicate, true);
  assert.equal(dupArmCheck.field, 'arm');
});

test('allows same ARM in the same Section/Department for distinct class codes (e.g. SAS1A and SAS2A) or level templates', () => {
  const existing: SchoolClass[] = [
    {
      id: 'cls-sas-1a',
      schoolId: 'sch-1',
      name: 'SAS A',
      classLevel: 'SAS',
      streamArm: 'A',
      code: 'SAS1A',
      departmentId: 'd-sci',
      departmentCode: 'SCI',
      sectionDepartmentId: 'tr-sci-sas',
      arm: 'SS 1',
      armId: 'arm-ss1',
      level: 'SS 1',
      subjectIds: [],
      isActive: true,
      createdAt: '2024-01-01T00:00:00Z',
    },
  ];

  // Different class abbreviation (SAS2A vs SAS1A) under same Section, Department, and Arm A -> ALLOWED
  assert.equal(
    isDuplicateClass(existing, 'SAS A', 'SAS2A', 'd-sci', 'arm-ss1', 'SS 1', undefined, {
      classLevel: 'SAS',
      streamArm: 'A',
      sectionDepartmentId: 'tr-sci-sas',
      allowSameLevelCode: true,
    }).duplicate,
    false
  );

  // Different level template (SS 2 vs SS 1) under same Section, Department, and Arm A -> ALLOWED
  assert.equal(
    isDuplicateClass(existing, 'SAS A', undefined, 'd-sci', 'arm-ss2', 'SS 2', undefined, {
      classLevel: 'SAS',
      streamArm: 'A',
      sectionDepartmentId: 'tr-sci-sas',
      allowSameLevelCode: true,
    }).duplicate,
    false
  );

  // Exact duplicate (same code SAS1A, same Section, Department, Level, and Arm A) -> REJECTED
  assert.equal(
    isDuplicateClass(existing, 'SAS A', 'SAS1A', 'd-sci', 'arm-ss1', 'SS 1', undefined, {
      classLevel: 'SAS',
      streamArm: 'A',
      sectionDepartmentId: 'tr-sci-sas',
      allowSameLevelCode: true,
    }).duplicate,
    true
  );
});

test('parseArmLabels handles arbitrary count, trims, and deduplicates case-insensitively', () => {
  assert.deepEqual(
    parseArmLabels(' A, B ; c | Gold\nA\nD , E , F , G , H '),
    ['A', 'B', 'c', 'Gold', 'D', 'E', 'F', 'G', 'H']
  );
  assert.deepEqual(parseArmLabels('   , ; '), []);
});

test('buildClassDisplayName formats numbered levels and word levels cleanly', () => {
  assert.equal(buildClassDisplayName('Model One', 'A'), 'Model One A');
  assert.equal(buildClassDisplayName('SS 1', 'b'), 'SS 1B');
  assert.equal(buildClassDisplayName('Model One', ''), 'Model One');
  assert.equal(buildClassDisplayName('SS 2', 'Science'), 'SS 2 Science');
});

test('resolveClassParts, hasAmbiguousAbbreviation, and formatClassHierarchyLabel disambiguate cleanly', () => {
  assert.equal(hasAmbiguousAbbreviation(baseClasses[0], baseClasses), true);
  assert.equal(hasAmbiguousAbbreviation(baseClasses[4], baseClasses), false);

  assert.equal(
    formatClassHierarchyLabel(baseClasses[0], departments),
    'Science / Model One / Arm A (MDL)'
  );
  assert.equal(
    formatClassHierarchyLabel(baseClasses[2], departments),
    'Arts / Model Two (MDL)'
  );
  assert.equal(
    formatClassHierarchyLabel(baseClasses[3], departments),
    'Arabic / Model One (MDL)'
  );
  assert.equal(
    formatClassCompactLabel(baseClasses[2], departments, baseClasses),
    'Model Two — Arts'
  );

  const armlessParts = resolveClassParts(baseClasses[2], departments);
  assert.equal(armlessParts.isArmless, true);
  assert.equal(armlessParts.sectionCode, 'ART');
  assert.equal(armlessParts.classLevel, 'Model Two');
});

test('getClassLevelOptionsForSection groups levels and preserves armless classes', () => {
  const sciLevels = getClassLevelOptionsForSection(baseClasses, 'd-sci', departments);
  assert.equal(sciLevels.length, 3);
  const m1 = sciLevels.find((l) => l.classLevel === 'Model One');
  assert.ok(m1);
  assert.equal(m1.hasArms, true);
  assert.deepEqual(
    m1.classes.map((c) => c.id),
    ['cls-sci-m1-a', 'cls-sci-m1-b']
  );

  const artLevels = getClassLevelOptionsForSection(baseClasses, 'd-art', departments);
  assert.equal(artLevels.length, 1);
  assert.equal(artLevels[0].hasArms, false);
  assert.equal(artLevels[0].classes[0].id, 'cls-art-m2');
});

test('validateAddArmToLevel validates new arm names and prevents duplicates', () => {
  const ok = validateAddArmToLevel({
    existingClasses: baseClasses,
    baseClass: baseClasses[0],
    newArmLabel: '  C  ',
    departments,
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.cleanedArm, 'C');
  assert.equal(ok.displayName, 'Model One C');

  const dup = validateAddArmToLevel({
    existingClasses: baseClasses,
    baseClass: baseClasses[0],
    newArmLabel: 'b',
    departments,
  });
  assert.equal(dup.valid, false);

  const empty = validateAddArmToLevel({
    existingClasses: baseClasses,
    baseClass: baseClasses[0],
    newArmLabel: '   ',
    departments,
  });
  assert.equal(empty.valid, false);
});

test('Master Registry filters by Section, Class Level, and Arm (including armless none) and exports hierarchy CSV', () => {
  const students: Student[] = [
    makeStudent({ id: 's1', fullName: 'Amina Bello', classId: 'cls-sci-m1-a' }),
    makeStudent({ id: 's2', fullName: 'Bello Musa', classId: 'cls-sci-m1-b', studentNumber: 'GGASS-SCI-2024-002' }),
    makeStudent({ id: 's3', fullName: 'Fatima Ali', classId: 'cls-art-m2', studentNumber: 'GGASS-ART-2024-001', admissionSectionCode: 'ART', admissionSectionName: 'Arts' }),
    makeStudent({ id: 's4', fullName: 'Hassan Umar', classId: 'cls-ara-m1', studentNumber: 'GGASS-ARA-2024-001', admissionSectionCode: 'ARA', admissionSectionName: 'Arabic' }),
  ];

  const opts = getRegistryFilterOptions(students, baseClasses, departments, sessions);
  assert.equal(opts.sections.length, 3);
  assert.ok(opts.classLevels.includes('Model One'));
  assert.ok(opts.classLevels.includes('Model Two'));
  assert.ok(opts.streamArms.includes('A'));
  assert.ok(opts.streamArms.includes('B'));

  // Same class level name "Model One" disambiguated by Section
  const sciM1 = filterAndSortMasterRegistry(
    students,
    { ...DEFAULT_STUDENT_REGISTRY_FILTERS, sectionId: 'd-sci', classLevel: 'Model One' },
    'name',
    baseClasses,
    sessions,
    departments
  );
  assert.deepEqual(sciM1.map((s) => s.id), ['s1', 's2']);

  // Exact arm filter
  const armB = filterAndSortMasterRegistry(
    students,
    { ...DEFAULT_STUDENT_REGISTRY_FILTERS, streamArm: 'B' },
    'name',
    baseClasses,
    sessions,
    departments
  );
  assert.deepEqual(armB.map((s) => s.id), ['s2']);

  // Armless filter ('none')
  const armless = filterAndSortMasterRegistry(
    students,
    { ...DEFAULT_STUDENT_REGISTRY_FILTERS, streamArm: 'none' },
    'name',
    baseClasses,
    sessions,
    departments
  );
  assert.deepEqual(armless.map((s) => s.id), ['s3', 's4']);

  // CSV exports Section, Class Level, Arm, and unambiguous hierarchy label
  const csv = buildMasterRegistryCsv([students[0], students[2]], baseClasses, departments, sessions);
  const lines = csv.split('\r\n');
  assert.ok(lines[0].includes('Current Section,Current Class Level,Current Arm,Current Class'));
  assert.ok(lines[1].includes('Science,Model One,A,Science / Model One / Arm A (MDL)'));
  assert.ok(lines[2].includes('Arts,Model Two,,Arts / Model Two (MDL)'));
});

test('cross-arm promotion (SS 1A -> SS 2B) updates only current classId and preserves permanent Student ID', () => {
  const original = makeStudent({
    id: 'stu-cross',
    studentNumber: 'GGASS-SCI-2023-019',
    classId: 'cls-sci-ss1-a',
    admissionSectionCode: 'SCI',
    admissionYear: 2023,
    admissionClassId: 'cls-sci-ss1-a',
    admissionClassName: 'Science / SS 1 / Arm A (SS1)',
  });

  const promoted = applyPromotionPatchToStudent(
    original,
    'cls-sci-ss2-b',
    '2026-12-29T16:00:00Z',
    'uid-principal'
  );

  assert.equal(promoted.classId, 'cls-sci-ss2-b');
  assert.equal(promoted.studentNumber, 'GGASS-SCI-2023-019');
  assert.equal(promoted.admissionSectionCode, 'SCI');
  assert.equal(promoted.admissionYear, 2023);
  assert.equal(promoted.admissionClassId, 'cls-sci-ss1-a');
  assert.equal(promoted.admissionClassName, 'Science / SS 1 / Arm A (SS1)');
});

test('resolveSchoolArms honors empty configuredArms [] and never resurrects default arms after deletion', () => {
  const defaults = ['JSS 1', 'JSS 2', 'JSS 3', 'SS 1', 'SS 2', 'SS 3'];

  // After deleting all arms, configuredArms is [] — MUST stay empty on refresh
  const afterDeleteAll = resolveSchoolArms({
    armsRaw: [],
    configuredArms: [],
    schoolId: 's1',
    schoolCreatedAt: '2024-01-01T00:00:00Z',
    defaultArms: defaults,
  });
  assert.deepEqual(afterDeleteAll.arms, []);
  assert.deepEqual(afterDeleteAll.configuredArms, []);

  // Partial configuredArms after deleting some default virtual arms
  const partial = resolveSchoolArms({
    armsRaw: [],
    configuredArms: ['SS 1', 'SS 2'],
    schoolId: 's1',
    schoolCreatedAt: '2024-01-01T00:00:00Z',
    defaultArms: defaults,
  });
  assert.deepEqual(
    partial.arms.map((a) => a.name),
    ['SS 1', 'SS 2']
  );

  // Legacy school where configuredArms was never set (undefined) still gets defaults
  const legacy = resolveSchoolArms({
    armsRaw: [],
    configuredArms: undefined,
    schoolId: 's1',
    schoolCreatedAt: '2024-01-01T00:00:00Z',
    defaultArms: defaults,
  });
  assert.equal(legacy.arms.length, 6);
  assert.deepEqual(legacy.configuredArms, defaults);

  // When real arms docs exist, they win over configuredArms
  const realDoc = {
    id: 'arm-custom',
    schoolId: 's1',
    name: 'Model One',
    code: 'MDL1',
    isActive: true,
    createdAt: '2024-01-01T00:00:00Z',
  };
  const withRealDocs = resolveSchoolArms({
    armsRaw: [realDoc],
    configuredArms: ['Model One'],
    schoolId: 's1',
    schoolCreatedAt: '2024-01-01T00:00:00Z',
    defaultArms: defaults,
  });
  assert.deepEqual(withRealDocs.arms, [realDoc]);
});

test('supports nested School -> Section -> Department -> Class -> Optional Arm with reusable SAS and MDL names', () => {
  const nestedSections: Department[] = [
    {
      id: 'sec-sci',
      schoolId: 's1',
      name: 'Science Section',
      code: 'SCI',
      isActive: true,
      defaultArmLabels: ['A'],
      tracks: [
        { id: 'tr-sci-sas', code: 'SAS', name: 'SAS', isActive: true },
        { id: 'tr-sci-mdl', code: 'MDL', name: 'Model Science', isActive: true },
      ],
      createdAt: '2024-01-01T00:00:00Z',
    },
    {
      id: 'sec-ara',
      schoolId: 's1',
      name: 'Arabic Section',
      code: 'ARA',
      isActive: true,
      tracks: [{ id: 'tr-ara-sis', code: 'SIS', name: 'SIS', isActive: true }],
      createdAt: '2024-01-01T00:00:00Z',
    },
    {
      id: 'sec-gen',
      schoolId: 's1',
      name: 'General Section',
      code: 'GEN',
      isActive: true,
      defaultArmLabels: ['B', 'C'],
      tracks: [{ id: 'tr-gen-sas', code: 'SAS', name: 'SAS', isActive: true }],
      createdAt: '2024-01-01T00:00:00Z',
    },
  ];

  const nestedClasses: SchoolClass[] = [
    {
      id: 'c-sci-sas-1a',
      schoolId: 's1',
      name: 'SAS 1A',
      code: 'SS1A',
      level: 'SSS',
      classLevel: 'SAS 1',
      streamArm: 'A',
      departmentId: 'sec-sci',
      departmentCode: 'SCI',
      sectionDepartmentId: 'tr-sci-sas',
      sectionDepartmentName: 'SAS',
      sectionDepartmentCode: 'SAS',
      subjectIds: [],
      isActive: true,
      createdAt: '2024-01-01T00:00:00Z',
    },
    {
      id: 'c-sci-mdl-1',
      schoolId: 's1',
      name: 'Model One',
      code: 'MDL',
      level: 'SSS',
      classLevel: 'Model One',
      departmentId: 'sec-sci',
      departmentCode: 'SCI',
      sectionDepartmentId: 'tr-sci-mdl',
      sectionDepartmentName: 'Model Science',
      sectionDepartmentCode: 'MDL',
      subjectIds: [],
      isActive: true,
      createdAt: '2024-01-01T00:00:00Z',
    },
    {
      id: 'c-ara-sis-1',
      schoolId: 's1',
      name: 'SIS 1',
      code: 'SIS1',
      level: 'SSS',
      classLevel: 'SIS 1',
      departmentId: 'sec-ara',
      departmentCode: 'ARA',
      sectionDepartmentId: 'tr-ara-sis',
      sectionDepartmentName: 'SIS',
      sectionDepartmentCode: 'SIS',
      subjectIds: [],
      isActive: false,
      createdAt: '2024-01-01T00:00:00Z',
    },
    {
      id: 'c-ara-sis-2',
      schoolId: 's1',
      name: 'SIS 2',
      code: 'SIS2',
      level: 'SSS',
      classLevel: 'SIS 2',
      departmentId: 'sec-ara',
      departmentCode: 'ARA',
      sectionDepartmentId: 'tr-ara-sis',
      sectionDepartmentName: 'SIS',
      sectionDepartmentCode: 'SIS',
      subjectIds: [],
      isActive: true,
      createdAt: '2024-01-01T00:00:00Z',
    },
    {
      id: 'c-gen-sas-1b',
      schoolId: 's1',
      name: 'SAS 1B',
      code: 'SS1B',
      level: 'SSS',
      classLevel: 'SAS 1',
      streamArm: 'B',
      departmentId: 'sec-gen',
      departmentCode: 'GEN',
      sectionDepartmentId: 'tr-gen-sas',
      sectionDepartmentName: 'SAS',
      sectionDepartmentCode: 'SAS',
      subjectIds: [],
      isActive: true,
      createdAt: '2024-01-01T00:00:00Z',
    },
  ];

  // Duplicate Department name/code inside same Section is rejected
  assert.equal(isDuplicateSectionDepartment(nestedSections[0].tracks ?? [], 'SAS', 'SAS').duplicate, true);
  // Same Department name/code in a different Section is allowed (check against Arabic's tracks)
  assert.equal(isDuplicateSectionDepartment(nestedSections[1].tracks ?? [], 'SAS', 'SAS').duplicate, false);

  // Duplicate MDL class abbreviation inside same Section & Department for a different Class Level is allowed
  assert.equal(
    isDuplicateClass(nestedClasses, 'Model Two', 'MDL', 'sec-sci', undefined, undefined, undefined, {
      classLevel: 'Model Two',
      sectionDepartmentId: 'tr-sci-mdl',
    }).duplicate,
    false
  );

  // Duplicate class name/level under DIFFERENT nested Department in the same Section is allowed
  assert.equal(
    isDuplicateClass(nestedClasses, 'SAS 1A', 'SS1A', 'sec-sci', undefined, undefined, undefined, {
      classLevel: 'SAS 1',
      streamArm: 'A',
      sectionDepartmentId: 'tr-sci-mdl',
    }).duplicate,
    false
  );

  // Adding a duplicate arm in the SAME nested Department is rejected, while adding in another is allowed
  assert.equal(
    validateAddArmToLevel({
      existingClasses: nestedClasses,
      baseClass: nestedClasses[0],
      newArmLabel: 'A',
      departments: nestedSections,
    }).valid,
    false
  );
  assert.equal(
    validateAddArmToLevel({
      existingClasses: nestedClasses,
      baseClass: nestedClasses[0],
      newArmLabel: 'D',
      departments: nestedSections,
    }).valid,
    true
  );

  // Hierarchy label displays Section / Department / Class Level / Optional Arm
  assert.equal(
    formatClassHierarchyLabel(nestedClasses[0], nestedSections),
    'Science Section / SAS / SAS 1 / Arm A (SS1A)'
  );
  assert.equal(
    formatClassHierarchyLabel(nestedClasses[1], nestedSections),
    'Science Section / Model Science / Model One (MDL)'
  );
  assert.equal(
    formatClassHierarchyLabel(nestedClasses[4], nestedSections),
    'General Section / SAS / SAS 1 / Arm B (SS1B)'
  );

  // Configurable ARM-to-Section resolution (zero hardcoded A/B/C assumptions)
  assert.equal(resolveSectionForArm(nestedSections, 'A').uniqueSectionId, 'sec-sci');
  assert.equal(resolveSectionForArm(nestedSections, 'b').uniqueSectionId, 'sec-gen');
  assert.equal(resolveSectionForArm(nestedSections, 'Z').uniqueSectionId, undefined);

  // Rejects conflicting ARM & Section; allows No-ARM anywhere
  assert.equal(validateArmSectionCompatibility(nestedSections, 'sec-gen', 'A').valid, false);
  assert.equal(validateArmSectionCompatibility(nestedSections, 'sec-sci', 'A').valid, true);
  assert.equal(validateArmSectionCompatibility(nestedSections, 'sec-ara', '').valid, true);

  // Bulk promotion rejects INACTIVE destination class (SIS 1), allows active destination (SIS 2)
  const inactiveDest = validatePromotionRequest({
    sourceClassId: 'c-ara-sis-2',
    destinationClassId: 'c-ara-sis-1',
    selectedStudentIds: ['stu-1'],
    classes: nestedClasses,
    isSchoolWideManager: true,
    authorizedSourceClassIds: [],
  });
  assert.equal(inactiveDest.valid, false);
  assert.match(inactiveDest.error ?? '', /inactive/i);

  const activeDest = validatePromotionRequest({
    sourceClassId: 'c-ara-sis-1',
    destinationClassId: 'c-ara-sis-2',
    selectedStudentIds: ['stu-1'],
    classes: nestedClasses,
    isSchoolWideManager: true,
    authorizedSourceClassIds: [],
  });
  assert.equal(activeDest.valid, true);
});

test('Class Master can repeat a student from SS 2 back to SS 1 while preserving permanent ID and admission info', () => {
  const stuInSS2 = makeStudent({
    id: 'stu-repeat',
    studentNumber: 'GGASS-SCI-2024-042',
    classId: 'cls-sci-ss2-b',
    admissionSectionCode: 'SCI',
    admissionYear: 2024,
    admissionClassId: 'cls-sci-ss1-a',
    admissionClassName: 'Science / SS 1 / Arm A (SS1)',
  });

  // Class Master assigned to SS 2B is authorized to move a student back to SS 1A
  const allowed = validatePromotionRequest({
    sourceClassId: 'cls-sci-ss2-b',
    destinationClassId: 'cls-sci-ss1-a',
    selectedStudentIds: [stuInSS2.id],
    classes: baseClasses,
    isSchoolWideManager: false,
    authorizedSourceClassIds: ['cls-sci-ss2-b'],
  });
  assert.equal(allowed.valid, true);

  // Class Master NOT assigned to SS 2B cannot move them out
  const blocked = validatePromotionRequest({
    sourceClassId: 'cls-sci-ss2-b',
    destinationClassId: 'cls-sci-ss1-a',
    selectedStudentIds: [stuInSS2.id],
    classes: baseClasses,
    isSchoolWideManager: false,
    authorizedSourceClassIds: ['cls-sci-m1-a'],
  });
  assert.equal(blocked.valid, false);

  const repeated = applyPromotionPatchToStudent(
    stuInSS2,
    'cls-sci-ss1-a',
    '2026-12-30T01:30:00Z',
    'uid-class-master'
  );
  assert.equal(repeated.classId, 'cls-sci-ss1-a');
  assert.equal(repeated.studentNumber, 'GGASS-SCI-2024-042');
  assert.equal(repeated.admissionSectionCode, 'SCI');
  assert.equal(repeated.admissionYear, 2024);
  assert.equal(repeated.admissionClassId, 'cls-sci-ss1-a');
});

test('gap-free Student ID reuse parses IDs, enqueues freed serials sorted ascending, and refills gaps before advancing lastSeq', () => {
  // Canonical ID parsing
  assert.deepEqual(parsePermanentStudentId('GGASS-SCI-2026-005'), {
    schoolCode: 'GGASS',
    sectionCode: 'SCI',
    admissionYear: 2026,
    serial: 5,
  });
  assert.deepEqual(parsePermanentStudentId('school-art-2025-1002'), {
    schoolCode: 'SCHOOL',
    sectionCode: 'ART',
    admissionYear: 2025,
    serial: 1002,
  });
  assert.equal(parsePermanentStudentId('LEGACY-01'), null);

  // Removing student #12 then #5 keeps queue sorted ascending and deduplicated
  const q1 = enqueueReleasedStudentSerial({ existingReleased: [], serial: 12, currentLastSeq: 104 });
  const q2 = enqueueReleasedStudentSerial({ existingReleased: q1, serial: 5, currentLastSeq: 104 });
  const q3 = enqueueReleasedStudentSerial({ existingReleased: q2, serial: 5, currentLastSeq: 104 });
  assert.deepEqual(q3, [5, 12]);

  // Rejects out-of-range serials
  assert.deepEqual(
    enqueueReleasedStudentSerial({ existingReleased: q3, serial: 105, currentLastSeq: 104 }),
    [5, 12]
  );

  // Single registration fills smallest gap (005) without advancing lastSeq (104)
  const single = planStudentIdAllocation({
    currentLastSeq: 104,
    seedFloor: 104,
    releasedSerials: q3,
    count: 1,
  });
  assert.deepEqual(single.serials, [5]);
  assert.deepEqual(single.remainingReleasedSerials, [12]);
  assert.equal(single.nextLastSeq, 104);
  assert.equal(single.reusedCount, 1);

  // Bulk registration of 3 fills remaining gap (12) then continues seamlessly (105, 106)
  const bulk = planStudentIdAllocation({
    currentLastSeq: single.nextLastSeq,
    seedFloor: 104,
    releasedSerials: single.remainingReleasedSerials,
    count: 3,
  });
  assert.deepEqual(bulk.serials, [12, 105, 106]);
  assert.deepEqual(bulk.remainingReleasedSerials, []);
  assert.equal(bulk.nextLastSeq, 106);
  assert.equal(bulk.reusedCount, 1);

  // Deleting the highest student (#104) reuses #104 instead of jumping to #105
  const topRemoved = planStudentIdAllocation({
    currentLastSeq: 104,
    seedFloor: 103,
    releasedSerials: [104],
    count: 1,
  });
  assert.deepEqual(topRemoved.serials, [104]);
  assert.equal(topRemoved.nextLastSeq, 104);
  assert.deepEqual(topRemoved.remainingReleasedSerials, []);
});




