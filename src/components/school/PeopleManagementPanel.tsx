import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Check, Loader2, Pencil, QrCode, Trash2, Upload, UserPlus, X } from 'lucide-react';
import type {
  RoleTemplate,
  SchoolDataset,
  SchoolMember,
  SchoolPermission,
  Student,
  StudentIdCounter,
  TeacherInvitation,
} from '../../types/smartreport';
import {
  ALL_PERMISSIONS,
  APPROVED_ROLE_PRESET_KEYS,
  applyRolePresetToMember,
  canRemoveSchoolMember,
  canToggleMemberStatus,
  countApprovedPrincipals,
  formatRoleTemplatesLabel,
  getActiveExamOfficer,
  getPendingExamOfficerInvite,
  mergeRoleTemplatesPermissions,
  resolveRolePresetKey,
  resolveStaffDisplayRole,
  ROLE_PRESET_TEMPLATES,
  ROLE_TEMPLATE_LABELS,
  SCHOOL_SELECTABLE_ROLES,
  STAFF_ROLE_ASSIGN_OPTIONS,
  STAFF_ROLE_PRESET_OPTIONS,
  type StaffRolePresetKey,
  validateExamOfficerAssignment,
} from '../../utils/permissions';
import {
  buildStudentIdCounterId,
  compareByName,
  extractMaxSerialForSectionYear,
  findDuplicateStudentsInClass,
  formatClassWithArm,
  formatPermanentStudentId,
  generateActivationCode,
  generateNextStaffIds,
  normalizeSectionCodeForStudentId,
  normalizeStudentNameForDuplicateCheck,
  parseBulkStudentLines,
  parsePermanentStudentId,
  planStudentIdAllocation,
  validateAdmissionMetadata,
} from '../../utils/academicEngine';
import { generateSecureToken, makeUniqueId, sha256Hex } from '../../utils/security';
import { formatPersonName } from '../../utils/formatting';
import {
  formatClassHierarchyLabel,
  getClassMasterForClass,
  getClassLevelOptionsForSection,
  getEffectiveTeacherAssignments,
  getMemberClassMasterClassIds,
  resolveClassParts,
  validateClassMasterAssignment,
} from '../../utils/academicStructure';
import { ConfirmDiscardModal } from '../ConfirmDiscardModal';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { ActionNotice } from '../ActionNotice';
import { MaintenanceNotice, StatusText } from '../StatusText';
import { QrInviteModal } from '../QrInviteModal';
import { buildAutomaticPermissionsForRoles } from '../../utils/examWorkflow';

