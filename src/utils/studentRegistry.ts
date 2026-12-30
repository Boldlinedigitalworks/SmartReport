import type {
  AcademicSession,
  Department,
  SchoolClass,
  Student,
} from '../types/smartreport';
import { compareByName } from './academicEngine';
import {
  formatClassHierarchyLabel,
  normalizeName,
  resolveClassParts,
} from './academicStructure';

export interface StudentRegistryFilters {
  search: string;
  sectionId: string; // 'all' or current class departmentId
  classLevel: string; // 'all' or normalized classLevel
  streamArm: string; // 'all' | 'none' | normalized streamArm
  currentClassId: string; // 'all' or classId
  admissionClassId: string; // 'all' | 'unrecorded' | classId or class name token
  admissionSectionCode: string; // 'all' | 'unrecorded' | department code
  admissionYear: string; // 'all' | 'unrecorded' | '2024'
  admissionSession: string; // 'all' | 'unrecorded' | session name or id
  gender: string; // 'all' | Student['gender']
  status: string; // 'all' | Student['status']
}

export type StudentRegistrySortKey =
  | 'name'
  | 'id'
  | 'current_class'
  | 'admission_year_desc'
  | 'admission_year_asc'
  | 'admission_section';

export const DEFAULT_STUDENT_REGISTRY_FILTERS: StudentRegistryFilters = {
  search: '',
  sectionId: 'all',
  classLevel: 'all',
  streamArm: 'all',
  currentClassId: 'all',
  admissionClassId: 'all',
  admissionSectionCode: 'all',
  admissionYear: 'all',
  admissionSession: 'all',
  gender: 'all',
  status: 'all',
};

export function resolveAdmissionSectionLabel(
  student: Student,
  departments: Department[] = []
): string {
  if (!student.admissionSectionCode) return 'Legacy / Unrecorded';
  const dept = departments.find(
    (d) => d.code.trim().toUpperCase() === student.admissionSectionCode!.trim().toUpperCase()
  );
  if (dept) return `${dept.code.trim().toUpperCase()} (${dept.name})`;
  if (student.admissionSectionName) {
    return `${student.admissionSectionCode} (${student.admissionSectionName})`;
  }
  return student.admissionSectionCode;
}

export function resolveAdmissionClassLabel(
  student: Student,
  classes: SchoolClass[] = [],
  departments: Department[] = []
): string {
  if (student.admissionClassName?.trim()) return student.admissionClassName.trim();
  if (student.admissionClassId) {
    const cls = classes.find((c) => c.id === student.admissionClassId);
    if (cls) return formatClassHierarchyLabel(cls, departments);
  }
  return 'Legacy / Unrecorded';
}

export function resolveAdmissionSessionLabel(
  student: Student,
  sessions: AcademicSession[] = []
): string {
  if (student.admissionSessionName?.trim()) return student.admissionSessionName.trim();
  if (student.admissionSessionId) {
    const ses = sessions.find((s) => s.id === student.admissionSessionId);
    if (ses) return ses.name;
  }
  return 'Legacy / Unrecorded';
}