export function StudentsPanel({
  dataset,
  canManage,
  scopedClassIds,
  manageableClassIds,
  totalSchoolStudents,
  loadedClassIds,
  loadingClassId,
  studentIdCounters,
  onLoadClassData,
  onAllocateStudentIds,
  maintenance,
  onSaveStudent,
  onBulkSaveStudents,
  onDeleteStudent,
  onMoveStudentToClass,
  onViewStudentHistory,
  onOpenPromotion,
}: {
  dataset: SchoolDataset;
  canManage: boolean;
  scopedClassIds?: string[];
  manageableClassIds?: string[];
  totalSchoolStudents?: number | null;
  loadedClassIds?: string[];
  loadingClassId?: string | null;
  studentIdCounters?: StudentIdCounter[];
  onLoadClassData?: (classId: string, options?: { force?: boolean }) => Promise<void>;
  onAllocateStudentIds?: (params: {
    sectionCode: string;
    admissionYear: number;
    count: number;
    seedFloor?: number;
  }) => Promise<{
    counterId: string;
    startSeq: number;
    endSeq: number;
    serials: number[];
    studentNumbers: string[];
  }>;
  maintenance?: { underMaintenance: boolean; reason: string };
  onSaveStudent: (student: Student) => Promise<boolean | void> | void;
  onBulkSaveStudents: (
    students: Student[],
    onProgress?: (done: number, total: number) => void
  ) => Promise<boolean | void> | void;
  onDeleteStudent?: (student: Student) => Promise<boolean | void> | void;
  onMoveStudentToClass?: (
    student: Student,
    destinationClassId: string,
    reason: string
  ) => Promise<boolean | void> | void;
  onViewStudentHistory: (studentId: string) => void;
  onOpenPromotion?: () => void;
}) {
  const availableClasses = useMemo(() => {
    if (!scopedClassIds) return dataset.classes;
    const allowed = new Set(scopedClassIds);
    return dataset.classes.filter((c) => allowed.has(c.id));
  }, [dataset.classes, scopedClassIds]);

  const registrableClasses = useMemo(() => {
    const source = manageableClassIds ?? scopedClassIds;
    const active = dataset.classes.filter((c) => c.isActive !== false && !c.isArchived);
    if (!source) return active;
    const allowed = new Set(source);
    return active.filter((c) => allowed.has(c.id));
  }, [dataset.classes, manageableClassIds, scopedClassIds]);

  const scopedStudents = useMemo(() => {
    if (!scopedClassIds) return dataset.students;
    const allowed = new Set(scopedClassIds);
    return dataset.students.filter((s) => allowed.has(s.classId));
  }, [dataset.students, scopedClassIds]);

  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'class' | 'name' | 'id'>('name');
  const [fullName, setFullName] = useState('');
  const lockedGender: Student['gender'] | null =
    dataset.school.schoolGender === 'Male'
      ? 'Male'
      : dataset.school.schoolGender === 'Female'
      ? 'Female'
      : null;
  const [gender, setGender] = useState<Student['gender']>(lockedGender ?? 'Female');
  const [classId, setClassId] = useState(registrableClasses[0]?.id ?? '');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [page, setPage] = useState(0);
  const pageSize = 20;

  // Inline student name editing state
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editingStudentName, setEditingStudentName] = useState('');

  // Single-student Repeat / Move Class and Remove confirmation state
  const [moveTargetStudent, setMoveTargetStudent] = useState<Student | null>(null);
  const [moveDestClassId, setMoveDestClassId] = useState('');
  const [moveReason, setMoveReason] = useState('Repeated / returned to previous class');
  const [movingStudent, setMovingStudent] = useState(false);
  const [pendingDeleteStudent, setPendingDeleteStudent] = useState<Student | null>(null);
  const [deletingStudent, setDeletingStudent] = useState(false);

  const activeDestinationClasses = useMemo(
    () => dataset.classes.filter((c) => !c.isArchived && c.isActive !== false),
    [dataset.classes]
  );

  // Bulk import state
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkClassId, setBulkClassId] = useState(registrableClasses[0]?.id ?? '');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
  const [pendingDuplicateConfirm, setPendingDuplicateConfirm] = useState<
    | {
        mode: 'single';
        student: Student;
        className: string;
        matches: Array<{ fullName: string; studentNumber: string }>;
      }
    | {
        mode: 'edit';
        student: Student;
        className: string;
        matches: Array<{ fullName: string; studentNumber: string }>;
      }
    | {
        mode: 'bulk';
        students: Student[];
        matches: Array<{
          inputName: string;
          className: string;
          existing: Array<{ fullName: string; studentNumber: string }>;
          duplicateInBatchCount: number;
        }>;
      }
    | null
  >(null);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const currentYear = new Date().getFullYear();

  // Only active configured departments are valid Admission Sections.
  const activeDepartments = useMemo(
    () =>
      dataset.departments
        .filter((d) => d.isActive !== false && normalizeSectionCodeForStudentId(d.code).length > 0)
        .sort((a, b) => a.code.localeCompare(b.code)),
    [dataset.departments]
  );

  const resolveDefaultDeptCodeForClass = (targetClassId: string): string => {
    const cls = dataset.classes.find((c) => c.id === targetClassId);
    if (cls) {
      if (cls.departmentId) {
        const byId = activeDepartments.find((d) => d.id === cls.departmentId);
        if (byId) return normalizeSectionCodeForStudentId(byId.code);
      }
      if (cls.departmentCode) {
        const norm = normalizeSectionCodeForStudentId(cls.departmentCode);
        const byCode = activeDepartments.find(
          (d) => normalizeSectionCodeForStudentId(d.code) === norm
        );
        if (byCode) return norm;
      }
    }
    return activeDepartments[0] ? normalizeSectionCodeForStudentId(activeDepartments[0].code) : '';
  };

  const activeSession = useMemo(
    () =>
      dataset.sessions.find((s) => s.id === dataset.school.activeSessionId) ??
      dataset.sessions.find((s) => s.isActive) ??
      dataset.sessions[0] ??
      null,
    [dataset.sessions, dataset.school.activeSessionId]
  );

  const [admissionDate, setAdmissionDate] = useState(todayIso);
  const [admissionYear, setAdmissionYear] = useState(currentYear);
  const [admissionSectionCode, setAdmissionSectionCode] = useState(
    () => resolveDefaultDeptCodeForClass(registrableClasses[0]?.id ?? '')
  );
  const [admissionClassId, setAdmissionClassId] = useState(registrableClasses[0]?.id ?? '');
  const [admissionSessionChoice, setAdmissionSessionChoice] = useState(
    activeSession?.id ?? '__custom__'
  );
  const [customAdmissionSessionName, setCustomAdmissionSessionName] = useState(
    activeSession?.name ?? `${currentYear}/${currentYear + 1} Academic Session`
  );
  const [singleSaving, setSingleSaving] = useState(false);

  // Bulk import historical admission fields
  const [bulkAdmissionDate, setBulkAdmissionDate] = useState(todayIso);
  const [bulkAdmissionYear, setBulkAdmissionYear] = useState(currentYear);
  const [bulkAdmissionSectionCode, setBulkAdmissionSectionCode] = useState(
    () => resolveDefaultDeptCodeForClass(registrableClasses[0]?.id ?? '')
  );
  const [bulkAdmissionClassId, setBulkAdmissionClassId] = useState(registrableClasses[0]?.id ?? '');
  const [bulkAdmissionSessionChoice, setBulkAdmissionSessionChoice] = useState(
    activeSession?.id ?? '__custom__'
  );
  const [bulkCustomSessionName, setBulkCustomSessionName] = useState(
    activeSession?.name ?? `${currentYear}/${currentYear + 1} Academic Session`
  );

  const isSchoolWideManager = canManage && !manageableClassIds;

  const effectiveClassId = registrableClasses.some((c) => c.id === classId)
    ? classId
    : registrableClasses[0]?.id ?? '';
  const effectiveBulkClassId = registrableClasses.some((c) => c.id === bulkClassId)
    ? bulkClassId
    : registrableClasses[0]?.id ?? '';

  // Cascading Section / Department -> Class Level -> Arm selection for single student registration
  const selectedClassParts = useMemo(() => {
    const cls = registrableClasses.find((c) => c.id === effectiveClassId);
    return cls ? resolveClassParts(cls, dataset.departments) : null;
  }, [registrableClasses, effectiveClassId, dataset.departments]);

  const registrableSectionOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string }>();
    for (const c of registrableClasses) {
      const parts = resolveClassParts(c, dataset.departments);
      const id = parts.departmentId || '__general__';
      if (!map.has(id)) {
        const label = parts.sectionCode
          ? `${parts.sectionName} (${parts.sectionCode})`
          : parts.sectionName || 'General';
        map.set(id, { id, label });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [registrableClasses, dataset.departments]);

  const selectedSectionDeptId = selectedClassParts?.departmentId || '__general__';

  const levelOptionsForSelectedSection = useMemo(() => {
    const deptFilter = selectedSectionDeptId === '__general__' ? 'all' : selectedSectionDeptId;
    const raw = getClassLevelOptionsForSection(registrableClasses, deptFilter, dataset.departments, {
      includeArchived: true,
    });
    if (selectedSectionDeptId === '__general__') {
      return raw.filter((opt) =>
        opt.classes.some((c) => !resolveClassParts(c, dataset.departments).departmentId)
      );
    }
    return raw;
  }, [registrableClasses, selectedSectionDeptId, dataset.departments]);

  const selectedLevelKey = selectedClassParts
    ? selectedClassParts.classLevel.trim().toLowerCase()
    : levelOptionsForSelectedSection[0]?.levelKey ?? '';

  const selectedLevelOption = useMemo(
    () =>
      levelOptionsForSelectedSection.find((opt) => opt.levelKey === selectedLevelKey) ??
      levelOptionsForSelectedSection[0] ??
      null,
    [levelOptionsForSelectedSection, selectedLevelKey]
  );

  const selectRegistrableClass = (nextId: string) => {
    setClassId(nextId);
    setAdmissionClassId(nextId);
    setAdmissionSectionCode(resolveDefaultDeptCodeForClass(nextId));
  };

  const effectiveAdmissionClassId = dataset.classes.some((c) => c.id === admissionClassId)
    ? admissionClassId
    : effectiveClassId;
  const effectiveBulkAdmissionClassId = dataset.classes.some((c) => c.id === bulkAdmissionClassId)
    ? bulkAdmissionClassId
    : effectiveBulkClassId;

  const effectiveAdmissionSectionCode = activeDepartments.some(
    (d) => normalizeSectionCodeForStudentId(d.code) === normalizeSectionCodeForStudentId(admissionSectionCode)
  )
    ? normalizeSectionCodeForStudentId(admissionSectionCode)
    : resolveDefaultDeptCodeForClass(effectiveClassId);

  const effectiveBulkSectionCode = activeDepartments.some(
    (d) => normalizeSectionCodeForStudentId(d.code) === normalizeSectionCodeForStudentId(bulkAdmissionSectionCode)
  )
    ? normalizeSectionCodeForStudentId(bulkAdmissionSectionCode)
    : resolveDefaultDeptCodeForClass(effectiveBulkClassId);

  const isLargeSchoolPartial =
    typeof totalSchoolStudents === 'number' && totalSchoolStudents > dataset.students.length;
  const loadedClassSet = useMemo(() => new Set(loadedClassIds ?? []), [loadedClassIds]);

  useEffect(() => {
    if (!onLoadClassData) return;
    if (classFilter !== 'all' && !loadedClassSet.has(classFilter)) {
      void onLoadClassData(classFilter);
    }
  }, [classFilter, loadedClassSet, onLoadClassData]);

  const existingIds = useMemo(
    () => dataset.students.map((s) => s.studentNumber),
    [dataset.students]
  );

  const getLocalPreviewPlan = (sectionCode: string, year: number, count: number) => {
    const cleanSection = normalizeSectionCodeForStudentId(sectionCode);
    if (!cleanSection || !Number.isFinite(year) || year < 1950 || year > 2100) {
      return { serials: [] as number[], reusedCount: 0 };
    }
    const fromExisting = extractMaxSerialForSectionYear(
      existingIds,
      dataset.school.code,
      cleanSection,
      year
    );
    const counterId = buildStudentIdCounterId(cleanSection, year);
    const counter = studentIdCounters?.find((c) => c.id === counterId);
    const plan = planStudentIdAllocation({
      currentLastSeq: counter?.lastSeq ?? 0,
      seedFloor: fromExisting,
      releasedSerials: counter?.releasedSerials,
      count,
    });
    return { serials: plan.serials, reusedCount: plan.reusedCount };
  };

  const singlePreviewPlan = useMemo(() => {
    if (!effectiveAdmissionSectionCode) return { id: 'Configure department first', reused: false };
    try {
      const plan = getLocalPreviewPlan(effectiveAdmissionSectionCode, admissionYear, 1);
      const nextSerial = plan.serials[0];
      if (!nextSerial) return { id: 'Invalid year/section', reused: false };
      return {
        id: formatPermanentStudentId({
          schoolCode: dataset.school.code,
          sectionCode: effectiveAdmissionSectionCode,
          admissionYear,
          serial: nextSerial,
        }),
        reused: plan.reusedCount > 0,
      };
    } catch {
      return { id: 'Invalid year/section', reused: false };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveAdmissionSectionCode, admissionYear, dataset.school.code, existingIds, studentIdCounters]);

  const nextAutoId = singlePreviewPlan.id;

  const bulkPreviewPlan = useMemo(() => {
    if (!effectiveBulkSectionCode) return { id: 'Configure department first', reused: false };
    try {
      const plan = getLocalPreviewPlan(effectiveBulkSectionCode, bulkAdmissionYear, 1);
      const nextSerial = plan.serials[0];
      if (!nextSerial) return { id: 'Invalid year/section', reused: false };
      return {
        id: formatPermanentStudentId({
          schoolCode: dataset.school.code,
          sectionCode: effectiveBulkSectionCode,
          admissionYear: bulkAdmissionYear,
          serial: nextSerial,
        }),
        reused: plan.reusedCount > 0,
      };
    } catch {
      return { id: 'Invalid year/section', reused: false };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveBulkSectionCode, bulkAdmissionYear, dataset.school.code, existingIds, studentIdCounters]);

  const nextBulkAutoId = bulkPreviewPlan.id;

  const bulkPreview = useMemo(() => {
    const parsed = parseBulkStudentLines(bulkText);
    const plan = effectiveBulkSectionCode
      ? getLocalPreviewPlan(effectiveBulkSectionCode, bulkAdmissionYear, parsed.length)
      : { serials: [] as number[], reusedCount: 0 };
    return parsed.map((row, i) => {
      const matchedClass = row.className
        ? registrableClasses.find((c) => {
            const input = row.className!.toLowerCase();
            const full = formatClassHierarchyLabel(c, dataset.departments).toLowerCase();
            return c.name.toLowerCase() === input || full === input;
          })
        : undefined;
      let assignedId = '—';
      if (effectiveBulkSectionCode && plan.serials[i]) {
        try {
          assignedId = formatPermanentStudentId({
            schoolCode: dataset.school.code,
            sectionCode: effectiveBulkSectionCode,
            admissionYear: bulkAdmissionYear,
            serial: plan.serials[i],
          });
        } catch {
          assignedId = '—';
        }
      }
      return {
        ...row,
        gender: lockedGender ?? row.gender,
        assignedId,
        targetClassId: matchedClass?.id ?? effectiveBulkClassId,
        targetClassName:
          matchedClass
            ? formatClassHierarchyLabel(matchedClass, dataset.departments)
            : (() => {
                const fallback = registrableClasses.find((c) => c.id === effectiveBulkClassId);
                return fallback
                  ? formatClassHierarchyLabel(fallback, dataset.departments)
                  : 'Unassigned';
              })(),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bulkText, existingIds, studentIdCounters, dataset.school.code, registrableClasses, dataset.departments, effectiveBulkClassId, effectiveBulkSectionCode, bulkAdmissionYear, lockedGender]);

  const classLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of dataset.classes) {
      map.set(c.id, formatClassHierarchyLabel(c, dataset.departments));
    }
    return map;
  }, [dataset.classes, dataset.departments]);

  const filtered = useMemo(() => {
    const list = scopedStudents.filter((s) => {
      if (classFilter !== 'all' && s.classId !== classFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        s.fullName.toLowerCase().includes(q) || s.studentNumber.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'class') {
        const clsA = classLabelById.get(a.classId) ?? 'ZZZ';
        const clsB = classLabelById.get(b.classId) ?? 'ZZZ';
        if (clsA !== clsB) return clsA.localeCompare(clsB);
        return compareByName(a.fullName, b.fullName);
      }
      if (sortBy === 'id') return a.studentNumber.localeCompare(b.studentNumber);
      return compareByName(a.fullName, b.fullName);
    });
  }, [scopedStudents, classFilter, search, sortBy, classLabelById]);

  const paged = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));

  const resolveAdmissionSessionFields = (choice: string, customLabel: string) => {
    if (choice !== '__custom__') {
      const matched = dataset.sessions.find((s) => s.id === choice);
      if (matched) {
        return { admissionSessionId: matched.id, admissionSessionName: matched.name };
      }
    }
    const cleanCustom = customLabel.trim();
    return cleanCustom ? { admissionSessionName: cleanCustom } : {};
  };

  const commitSingleStudent = async (draftStudent: Student) => {
    if (singleSaving) return;
    setSingleSaving(true);
    try {
      let finalStudent = draftStudent;
      if (onAllocateStudentIds && draftStudent.admissionSectionCode && draftStudent.admissionYear) {
        const seedFloor = extractMaxSerialForSectionYear(
          existingIds,
          dataset.school.code,
          draftStudent.admissionSectionCode,
          draftStudent.admissionYear
        );
        const alloc = await onAllocateStudentIds({
          sectionCode: draftStudent.admissionSectionCode,
          admissionYear: draftStudent.admissionYear,
          count: 1,
          seedFloor,
        });
        finalStudent = {
          ...draftStudent,
          studentNumber: alloc.studentNumbers[0],
          studentNumberSeq: alloc.serials[0],
        };
      }
      const res = await onSaveStudent(finalStudent);
      if (res === false) {
        setError('Could not register student. Please check your connection and try again.');
        return;
      }
      setFullName('');
      setPendingDuplicateConfirm(null);
      setFeedback(
        `Registered ${finalStudent.fullName} with permanent ID ${finalStudent.studentNumber}.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not allocate a unique Student ID. Please try again.'
      );
    } finally {
      setSingleSaving(false);
    }
  };

  const commitStudentRename = (updated: Student) => {
    onSaveStudent(updated);
    setEditingStudentId(null);
    setEditingStudentName('');
    setPendingDuplicateConfirm(null);
    setFeedback(`Updated student name for ${updated.studentNumber} to "${updated.fullName}".`);
  };

  const handleStartEditName = (stu: Student) => {
    setError('');
    setFeedback('');
    setEditingStudentId(stu.id);
    setEditingStudentName(stu.fullName);
  };

  const handleCancelEditName = () => {
    setEditingStudentId(null);
    setEditingStudentName('');
  };

  const handleSubmitEditName = (stu: Student) => {
    setError('');
    setFeedback('');
    const formattedName = formatPersonName(editingStudentName);
    if (!formattedName.trim()) {
      setError('Enter a valid student full name before saving.');
      return;
    }
    if (formattedName === stu.fullName) {
      setEditingStudentId(null);
      setEditingStudentName('');
      return;
    }
    const updated: Student = {
      ...stu,
      fullName: formattedName,
      updatedAt: new Date().toISOString(),
    };
    const duplicateMatches = findDuplicateStudentsInClass(
      dataset.students,
      stu.classId,
      formattedName,
      stu.id
    );
    if (duplicateMatches.length > 0) {
      setPendingDuplicateConfirm({
        mode: 'edit',
        student: updated,
        className: classLabelById.get(stu.classId) ?? 'Selected Class',
        matches: duplicateMatches.map((m) => ({
          fullName: m.fullName,
          studentNumber: m.studentNumber,
        })),
      });
      return;
    }
    commitStudentRename(updated);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    if (!effectiveClassId) {
      setError(
        scopedClassIds
          ? 'No class is currently assigned to your Class Master account. Ask your Principal to assign a class first.'
          : 'Create or select a class before adding students.'
      );
      return;
    }
    const formattedName = formatPersonName(fullName);
    if (!formattedName.trim()) {
      setError('Enter the student full name before registering.');
      return;
    }
    const admCheck = validateAdmissionMetadata({
      admissionDate,
      admissionYear,
      admissionSectionCode: effectiveAdmissionSectionCode,
      admissionClassId: effectiveAdmissionClassId,
      configuredDepartments: activeDepartments,
      currentYear,
    });
    if (!admCheck.valid || !admCheck.normalizedSectionCode || !admCheck.normalizedYear) {
      setError(admCheck.error ?? 'Invalid historical admission details.');
      return;
    }
    const sessionFields = resolveAdmissionSessionFields(
      admissionSessionChoice,
      customAdmissionSessionName
    );
    const admClassObj = dataset.classes.find((c) => c.id === effectiveAdmissionClassId);
    const admClassName = admClassObj
      ? formatClassHierarchyLabel(admClassObj, dataset.departments)
      : '';
    const now = new Date().toISOString();
    const previewSeq =
      getLocalPreviewPlan(admCheck.normalizedSectionCode, admCheck.normalizedYear, 1).serials[0] ?? 1;
    const previewId = formatPermanentStudentId({
      schoolCode: dataset.school.code,
      sectionCode: admCheck.normalizedSectionCode,
      admissionYear: admCheck.normalizedYear,
      serial: previewSeq,
    });
    const student: Student = {
      id: makeUniqueId('stu'),
      schoolId: dataset.school.id,
      studentNumber: previewId,
      studentNumberSeq: previewSeq,
      fullName: formattedName,
      gender: lockedGender ?? gender,
      classId: effectiveClassId,
      status: 'Active',
      admissionDate: admCheck.normalizedDate,
      admissionYear: admCheck.normalizedYear,
      admissionSectionCode: admCheck.normalizedSectionCode,
      admissionSectionName: admCheck.normalizedSectionName,
      admissionClassId: effectiveAdmissionClassId || effectiveClassId,
      admissionClassName: admClassName || undefined,
      ...sessionFields,
      createdAt: now,
      updatedAt: now,
    };
    const duplicateMatches = findDuplicateStudentsInClass(
      dataset.students,
      effectiveClassId,
      formattedName
    );
    if (duplicateMatches.length > 0) {
      setPendingDuplicateConfirm({
        mode: 'single',
        student,
        className: classLabelById.get(effectiveClassId) ?? 'Selected Class',
        matches: duplicateMatches.map((m) => ({
          fullName: m.fullName,
          studentNumber: m.studentNumber,
        })),
      });
      return;
    }
    void commitSingleStudent(student);
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setBulkText(text);
    e.target.value = '';
  };

  const commitBulkStudents = async (createdDrafts: Student[]) => {
    setBulkSaving(true);
    setBulkProgress({ done: 0, total: createdDrafts.length + 1 });
    try {
      let finalStudents = createdDrafts;
      const sectionCode = createdDrafts[0]?.admissionSectionCode;
      const admYear = createdDrafts[0]?.admissionYear;
      if (onAllocateStudentIds && sectionCode && admYear) {
        const seedFloor = extractMaxSerialForSectionYear(
          existingIds,
          dataset.school.code,
          sectionCode,
          admYear
        );
        const alloc = await onAllocateStudentIds({
          sectionCode,
          admissionYear: admYear,
          count: createdDrafts.length,
          seedFloor,
        });
        finalStudents = createdDrafts.map((s, idx) => ({
          ...s,
          studentNumber: alloc.studentNumbers[idx],
          studentNumberSeq: alloc.serials[idx],
        }));
      }
      const ok = await onBulkSaveStudents(finalStudents, (done, total) => {
        setBulkProgress({ done, total });
      });
      if (ok === false) {
        setError('Could not complete bulk import. Please check your connection and try again.');
        return;
      }
      setBulkText('');
      setShowBulkImport(false);
      setPendingDuplicateConfirm(null);
      setFeedback(
        `Imported ${finalStudents.length} students with atomic permanent IDs (${finalStudents[0].studentNumber} to ${finalStudents[finalStudents.length - 1].studentNumber}).`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not allocate unique Student IDs for bulk import. Please try again.'
      );
    } finally {
      setBulkSaving(false);
      setBulkProgress(null);
    }
  };

  const handleBulkImportSubmit = () => {
    setError('');
    setFeedback('');
    if (!bulkPreview.length) {
      setError('Paste or upload at least one student row to import.');
      return;
    }
    if (!effectiveBulkClassId) {
      setError('Select an assigned class for imported students.');
      return;
    }
    const admCheck = validateAdmissionMetadata({
      admissionDate: bulkAdmissionDate,
      admissionYear: bulkAdmissionYear,
      admissionSectionCode: effectiveBulkSectionCode,
      admissionClassId: effectiveBulkAdmissionClassId,
      configuredDepartments: activeDepartments,
      currentYear,
    });
    if (!admCheck.valid || !admCheck.normalizedSectionCode || !admCheck.normalizedYear) {
      setError(admCheck.error ?? 'Invalid bulk admission details.');
      return;
    }
    const sessionFields = resolveAdmissionSessionFields(
      bulkAdmissionSessionChoice,
      bulkCustomSessionName
    );
    const admClassObj = dataset.classes.find((c) => c.id === effectiveBulkAdmissionClassId);
    const admClassName = admClassObj
      ? formatClassHierarchyLabel(admClassObj, dataset.departments)
      : '';
    const now = new Date().toISOString();
    const created: Student[] = bulkPreview.map((row, idx) => ({
      id: makeUniqueId('stu'),
      schoolId: dataset.school.id,
      studentNumber: row.assignedId,
      studentNumberSeq: idx + 1,
      fullName: formatPersonName(row.fullName),
      gender: lockedGender ?? row.gender,
      classId: row.targetClassId,
      status: 'Active',
      admissionDate: admCheck.normalizedDate,
      admissionYear: admCheck.normalizedYear,
      admissionSectionCode: admCheck.normalizedSectionCode,
      admissionSectionName: admCheck.normalizedSectionName,
      admissionClassId: effectiveBulkAdmissionClassId || row.targetClassId,
      admissionClassName: admClassName || undefined,
      ...sessionFields,
      createdAt: now,
      updatedAt: now,
    }));

    const batchCounts = new Map<string, number>();
    for (const s of created) {
      const key = `${s.classId}::${normalizeStudentNameForDuplicateCheck(s.fullName)}`;
      batchCounts.set(key, (batchCounts.get(key) ?? 0) + 1);
    }

    const seenKeys = new Set<string>();
    const dupFindings: Array<{
      inputName: string;
      className: string;
      existing: Array<{ fullName: string; studentNumber: string }>;
      duplicateInBatchCount: number;
    }> = [];

    for (const s of created) {
      const norm = normalizeStudentNameForDuplicateCheck(s.fullName);
      if (!norm) continue;
      const key = `${s.classId}::${norm}`;
      if (seenKeys.has(key)) continue;
      const existing = findDuplicateStudentsInClass(dataset.students, s.classId, s.fullName);
      const inBatch = batchCounts.get(key) ?? 1;
      if (existing.length > 0 || inBatch > 1) {
        seenKeys.add(key);
        dupFindings.push({
          inputName: s.fullName,
          className: classLabelById.get(s.classId) ?? 'Selected Class',
          existing: existing.map((m) => ({
            fullName: m.fullName,
            studentNumber: m.studentNumber,
          })),
          duplicateInBatchCount: inBatch,
        });
      }
    }

    if (dupFindings.length > 0) {
      setPendingDuplicateConfirm({
        mode: 'bulk',
        students: created,
        matches: dupFindings,
      });
      return;
    }

    void commitBulkStudents(created);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Student Management</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {isSchoolWideManager
              ? 'Register students and edit student names across all school classes. Unique student IDs are generated automatically.'
              : canManage
              ? 'Register students and edit student names strictly within your assigned class(es). Unique student IDs are generated automatically.'
              : 'Read-only directory across all school classes. Student registration and updates are performed by the Principal or each Class Master.'}
          </p>
        </div>
        {canManage && registrableClasses.length > 0 && !maintenance?.underMaintenance && (
          <div className="flex flex-wrap items-center gap-2">
            {onOpenPromotion && (
              <button
                type="button"
                onClick={onOpenPromotion}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800 whitespace-nowrap"
              >
                Bulk Promotion
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowBulkImport((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              {showBulkImport ? 'Hide Bulk Import' : 'Bulk Import Students'}
            </button>
          </div>
        )}
      </div>

      {canManage && activeDepartments.length === 0 && (
        <div role="alert" className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-900">
          No active Departments are configured yet. Configure at least one department (e.g., SCI, ART, COM, GEN, ARA) before registering new students with permanent Section-based IDs.
        </div>
      )}

      {canManage && registrableClasses.length === 0 && (
        <div role="alert" className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-900">
          {isSchoolWideManager
            ? 'No classes have been created yet. Create a class first before registering students.'
            : 'Your account currently has no assigned class. Ask your Principal to assign your Class Master class before registering students.'}
        </div>
      )}

      {maintenance?.underMaintenance && (
        <MaintenanceNotice moduleLabel="Student Management" reason={maintenance.reason} />
      )}
      <ActionNotice message={error} kind="error" duration="6s" onDismiss={() => setError('')} />
      <ActionNotice message={feedback} kind="success" duration="4s" onDismiss={() => setFeedback('')} />

      {/* Bulk Import Panel */}
      {canManage && showBulkImport && !maintenance?.underMaintenance && (
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-950">Bulk Import Student List</h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {lockedGender
                  ? `Paste one student per line (Full Name, optional Class) or upload a CSV file. All students are recorded automatically as ${lockedGender}.`
                  : 'Paste one student per line (Full Name, optional Gender, optional Class) or upload a CSV file.'}
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md cursor-pointer hover:bg-slate-50 bg-white">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Upload CSV File
              <input type="file" accept=".csv,.txt" className="sr-only" onChange={handleCsvUpload} />
            </label>
          </div>

          {/* Bulk Historical Admission Metadata */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label htmlFor="bulk-adm-section" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Admission Section *
              </label>
              <select
                id="bulk-adm-section"
                value={effectiveBulkSectionCode}
                onChange={(e) => setBulkAdmissionSectionCode(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              >
                {activeDepartments.map((d) => (
                  <option key={d.id} value={normalizeSectionCodeForStudentId(d.code)}>
                    {normalizeSectionCodeForStudentId(d.code)} — {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="bulk-adm-date" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Actual Admission Date
              </label>
              <input
                id="bulk-adm-date"
                type="date"
                value={bulkAdmissionDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setBulkAdmissionDate(val);
                  const yr = Number.parseInt(val.slice(0, 4), 10);
                  if (Number.isFinite(yr) && yr >= 1950 && yr <= currentYear + 1) {
                    setBulkAdmissionYear(yr);
                  }
                }}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              />
            </div>
            <div>
              <label htmlFor="bulk-adm-year" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Admission Year *
              </label>
              <input
                id="bulk-adm-year"
                type="number"
                min={1950}
                max={currentYear + 1}
                value={bulkAdmissionYear}
                onChange={(e) => setBulkAdmissionYear(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white font-mono"
              />
            </div>
            <div>
              <label htmlFor="bulk-adm-class" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Admission Class
              </label>
              <select
                id="bulk-adm-class"
                value={effectiveBulkAdmissionClassId}
                onChange={(e) => setBulkAdmissionClassId(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              >
                {dataset.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatClassHierarchyLabel(c, dataset.departments)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="bulk-adm-session" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Admission Session
              </label>
              <select
                id="bulk-adm-session"
                value={bulkAdmissionSessionChoice}
                onChange={(e) => setBulkAdmissionSessionChoice(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              >
                {dataset.sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                <option value="__custom__">Other historical session...</option>
              </select>
              {bulkAdmissionSessionChoice === '__custom__' && (
                <input
                  type="text"
                  value={bulkCustomSessionName}
                  onChange={(e) => setBulkCustomSessionName(e.target.value)}
                  placeholder="e.g. 2022/2023 Academic Session"
                  className="w-full mt-1.5 px-2.5 py-1 border border-slate-300 rounded text-xs bg-white"
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label htmlFor="bulk-textarea" className="block text-xs font-medium text-slate-700 mb-1">
                Student List (one per line)
              </label>
              <textarea
                id="bulk-textarea"
                rows={4}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={
                  lockedGender
                    ? 'Isyaku Ibrahim Tofa\nSadiq Abdullahi\nBello Danjuma'
                    : 'Isyaku Ibrahim Tofa, Male\nAmina Bello Kano, Female\nSadiq Abdullahi'
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
              />
            </div>
            <div className="space-y-3">
              <div>
                <label htmlFor="bulk-class" className="block text-xs font-medium text-slate-700 mb-1">
                  Default Current Class
                </label>
                <select
                  id="bulk-class"
                  value={effectiveBulkClassId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setBulkClassId(nextId);
                    setBulkAdmissionClassId(nextId);
                    setBulkAdmissionSectionCode(resolveDefaultDeptCodeForClass(nextId));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white"
                >
                  {registrableClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {formatClassHierarchyLabel(c, dataset.departments)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="text-xs text-slate-600">
                Preview next ID:{' '}
                <strong className="font-mono text-slate-900">{nextBulkAutoId}</strong>
                {bulkPreviewPlan.reused && (
                  <span className="ml-1.5 text-[11px] font-medium text-emerald-700">
                    (reusing removed ID)
                  </span>
                )}
                <span className="block text-[11px] text-slate-500 mt-0.5">
                  Final serials allocated atomically on save (gaps filled first).
                </span>
              </div>
              <button
                type="button"
                disabled={!bulkPreview.length || bulkSaving || activeDepartments.length === 0}
                onClick={handleBulkImportSubmit}
                className="w-full py-2 px-4 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800 disabled:opacity-40 inline-flex items-center justify-center gap-2"
              >
                {bulkSaving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                {bulkSaving && bulkProgress
                  ? `Saving ${bulkProgress.done} / ${bulkProgress.total}...`
                  : `Import ${bulkPreview.length || ''} Student${bulkPreview.length === 1 ? '' : 's'}`}
              </button>
              {bulkPreview.length > 400 && !bulkSaving && (
                <p className="text-[11px] text-slate-500 leading-snug">
                  Large imports save automatically in safe batches of 400 students per request.
                </p>
              )}
            </div>
          </div>

          {bulkPreview.length > 0 && (
            <div className="border-t border-slate-200 pt-3 overflow-x-auto">
              <p className="text-xs font-semibold text-slate-700 mb-2">
                Preview with Permanent Student IDs ({bulkPreview.length})
              </p>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 text-left">
                  <tr>
                    <th className="py-1.5 px-2">S/N</th>
                    <th className="py-1.5 px-2">Preview Student ID</th>
                    <th className="py-1.5 px-2">Full Name</th>
                    <th className="py-1.5 px-2">Gender</th>
                    <th className="py-1.5 px-2">Current Class</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bulkPreview.slice(0, 15).map((row, i) => (
                    <tr key={`${row.assignedId}-${i}`}>
                      <td className="py-1.5 px-2 font-mono text-slate-500">{i + 1}</td>
                      <td className="py-1.5 px-2 font-mono font-semibold text-blue-900">{row.assignedId}</td>
                      <td className="py-1.5 px-2 font-medium text-slate-900">{row.fullName}</td>
                      <td className="py-1.5 px-2 text-slate-600">{row.gender}</td>
                      <td className="py-1.5 px-2 text-slate-600">{row.targetClassName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {bulkPreview.length > 15 && (
                <p className="text-xs text-slate-500 mt-1">Showing first 15 of {bulkPreview.length} students.</p>
              )}
            </div>
          )}
        </section>
      )}

      {/* Single Add Form with Permanent ID & Historical Admission / Backdating */}
      {canManage && registrableClasses.length > 0 && !maintenance?.underMaintenance && (
        <form
          onSubmit={handleAdd}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-950">Register New Student</h3>
              <p className="text-xs text-slate-500">
                Supports historical admission backdating. Permanent Student ID uses SCHOOL-SECTION-ADMISSION_YEAR-SERIAL and never changes on promotion.
              </p>
            </div>
            <div className="text-xs font-mono font-semibold px-3 py-1.5 rounded bg-slate-50 border border-slate-200 text-blue-950">
              Preview ID: {nextAutoId}
              {singlePreviewPlan.reused && (
                <span className="ml-2 font-sans font-medium text-emerald-700">
                  (fills removed gap)
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div className="lg:col-span-2">
              <label htmlFor="stu-name" className="block text-xs font-medium text-slate-700 mb-1">
                Student Full Name *
              </label>
              <input
                id="stu-name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Amina Bello Kano"
                className="w-full px-3 py-2 border border-slate-300 rounded text-sm"
              />
            </div>
            <div>
              <label htmlFor="stu-gender" className="block text-xs font-medium text-slate-700 mb-1">
                Gender
              </label>
              {lockedGender ? (
                <div className="w-full px-3 py-2 border border-slate-200 bg-slate-50 rounded text-sm font-medium text-slate-700">
                  {lockedGender}
                </div>
              ) : (
                <select
                  id="stu-gender"
                  aria-label="Student gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as Student['gender'])}
                  className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white"
                >
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Other">Other</option>
                  <option value="Not specified">Not specified</option>
                </select>
              )}
            </div>
            <div>
              <label htmlFor="stu-class" className="block text-xs font-medium text-slate-700 mb-1">
                Assigned Class Record
              </label>
              <select
                id="stu-class"
                value={effectiveClassId}
                onChange={(e) => selectRegistrableClass(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white"
              >
                {registrableClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatClassHierarchyLabel(c, dataset.departments)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end bg-slate-50 border border-slate-200 rounded-md p-3">
            <div>
              <label htmlFor="stu-casc-section" className="block text-xs font-medium text-slate-700 mb-1">
                Section / Department *
              </label>
              <select
                id="stu-casc-section"
                value={selectedSectionDeptId}
                onChange={(e) => {
                  const deptId = e.target.value;
                  const match = registrableClasses.find((c) => {
                    const p = resolveClassParts(c, dataset.departments);
                    return (p.departmentId || '__general__') === deptId;
                  });
                  if (match) selectRegistrableClass(match.id);
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded text-xs bg-white"
              >
                {registrableSectionOptions.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="stu-casc-level" className="block text-xs font-medium text-slate-700 mb-1">
                Class Level *
              </label>
              <select
                id="stu-casc-level"
                value={selectedLevelOption?.levelKey ?? ''}
                onChange={(e) => {
                  const nextOpt = levelOptionsForSelectedSection.find(
                    (opt) => opt.levelKey === e.target.value
                  );
                  if (nextOpt && nextOpt.classes[0]) {
                    selectRegistrableClass(nextOpt.classes[0].id);
                  }
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded text-xs bg-white"
              >
                {levelOptionsForSelectedSection.map((opt) => (
                  <option key={opt.levelKey} value={opt.levelKey}>
                    {opt.classLevel}
                    {opt.code ? ` (${opt.code})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="stu-casc-arm" className="block text-xs font-medium text-slate-700 mb-1">
                Arm / Stream
              </label>
              {selectedLevelOption?.hasArms ? (
                <select
                  id="stu-casc-arm"
                  value={effectiveClassId}
                  onChange={(e) => selectRegistrableClass(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded text-xs bg-white"
                >
                  {selectedLevelOption.classes.map((c) => {
                    const p = resolveClassParts(c, dataset.departments);
                    return (
                      <option key={c.id} value={c.id}>
                        {p.streamArm
                          ? /^arm\s+/i.test(p.streamArm)
                            ? p.streamArm
                            : `Arm ${p.streamArm}`
                          : `${p.classLevel} (No Arm)`}
                      </option>
                    );
                  })}
                </select>
              ) : (
                <div className="w-full px-3 py-2 border border-slate-200 bg-white rounded text-xs text-slate-500">
                  No arms (direct class assignment)
                </div>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div>
              <label htmlFor="stu-adm-section" className="block text-xs font-medium text-slate-700 mb-1">
                Admission Section *
              </label>
              <select
                id="stu-adm-section"
                value={effectiveAdmissionSectionCode}
                onChange={(e) => setAdmissionSectionCode(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded text-xs bg-white"
              >
                {activeDepartments.map((d) => (
                  <option key={d.id} value={normalizeSectionCodeForStudentId(d.code)}>
                    {normalizeSectionCodeForStudentId(d.code)} — {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="stu-adm-date" className="block text-xs font-medium text-slate-700 mb-1">
                Actual Admission Date
              </label>
              <input
                id="stu-adm-date"
                type="date"
                value={admissionDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setAdmissionDate(val);
                  const yr = Number.parseInt(val.slice(0, 4), 10);
                  if (Number.isFinite(yr) && yr >= 1950 && yr <= currentYear + 1) {
                    setAdmissionYear(yr);
                  }
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded text-xs bg-white"
              />
            </div>
            <div>
              <label htmlFor="stu-adm-year" className="block text-xs font-medium text-slate-700 mb-1">
                Admission Year *
              </label>
              <input
                id="stu-adm-year"
                type="number"
                min={1950}
                max={currentYear + 1}
                value={admissionYear}
                onChange={(e) => setAdmissionYear(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded text-xs bg-white font-mono"
              />
            </div>
            <div>
              <label htmlFor="stu-adm-class" className="block text-xs font-medium text-slate-700 mb-1">
                Admission Class
              </label>
              <select
                id="stu-adm-class"
                value={effectiveAdmissionClassId}
                onChange={(e) => setAdmissionClassId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded text-xs bg-white"
              >
                {dataset.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatClassHierarchyLabel(c, dataset.departments)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="stu-adm-session" className="block text-xs font-medium text-slate-700 mb-1">
                Admission Session
              </label>
              <select
                id="stu-adm-session"
                value={admissionSessionChoice}
                onChange={(e) => setAdmissionSessionChoice(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded text-xs bg-white"
              >
                {dataset.sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                <option value="__custom__">Other historical session...</option>
              </select>
            </div>
          </div>

          {admissionSessionChoice === '__custom__' && (
            <div className="max-w-sm">
              <label htmlFor="stu-adm-session-custom" className="block text-xs font-medium text-slate-700 mb-1">
                Historical Academic Session Label
              </label>
              <input
                id="stu-adm-session-custom"
                type="text"
                value={customAdmissionSessionName}
                onChange={(e) => setCustomAdmissionSessionName(e.target.value)}
                placeholder="e.g. 2021/2022 Academic Session"
                className="w-full px-3 py-2 border border-slate-300 rounded text-xs bg-white"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-slate-500">
              SmartReport registration timestamp is recorded automatically and kept separate from the actual admission date.
            </span>
            <button
              type="submit"
              disabled={singleSaving || activeDepartments.length === 0}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2 text-sm font-semibold bg-blue-900 text-white rounded hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
            >
              {singleSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <UserPlus className="w-4 h-4" aria-hidden="true" />
              )}
              {singleSaving ? 'Allocating ID...' : 'Register Student'}
            </button>
          </div>
        </form>
      )}

      {isLargeSchoolPartial && (
        <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs text-blue-950">
          <p>
            <strong>{totalSchoolStudents!.toLocaleString()} total students</strong> registered in this school.
            Showing <strong>{dataset.students.length.toLocaleString()}</strong> loaded records to protect your Firebase daily quota—select a specific class to load its complete roster automatically.
          </p>
          {classFilter !== 'all' && onLoadClassData && (
            <button
              type="button"
              disabled={loadingClassId === classFilter}
              onClick={() => void onLoadClassData(classFilter, { force: true })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-blue-900 text-white font-semibold hover:bg-blue-800 disabled:opacity-50 shrink-0"
            >
              {loadingClassId === classFilter && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              )}
              {loadingClassId === classFilter ? 'Loading Class...' : 'Reload Full Class'}
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Search by name or ID..."
            aria-label="Search students"
            className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white w-60"
          />
          <select
            aria-label="Filter students by class"
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setPage(0);
            }}
            className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white"
          >
            <option value="all">{scopedClassIds ? 'All Assigned Classes' : 'All Loaded Classes'}</option>
            {availableClasses.map((c) => (
              <option key={c.id} value={c.id}>
                {formatClassHierarchyLabel(c, dataset.departments)}
              </option>
            ))}
          </select>
          <select
            aria-label="Sort students"
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as 'class' | 'name' | 'id');
              setPage(0);
            }}
            className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white"
          >
            <option value="class">Sort by: Class</option>
            <option value="name">Sort by: Name</option>
            <option value="id">Sort by: Student ID</option>
          </select>
        </div>
        <p className="text-xs text-slate-500 font-mono tabular-nums flex items-center gap-2">
          {loadingClassId && (
            <span className="inline-flex items-center gap-1 text-blue-800">
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
              Loading class...
            </span>
          )}
          <span>
            {filtered.length.toLocaleString()} shown
            {isLargeSchoolPartial ? ` of ${totalSchoolStudents!.toLocaleString()} total` : ' students'} · Page {page + 1} of {totalPages}
          </span>
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
            <tr>
              <th className="py-3 px-4 w-12">S/N</th>
              <th className="py-3 px-4">Student ID</th>
              <th className="py-3 px-4">Full Name</th>
              <th className="py-3 px-4">Class</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {paged.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-500">
                  No students match the current filter.
                </td>
              </tr>
            ) : (
              paged.map((stu, idx) => {
                const cls = dataset.classes.find((c) => c.id === stu.classId);
                const canEditThisStudent =
                  canManage &&
                  !maintenance?.underMaintenance &&
                  registrableClasses.some((c) => c.id === stu.classId);
                const isEditingName = canEditThisStudent && editingStudentId === stu.id;
                return (
                  <tr key={stu.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-500">
                      {page * pageSize + idx + 1}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700">{stu.studentNumber}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {isEditingName ? (
                        <input
                          type="text"
                          autoFocus
                          aria-label={`Edit full name for ${stu.studentNumber}`}
                          value={editingStudentName}
                          onChange={(e) => setEditingStudentName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSubmitEditName(stu);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              handleCancelEditName();
                            }
                          }}
                          className="w-full min-w-[180px] px-2.5 py-1 border border-blue-400 rounded text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                        />
                      ) : (
                        stu.fullName
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{cls?.name ?? 'Unassigned'}</td>
                    <td className="py-2.5 px-4">
                      {canEditThisStudent ? (
                        <select
                          aria-label={`Status for ${stu.fullName}`}
                          value={stu.status}
                          onChange={(e) =>
                            onSaveStudent({
                              ...stu,
                              status: e.target.value as Student['status'],
                              updatedAt: new Date().toISOString(),
                            })
                          }
                          className="px-2 py-1 border border-slate-200 rounded text-xs bg-white"
                        >
                          <option value="Active">Active</option>
                          <option value="Transferred">Transferred</option>
                          <option value="Graduated">Graduated</option>
                          <option value="Inactive">Inactive</option>
                        </select>
                      ) : (
                        <StatusText status={stu.status} className="text-xs" />
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {isEditingName ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSubmitEditName(stu)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-blue-900 text-white rounded hover:bg-blue-800"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={handleCancelEditName}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded hover:bg-slate-50"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-3">
                          {canEditThisStudent && (
                            <button
                              type="button"
                              onClick={() => handleStartEditName(stu)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-blue-900 hover:underline"
                            >
                              <Pencil className="w-3 h-3" aria-hidden="true" />
                              Edit Name
                            </button>
                          )}
                          {canEditThisStudent &&
                            onMoveStudentToClass &&
                            activeDestinationClasses.some((c) => c.id !== stu.classId) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMoveTargetStudent(stu);
                                  setMoveDestClassId('');
                                  setMoveReason('Repeated / returned to previous class');
                                  setError('');
                                }}
                                className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 hover:text-amber-950 hover:underline"
                              >
                                <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
                                Repeat / Move
                              </button>
                            )}
                          {canEditThisStudent && onDeleteStudent && (
                            <button
                              type="button"
                              onClick={() => {
                                setPendingDeleteStudent(stu);
                                setError('');
                              }}
                              className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:text-red-900 hover:underline"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                              Remove
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onViewStudentHistory(stu.id)}
                            className="text-xs font-medium text-blue-900 hover:underline"
                          >
                            Academic History
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex justify-end gap-2">
          <button type="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 text-xs border border-slate-300 rounded disabled:opacity-40">
            Previous
          </button>
          <button type="button" disabled={page >= totalPages - 1} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 text-xs border border-slate-300 rounded disabled:opacity-40">
            Next
          </button>
        </div>
      )}

      {moveTargetStudent && onMoveStudentToClass && (() => {
        const destOptions = activeDestinationClasses.filter(
          (c) => c.id !== moveTargetStudent.classId
        );
        const currentClass = dataset.classes.find((c) => c.id === moveTargetStudent.classId);
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="move-student-title"
            className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          >
            <div className="bg-white border border-slate-300 rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
              <div>
                <h3 id="move-student-title" className="text-base font-bold text-slate-950">
                  Repeat / Move Student to Another Class
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Move <strong>{moveTargetStudent.fullName}</strong> (
                  <span className="font-mono">{moveTargetStudent.studentNumber}</span>) from{' '}
                  <strong>
                    {currentClass
                      ? formatClassHierarchyLabel(currentClass, dataset.departments)
                      : 'current class'}
                  </strong>{' '}
                  to another active class (for example, returning a repeating student from SS 2 back to SS 1).
                  Their permanent Student ID and academic history stay unchanged.
                </p>
              </div>
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="single-move-dest"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Destination Class
                  </label>
                  <select
                    id="single-move-dest"
                    value={moveDestClassId}
                    onChange={(e) => setMoveDestClassId(e.target.value)}
                    disabled={movingStudent}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white"
                  >
                    <option value="">Select destination class...</option>
                    {destOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {formatClassHierarchyLabel(c, dataset.departments)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="single-move-reason"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Note / Reason (optional)
                  </label>
                  <input
                    id="single-move-reason"
                    type="text"
                    value={moveReason}
                    onChange={(e) => setMoveReason(e.target.value)}
                    disabled={movingStudent}
                    placeholder="e.g. Repeated SS 1 — did not promote to SS 2"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={movingStudent}
                  onClick={() => setMoveTargetStudent(null)}
                  className="px-3.5 py-2 text-xs font-medium border border-slate-300 rounded-md bg-white text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={movingStudent || !moveDestClassId}
                  onClick={async () => {
                    if (!moveDestClassId || movingStudent) return;
                    setMovingStudent(true);
                    setError('');
                    try {
                      const ok = await onMoveStudentToClass(
                        moveTargetStudent,
                        moveDestClassId,
                        moveReason.trim() || 'Repeated / moved to another class'
                      );
                      if (ok !== false) {
                        const dest = destOptions.find((c) => c.id === moveDestClassId);
                        setFeedback(
                          `Moved ${moveTargetStudent.fullName} (${moveTargetStudent.studentNumber}) to ${
                            dest ? formatClassHierarchyLabel(dest, dataset.departments) : 'the selected class'
                          }. Permanent Student ID preserved.`
                        );
                        setMoveTargetStudent(null);
                      }
                    } catch (err) {
                      setError(
                        err instanceof Error
                          ? err.message
                          : 'Could not move student to the selected class.'
                      );
                    } finally {
                      setMovingStudent(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-900 text-white rounded-md hover:bg-blue-800 disabled:opacity-50"
                >
                  {movingStudent && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  Confirm Move
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {pendingDeleteStudent && onDeleteStudent && (() => {
        const linkedAssessments = dataset.assessments.filter(
          (a) => a.studentId === pendingDeleteStudent.id
        ).length;
        const linkedReports = dataset.reportCards.filter(
          (r) => r.studentId === pendingDeleteStudent.id
        ).length;
        const currentClass = dataset.classes.find((c) => c.id === pendingDeleteStudent.classId);
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-student-title"
            className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          >
            <div className="bg-white border border-slate-300 rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
              <div>
                <h3 id="delete-student-title" className="text-base font-bold text-red-800">
                  Remove Student from Class?
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  This will permanently delete <strong>{pendingDeleteStudent.fullName}</strong> (
                  <span className="font-mono">{pendingDeleteStudent.studentNumber}</span>) from{' '}
                  <strong>{currentClass?.name ?? 'this class'}</strong>. This action cannot be undone.
                </p>
              </div>
              {(linkedAssessments > 0 || linkedReports > 0) ? (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-950">
                  <strong>Historical records found:</strong> {linkedAssessments} assessment record(s)
                  and {linkedReports} report card snapshot(s) exist for this student. Those historical
                  snapshots will remain archived, and their Student ID will <strong>not</strong> be
                  reused to protect academic record integrity. If the student is simply repeating or
                  switching classes, consider using <strong>Repeat / Move</strong> instead.
                </div>
              ) : (() => {
                const parsedId = parsePermanentStudentId(pendingDeleteStudent.studentNumber);
                return parsedId ? (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-950">
                    No assessments or report cards exist yet. Student ID{' '}
                    <span className="font-mono font-semibold">{pendingDeleteStudent.studentNumber}</span>{' '}
                    will be released and automatically assigned to the next new student registered in{' '}
                    <strong>{parsedId.sectionCode} ({parsedId.admissionYear})</strong> so there is no gap.
                  </div>
                ) : null;
              })()}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={deletingStudent}
                  onClick={() => setPendingDeleteStudent(null)}
                  className="px-3.5 py-2 text-xs font-medium border border-slate-300 rounded-md bg-white text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingStudent}
                  onClick={async () => {
                    if (deletingStudent) return;
                    setDeletingStudent(true);
                    setError('');
                    try {
                      const ok = await onDeleteStudent(pendingDeleteStudent);
                      if (ok !== false) {
                        setFeedback(
                          `Removed ${pendingDeleteStudent.fullName} (${pendingDeleteStudent.studentNumber}) from ${
                            currentClass?.name ?? 'the class'
                          }.`
                        );
                        setPendingDeleteStudent(null);
                      }
                    } catch (err) {
                      setError(
                        err instanceof Error
                          ? err.message
                          : 'Could not remove student. Please try again.'
                      );
                    } finally {
                      setDeletingStudent(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-red-700 text-white rounded-md hover:bg-red-800 disabled:opacity-50"
                >
                  {deletingStudent && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  Confirm Remove
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {pendingDuplicateConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dup-student-title"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-300 rounded-xl shadow-xl max-w-lg w-full p-6 space-y-4">
            <div>
              <h3 id="dup-student-title" className="text-base font-bold text-slate-950">
                Possible Duplicate Student Name Detected
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                {pendingDuplicateConfirm.mode === 'single'
                  ? `A student with the same name already exists in ${pendingDuplicateConfirm.className}. Identical names are allowed only if this is a different student (a new unique Student ID will be assigned).`
                  : pendingDuplicateConfirm.mode === 'edit'
                  ? `Another student in ${pendingDuplicateConfirm.className} already has the same name. Confirm only if this is genuinely a different student sharing the same name.`
                  : 'One or more students in this import match an existing student name in the same class or repeat inside the import list.'}
              </p>
            </div>

            <div className="max-h-56 overflow-y-auto border border-amber-200 bg-amber-50 rounded-lg p-3 space-y-2 text-xs text-amber-950">
              {pendingDuplicateConfirm.mode === 'single' || pendingDuplicateConfirm.mode === 'edit' ? (
                <>
                  <p className="font-semibold">
                    {pendingDuplicateConfirm.mode === 'edit' ? 'Updated name: ' : 'New entry: '}
                    {pendingDuplicateConfirm.student.fullName} (
                    {pendingDuplicateConfirm.mode === 'edit' ? 'Student ID ' : 'Will receive ID '}
                    <span className="font-mono">{pendingDuplicateConfirm.student.studentNumber}</span>)
                  </p>
                  <ul className="list-disc pl-5 space-y-1">
                    {pendingDuplicateConfirm.matches.map((m) => (
                      <li key={m.studentNumber}>
                        Existing: <strong>{m.fullName}</strong> — Student ID{' '}
                        <span className="font-mono font-semibold">{m.studentNumber}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                pendingDuplicateConfirm.matches.map((item) => (
                  <div
                    key={`${item.className}-${item.inputName}`}
                    className="border-b border-amber-200/70 last:border-b-0 pb-2 last:pb-0"
                  >
                    <p className="font-semibold">
                      {item.inputName} <span className="font-normal">({item.className})</span>
                    </p>
                    {item.existing.length > 0 && (
                      <p className="text-[11px] mt-0.5">
                        Matches existing:{' '}
                        {item.existing
                          .map((e) => `${e.fullName} (${e.studentNumber})`)
                          .join(', ')}
                      </p>
                    )}
                    {item.duplicateInBatchCount > 1 && (
                      <p className="text-[11px] mt-0.5">
                        Appears {item.duplicateInBatchCount} times in this import batch.
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingDuplicateConfirm(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkSaving || singleSaving}
                onClick={() => {
                  if (pendingDuplicateConfirm.mode === 'single') {
                    void commitSingleStudent(pendingDuplicateConfirm.student);
                  } else if (pendingDuplicateConfirm.mode === 'edit') {
                    commitStudentRename(pendingDuplicateConfirm.student);
                  } else {
                    void commitBulkStudents(pendingDuplicateConfirm.students);
                  }
                }}
                className="px-4 py-2 text-xs font-semibold bg-blue-900 text-white rounded-md hover:bg-blue-800 disabled:opacity-50"
              >
                {bulkSaving && bulkProgress
                  ? `Saving ${bulkProgress.done} / ${bulkProgress.total}...`
                  : pendingDuplicateConfirm.mode === 'edit'
                  ? 'Save Name Anyway'
                  : 'Register Anyway (Assign New Unique ID)'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function TeachersAndInvitesPanel({
  dataset,
  actor,
  canManageTeachers,
  canManagePermissions,
  maintenance,
  onCreateInvite,
  onRevokeInvite,
  onUpdateMember,
  onDeleteMember,
  onAssignSubjectTeacher,
  onRevokeSubjectAssignment,
  onToggleClassMasterDelegation,
  onBulkAssignTeachersToClass,
}: {
  dataset: SchoolDataset;
  actor: SchoolMember;
  canManageTeachers: boolean;
  canManagePermissions: boolean;
  maintenance?: { underMaintenance: boolean; reason: string };
  onCreateInvite: (invite: TeacherInvitation) => Promise<boolean> | void;
  onRevokeInvite: (inviteId: string) => void;
  onUpdateMember: (
    member: SchoolMember,
    subjectPairs?: Array<{ classId: string; subjectId: string }>
  ) => void;
  onDeleteMember: (member: SchoolMember) => void;
  onAssignSubjectTeacher?: (params: { classId: string; subjectId: string; teacher: SchoolMember }) => void;
  onRevokeSubjectAssignment?: (assignmentId: string, reason: string) => void;
  onToggleClassMasterDelegation?: (allowed: boolean) => void;
  onBulkAssignTeachersToClass?: (params: {
    classId: string;
    subjectIds: string[];
    teacherUids: string[];
  }) => { ok: boolean; message: string };
}) {
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [teacherName, setTeacherName] = useState('');
  const [phone, setPhone] = useState('');
  const [rolePreset, setRolePreset] = useState<StaffRolePresetKey>('class_master_teacher');
  const [inviteRoles, setInviteRoles] = useState<Exclude<RoleTemplate, 'platform_owner' | 'school_admin'>[]>([
    'class_master',
    'subject_teacher',
  ]);
  const [isPrincipalTakeover, setIsPrincipalTakeover] = useState(false);
  const [expiresHours, setExpiresHours] = useState(72);
  const [selectedClassId, setSelectedClassId] = useState(dataset.classes[0]?.id ?? '');
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [activeModal, setActiveModal] = useState<{ inv: TeacherInvitation; raw: string } | null>(null);
  const inviteDirty = teacherName.trim().length > 0 || phone.trim().length > 0 || selectedSubjectIds.length > 0;
  const inviteGuard = useUnsavedGuard(inviteDirty);

  const hasTemporaryOnboardingMember = useMemo(
    () =>
      dataset.members.some(
        (m) => !m.isApprovedPrincipal && (m.isCommonStaff || m.isInitialRegistrant)
      ),
    [dataset.members]
  );

  const selectInvitePreset = (preset: StaffRolePresetKey) => {
    const nextTemplates = ROLE_PRESET_TEMPLATES[preset].filter(
      (t): t is Exclude<RoleTemplate, 'platform_owner' | 'school_admin'> =>
        t !== 'platform_owner' && t !== 'school_admin'
    );
    const eoCheck = validateExamOfficerAssignment({
      members: dataset.members,
      invitations: dataset.invitations,
      nextRoleTemplates: nextTemplates,
    });
    if (!eoCheck.allowed) {
      setFeedback('');
      setErrorMsg(eoCheck.reason ?? 'Only one Exam Officer is permitted per school.');
      return;
    }
    setErrorMsg('');
    setRolePreset(preset);
    setInviteRoles(nextTemplates);
    setIsPrincipalTakeover(preset === 'principal' && hasTemporaryOnboardingMember);
  };

  const existingStaffIds = useMemo(
    () => [
      ...dataset.members
        .filter((m) => !(isPrincipalTakeover && !m.isApprovedPrincipal && (m.isCommonStaff || m.isInitialRegistrant)))
        .map((m) => m.staffId),
      ...dataset.invitations
        .filter((i) => !(isPrincipalTakeover && i.isPrincipalTakeover && i.status === 'Revoked'))
        .map((i) => i.staffId),
    ],
    [dataset.members, dataset.invitations, isPrincipalTakeover]
  );

  const nextAutoStaffId = useMemo(() => {
    const tag = inviteRoles.includes('principal')
      ? 'PRN'
      : inviteRoles.includes('exam_officer')
      ? 'EXM'
      : inviteRoles.includes('class_master')
      ? 'CLS'
      : 'TCH';
    if (inviteRoles.includes('principal') && isPrincipalTakeover) {
      const permanentPrincipalIds = dataset.members
        .filter((m) => m.isApprovedPrincipal && !m.isCommonStaff)
        .map((m) => m.staffId);
      return generateNextStaffIds(permanentPrincipalIds, dataset.school.code, 1, 'PRN')[0] ?? 'PRN-001';
    }
    return generateNextStaffIds(existingStaffIds, dataset.school.code, 1, tag)[0] ?? 'STF-001';
  }, [existingStaffIds, dataset.members, dataset.school.code, inviteRoles, isPrincipalTakeover]);

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | StaffRolePresetKey>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SchoolMember['status']>('all');
  const [editingMemberUid, setEditingMemberUid] = useState<string | null>(null);
  const [editClassId, setEditClassId] = useState(dataset.classes[0]?.id ?? '');
  const [confirmDeactivateUid, setConfirmDeactivateUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const editorRef = useRef<HTMLElement | null>(null);

  // Bulk Assign Staff to Class state (with local draft support)
  const bulkDraftKey = `smartreport:bulk_assign_draft:${dataset.school.id}`;
  interface BulkAssignDraft {
    classId: string;
    subjectIds: string[];
    teacherUids: string[];
    savedAt?: string;
  }
  const readBulkDraft = (): BulkAssignDraft | null => {
    try {
      const raw = globalThis.localStorage?.getItem(bulkDraftKey);
      return raw ? (JSON.parse(raw) as BulkAssignDraft) : null;
    } catch {
      return null;
    }
  };
  const writeBulkDraft = (draft: BulkAssignDraft) => {
    try {
      globalThis.localStorage?.setItem(
        bulkDraftKey,
        JSON.stringify({ ...draft, savedAt: new Date().toISOString() })
      );
    } catch {
      // Ignore storage errors
    }
  };
  const clearBulkDraft = () => {
    try {
      globalThis.localStorage?.removeItem(bulkDraftKey);
    } catch {
      // Ignore storage errors
    }
  };
  const [showBulkAssign, setShowBulkAssign] = useState(false);
  const [bulkClassId, setBulkClassId] = useState(dataset.classes[0]?.id ?? '');
  const [bulkSubjectIds, setBulkSubjectIds] = useState<string[]>([]);
  const [bulkTeacherUids, setBulkTeacherUids] = useState<string[]>([]);
  const [bulkStaffSearch, setBulkStaffSearch] = useState('');
  const [bulkDirty, setBulkDirty] = useState(false);
  const [bulkSavedState, setBulkSavedState] = useState<'idle' | 'draft' | 'saved'>('idle');
  const [bulkError, setBulkError] = useState('');
  const [bulkNotice, setBulkNotice] = useState('');
  const [bulkDraftVersion, setBulkDraftVersion] = useState(0);
  const bulkGuard = useUnsavedGuard(Boolean(showBulkAssign && bulkDirty));
  const hasBulkDraft = useMemo(() => {
    void bulkDraftVersion;
    return readBulkDraft() !== null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bulkDraftVersion, dataset.school.id]);

  const activeAssignableStaff = useMemo(() => {
    const q = bulkStaffSearch.trim().toLowerCase();
    return dataset.members
      .filter((m) => m.status === 'Active' && !m.isCommonStaff)
      .filter((m) => {
        if (!q) return true;
        return (
          m.displayName.toLowerCase().includes(q) ||
          m.staffId.toLowerCase().includes(q) ||
          resolveStaffDisplayRole(m).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => compareByName(a.displayName, b.displayName));
  }, [dataset.members, bulkStaffSearch]);

  const openBulkAssignPanel = () => {
    const draft = readBulkDraft();
    const defaultClassId =
      draft?.classId && dataset.classes.some((c) => c.id === draft.classId)
        ? draft.classId
        : dataset.classes[0]?.id ?? '';
    setBulkClassId(defaultClassId);
    setBulkSubjectIds(draft?.subjectIds ?? []);
    setBulkTeacherUids(draft?.teacherUids ?? []);
    setBulkStaffSearch('');
    setBulkDirty(false);
    setBulkError('');
    setBulkNotice(draft ? 'Loaded saved draft. Review and click Save to apply assignments.' : '');
    setBulkSavedState(draft ? 'draft' : 'idle');
    setShowBulkAssign(true);
  };

  const closeBulkAssignImmediately = () => {
    setShowBulkAssign(false);
    setBulkDirty(false);
    setBulkError('');
    setBulkNotice('');
  };

  const requestCloseBulkAssign = () => {
    if (bulkDirty) {
      bulkGuard.requestClose(closeBulkAssignImmediately);
      return;
    }
    closeBulkAssignImmediately();
  };

  const handleSaveBulkDraft = () => {
    writeBulkDraft({
      classId: bulkClassId,
      subjectIds: bulkSubjectIds,
      teacherUids: bulkTeacherUids,
    });
    setBulkDraftVersion((v) => v + 1);
    setBulkDirty(false);
    setBulkError('');
    setBulkSavedState('draft');
    setBulkNotice('Draft saved locally. Click Save to apply assignments, or Close to finish later.');
  };

  const handleDiscardBulkDraft = () => {
    clearBulkDraft();
    setBulkDraftVersion((v) => v + 1);
    setBulkSubjectIds([]);
    setBulkTeacherUids([]);
    setBulkDirty(false);
    setBulkSavedState('idle');
    setBulkError('');
    setBulkNotice('Saved draft discarded.');
  };

  const handleCommitBulkAssign = () => {
    if (!onBulkAssignTeachersToClass) return;
    setBulkError('');
    setBulkNotice('');
    if (!bulkClassId) {
      setBulkError('Select a class first.');
      return;
    }
    if (bulkSubjectIds.length === 0) {
      setBulkError('Select at least one approved subject linked to this class.');
      return;
    }
    if (bulkTeacherUids.length === 0) {
      setBulkError('Select at least one staff member using the checkboxes.');
      return;
    }
    const result = onBulkAssignTeachersToClass({
      classId: bulkClassId,
      subjectIds: bulkSubjectIds,
      teacherUids: bulkTeacherUids,
    });
    if (!result.ok) {
      setBulkError(result.message);
      return;
    }
    clearBulkDraft();
    setBulkDraftVersion((v) => v + 1);
    setBulkDirty(false);
    setBulkSavedState('saved');
    setBulkNotice(`${result.message} You can now press Close.`);
    showSuccess(result.message);
  };

  interface StaffEditorDraft {
    roleTemplates: RoleTemplate[];
    roleLabel: string;
    permissions: SchoolPermission[];
    isApprovedPrincipal: boolean;
    isInitialRegistrant: boolean;
    classMasterClassIds: string[];
    subjectPairs: Array<{ classId: string; subjectId: string }>;
    savedAt?: string;
  }

  const draftKeyForMember = (uid: string) =>
    `smartreport:staff_draft:${dataset.school.id}:${uid}`;

  const readStaffDraft = (uid: string): StaffEditorDraft | null => {
    try {
      const raw = globalThis.localStorage?.getItem(draftKeyForMember(uid));
      if (!raw) return null;
      return JSON.parse(raw) as StaffEditorDraft;
    } catch {
      return null;
    }
  };

  const writeStaffDraft = (uid: string, draft: StaffEditorDraft) => {
    try {
      globalThis.localStorage?.setItem(
        draftKeyForMember(uid),
        JSON.stringify({ ...draft, savedAt: new Date().toISOString() })
      );
    } catch {
      // Ignore storage quota errors
    }
  };

  const removeStaffDraft = (uid: string) => {
    try {
      globalThis.localStorage?.removeItem(draftKeyForMember(uid));
    } catch {
      // Ignore storage errors
    }
  };

  const buildDraftFromMember = (member: SchoolMember): StaffEditorDraft => {
    const effective = getEffectiveTeacherAssignments(dataset, member);
    const seen = new Set<string>();
    const subjectPairs: Array<{ classId: string; subjectId: string }> = [];
    for (const a of effective) {
      const k = `${a.classId}__${a.subjectId}`;
      if (seen.has(k)) continue;
      seen.add(k);
      subjectPairs.push({ classId: a.classId, subjectId: a.subjectId });
    }
    return {
      roleTemplates: [...(member.roleTemplates ?? [])],
      roleLabel: member.roleLabel,
      permissions: [...(member.permissions ?? [])],
      isApprovedPrincipal: Boolean(member.isApprovedPrincipal),
      isInitialRegistrant: Boolean(member.isInitialRegistrant),
      classMasterClassIds: [...(member.classMasterClassIds ?? [])].slice(0, 1),
      subjectPairs,
    };
  };

  const [editorDraft, setEditorDraft] = useState<StaffEditorDraft | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [editorSavedState, setEditorSavedState] = useState<'idle' | 'draft' | 'saved'>('idle');
  const [editorError, setEditorError] = useState('');
  const [editorNotice, setEditorNotice] = useState('');
  const [draftVersion, setDraftVersion] = useState(0);
  const editorGuard = useUnsavedGuard(Boolean(editingMemberUid && editorDirty));

  const editingMember = dataset.members.find((m) => m.uid === editingMemberUid);
  const activeCount = dataset.members.filter((m) => m.status === 'Active').length;
  const deactivatedCount = dataset.members.filter((m) => m.status === 'Suspended').length;
  const pendingInvitesCount = dataset.invitations.filter((i) => i.status === 'Pending').length;
  const approvedPrincipalsCount = countApprovedPrincipals(dataset.members);
  const currentExamOfficerHolder = getActiveExamOfficer(dataset.members);
  const pendingExamOfficerInvite = getPendingExamOfficerInvite(dataset.invitations);

  const hasSavedDraft = (uid: string) => {
    void draftVersion;
    return readStaffDraft(uid) !== null;
  };

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dataset.members
      .filter((m) => {
        if (statusFilter !== 'all' && m.status !== statusFilter) return false;
        if (roleFilter !== 'all' && resolveRolePresetKey(m) !== roleFilter) return false;
        if (!q) return true;
        const roleText = resolveStaffDisplayRole(m).toLowerCase();
        return (
          m.displayName.toLowerCase().includes(q) ||
          m.staffId.toLowerCase().includes(q) ||
          (m.email ?? '').toLowerCase().includes(q) ||
          roleText.includes(q)
        );
      })
      .sort((a, b) => compareByName(a.displayName, b.displayName));
  }, [dataset.members, searchQuery, roleFilter, statusFilter]);

  const showSuccess = (msg: string) => {
    setErrorMsg('');
    setFeedback(msg);
  };

  const closeEditorImmediately = () => {
    setEditingMemberUid(null);
    setEditorDraft(null);
    setEditorDirty(false);
    setEditorSavedState('idle');
    setEditorError('');
    setEditorNotice('');
  };

  const requestCloseEditor = () => {
    if (editorDirty) {
      editorGuard.requestClose(closeEditorImmediately);
    } else {
      closeEditorImmediately();
    }
  };

  const handleOpenEditor = (uid: string) => {
    if (editingMemberUid === uid) {
      requestCloseEditor();
      return;
    }
    const target = dataset.members.find((m) => m.uid === uid);
    if (!target) return;
    const savedDraft = readStaffDraft(uid);
    const startDraft = savedDraft ?? buildDraftFromMember(target);
    setEditingMemberUid(uid);
    setEditorDraft(startDraft);
    setEditorDirty(Boolean(savedDraft));
    setEditorSavedState(savedDraft ? 'draft' : 'idle');
    setEditorError('');
    setEditorNotice(
      savedDraft
        ? `Loaded saved draft${savedDraft.savedAt ? ` from ${new Date(savedDraft.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}. Click Save to apply or Discard Draft.`
        : ''
    );
    if (!editClassId && dataset.classes[0]?.id) {
      setEditClassId(dataset.classes[0].id);
    }
    setTimeout(() => {
      editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };

  const handleGenerateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawToken = generateSecureToken(18);
    const tokenHash = await sha256Hex(rawToken);
    const activationCode = generateActivationCode(dataset.school.code);
    const activationCodeHash = await sha256Hex(activationCode.toUpperCase().replace(/\s+/g, ''));
    const now = new Date();
    const expiresAt = new Date(now.getTime() + expiresHours * 3600 * 1000).toISOString();

    const roleTemplates: RoleTemplate[] = inviteRoles.length > 0 ? inviteRoles : ['subject_teacher'];
    const permissions = mergeRoleTemplatesPermissions(roleTemplates);
    const roleLabel = formatRoleTemplatesLabel(roleTemplates);
    const includesClassMaster = roleTemplates.includes('class_master');
    const includesPrincipal = roleTemplates.includes('principal');
    const eoCheck = validateExamOfficerAssignment({
      members: dataset.members,
      invitations: dataset.invitations,
      nextRoleTemplates: roleTemplates,
    });
    if (!eoCheck.allowed) {
      setFeedback('');
      setErrorMsg(eoCheck.reason ?? 'Only one Exam Officer is permitted per school.');
      return;
    }
    if (includesClassMaster && selectedClassId) {
      const cmCheck = validateClassMasterAssignment({
        classes: dataset.classes,
        members: dataset.members,
        classId: selectedClassId,
        teacherUid: '__pending_invite__',
      });
      if (!cmCheck.allowed) {
        setFeedback('');
        setErrorMsg(cmCheck.reason ?? 'This class already has a Class Master assigned.');
        return;
      }
    }

    const inv: TeacherInvitation = {
      id: makeUniqueId('inv'),
      schoolId: dataset.school.id,
      tokenHash,
      activationCode,
      activationCodeHash,
      displayTokenPreview: `${rawToken.slice(0, 8)}...${rawToken.slice(-4)}`,
      teacherName: formatPersonName(teacherName.trim()),
      staffId: nextAutoStaffId,
      phone: phone.trim() || undefined,
      roleLabel,
      roleTemplates,
      permissions,
      assignedSubjectAssignments:
        selectedClassId && roleTemplates.includes('subject_teacher')
          ? selectedSubjectIds.map((subjectId) => ({ classId: selectedClassId, subjectId }))
          : [],
      classMasterClassIds: includesClassMaster && selectedClassId ? [selectedClassId] : [],
      isPrincipalTakeover: includesPrincipal && isPrincipalTakeover,
      status: 'Pending',
      expiresAt,
      createdBy: actor.uid,
      createdByName: actor.displayName,
      createdAt: now.toISOString(),
    };
    const ok = await onCreateInvite(inv);
    if (ok === false) {
      setFeedback('');
      setErrorMsg('Invitation could not be published for activation. Please check your connection and try again.');
      return;
    }
    setActiveModal({ inv, raw: rawToken });
    setTeacherName('');
    setPhone('');
    setSelectedSubjectIds([]);
    selectInvitePreset('class_master_teacher');
    setIsPrincipalTakeover(false);
    setShowInviteForm(false);
    showSuccess(`Created invitation for ${inv.teacherName} (${inv.staffId}) — Code: ${activationCode}`);
  };

  const handleRolePresetChange = (member: SchoolMember, preset: StaffRolePresetKey) => {
    const isDemotingSolePrincipal =
      member.isApprovedPrincipal &&
      preset !== 'principal' &&
      approvedPrincipalsCount <= 1;
    if (isDemotingSolePrincipal) {
      setFeedback('');
      setErrorMsg('Assign another approved Principal before changing this Principal to a different role.');
      return;
    }
    const eoCheck = validateExamOfficerAssignment({
      members: dataset.members,
      invitations: dataset.invitations,
      targetUid: member.uid,
      nextRoleTemplates: ROLE_PRESET_TEMPLATES[preset],
    });
    if (!eoCheck.allowed) {
      setFeedback('');
      setErrorMsg(eoCheck.reason ?? 'Only one Exam Officer is permitted per school.');
      return;
    }
    const updated = applyRolePresetToMember(member, preset);
    onUpdateMember(updated);
    showSuccess(
      preset === 'unassigned'
        ? `Cleared role and assignments for ${member.displayName} (Unassigned).`
        : `Updated role for ${member.displayName} to ${updated.roleLabel}.`
    );
  };

  const handleToggleStatus = (member: SchoolMember) => {
    const guard = canToggleMemberStatus(actor.uid, member, dataset.members, canManagePermissions);
    if (!guard.allowed) {
      setFeedback('');
      setErrorMsg(guard.reason ?? 'Unable to update staff status.');
      return;
    }
    const nextStatus: SchoolMember['status'] =
      member.status === 'Active' ? 'Suspended' : 'Active';
    if (nextStatus === 'Active' && member.roleTemplates.includes('exam_officer')) {
      const eoCheck = validateExamOfficerAssignment({
        members: dataset.members,
        invitations: dataset.invitations,
        targetUid: member.uid,
        nextRoleTemplates: member.roleTemplates,
      });
      if (!eoCheck.allowed) {
        setFeedback('');
        setErrorMsg(eoCheck.reason ?? 'Another active staff member already holds the Exam Officer role.');
        return;
      }
    }
    onUpdateMember({
      ...member,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });
    setConfirmDeactivateUid(null);
    showSuccess(
      nextStatus === 'Suspended'
        ? `Deactivated ${member.displayName} (${member.staffId}).`
        : `Reactivated ${member.displayName} (${member.staffId}).`
    );
  };

  const handleDeleteConfirm = (member: SchoolMember) => {
    const guard = canRemoveSchoolMember(actor.uid, member, dataset.members, canManagePermissions);
    if (!guard.allowed) {
      setFeedback('');
      setErrorMsg(guard.reason ?? 'Unable to remove staff member.');
      return;
    }
    onDeleteMember(member);
    setConfirmDeleteUid(null);
    if (editingMemberUid === member.uid) closeEditorImmediately();
    showSuccess(`Removed ${member.displayName} (${member.staffId}) from school staff.`);
  };

  const mutateEditorDraft = (updater: (prev: StaffEditorDraft) => StaffEditorDraft) => {
    setEditorError('');
    setEditorNotice('');
    setEditorDraft((prev) => {
      if (!prev) return prev;
      return updater(prev);
    });
    setEditorDirty(true);
    setEditorSavedState('idle');
  };

  const handleEditorPresetClick = (member: SchoolMember, preset: StaffRolePresetKey) => {
    const isDemotingSolePrincipal =
      member.isApprovedPrincipal &&
      preset !== 'principal' &&
      approvedPrincipalsCount <= 1;
    if (isDemotingSolePrincipal) {
      setEditorError('Assign another approved Principal before changing this Principal to a different role.');
      return;
    }
    const eoCheck = validateExamOfficerAssignment({
      members: dataset.members,
      invitations: dataset.invitations,
      targetUid: member.uid,
      nextRoleTemplates: ROLE_PRESET_TEMPLATES[preset],
    });
    if (!eoCheck.allowed) {
      setEditorError(eoCheck.reason ?? 'Only one Exam Officer is permitted per school.');
      return;
    }
    const preview = applyRolePresetToMember(member, preset);
    const scopedPermissions = buildAutomaticPermissionsForRoles(preview.roleTemplates);
    mutateEditorDraft((prev) => ({
      ...prev,
      roleTemplates: [...preview.roleTemplates],
      roleLabel: preview.roleLabel,
      permissions: scopedPermissions,
      isApprovedPrincipal: Boolean(preview.isApprovedPrincipal),
      isInitialRegistrant: Boolean(preview.isInitialRegistrant),
      classMasterClassIds:
        preset === 'unassigned' ? [] : prev.classMasterClassIds,
      subjectPairs: preset === 'unassigned' ? [] : prev.subjectPairs,
    }));
  };

  const toggleEditorPermission = (perm: SchoolPermission) => {
    mutateEditorDraft((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(perm)
        ? prev.permissions.filter((p) => p !== perm)
        : [...prev.permissions, perm],
    }));
  };

  const toggleEditorClassMaster = (member: SchoolMember, classId: string) => {
    if (!editorDraft) return;
    const exists = editorDraft.classMasterClassIds.includes(classId);
    if (exists) {
      mutateEditorDraft((prev) => ({
        ...prev,
        classMasterClassIds: [],
      }));
      return;
    }
    // Rule 1: same teacher cannot hold Class Master role for two different classes
    const stagedOther = editorDraft.classMasterClassIds.find((id) => id !== classId);
    if (stagedOther) {
      const otherCls = dataset.classes.find((c) => c.id === stagedOther);
      setEditorError(
        `${member.displayName} is already selected as Class Master for ${otherCls ? formatClassWithArm(otherCls.name, otherCls.arm) : stagedOther}. Uncheck that class first — one teacher cannot take the Class Master role twice.`
      );
      return;
    }
    // Rule 2: two different teachers cannot share Class Master role on the same class
    const validation = validateClassMasterAssignment({
      classes: dataset.classes,
      members: dataset.members,
      classId,
      teacherUid: member.uid,
    });
    if (!validation.allowed) {
      setEditorError(validation.reason ?? 'Cannot assign Class Master due to an existing assignment.');
      return;
    }
    mutateEditorDraft((prev) => ({
      ...prev,
      classMasterClassIds: [classId],
      roleTemplates: prev.roleTemplates.includes('class_master') || prev.roleTemplates.includes('principal')
        ? prev.roleTemplates
        : [...prev.roleTemplates, 'class_master'],
    }));
  };

  const toggleEditorSubjectPair = (classId: string, subjectId: string) => {
    mutateEditorDraft((prev) => {
      const exists = prev.subjectPairs.some(
        (p) => p.classId === classId && p.subjectId === subjectId
      );
      const nextPairs = exists
        ? prev.subjectPairs.filter((p) => !(p.classId === classId && p.subjectId === subjectId))
        : [...prev.subjectPairs, { classId, subjectId }];
      return {
        ...prev,
        subjectPairs: nextPairs,
      };
    });
  };

  const handleSaveEditorDraft = (member: SchoolMember) => {
    if (!editorDraft) return;
    writeStaffDraft(member.uid, editorDraft);
    setDraftVersion((v) => v + 1);
    setEditorSavedState('draft');
    setEditorError('');
    setEditorNotice('Draft saved locally. Click Save when ready to apply, then Close.');
  };

  const handleDiscardEditorDraft = (member: SchoolMember) => {
    removeStaffDraft(member.uid);
    setDraftVersion((v) => v + 1);
    setEditorDraft(buildDraftFromMember(member));
    setEditorDirty(false);
    setEditorSavedState('idle');
    setEditorError('');
    setEditorNotice('Draft discarded — restored saved record.');
  };

  const handleCommitEditorSave = (member: SchoolMember) => {
    if (!editorDraft) return;
    setEditorError('');
    const uniqueClassMasterIds = Array.from(new Set(editorDraft.classMasterClassIds));
    if (uniqueClassMasterIds.length > 1) {
      setEditorError('One teacher cannot hold the Class Master role for more than one class.');
      return;
    }
    if (uniqueClassMasterIds.length === 1) {
      const cmCheck = validateClassMasterAssignment({
        classes: dataset.classes,
        members: dataset.members,
        classId: uniqueClassMasterIds[0],
        teacherUid: member.uid,
      });
      if (!cmCheck.allowed) {
        setEditorError(cmCheck.reason ?? 'Cannot assign Class Master due to a conflict.');
        return;
      }
    }
    const eoCheck = validateExamOfficerAssignment({
      members: dataset.members,
      invitations: dataset.invitations,
      targetUid: member.uid,
      nextRoleTemplates: editorDraft.roleTemplates,
    });
    if (!eoCheck.allowed) {
      setEditorError(eoCheck.reason ?? 'Only one Exam Officer is permitted per school.');
      return;
    }
    const isDemotingSolePrincipal =
      member.isApprovedPrincipal &&
      !editorDraft.roleTemplates.includes('principal') &&
      approvedPrincipalsCount <= 1;
    if (isDemotingSolePrincipal) {
      setEditorError('Assign another approved Principal before changing this Principal to a different role.');
      return;
    }

    const updatedMember: SchoolMember = {
      ...member,
      roleTemplates: editorDraft.roleTemplates,
      roleLabel: editorDraft.roleTemplates.length === 0 ? 'Unassigned' : editorDraft.roleLabel,
      permissions: editorDraft.permissions,
      isApprovedPrincipal: editorDraft.isApprovedPrincipal,
      isInitialRegistrant: editorDraft.isInitialRegistrant,
      classMasterClassIds: uniqueClassMasterIds,
      assignedSubjectAssignments:
        editorDraft.roleTemplates.length === 0 ? [] : editorDraft.subjectPairs,
      assignedClassIds:
        editorDraft.roleTemplates.length === 0
          ? []
          : [...new Set(editorDraft.subjectPairs.map((p) => p.classId))],
      updatedAt: new Date().toISOString(),
    };
    onUpdateMember(updatedMember, editorDraft.subjectPairs);
    removeStaffDraft(member.uid);
    setDraftVersion((v) => v + 1);
    setEditorDirty(false);
    setEditorSavedState('saved');
    setEditorNotice(`Saved changes for ${member.displayName}. You can now click Close.`);
    showSuccess(
      `Saved ${member.displayName}: ${updatedMember.roleLabel}, ${updatedMember.assignedSubjectAssignments.length} subject(s), ${uniqueClassMasterIds.length} Class Master class(es).`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Staffs &amp; Assignments</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Register staff, combine responsibilities, assign classes and approved subjects, control Class Master delegation, and issue QR invitations.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManagePermissions && onToggleClassMasterDelegation && (
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={dataset.school.allowClassMasterSubjectAssignment !== false}
                onChange={(e) => onToggleClassMasterDelegation(e.target.checked)}
              />
              Allow Class Master Subject Assignment
            </label>
          )}
          {canManagePermissions && onBulkAssignTeachersToClass && dataset.classes.length > 0 && !maintenance?.underMaintenance && (
            <button
              type="button"
              onClick={() => (showBulkAssign ? requestCloseBulkAssign() : openBulkAssignPanel())}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-white border border-blue-900 text-blue-900 rounded-md hover:bg-blue-50 whitespace-nowrap"
            >
              {showBulkAssign ? 'Close Bulk Assign' : 'Bulk Assign Staff to Class'}
            </button>
          )}
          {canManageTeachers && !maintenance?.underMaintenance && (
            <button
              type="button"
              onClick={() => {
                if (showInviteForm) {
                  inviteGuard.requestClose(() => {
                    setTeacherName('');
                    setPhone('');
                    setSelectedSubjectIds([]);
                    setShowInviteForm(false);
                  });
                } else {
                  setShowInviteForm(true);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800 whitespace-nowrap"
            >
              <QrCode className="w-4 h-4" aria-hidden="true" />
              {showInviteForm ? 'Hide Invite Form' : 'Invite Staff (QR)'}
            </button>
          )}
        </div>
      </div>

      {/* Staff Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Total Staff</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-950 mt-0.5">
            {dataset.members.filter(
              (m) => !(m.status === 'Suspended' && !m.isApprovedPrincipal && (m.isCommonStaff || m.isInitialRegistrant))
            ).length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Active</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
            {activeCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Deactivated</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-red-700 mt-0.5">
            {deactivatedCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Pending Invites</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-blue-900 mt-0.5">
            {pendingInvitesCount}
          </p>
        </div>
      </div>

      {maintenance?.underMaintenance && (
        <MaintenanceNotice moduleLabel="Teacher Activities" reason={maintenance.reason} />
      )}
      <ActionNotice message={errorMsg} kind="error" duration="6s" onDismiss={() => setErrorMsg('')} />
      <ActionNotice message={feedback} kind="success" duration="4s" onDismiss={() => setFeedback('')} />

      {/* Bulk Multi-Staff-to-Class Assignment Panel */}
      {canManagePermissions && showBulkAssign && onBulkAssignTeachersToClass && !maintenance?.underMaintenance && (() => {
        const selectedBulkClass = dataset.classes.find((c) => c.id === bulkClassId);
        const approvedSet = new Set(selectedBulkClass?.subjectIds ?? []);
        const approvedBulkSubjects = dataset.subjects.filter(
          (s) => approvedSet.has(s.id) && s.isActive !== false
        );
        const allVisibleChecked =
          activeAssignableStaff.length > 0 &&
          activeAssignableStaff.every((m) => bulkTeacherUids.includes(m.uid));

        return (
          <section className="bg-white border border-blue-200 rounded-lg p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-slate-950">
                    Bulk Assign Staff to Class
                  </h3>
                  {bulkSavedState === 'saved' && !bulkDirty && (
                    <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2 py-0.5">
                      Saved
                    </span>
                  )}
                  {bulkSavedState === 'draft' && (
                    <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
                      Draft saved
                    </span>
                  )}
                  {bulkDirty && bulkSavedState !== 'draft' && (
                    <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
                      Unsaved changes
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  Choose a class, pick its approved teaching subject(s), and select multiple staff members to assign together. Existing roles are preserved, and Class Master uniqueness is never altered here.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {hasBulkDraft && (
                  <button
                    type="button"
                    onClick={handleDiscardBulkDraft}
                    className="text-xs font-medium text-red-700 border border-red-200 bg-red-50 rounded px-2.5 py-1.5 hover:bg-red-100"
                  >
                    Discard Draft
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSaveBulkDraft}
                  className="text-xs font-semibold text-amber-900 border border-amber-300 bg-amber-50 rounded px-3 py-1.5 hover:bg-amber-100"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  onClick={handleCommitBulkAssign}
                  className="text-xs font-semibold bg-[#0F2A44] text-white rounded px-3.5 py-1.5 hover:bg-blue-900"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={requestCloseBulkAssign}
                  className="text-xs font-medium text-slate-700 border border-slate-300 bg-white rounded px-3 py-1.5 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
            </div>

            {bulkError && (
              <div role="alert" className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                {bulkError}
              </div>
            )}
            {bulkNotice && (
              <div role="status" className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2">
                {bulkNotice}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label htmlFor="bulk-assign-class" className="block text-xs font-semibold text-slate-700 mb-1">
                  1. Target Class
                </label>
                <select
                  id="bulk-assign-class"
                  value={bulkClassId}
                  onChange={(e) => {
                    setBulkClassId(e.target.value);
                    setBulkSubjectIds([]);
                    setBulkDirty(true);
                    setBulkSavedState('idle');
                    setBulkError('');
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white"
                >
                  {dataset.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {formatClassHierarchyLabel(c, dataset.departments)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <p className="text-xs font-semibold text-slate-700 mb-1">
                  2. Approved Teaching Subject(s) ({bulkSubjectIds.length} selected)
                </p>
                {approvedBulkSubjects.length === 0 ? (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                    No approved subjects are linked to this class yet. Configure them in <strong>Class Subject Setup</strong> first.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {approvedBulkSubjects.map((sub) => {
                      const active = bulkSubjectIds.includes(sub.id);
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => {
                            setBulkSubjectIds((prev) =>
                              active ? prev.filter((id) => id !== sub.id) : [...prev, sub.id]
                            );
                            setBulkDirty(true);
                            setBulkSavedState('idle');
                            setBulkError('');
                          }}
                          className={`px-2.5 py-1.5 rounded border transition-colors ${
                            active
                              ? 'bg-blue-900 text-white border-blue-900'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {sub.code} | {sub.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-700">
                  3. Select Staff Members ({bulkTeacherUids.length} selected)
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    value={bulkStaffSearch}
                    onChange={(e) => setBulkStaffSearch(e.target.value)}
                    placeholder="Filter staff..."
                    aria-label="Filter staff for bulk assignment"
                    className="px-2.5 py-1 border border-slate-300 rounded text-xs bg-white w-44"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const visibleIds = activeAssignableStaff.map((m) => m.uid);
                      setBulkTeacherUids((prev) =>
                        allVisibleChecked
                          ? prev.filter((id) => !visibleIds.includes(id))
                          : Array.from(new Set([...prev, ...visibleIds]))
                      );
                      setBulkDirty(true);
                      setBulkSavedState('idle');
                    }}
                    className="text-xs font-medium text-blue-900 hover:underline px-1.5 py-1"
                  >
                    {allVisibleChecked ? 'Unselect Visible' : 'Select All Visible'}
                  </button>
                  {bulkTeacherUids.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setBulkTeacherUids([]);
                        setBulkDirty(true);
                        setBulkSavedState('idle');
                      }}
                      className="text-xs font-medium text-slate-600 hover:underline px-1.5 py-1"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {activeAssignableStaff.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">
                  No active staff members match your search.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-1">
                  {activeAssignableStaff.map((m) => {
                    const checked = bulkTeacherUids.includes(m.uid);
                    return (
                      <label
                        key={m.uid}
                        className={`flex items-start gap-2 p-2.5 rounded border text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'bg-blue-50 border-blue-400'
                            : 'bg-white border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setBulkTeacherUids((prev) =>
                              checked ? prev.filter((id) => id !== m.uid) : [...prev, m.uid]
                            );
                            setBulkDirty(true);
                            setBulkSavedState('idle');
                            setBulkError('');
                          }}
                          className="mt-0.5"
                        />
                        <span className="min-w-0">
                          <span className="font-semibold text-slate-900 block truncate">
                            {formatPersonName(m.displayName)}
                          </span>
                          <span className="text-[11px] text-slate-500 block truncate">
                            <span className="font-mono">{m.staffId}</span> · {resolveStaffDisplayRole(m)}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        );
      })()}

      {canManageTeachers && showInviteForm && !maintenance?.underMaintenance && (
        <form onSubmit={handleGenerateInvite} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 text-blue-900" aria-hidden="true" />
            <h3 className="text-base font-semibold text-slate-950">Create Staff QR Invitation</h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label htmlFor="inv-tname" className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input id="inv-tname" required value={teacherName} onChange={(e) => setTeacherName(e.target.value)} placeholder="e.g. Isyaku Ibrahim Tofa" className="w-full px-3 py-2 border border-slate-300 rounded text-sm" />
            </div>
            <div>
              <label htmlFor="inv-sid" className="block text-xs font-medium text-slate-700 mb-1">Auto Staff ID</label>
              <input id="inv-sid" readOnly value={nextAutoStaffId} className="w-full px-3 py-2 border border-slate-200 bg-slate-50 rounded text-sm font-mono text-slate-800" />
            </div>
            <div>
              <label htmlFor="inv-phone" className="block text-xs font-medium text-slate-700 mb-1">Phone (optional)</label>
              <input id="inv-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0803 000 0000" className="w-full px-3 py-2 border border-slate-300 rounded text-sm" />
            </div>
            <div>
              <label htmlFor="inv-role" className="block text-xs font-medium text-slate-700 mb-1">Primary Role</label>
              <select
                id="inv-role"
                value={rolePreset}
                onChange={(e) => selectInvitePreset(e.target.value as StaffRolePresetKey)}
                className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white"
              >
                {STAFF_ROLE_PRESET_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="inv-exp" className="block text-xs font-medium text-slate-700 mb-1">Expiry (hours)</label>
              <input id="inv-exp" type="number" min={1} max={168} value={expiresHours} onChange={(e) => setExpiresHours(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded text-sm font-mono" />
            </div>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-1.5">
            <p className="text-xs font-semibold text-slate-800">
              Included Responsibilities for {formatRoleTemplatesLabel(inviteRoles)}
            </p>
            <div className="flex flex-wrap gap-2 text-xs text-slate-700">
              {inviteRoles.map((r) => (
                <span
                  key={r}
                  className="px-2 py-0.5 bg-white border border-slate-300 rounded text-slate-800 font-medium"
                >
                  {ROLE_TEMPLATE_LABELS[r]}
                </span>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">
              One Staff ID supports all responsibilities included in this role combination.
              {(currentExamOfficerHolder || pendingExamOfficerInvite) && (
                <span className="ml-1.5 text-amber-800">
                  · Exam Officer currently held by{' '}
                  {currentExamOfficerHolder
                    ? `${currentExamOfficerHolder.displayName} (${currentExamOfficerHolder.staffId})`
                    : `${pendingExamOfficerInvite?.teacherName} (pending invite)`}
                  .
                </span>
              )}
            </p>
          </div>

          {inviteRoles.includes('principal') && (
            <label className="inline-flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-3 py-2">
              <input
                type="checkbox"
                checked={isPrincipalTakeover}
                onChange={(e) => setIsPrincipalTakeover(e.target.checked)}
              />
              Principal takeover: Staff ID starts at 001, immediately suspends &amp; logs out temporary onboarding user(s), and deletes their record on activation (Total Staff = 1)
            </label>
          )}

          {dataset.classes.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-600 font-medium">Assign class/subjects:</span>
              <select
                aria-label="Assignment class"
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="px-2 py-1 border border-slate-300 rounded bg-white"
              >
                {dataset.classes.map((c) => (
                  <option key={c.id} value={c.id}>{formatClassWithArm(c.name, c.arm)}</option>
                ))}
              </select>
              {dataset.subjects.map((sub) => {
                const checked = selectedSubjectIds.includes(sub.id);
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() =>
                      setSelectedSubjectIds((prev) =>
                        checked ? prev.filter((id) => id !== sub.id) : [...prev, sub.id]
                      )
                    }
                    className={`px-2 py-1 rounded border ${
                      checked ? 'bg-blue-900 text-white border-blue-900' : 'bg-white text-slate-600 border-slate-300'
                    }`}
                  >
                    {sub.code} | {sub.name}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button type="submit" className="px-4 py-2 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800">
              Generate QR Invitation
            </button>
            <button
              type="button"
              onClick={() =>
                inviteGuard.requestClose(() => {
                  setTeacherName('');
                  setPhone('');
                  setSelectedSubjectIds([]);
                  setShowInviteForm(false);
                })
              }
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, staff ID, or email..."
            aria-label="Search teachers and staff"
            className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white w-64"
          />
          <select
            aria-label="Filter staff by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | StaffRolePresetKey)}
            className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white"
          >
            <option value="all">All Roles</option>
            {STAFF_ROLE_ASSIGN_OPTIONS.map((opt) => (
              <option key={opt.key} value={opt.key}>{opt.label}</option>
            ))}
          </select>
          <select
            aria-label="Filter staff by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | SchoolMember['status'])}
            className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white"
          >
            <option value="all">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Suspended">Deactivated</option>
            <option value="Pending">Pending</option>
          </select>
        </div>
        <p className="text-xs text-slate-500 font-mono tabular-nums">
          Showing {filteredMembers.length} of {dataset.members.length} staff
        </p>
      </div>

      {/* Active Staff Roster */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-950">School Teachers &amp; Staff Directory</h3>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
            <tr>
              <th className="py-3 px-3 w-12 text-center">S/N</th>
              <th className="py-3 px-4">Staff Name</th>
              <th className="py-3 px-4">Staff ID</th>
              <th className="py-3 px-4">Responsibilities</th>
              <th className="py-3 px-4">Assigned Classes &amp; Subjects</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Contact</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {filteredMembers.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-500 text-sm">
                  No staff members match the current search or filter.
                </td>
              </tr>
            ) : (
              filteredMembers.map((m, idx) => {
                const isSelf = m.uid === actor.uid;
                const toggleGuard = canToggleMemberStatus(
                  actor.uid,
                  m,
                  dataset.members,
                  canManagePermissions
                );
                const deleteGuard = canRemoveSchoolMember(
                  actor.uid,
                  m,
                  dataset.members,
                  canManagePermissions
                );
                const isDeactivated = m.status === 'Suspended';
                const currentPreset = resolveRolePresetKey(m);
                const isSolePrincipal =
                  m.isApprovedPrincipal && approvedPrincipalsCount <= 1;
                const effectiveAssignments = getEffectiveTeacherAssignments(dataset, m);
                const classNames = (m.classMasterClassIds ?? [])
                  .map((cid) => dataset.classes.find((c) => c.id === cid))
                  .filter(Boolean)
                  .map((c) => (c ? c.code || c.name : ''));
                const subjectCodes = Array.from(
                  new Set(
                    effectiveAssignments
                      .map((a) => dataset.subjects.find((s) => s.id === a.subjectId)?.code)
                      .filter(Boolean)
                  )
                );

                return (
                  <tr
                    key={m.uid}
                    className={`${isDeactivated ? 'bg-slate-50/70' : 'hover:bg-slate-50'}`}
                  >
                    <td className="py-3 px-3 text-center font-mono text-xs text-slate-500 align-top">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-4 align-top">
                      <p className={`font-medium ${isDeactivated ? 'text-slate-500 line-through' : 'text-slate-900'}`}>
                        {formatPersonName(m.displayName)}
                        {isSelf && (
                          <span className="ml-2 text-xs font-normal text-blue-900">(You)</span>
                        )}
                      </p>
                      {m.isApprovedPrincipal && (
                        <p className="text-xs font-medium text-emerald-700 mt-0.5">Approved Principal</p>
                      )}
                      {m.isInitialRegistrant && !m.isApprovedPrincipal && (
                        <p className="text-xs text-amber-800 mt-0.5">Initial Registrant (removable after Principal assignment)</p>
                      )}
                      {hasSavedDraft(m.uid) && (
                        <p className="text-xs font-medium text-amber-700 mt-0.5">Draft saved</p>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 align-top whitespace-nowrap">
                      {m.staffId}
                    </td>
                    <td className="py-3 px-4 align-top">
                      {canManagePermissions ? (
                        <div className="space-y-1">
                          <select
                            aria-label={`Change role for ${m.displayName}`}
                            value={currentPreset}
                            disabled={isSolePrincipal}
                            title={isSolePrincipal ? 'Assign another approved Principal before changing this role.' : 'Change staff role'}
                            onChange={(e) =>
                              handleRolePresetChange(m, e.target.value as StaffRolePresetKey)
                            }
                            className="px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                          >
                            {!APPROVED_ROLE_PRESET_KEYS.includes(currentPreset) && (
                              <option value={currentPreset} disabled>
                                {resolveStaffDisplayRole(m)} (Current legacy role)
                              </option>
                            )}
                            {STAFF_ROLE_ASSIGN_OPTIONS.map((opt) => {
                              const needsEo = ROLE_PRESET_TEMPLATES[opt.key].includes('exam_officer');
                              const eoBlocked =
                                needsEo &&
                                !m.roleTemplates.includes('exam_officer') &&
                                Boolean(
                                  (currentExamOfficerHolder && currentExamOfficerHolder.uid !== m.uid) ||
                                    pendingExamOfficerInvite
                                );
                              return (
                                <option key={opt.key} value={opt.key} disabled={eoBlocked}>
                                  {opt.label}{eoBlocked ? ' (Exam Officer taken)' : ''}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      ) : (
                        <span className="text-slate-700 text-xs">{resolveStaffDisplayRole(m)}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 align-top text-xs text-slate-700 space-y-0.5">
                      <div>
                        <span className="text-slate-500">Classes:</span>{' '}
                        {classNames.length ? classNames.join(', ') : '—'}
                      </div>
                      <div>
                        <span className="text-slate-500">Subjects:</span>{' '}
                        {subjectCodes.length ? subjectCodes.join(', ') : '—'}
                      </div>
                    </td>
                    <td className="py-3 px-4 align-top">
                      <StatusText status={isDeactivated ? 'Deactivated' : m.status} className="text-xs" />
                    </td>
                    <td className="py-3 px-4 align-top text-xs text-slate-600">
                      <p>{m.phone || '—'}</p>
                      <p className="truncate max-w-[170px] text-slate-500">
                        {m.email || `Via ${m.activationMethod}`}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-right align-top whitespace-nowrap">
                      <div className="inline-flex flex-wrap items-center justify-end gap-3">
                        {canManagePermissions && (
                          <button
                            type="button"
                            onClick={() => handleOpenEditor(m.uid)}
                            className="text-xs font-semibold text-blue-900 hover:underline"
                          >
                            {editingMemberUid === m.uid ? 'Close' : 'Assignments'}
                          </button>
                        )}

                        {toggleGuard.allowed && (
                          isDeactivated ? (
                            <button
                              type="button"
                              onClick={() => handleToggleStatus(m)}
                              aria-label={`Activate ${m.displayName}`}
                              className="text-xs font-medium text-emerald-700 hover:underline"
                            >
                              Activate
                            </button>
                          ) : confirmDeactivateUid === m.uid ? (
                            <span className="inline-flex items-center gap-2 text-xs">
                              <button
                                type="button"
                                onClick={() => handleToggleStatus(m)}
                                className="font-semibold text-amber-800 hover:underline"
                              >
                                Confirm Deactivate
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeactivateUid(null)}
                                className="text-slate-500 hover:underline"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteUid(null);
                                setConfirmDeactivateUid(m.uid);
                              }}
                              aria-label={`Deactivate ${m.displayName}`}
                              className="text-xs font-medium text-amber-800 hover:underline"
                            >
                              Deactivate
                            </button>
                          )
                        )}

                        {deleteGuard.allowed && (
                          confirmDeleteUid === m.uid ? (
                            <span className="inline-flex items-center gap-2 text-xs">
                              <button
                                type="button"
                                onClick={() => handleDeleteConfirm(m)}
                                className="font-semibold text-red-700 hover:underline"
                              >
                                Confirm Remove
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUid(null)}
                                className="text-slate-500 hover:underline"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeactivateUid(null);
                                setConfirmDeleteUid(m.uid);
                              }}
                              aria-label={`Remove ${m.displayName}`}
                              className="text-xs font-medium text-red-700 hover:underline"
                            >
                              {m.isInitialRegistrant ? 'Delete Registrant' : 'Remove'}
                            </button>
                          )
                        )}

                        {!toggleGuard.allowed && !deleteGuard.allowed && isSelf && (
                          <span className="text-xs text-slate-400">Current account</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </section>

      {editingMember && editorDraft && canManagePermissions && (() => {
        const selectedClassMasterId = editorDraft.classMasterClassIds[0];
        const currentClassMasterConflict = editClassId
          ? validateClassMasterAssignment({
              classes: dataset.classes,
              members: dataset.members,
              classId: editClassId,
              teacherUid: editingMember.uid,
            })
          : { allowed: true };
        const classMasterOwnerForSelectedClass = editClassId
          ? getClassMasterForClass(dataset.classes, dataset.members, editClassId)
          : undefined;
        const isSelectedClassChecked = editClassId
          ? editorDraft.classMasterClassIds.includes(editClassId)
          : false;
        const otherClassesHeld = getMemberClassMasterClassIds(
          dataset.classes,
          dataset.members,
          editingMember.uid
        ).filter((id) => id !== editClassId);
        const totalSelectedClasses = new Set(editorDraft.subjectPairs.map((p) => p.classId)).size;
        const draftExists = hasSavedDraft(editingMember.uid);

        return (
          <section
            ref={editorRef}
            className="bg-white border border-slate-300 rounded-lg p-5 space-y-5 shadow-sm"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-slate-950">
                    Manage Role &amp; Permissions — {editingMember.displayName} ({editingMember.staffId})
                  </h3>
                  {editorSavedState === 'saved' && !editorDirty && (
                    <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2 py-0.5">
                      Saved
                    </span>
                  )}
                  {editorSavedState === 'draft' && (
                    <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
                      Draft saved
                    </span>
                  )}
                  {editorDirty && editorSavedState !== 'draft' && (
                    <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
                      Unsaved changes
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  One teacher can take multiple subjects, but only one Class Master role per teacher and per class. Click <strong>Save</strong> (or <strong>Save Draft</strong>) before pressing <strong>Close</strong>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {draftExists && (
                  <button
                    type="button"
                    onClick={() => handleDiscardEditorDraft(editingMember)}
                    className="text-xs font-medium text-red-700 border border-red-200 bg-red-50 rounded px-2.5 py-1.5 hover:bg-red-100"
                  >
                    Discard Draft
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleSaveEditorDraft(editingMember)}
                  className="text-xs font-semibold text-amber-900 border border-amber-300 bg-amber-50 rounded px-3 py-1.5 hover:bg-amber-100"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  onClick={() => handleCommitEditorSave(editingMember)}
                  className="text-xs font-semibold bg-[#0F2A44] text-white rounded px-3.5 py-1.5 hover:bg-blue-900"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={requestCloseEditor}
                  className="text-xs font-medium text-slate-700 hover:text-slate-950 border border-slate-300 bg-white rounded px-3 py-1.5"
                >
                  Close
                </button>
              </div>
            </div>

            {editorError && (
              <div role="alert" className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                {editorError}
              </div>
            )}
            {editorNotice && (
              <div role="status" className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2">
                {editorNotice}
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-900">
                Approved Role Combination
              </p>
              <div className="flex flex-wrap gap-2">
                {STAFF_ROLE_ASSIGN_OPTIONS.map((opt) => {
                  const activeKey = resolveRolePresetKey({
                    roleTemplates: editorDraft.roleTemplates,
                    permissions: editorDraft.permissions,
                  });
                  const isActivePreset = activeKey === opt.key;
                  const needsEo = ROLE_PRESET_TEMPLATES[opt.key].includes('exam_officer');
                  const eoBlocked =
                    needsEo &&
                    !editorDraft.roleTemplates.includes('exam_officer') &&
                    Boolean(
                      (currentExamOfficerHolder &&
                        currentExamOfficerHolder.uid !== editingMember.uid) ||
                        pendingExamOfficerInvite
                    );
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      disabled={eoBlocked}
                      onClick={() => handleEditorPresetClick(editingMember, opt.key)}
                      className={`px-3 py-1.5 text-xs font-medium border rounded disabled:opacity-50 disabled:cursor-not-allowed ${
                        isActivePreset
                          ? 'bg-[#0F2A44] text-white border-[#0F2A44]'
                          : 'border-slate-300 hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      {opt.label}
                      {eoBlocked ? ' (Exam Officer taken)' : ''}
                    </button>
                  );
                })}
              </div>
              {!APPROVED_ROLE_PRESET_KEYS.includes(
                resolveRolePresetKey({
                  roleTemplates: editorDraft.roleTemplates,
                  permissions: editorDraft.permissions,
                })
              ) && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                  Current account holds legacy role{' '}
                  <strong>{formatRoleTemplatesLabel(editorDraft.roleTemplates)}</strong>. All existing permissions and assignments are preserved unless you select one of the five approved role combinations above.
                </p>
              )}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-1">
                <p className="text-xs text-slate-700">
                  Separate responsibilities active under Staff ID{' '}
                  <strong className="font-mono">{editingMember.staffId}</strong>:{' '}
                  <strong>{formatRoleTemplatesLabel(editorDraft.roleTemplates)}</strong>
                </p>
                {(currentExamOfficerHolder &&
                  currentExamOfficerHolder.uid !== editingMember.uid) ||
                pendingExamOfficerInvite ? (
                  <p className="text-[11px] text-amber-800">
                    Only one Exam Officer is allowed per school. Currently assigned to{' '}
                    <strong>
                      {currentExamOfficerHolder &&
                      currentExamOfficerHolder.uid !== editingMember.uid
                        ? `${currentExamOfficerHolder.displayName} (${currentExamOfficerHolder.staffId})`
                        : `${pendingExamOfficerInvite?.teacherName} (pending invite)`}
                    </strong>
                    .
                  </p>
                ) : null}
              </div>
            </div>

            {/* Class & Subject Assignments */}
            {dataset.classes.length > 0 && (
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <h4 className="text-sm font-semibold text-slate-900">Assigned Class &amp; Subjects</h4>
                    <select
                      aria-label="Select class for assignment"
                      value={editClassId}
                      onChange={(e) => {
                        setEditClassId(e.target.value);
                        setEditorError('');
                      }}
                      className="px-2.5 py-1 border border-slate-300 rounded text-xs bg-white"
                    >
                      {dataset.classes.map((c) => (
                        <option key={c.id} value={c.id}>{formatClassWithArm(c.name, c.arm)}</option>
                      ))}
                    </select>
                    {editClassId && (
                      <label
                        className={`inline-flex items-center gap-1.5 text-xs ${
                          !isSelectedClassChecked &&
                          (!currentClassMasterConflict.allowed ||
                            (selectedClassMasterId && selectedClassMasterId !== editClassId))
                            ? 'text-slate-400 cursor-not-allowed'
                            : 'text-slate-700 cursor-pointer'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isSelectedClassChecked}
                          disabled={
                            !isSelectedClassChecked &&
                            (!currentClassMasterConflict.allowed ||
                              Boolean(selectedClassMasterId && selectedClassMasterId !== editClassId))
                          }
                          onChange={() => toggleEditorClassMaster(editingMember, editClassId)}
                        />
                        Class Master for this class
                      </label>
                    )}
                  </div>
                  <span className="text-xs font-mono text-slate-600">
                    {editorDraft.subjectPairs.length} subject(s) across {totalSelectedClasses} class(es)
                  </span>
                </div>

                {editClassId && !isSelectedClassChecked && (
                  <>
                    {classMasterOwnerForSelectedClass &&
                      classMasterOwnerForSelectedClass.uid !== editingMember.uid && (
                        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-1.5">
                          This class already has <strong>{classMasterOwnerForSelectedClass.displayName}</strong> as Class Master. Two teachers cannot share the same class. Unassign them first to reassign.
                        </p>
                      )}
                    {selectedClassMasterId && selectedClassMasterId !== editClassId && (
                      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-1.5">
                        {editingMember.displayName} is already Class Master of{' '}
                        <strong>
                          {(() => {
                            const c = dataset.classes.find((cls) => cls.id === selectedClassMasterId);
                            return c ? formatClassWithArm(c.name, c.arm) : selectedClassMasterId;
                          })()}
                        </strong>
                        . One teacher cannot hold the Class Master role twice.
                      </p>
                    )}
                    {!selectedClassMasterId && otherClassesHeld.length > 0 && (
                      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-1.5">
                        {editingMember.displayName} currently holds Class Master role on another class. Save unassigning that class first before assigning a new one.
                      </p>
                    )}
                  </>
                )}

                {editClassId && (() => {
                  const selectedClass = dataset.classes.find((c) => c.id === editClassId);
                  const approvedIds = new Set(selectedClass?.subjectIds ?? []);
                  const approvedClassSubjects = dataset.subjects.filter(
                    (s) => approvedIds.has(s.id) && s.isActive !== false
                  );
                  if (approvedClassSubjects.length === 0) {
                    return (
                      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                        No subjects are linked to this class yet. Configure approved subjects in <strong>Class Subject Setup</strong> first.
                      </p>
                    );
                  }
                  return (
                    <div className="space-y-2">
                      <p className="text-[11px] text-slate-500">
                        Select one or more subjects linked to <strong>{selectedClass?.name}</strong> (a teacher may take multiple subjects across classes):
                      </p>
                      <div className="flex flex-wrap gap-1.5 text-xs">
                        {approvedClassSubjects.map((sub) => {
                          const assigned = editorDraft.subjectPairs.some(
                            (a) => a.classId === editClassId && a.subjectId === sub.id
                          );
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={() => toggleEditorSubjectPair(editClassId, sub.id)}
                              className={`px-2.5 py-1 rounded border transition-colors ${
                                assigned
                                  ? 'bg-blue-900 text-white border-blue-900'
                                  : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              {sub.code} | {sub.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {editorDraft.subjectPairs.length > 0 && (
                  <div className="pt-2 border-t border-slate-100">
                    <p className="text-[11px] font-semibold text-slate-600 mb-1.5">
                      Selected Subjects ({editorDraft.subjectPairs.length}):
                    </p>
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      {editorDraft.subjectPairs.map((pair) => {
                        const c = dataset.classes.find((cls) => cls.id === pair.classId);
                        const s = dataset.subjects.find((sub) => sub.id === pair.subjectId);
                        return (
                          <button
                            key={`${pair.classId}__${pair.subjectId}`}
                            type="button"
                            onClick={() => toggleEditorSubjectPair(pair.classId, pair.subjectId)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200 hover:bg-red-50 hover:text-red-800 hover:border-red-200"
                            title="Click to remove this subject assignment"
                          >
                            <span>{c?.code || c?.name || pair.classId} · {s?.code || s?.name || pair.subjectId}</span>
                            <span aria-hidden="true">×</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="border-t border-slate-200 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h4 className="text-sm font-semibold text-slate-900">Individual Permissions</h4>
                <span className="text-[11px] text-slate-500">
                  Auto-selected for assigned responsibilities · Monitoring (view_teacher_activity) stays explicitly controllable
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                {ALL_PERMISSIONS.map((perm) => {
                  const checked = editorDraft.permissions.includes(perm.key);
                  return (
                    <label
                      key={perm.key}
                      className="flex items-start gap-2 p-2 border border-slate-200 rounded cursor-pointer hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleEditorPermission(perm.key)}
                        className="mt-0.5"
                      />
                      <span>
                        <span className="font-medium text-slate-900 block">{perm.label}</span>
                        <span className="text-slate-500">{perm.group}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-slate-200 pt-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-500">
                {editorDirty
                  ? 'You have unsaved changes. Click Save or Save Draft before closing.'
                  : editorSavedState === 'saved'
                  ? 'All changes are saved. Press Close when done.'
                  : 'No pending edits.'}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSaveEditorDraft(editingMember)}
                  className="text-xs font-semibold text-amber-900 border border-amber-300 bg-amber-50 rounded px-3 py-1.5 hover:bg-amber-100"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  onClick={() => handleCommitEditorSave(editingMember)}
                  className="text-xs font-semibold bg-[#0F2A44] text-white rounded px-3.5 py-1.5 hover:bg-blue-900"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={requestCloseEditor}
                  className="text-xs font-medium text-slate-700 hover:text-slate-950 border border-slate-300 bg-white rounded px-3 py-1.5"
                >
                  Close
                </button>
              </div>
            </div>

            <ConfirmDiscardModal
              open={editorGuard.confirmOpen}
              title="Discard unsaved staff changes?"
              message="You have unsaved role or assignment edits for this staff member. Click Save or Save Draft to keep them, or Discard to close without saving."
              onContinueEditing={editorGuard.handleContinueEditing}
              onConfirmDiscard={editorGuard.handleConfirmDiscard}
            />
          </section>
        );
      })()}

      {/* Invitation History */}
      {dataset.invitations.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <div className="px-5 py-3 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-950">Invitation History</h3>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-2.5 px-3 w-12 text-center">S/N</th>
                <th className="py-2.5 px-4">Staff Member</th>
                <th className="py-2.5 px-4">Staff ID</th>
                <th className="py-2.5 px-4">Role</th>
                <th className="py-2.5 px-4">Token Preview</th>
                <th className="py-2.5 px-4">Expires</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {dataset.invitations.map((inv, idx) => (
                <tr key={inv.id}>
                  <td className="py-2.5 px-3 text-center font-mono text-xs text-slate-500">{idx + 1}</td>
                  <td className="py-2.5 px-4 font-medium">{formatPersonName(inv.teacherName)}</td>
                  <td className="py-2.5 px-4 font-mono text-xs">{inv.staffId}</td>
                  <td className="py-2.5 px-4 text-xs text-slate-700">{inv.roleLabel}</td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-500">{inv.displayTokenPreview}</td>
                  <td className="py-2.5 px-4 text-xs text-slate-600">{new Date(inv.expiresAt).toLocaleString()}</td>
                  <td className="py-2.5 px-4">
                    <StatusText status={inv.status} className="text-xs" />
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    {inv.status === 'Pending' && canManageTeachers && (
                      <button
                        type="button"
                        onClick={() => onRevokeInvite(inv.id)}
                        className="text-xs font-medium text-red-700 hover:underline"
                      >
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {activeModal && (
        <QrInviteModal
          invitation={activeModal.inv}
          rawToken={activeModal.raw}
          schoolCode={dataset.school.code}
          onClose={() => setActiveModal(null)}
        />
      )}

      <ConfirmDiscardModal
        open={inviteGuard.confirmOpen}
        title="Discard unsaved staff invitation?"
        message="You have entered staff invitation details that have not been generated yet. Discard them?"
        onConfirmDiscard={inviteGuard.handleConfirmDiscard}
        onContinueEditing={inviteGuard.handleContinueEditing}
      />

      <ConfirmDiscardModal
        open={bulkGuard.confirmOpen}
        title="Discard unsaved bulk assignment?"
        message="You have unsaved bulk class and subject selections. Click Save or Save Draft to keep them, or Discard to close without saving."
        onConfirmDiscard={bulkGuard.handleConfirmDiscard}
        onContinueEditing={bulkGuard.handleContinueEditing}
      />
    </div>
  );
}