export function getRegistryFilterOptions(
  students: Student[],
  classes: SchoolClass[],
  departments: Department[],
  sessions: AcademicSession[]
): {
  admissionSections: Array<{ code: string; label: string }>;
  admissionYears: number[];
  admissionSessions: string[];
  admissionClasses: Array<{ key: string; label: string }>;
  sections: Array<{ id: string; label: string }>;
  classLevels: string[];
  streamArms: string[];
  hasUnrecordedAdmission: boolean;
} {
  const sectionMap = new Map<string, string>();
  const currentSectionsMap = new Map<string, string>();
  for (const d of departments) {
    const code = d.code.trim().toUpperCase();
    if (code) sectionMap.set(code, `${code} — ${d.name}`);
    currentSectionsMap.set(d.id, code ? `${code} — ${d.name}` : d.name);
  }
  for (const s of students) {
    if (s.admissionSectionCode) {
      const code = s.admissionSectionCode.trim().toUpperCase();
      if (!sectionMap.has(code)) {
        sectionMap.set(
          code,
          s.admissionSectionName ? `${code} — ${s.admissionSectionName}` : code
        );
      }
    }
  }

  const yearsSet = new Set<number>();
  const sessionsSet = new Set<string>(sessions.map((s) => s.name));
  const admClassMap = new Map<string, string>();
  const classLevelMap = new Map<string, string>();
  const streamArmMap = new Map<string, string>();
  for (const c of classes) {
    admClassMap.set(c.id, formatClassHierarchyLabel(c, departments));
    const parts = resolveClassParts(c, departments);
    if (parts.classLevel) {
      classLevelMap.set(normalizeName(parts.classLevel), parts.classLevel);
    }
    if (parts.streamArm) {
      streamArmMap.set(normalizeName(parts.streamArm), parts.streamArm);
    }
  }

  let hasUnrecordedAdmission = false;
  for (const s of students) {
    if (
      !s.admissionSectionCode ||
      !s.admissionYear ||
      (!s.admissionClassId && !s.admissionClassName) ||
      (!s.admissionSessionId && !s.admissionSessionName)
    ) {
      hasUnrecordedAdmission = true;
    }
    if (typeof s.admissionYear === 'number' && Number.isFinite(s.admissionYear)) {
      yearsSet.add(s.admissionYear);
    }
    if (s.admissionSessionName?.trim()) {
      sessionsSet.add(s.admissionSessionName.trim());
    }
    if (s.admissionClassId && !admClassMap.has(s.admissionClassId)) {
      admClassMap.set(s.admissionClassId, s.admissionClassName?.trim() || s.admissionClassId);
    } else if (!s.admissionClassId && s.admissionClassName?.trim()) {
      admClassMap.set(`name:${s.admissionClassName.trim()}`, s.admissionClassName.trim());
    }
  }

  return {
    admissionSections: Array.from(sectionMap.entries())
      .map(([code, label]) => ({ code, label }))
      .sort((a, b) => a.code.localeCompare(b.code)),
    admissionYears: Array.from(yearsSet).sort((a, b) => b - a),
    admissionSessions: Array.from(sessionsSet).sort((a, b) => b.localeCompare(a)),
    admissionClasses: Array.from(admClassMap.entries())
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    sections: Array.from(currentSectionsMap.entries())
      .map(([id, label]) => ({ id, label }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    classLevels: Array.from(classLevelMap.values()).sort((a, b) => compareByName(a, b)),
    streamArms: Array.from(streamArmMap.values()).sort((a, b) => compareByName(a, b)),
    hasUnrecordedAdmission,
  };
}

export function filterAndSortMasterRegistry(
  students: Student[],
  filters: StudentRegistryFilters,
  sortBy: StudentRegistrySortKey,
  classes: SchoolClass[],
  sessions: AcademicSession[] = [],
  departments: Department[] = []
): Student[] {
  const classById = new Map<string, SchoolClass>();
  const classLabelById = new Map<string, string>();
  for (const c of classes) {
    classById.set(c.id, c);
    classLabelById.set(c.id, formatClassHierarchyLabel(c, departments));
  }
  const sessionNameById = new Map<string, string>();
  for (const s of sessions) {
    sessionNameById.set(s.id, s.name);
  }

  const q = filters.search.trim().toLowerCase();

  const filtered = students.filter((s) => {
    const currentCls = classById.get(s.classId);
    if (filters.sectionId !== 'all') {
      const parts = currentCls ? resolveClassParts(currentCls, departments) : null;
      if (!parts || parts.departmentId !== filters.sectionId) return false;
    }

    if (filters.classLevel !== 'all') {
      const parts = currentCls ? resolveClassParts(currentCls, departments) : null;
      if (!parts || normalizeName(parts.classLevel) !== normalizeName(filters.classLevel)) {
        return false;
      }
    }

    if (filters.streamArm !== 'all') {
      const parts = currentCls ? resolveClassParts(currentCls, departments) : null;
      if (filters.streamArm === 'none') {
        if (parts && parts.streamArm) return false;
      } else if (!parts || normalizeName(parts.streamArm) !== normalizeName(filters.streamArm)) {
        return false;
      }
    }

    if (filters.currentClassId !== 'all' && s.classId !== filters.currentClassId) {
      return false;
    }

    if (filters.admissionClassId !== 'all') {
      if (filters.admissionClassId === 'unrecorded') {
        if (s.admissionClassId || s.admissionClassName) return false;
      } else if (filters.admissionClassId.startsWith('name:')) {
        const expected = filters.admissionClassId.slice(5);
        if ((s.admissionClassName ?? '').trim() !== expected) return false;
      } else {
        const targetLabel = classLabelById.get(filters.admissionClassId) ?? '';
        const matchesId = s.admissionClassId === filters.admissionClassId;
        const matchesName =
          Boolean(targetLabel) &&
          (s.admissionClassName ?? '').trim().toLowerCase() === targetLabel.toLowerCase();
        if (!matchesId && !matchesName) return false;
      }
    }

    if (filters.admissionSectionCode !== 'all') {
      if (filters.admissionSectionCode === 'unrecorded') {
        if (s.admissionSectionCode) return false;
      } else if (
        (s.admissionSectionCode ?? '').trim().toUpperCase() !==
        filters.admissionSectionCode.trim().toUpperCase()
      ) {
        return false;
      }
    }

    if (filters.admissionYear !== 'all') {
      if (filters.admissionYear === 'unrecorded') {
        if (typeof s.admissionYear === 'number' && Number.isFinite(s.admissionYear)) return false;
      } else if (String(s.admissionYear ?? '') !== filters.admissionYear) {
        return false;
      }
    }

    if (filters.admissionSession !== 'all') {
      if (filters.admissionSession === 'unrecorded') {
        if (s.admissionSessionId || s.admissionSessionName) return false;
      } else {
        const resolvedName =
          s.admissionSessionName?.trim() ||
          (s.admissionSessionId ? sessionNameById.get(s.admissionSessionId) ?? '' : '');
        if (resolvedName !== filters.admissionSession && s.admissionSessionId !== filters.admissionSession) {
          return false;
        }
      }
    }

    if (filters.gender !== 'all' && s.gender !== filters.gender) {
      return false;
    }

    if (filters.status !== 'all' && s.status !== filters.status) {
      return false;
    }

    if (q) {
      const hayName = (s.fullName ?? '').toLowerCase();
      const hayId = (s.studentNumber ?? '').toLowerCase();
      if (!hayName.includes(q) && !hayId.includes(q)) return false;
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (sortBy) {
      case 'id':
        return a.studentNumber.localeCompare(b.studentNumber);
      case 'current_class': {
        const ca = classLabelById.get(a.classId) ?? 'ZZZ';
        const cb = classLabelById.get(b.classId) ?? 'ZZZ';
        if (ca !== cb) return ca.localeCompare(cb);
        return compareByName(a.fullName, b.fullName);
      }
      case 'admission_year_desc': {
        const ya = typeof a.admissionYear === 'number' ? a.admissionYear : -1;
        const yb = typeof b.admissionYear === 'number' ? b.admissionYear : -1;
        if (ya !== yb) return yb - ya;
        return compareByName(a.fullName, b.fullName);
      }
      case 'admission_year_asc': {
        const ya = typeof a.admissionYear === 'number' ? a.admissionYear : 9999;
        const yb = typeof b.admissionYear === 'number' ? b.admissionYear : 9999;
        if (ya !== yb) return ya - yb;
        return compareByName(a.fullName, b.fullName);
      }
      case 'admission_section': {
        const sa = a.admissionSectionCode ?? 'ZZZ';
        const sb = b.admissionSectionCode ?? 'ZZZ';
        if (sa !== sb) return sa.localeCompare(sb);
        return compareByName(a.fullName, b.fullName);
      }
      case 'name':
      default:
        return compareByName(a.fullName, b.fullName);
    }
  });
}

/**
 * Escapes a CSV cell safely following RFC-4180 and neutralizes spreadsheet formula injection
 * by prefixing cells beginning with '=', '+', '-', '@', '\t', or '\r' with a single quote.
 */
export function escapeCsvCell(raw: string | number | null | undefined): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  const formulaSafe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export function buildMasterRegistryCsv(
  students: Student[],
  classes: SchoolClass[],
  departments: Department[],
  sessions: AcademicSession[]
): string {
  const classById = new Map<string, SchoolClass>();
  const classLabelById = new Map<string, string>();
  for (const c of classes) {
    classById.set(c.id, c);
    classLabelById.set(c.id, formatClassHierarchyLabel(c, departments));
  }
  const headers = [
    'S/N',
    'Student ID',
    'Student Name',
    'Gender',
    'Current Section',
    'Current Class Level',
    'Current Arm',
    'Current Class',
    'Admission Section',
    'Admission Class',
    'Admission Date',
    'Admission Year',
    'Admission Academic Session',
    'Status',
    'Registered in SmartReport',
  ];
  const rows = students.map((s, idx) => {
    const cls = classById.get(s.classId);
    const parts = cls ? resolveClassParts(cls, departments) : null;
    return [
      idx + 1,
      s.studentNumber,
      s.fullName,
      s.gender,
      parts ? parts.sectionName : 'Unassigned',
      parts ? parts.classLevel : 'Unassigned',
      parts?.streamArm || '',
      classLabelById.get(s.classId) ?? 'Unassigned',
      s.admissionSectionCode
        ? resolveAdmissionSectionLabel(s, departments)
        : 'Legacy / Unrecorded',
      resolveAdmissionClassLabel(s, classes, departments),
      s.admissionDate ?? '',
      s.admissionYear ?? '',
      resolveAdmissionSessionLabel(s, sessions),
      s.status,
      s.createdAt ?? '',
    ];
  });
  return [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\r\n');
}

export interface PromotionPlan {
  sourceClassId: string;
  destinationClassId: string;
  totalInSource: number;
  selectedStudents: Student[];
  remainingStudents: Student[];
  alreadyInDestinationIds: string[];
}

export interface PromotionValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validates authorization and structural constraints for a Bulk Student Promotion / Class Transfer.
 * Mirrors Firestore security rules so UI and handler checks stay synchronized.
 */
export function validatePromotionRequest(params: {
  sourceClassId: string;
  destinationClassId: string;
  selectedStudentIds: string[];
  classes: SchoolClass[];
  isSchoolWideManager: boolean;
  authorizedSourceClassIds: string[];
}): PromotionValidationResult {
  const {
    sourceClassId,
    destinationClassId,
    selectedStudentIds,
    classes,
    isSchoolWideManager,
    authorizedSourceClassIds,
  } = params;

  if (!sourceClassId) {
    return { valid: false, error: 'Select a source class first.' };
  }
  if (!destinationClassId) {
    return { valid: false, error: 'Select a destination class before transferring.' };
  }
  if (sourceClassId === destinationClassId) {
    return { valid: false, error: 'Source and destination classes must be different.' };
  }

  const sourceClass = classes.find((c) => c.id === sourceClassId);
  if (!sourceClass) {
    return { valid: false, error: 'Selected source class does not exist.' };
  }
  const destClass = classes.find((c) => c.id === destinationClassId);
  if (!destClass) {
    return { valid: false, error: 'Selected destination class does not exist.' };
  }
  if (destClass.isArchived) {
    return { valid: false, error: 'Cannot transfer students into an archived class.' };
  }
  if (destClass.isActive === false) {
    return { valid: false, error: 'Cannot transfer students into an inactive class. Reactivate it first.' };
  }
  if (!isSchoolWideManager) {
    const allowedSet = new Set(authorizedSourceClassIds);
    if (!allowedSet.has(sourceClassId)) {
      return {
        valid: false,
        error: 'You are only authorized to promote students from your assigned Class Master class(es).',
      };
    }
  }
  const uniqueSelected = Array.from(new Set(selectedStudentIds.filter(Boolean)));
  if (uniqueSelected.length === 0) {
    return { valid: false, error: 'Select at least one student to promote or transfer.' };
  }
  return { valid: true };
}

/**
 * Computes an exact preview plan showing which students move, which stay in the source class,
 * and which students are skipped (already in destination — duplicate/retry safety).
 */
export function buildPromotionPlan(params: {
  allStudents: Student[];
  sourceClassId: string;
  destinationClassId: string;
  selectedStudentIds: string[];
}): PromotionPlan {
  const { allStudents, sourceClassId, destinationClassId, selectedStudentIds } = params;
  const selectedSet = new Set(selectedStudentIds);
  const inSource = allStudents.filter((s) => s.classId === sourceClassId);
  const selectedStudents: Student[] = [];
  const remainingStudents: Student[] = [];

  for (const stu of inSource) {
    if (selectedSet.has(stu.id)) {
      selectedStudents.push(stu);
    } else {
      remainingStudents.push(stu);
    }
  }

  const alreadyInDestinationIds = allStudents
    .filter((s) => selectedSet.has(s.id) && s.classId === destinationClassId)
    .map((s) => s.id);

  return {
    sourceClassId,
    destinationClassId,
    totalInSource: inSource.length,
    selectedStudents,
    remainingStudents,
    alreadyInDestinationIds,
  };
}

/**
 * Splits promotion student IDs into safe Firestore writeBatch chunks (leaving room for audit logs).
 */
export function partitionPromotionBatches<T>(items: T[], batchSize = 380): T[][] {
  const size = Math.max(1, Math.min(400, Math.floor(batchSize)));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

/**
 * Applies a completed promotion patch strictly to current class & promotion metadata in memory,
 * preserving permanent studentNumber, admission metadata, and every other field untouched.
 */
export function applyPromotionPatchToStudent(
  student: Student,
  destinationClassId: string,
  promotedAt: string,
  promotedByUid: string
): Student {
  return {
    ...student,
    classId: destinationClassId,
    updatedAt: promotedAt,
    lastPromotedAt: promotedAt,
    lastPromotedByUid: promotedByUid,
  };
}
