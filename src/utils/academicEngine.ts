import type {
  AssessmentConfig,
  AssessmentRecord,
  AssessmentStatus,
  ClassResultSummaryRow,
  GradeBand,
  RemarkBand,
  ReportCardSubjectLine,
  SchoolClass,
  Student,
  Subject,
} from '../types/smartreport';

export interface ScoreValidationResult {
  valid: boolean;
  error?: string;
  combinedCa: number | null;
  totalScore: number | null;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatOrdinal(rank: number): string {
  const mod100 = rank % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${rank}th`;
  switch (rank % 10) {
    case 1:
      return `${rank}st`;
    case 2:
      return `${rank}nd`;
    case 3:
      return `${rank}rd`;
    default:
      return `${rank}th`;
  }
}

export function resolveAssessmentConfig(
  configs: AssessmentConfig[],
  classId: string,
  subjectId: string
): { maxCa1: number; maxCa2: number; maxExam: number; label: string } {
  const subjectOverride = configs.find(
    (c) =>
      c.scope === 'subject_override' &&
      c.subjectId === subjectId &&
      (!c.classId || c.classId === classId)
  );
  if (subjectOverride) {
    return {
      maxCa1: subjectOverride.maxCa1,
      maxCa2: subjectOverride.maxCa2,
      maxExam: subjectOverride.maxExam,
      label: subjectOverride.label,
    };
  }
  const classOverride = configs.find(
    (c) => c.scope === 'class_override' && c.classId === classId
  );
  if (classOverride) {
    return {
      maxCa1: classOverride.maxCa1,
      maxCa2: classOverride.maxCa2,
      maxExam: classOverride.maxExam,
      label: classOverride.label,
    };
  }
  const defaultCfg = configs.find((c) => c.scope === 'school_default');
  if (defaultCfg) {
    return {
      maxCa1: defaultCfg.maxCa1,
      maxCa2: defaultCfg.maxCa2,
      maxExam: defaultCfg.maxExam,
      label: defaultCfg.label,
    };
  }
  return { maxCa1: 20, maxCa2: 20, maxExam: 60, label: 'Standard 20 / 20 / 60' };
}

export interface StrictWholeScoreParseResult {
  empty: boolean;
  valid: boolean;
  value: number | null;
  error?: string;
}

/**
 * Parses a raw score string strictly as a non-negative whole number.
 * Rejects decimals (15.5), negatives (-5), leading zeros (02, 010),
 * spaces inside numbers, letters, symbols, and optional bounds violations.
 * Empty strings return { empty: true, valid: true, value: null } (empty !== 0).
 */
export function parseStrictWholeScore(
  raw: string | number | null | undefined,
  max?: number,
  label = 'Score'
): StrictWholeScoreParseResult {
  if (raw === null || raw === undefined) {
    return { empty: true, valid: true, value: null };
  }
  if (typeof raw === 'number') {
    if (Number.isNaN(raw) || !Number.isFinite(raw)) {
      return { empty: false, valid: false, value: null, error: `${label} must be a valid whole number.` };
    }
    if (raw < 0) {
      return { empty: false, valid: false, value: null, error: `${label} cannot be negative.` };
    }
    if (!Number.isInteger(raw)) {
      return { empty: false, valid: false, value: null, error: `${label} must be a whole number (no decimals).` };
    }
    if (max !== undefined && raw > max) {
      return { empty: false, valid: false, value: null, error: `${label} (${raw}) exceeds maximum (${max}).` };
    }
    return { empty: false, valid: true, value: raw };
  }
  const trimmed = String(raw).trim();
  if (trimmed === '') {
    return { empty: true, valid: true, value: null };
  }
  if (/^-\d/.test(trimmed)) {
    return { empty: false, valid: false, value: null, error: `${label} cannot be negative.` };
  }
  if (/\./.test(trimmed)) {
    return { empty: false, valid: false, value: null, error: `${label} must be a whole number (decimals are not allowed).` };
  }
  if (/^0\d+$/.test(trimmed)) {
    return { empty: false, valid: false, value: null, error: `${label} cannot have leading zeros (e.g. enter "${Number(trimmed)}" instead of "${trimmed}").` };
  }
  if (!/^(0|[1-9]\d*)$/.test(trimmed)) {
    return { empty: false, valid: false, value: null, error: `${label} must contain whole digits only (0–${max ?? 'max'}).` };
  }
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n)) {
    return { empty: false, valid: false, value: null, error: `${label} is not a valid whole number.` };
  }
  if (max !== undefined && n > max) {
    return { empty: false, valid: false, value: null, error: `${label} (${n}) exceeds maximum (${max}).` };
  }
  return { empty: false, valid: true, value: n };
}

export function validateAssessmentScores(
  ca1: number | null,
  ca2: number | null,
  exam: number | null,
  maxCa1: number,
  maxCa2: number,
  maxExam: number
): ScoreValidationResult {
  if (maxCa1 <= 0 || maxCa2 < 0 || maxExam <= 0) {
    return {
      valid: false,
      error: 'Configured maximum marks must be valid positive numbers.',
      combinedCa: null,
      totalScore: null,
    };
  }

  const checkScore = (val: number | null, max: number, label: string): string | null => {
    if (val === null) return null;
    if (typeof val !== 'number' || Number.isNaN(val) || !Number.isFinite(val)) {
      return `${label} must be a valid whole number.`;
    }
    if (val < 0) {
      return `${label} cannot be negative.`;
    }
    if (!Number.isInteger(val)) {
      return `${label} must be a whole number (no decimals).`;
    }
    if (val > max) {
      return `${label} (${val}) exceeds configured maximum (${max}).`;
    }
    return null;
  };

  const err1 = checkScore(ca1, maxCa1, 'CA 1');
  if (err1) return { valid: false, error: err1, combinedCa: null, totalScore: null };
  const err2 = checkScore(ca2, maxCa2, 'CA 2');
  if (err2) return { valid: false, error: err2, combinedCa: null, totalScore: null };
  const errExam = checkScore(exam, maxExam, 'Examination');
  if (errExam) return { valid: false, error: errExam, combinedCa: null, totalScore: null };

  const combinedCa = ca1 !== null && ca2 !== null ? round2(ca1 + ca2) : null;
  const totalScore = combinedCa !== null && exam !== null ? round2(combinedCa + exam) : null;

  return {
    valid: true,
    combinedCa,
    totalScore,
  };
}

export function validateGradeBands(bands: GradeBand[]): { valid: boolean; error?: string } {
  if (!bands.length) {
    return { valid: false, error: 'At least one grade boundary is required.' };
  }
  const sorted = [...bands].sort((a, b) => a.minScore - b.minScore);
  for (const band of sorted) {
    if (!band.label.trim()) {
      return { valid: false, error: 'Every grade band must have a label.' };
    }
    if (!band.description.trim()) {
      return { valid: false, error: `Grade ${band.label} requires a description.` };
    }
    if (
      !Number.isFinite(band.minScore) ||
      !Number.isFinite(band.maxScore) ||
      band.minScore < 0 ||
      band.maxScore > 100 ||
      band.minScore > band.maxScore
    ) {
      return {
        valid: false,
        error: `Grade ${band.label} has an invalid range (${band.minScore}–${band.maxScore}).`,
      };
    }
  }
  if (sorted[0].minScore !== 0) {
    return { valid: false, error: 'Grading ranges must start at 0.' };
  }
  if (sorted[sorted.length - 1].maxScore !== 100) {
    return { valid: false, error: 'Grading ranges must cover up to 100.' };
  }
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (curr.minScore <= prev.maxScore) {
      return {
        valid: false,
        error: `Overlapping grade ranges detected between ${prev.label} (${prev.minScore}–${prev.maxScore}) and ${curr.label} (${curr.minScore}–${curr.maxScore}).`,
      };
    }
    if (curr.minScore - prev.maxScore > 1.01) {
      return {
        valid: false,
        error: `Gap detected between ${prev.label} (ends at ${prev.maxScore}) and ${curr.label} (starts at ${curr.minScore}).`,
      };
    }
  }
  return { valid: true };
}

export function validateRemarkBands(bands: RemarkBand[]): { valid: boolean; error?: string } {
  if (!bands.length) {
    return { valid: false, error: 'At least one remark range is required.' };
  }
  const sorted = [...bands].sort((a, b) => a.minAverage - b.minAverage);
  for (const band of sorted) {
    if (!band.teacherRemark.trim() || !band.principalRemark.trim()) {
      return { valid: false, error: 'Both Teacher and Principal remarks are required for every range.' };
    }
    if (
      !Number.isFinite(band.minAverage) ||
      !Number.isFinite(band.maxAverage) ||
      band.minAverage < 0 ||
      band.maxAverage > 100 ||
      band.minAverage > band.maxAverage
    ) {
      return { valid: false, error: `Invalid average range (${band.minAverage}–${band.maxAverage}).` };
    }
  }
  if (sorted[0].minAverage !== 0) {
    return { valid: false, error: 'Remark ranges must start at 0.' };
  }
  if (sorted[sorted.length - 1].maxAverage !== 100) {
    return { valid: false, error: 'Remark ranges must cover up to 100.' };
  }
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (curr.minAverage <= prev.maxAverage) {
      return {
        valid: false,
        error: `Overlapping remark ranges around ${prev.maxAverage} and ${curr.minAverage}.`,
      };
    }
    if (curr.minAverage - prev.maxAverage > 1.01) {
      return {
        valid: false,
        error: `Gap in remark ranges between ${prev.maxAverage} and ${curr.minAverage}.`,
      };
    }
  }
  return { valid: true };
}

export function resolveGrade(
  totalScore: number,
  maxTotal: number,
  bands: GradeBand[]
): { grade: string; description: string; remark: string } {
  const percentage = maxTotal > 0 ? round2((totalScore / maxTotal) * 100) : 0;
  const sorted = [...bands].sort((a, b) => b.minScore - a.minScore);
  for (let i = 0; i < sorted.length; i++) {
    const band = sorted[i];
    if (percentage >= band.minScore) {
      return {
        grade: band.label,
        description: band.description,
        remark: (band.remark && band.remark.trim()) ? band.remark.trim() : band.description,
      };
    }
  }
  const lowest = sorted[sorted.length - 1];
  return lowest
    ? {
        grade: lowest.label,
        description: lowest.description,
        remark: (lowest.remark && lowest.remark.trim()) ? lowest.remark.trim() : lowest.description,
      }
    : { grade: 'N/A', description: 'Unconfigured', remark: 'Unconfigured' };
}

export function resolveRemarks(
  average: number,
  bands: RemarkBand[]
): { teacherRemark: string; principalRemark: string } {
  const clamped = Math.max(0, Math.min(100, round2(average)));
  const sorted = [...bands].sort((a, b) => b.minAverage - a.minAverage);
  for (const band of sorted) {
    if (clamped >= band.minAverage) {
      return {
        teacherRemark: band.teacherRemark,
        principalRemark: band.principalRemark,
      };
    }
  }
  return {
    teacherRemark: 'Needs improvement',
    principalRemark: 'More focused academic effort is required.',
  };
}

/**
 * Standard competition ranking (1224):
 * Equal aggregate scores share the same rank, and subsequent ranks skip accordingly.
 * Only complete students are ranked to prevent misleading positions for incomplete records.
 */
export function assignCompetitionRanks<T extends { aggregate: number; isComplete: boolean }>(
  items: T[]
): Array<T & { position: number | null; positionDisplay: string }> {
  const complete = items.filter((item) => item.isComplete);
  const sortedScores = complete.map((c) => round2(c.aggregate)).sort((a, b) => b - a);

  const scoreToRank = new Map<number, number>();
  for (let i = 0; i < sortedScores.length; i++) {
    const score = sortedScores[i];
    if (!scoreToRank.has(score)) {
      scoreToRank.set(score, i + 1);
    }
  }

  return items.map((item) => {
    if (!item.isComplete) {
      return { ...item, position: null, positionDisplay: 'Pending' };
    }
    const rank = scoreToRank.get(round2(item.aggregate)) ?? null;
    return {
      ...item,
      position: rank,
      positionDisplay: rank !== null ? formatOrdinal(rank) : 'Pending',
    };
  });
}

export function deriveOverallStatus(statuses: AssessmentStatus[], isComplete: boolean): AssessmentStatus {
  if (!isComplete || statuses.length === 0) return 'Draft';
  if (statuses.every((s) => s === 'Published')) return 'Published';
  if (statuses.every((s) => s === 'Report Card Generated' || s === 'Published')) return 'Report Card Generated';
  if (statuses.every((s) => s === 'Approved' || s === 'Report Card Generated' || s === 'Published')) return 'Approved';
  if (
    statuses.every(
      (s) => s === 'Verified' || s === 'Approved' || s === 'Report Card Generated' || s === 'Published'
    )
  ) {
    return 'Verified';
  }
  if (statuses.some((s) => s === 'Returned for correction')) return 'Returned for correction';
  if (
    statuses.every(
      (s) =>
        s === 'Resubmitted' ||
        s === 'Submitted' ||
        s === 'Verified' ||
        s === 'Approved' ||
        s === 'Report Card Generated' ||
        s === 'Published'
    )
  ) {
    return statuses.some((s) => s === 'Resubmitted') ? 'Resubmitted' : 'Submitted';
  }
  return 'Draft';
}

export function buildClassResultSummaries(params: {
  schoolClass: SchoolClass;
  students: Student[];
  subjects: Subject[];
  assessments: AssessmentRecord[];
  sessionId: string;
  termId: string;
  gradeBands: GradeBand[];
  remarkBands: RemarkBand[];
}): ClassResultSummaryRow[] {
  const { schoolClass, students, subjects, assessments, sessionId, termId, gradeBands, remarkBands } = params;
  const activeStudents = students.filter((s) => s.classId === schoolClass.id && s.status === 'Active');
  const assignedSubjects = sortSubjectsByPriority(
    subjects.filter((subj) => schoolClass.subjectIds.includes(subj.id))
  );
  const expectedSubjectCount = assignedSubjects.length;

  const baseRows = activeStudents.map((student) => {
    const lines: ReportCardSubjectLine[] = [];
    const statuses: AssessmentStatus[] = [];

    for (const subject of assignedSubjects) {
      const rec = assessments.find(
        (a) =>
          a.schoolId === student.schoolId &&
          a.sessionId === sessionId &&
          a.termId === termId &&
          a.classId === schoolClass.id &&
          a.subjectId === subject.id &&
          a.studentId === student.id
      );

      if (rec && rec.ca1 !== null && rec.ca2 !== null && rec.exam !== null) {
        const combinedCa = round2(rec.ca1 + rec.ca2);
        const totalScore = round2(combinedCa + rec.exam);
        const maxTotal = rec.maxCa1 + rec.maxCa2 + rec.maxExam;
        const resolved = resolveGrade(totalScore, maxTotal, gradeBands);
        lines.push({
          subjectId: subject.id,
          subjectName: subject.name,
          subjectCode: subject.code,
          maxCa1: rec.maxCa1,
          maxCa2: rec.maxCa2,
          maxExam: rec.maxExam,
          ca1: rec.ca1,
          ca2: rec.ca2,
          combinedCa,
          exam: rec.exam,
          totalScore,
          grade: resolved.grade,
          gradeDescription: resolved.description,
          gradeRemark: resolved.remark,
        });
        statuses.push(rec.status);
      } else if (rec) {
        statuses.push(rec.status);
      }
    }

    const isComplete = expectedSubjectCount > 0 && lines.length === expectedSubjectCount;
    const aggregate = round2(lines.reduce((sum, l) => sum + l.totalScore, 0));
    const maxAggregate = lines.reduce((sum, l) => sum + l.maxCa1 + l.maxCa2 + l.maxExam, 0);
    const average = lines.length > 0 && maxAggregate > 0 ? round2((aggregate / maxAggregate) * 100) : 0;
    const rawAverage = lines.length > 0 ? round2(aggregate / lines.length) : 0;
    // If all subjects share a 100-point scale, rawAverage === average. Otherwise normalize to 0-100 for remarks.
    const remarks = resolveRemarks(average, remarkBands);
    const overallStatus = deriveOverallStatus(statuses, isComplete);

    return {
      studentId: student.id,
      studentName: student.fullName,
      studentNumber: student.studentNumber,
      subjectCount: lines.length,
      expectedSubjectCount,
      isComplete,
      aggregate,
      average: lines.every((l) => l.maxCa1 + l.maxCa2 + l.maxExam === 100) ? rawAverage : average,
      teacherRemark: remarks.teacherRemark,
      principalRemark: remarks.principalRemark,
      statuses,
      overallStatus,
      lines,
    };
  });

  const ranked = assignCompetitionRanks(baseRows);
  return ranked.sort((a, b) => {
    if (a.position !== null && b.position !== null && a.position !== b.position) {
      return a.position - b.position;
    }
    if (a.position !== null && b.position === null) return -1;
    if (a.position === null && b.position !== null) return 1;
    return a.studentName.localeCompare(b.studentName);
  });
}

export function canTransitionStatus(
  from: AssessmentStatus,
  to: AssessmentStatus
): boolean {
  if (from === to) return true;
  const allowed: Record<AssessmentStatus, AssessmentStatus[]> = {
    Draft: ['Submitted'],
    Submitted: ['Returned for correction', 'Verified'],
    'Returned for correction': ['Resubmitted', 'Draft'],
    Resubmitted: ['Returned for correction', 'Verified'],
    // Fast independent Exam Officer workflow: Verified can move directly to Report Card Generated
    // (or legacy Approved -> Report Card Generated -> Published) without waiting for Principal approval.
    Verified: ['Returned for correction', 'Approved', 'Report Card Generated'],
    Approved: ['Report Card Generated'],
    'Report Card Generated': ['Published'],
    Published: [],
  };
  return allowed[from]?.includes(to) ?? false;
}

/**
 * Generates continuous unique student IDs scoped to a school code and year,
 * e.g., KMG-2026-006, KMG-2026-007, ensuring continuity past the highest existing number.
 */
export function generateNextStudentIds(
  existingStudentNumbers: string[],
  schoolCode: string,
  count = 1,
  year = new Date().getFullYear(),
  minStartSeq = 0
): string[] {
  const cleanCode = (schoolCode || 'SCH')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8) || 'SCH';
  const prefix = `${cleanCode}-${year}-`;
  let maxSeq = Number.isFinite(minStartSeq) && minStartSeq > 0 ? Math.floor(minStartSeq) : 0;

  for (const raw of existingStudentNumbers) {
    const normalized = raw.trim().toUpperCase();
    const tailMatch = normalized.match(/(\d+)$/);
    if (!tailMatch) continue;
    const seq = Number.parseInt(tailMatch[1], 10);
    if (Number.isFinite(seq) && (normalized.startsWith(prefix) || normalized.startsWith(`${cleanCode}-`))) {
      if (seq > maxSeq) maxSeq = seq;
    }
  }

  const results: string[] = [];
  for (let i = 1; i <= Math.max(0, count); i++) {
    const nextSeq = String(maxSeq + i).padStart(3, '0');
    results.push(`${prefix}${nextSeq}`);
  }
  return results;
}

/**
 * Normalizes a school code for use inside permanent Student IDs (alphanumeric uppercase, max 10 chars).
 */
export function normalizeSchoolCodeForStudentId(schoolCode: string): string {
  return (
    (schoolCode || 'SCH')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 10) || 'SCH'
  );
}

/**
 * Normalizes an admission section abbreviation (from configured departments) to uppercase alphanumeric (max 12 chars).
 */
export function normalizeSectionCodeForStudentId(sectionCode: string): string {
  return (sectionCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

/**
 * Formats a permanent Student ID using SCHOOL-SECTION-ADMISSION_YEAR-SERIAL.
 * Serial numbers use at least 3 digits and expand naturally (001..999, 1000, 1001).
 */
export function formatPermanentStudentId(params: {
  schoolCode: string;
  sectionCode: string;
  admissionYear: number;
  serial: number;
}): string {
  const school = normalizeSchoolCodeForStudentId(params.schoolCode);
  const section = normalizeSectionCodeForStudentId(params.sectionCode);
  if (!section) {
    throw new Error('Admission section code is required to generate a Student ID.');
  }
  const year = Math.floor(params.admissionYear);
  if (!Number.isFinite(year) || year < 1950 || year > 2100) {
    throw new Error('Admission year must be a valid 4-digit year between 1950 and 2100.');
  }
  const seq = Math.floor(params.serial);
  if (!Number.isFinite(seq) || seq < 1) {
    throw new Error('Student ID serial number must be a positive integer.');
  }
  const serialText = String(seq).padStart(3, '0');
  return `${school}-${section}-${year}-${serialText}`;
}

/**
 * Builds the deterministic Firestore counter document ID scoped to admission section and admission year.
 * Example: buildStudentIdCounterId('sci', 2024) => 'SCI_2024'
 */
export function buildStudentIdCounterId(sectionCode: string, admissionYear: number): string {
  const section = normalizeSectionCodeForStudentId(sectionCode);
  const year = Math.floor(admissionYear);
  if (!section) {
    throw new Error('Valid admission section code is required for counter ID.');
  }
  if (!Number.isFinite(year) || year < 1950 || year > 2100) {
    throw new Error('Valid admission year (1950–2100) is required for counter ID.');
  }
  return `${section}_${year}`;
}

/**
 * Scans known student numbers matching `${SCHOOL}-${SECTION}-${YEAR}-<digits>` and returns the highest serial found.
 * Used to safely seed an uninitialized counter doc on first atomic allocation without touching legacy IDs.
 */
export function extractMaxSerialForSectionYear(
  existingStudentNumbers: string[],
  schoolCode: string,
  sectionCode: string,
  admissionYear: number
): number {
  const school = normalizeSchoolCodeForStudentId(schoolCode);
  const section = normalizeSectionCodeForStudentId(sectionCode);
  const year = Math.floor(admissionYear);
  if (!section || !Number.isFinite(year)) return 0;
  const prefix = `${school}-${section}-${year}-`;
  let maxSeq = 0;
  for (const raw of existingStudentNumbers) {
    const normalized = (raw ?? '').trim().toUpperCase();
    if (!normalized.startsWith(prefix)) continue;
    const suffix = normalized.slice(prefix.length);
    if (!/^\d+$/.test(suffix)) continue;
    const seq = Number.parseInt(suffix, 10);
    if (Number.isFinite(seq) && seq > maxSeq) {
      maxSeq = seq;
    }
  }
  return maxSeq;
}

export interface ParsedPermanentStudentId {
  schoolCode: string;
  sectionCode: string;
  admissionYear: number;
  serial: number;
}

/**
 * Parses a permanent Student ID of the form `SCHOOL-SECTION-YEAR-SERIAL`.
 * Returns null for legacy or custom IDs that do not match the canonical format.
 */
export function parsePermanentStudentId(studentNumber: string): ParsedPermanentStudentId | null {
  const normalized = (studentNumber ?? '').trim().toUpperCase();
  const match = /^([A-Z0-9_-]+)-([A-Z0-9]+)-(\d{4})-(\d+)$/.exec(normalized);
  if (!match) return null;
  const admissionYear = Number.parseInt(match[3], 10);
  const serial = Number.parseInt(match[4], 10);
  if (!Number.isFinite(admissionYear) || admissionYear < 1950 || admissionYear > 2100) {
    return null;
  }
  if (!Number.isFinite(serial) || serial < 1) {
    return null;
  }
  return {
    schoolCode: match[1],
    sectionCode: match[2],
    admissionYear,
    serial,
  };
}

/**
 * Normalizes a counter's releasedSerials queue: keeps unique positive integer serials
 * within `[1, maxSeq]` sorted in ascending order so the smallest gap is always filled first.
 */
export function normalizeReleasedSerials(raw: unknown, maxSeq: number): number[] {
  if (!Array.isArray(raw)) return [];
  const cap = Math.max(0, Math.floor(maxSeq));
  const seen = new Set<number>();
  for (const item of raw) {
    const n = Math.floor(Number(item));
    if (Number.isFinite(n) && n >= 1 && n <= cap) {
      seen.add(n);
    }
  }
  return Array.from(seen).sort((a, b) => a - b);
}

/**
 * Plans a gap-filling Student ID allocation for a `(sectionCode, admissionYear)` counter.
 * Reuses freed serials in ascending order FIRST before advancing `lastSeq`.
 */
export function planStudentIdAllocation(params: {
  currentLastSeq: number;
  seedFloor?: number;
  releasedSerials?: unknown;
  count: number;
}): {
  effectiveBase: number;
  nextLastSeq: number;
  serials: number[];
  remainingReleasedSerials: number[];
  reusedCount: number;
} {
  const count = Math.max(0, Math.floor(params.count));
  const currentLastSeq = Math.max(0, Math.floor(params.currentLastSeq));
  const seedFloor = Math.max(0, Math.floor(params.seedFloor ?? 0));
  const effectiveBase = Math.max(currentLastSeq, seedFloor);
  const queue = normalizeReleasedSerials(params.releasedSerials, effectiveBase);

  const reused = queue.slice(0, count);
  const remainingReleasedSerials = queue.slice(reused.length);
  const freshNeeded = Math.max(0, count - reused.length);
  const fresh: number[] = [];
  for (let i = 1; i <= freshNeeded; i += 1) {
    fresh.push(effectiveBase + i);
  }

  return {
    effectiveBase,
    nextLastSeq: effectiveBase + freshNeeded,
    serials: [...reused, ...fresh],
    remainingReleasedSerials,
    reusedCount: reused.length,
  };
}

/**
 * Adds a freed Student ID serial to the ascending `releasedSerials` queue (capped at `maxQueue`).
 */
export function enqueueReleasedStudentSerial(params: {
  existingReleased?: unknown;
  serial: number;
  currentLastSeq: number;
  maxQueue?: number;
}): number[] {
  const maxQueue = Math.max(1, Math.floor(params.maxQueue ?? 500));
  const cap = Math.max(0, Math.floor(params.currentLastSeq));
  const cleanSerial = Math.floor(params.serial);
  const existing = normalizeReleasedSerials(params.existingReleased, cap);
  if (!Number.isFinite(cleanSerial) || cleanSerial < 1 || cleanSerial > cap) {
    return existing.slice(0, maxQueue);
  }
  const merged = new Set(existing);
  merged.add(cleanSerial);
  return Array.from(merged)
    .sort((a, b) => a - b)
    .slice(0, maxQueue);
}

export interface AdmissionMetadataValidationInput {
  admissionDate?: string;
  admissionYear: number;
  admissionSectionCode: string;
  admissionClassId?: string;
  admissionClassName?: string;
  configuredDepartments: Array<{ code: string; name: string; isActive?: boolean }>;
  currentYear?: number;
}

export interface AdmissionMetadataValidationResult {
  valid: boolean;
  error?: string;
  normalizedSectionCode?: string;
  normalizedSectionName?: string;
  normalizedYear?: number;
  normalizedDate?: string;
}

/**
 * Validates historical admission metadata strictly against the school's configured departments list.
 * Allows only active configured department codes (e.g. SCI, ART, COM, GEN, ARA).
 */
export function validateAdmissionMetadata(
  input: AdmissionMetadataValidationInput
): AdmissionMetadataValidationResult {
  const currentYear = input.currentYear ?? new Date().getFullYear();
  const maxYear = currentYear + 1;

  const year = Math.floor(Number(input.admissionYear));
  if (!Number.isFinite(year) || year < 1950 || year > maxYear) {
    return {
      valid: false,
      error: `Admission year must be a valid 4-digit year between 1950 and ${maxYear}.`,
    };
  }

  let normalizedDate: string | undefined;
  if (input.admissionDate !== undefined && input.admissionDate.trim() !== '') {
    const dateStr = input.admissionDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return {
        valid: false,
        error: 'Admission date must follow YYYY-MM-DD format.',
      };
    }
    const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
    const parsedDate = new Date(Date.UTC(y, m - 1, d));
    if (
      parsedDate.getUTCFullYear() !== y ||
      parsedDate.getUTCMonth() !== m - 1 ||
      parsedDate.getUTCDate() !== d
    ) {
      return {
        valid: false,
        error: 'Admission date is not a valid calendar date.',
      };
    }
    if (y !== year) {
      return {
        valid: false,
        error: `Admission year (${year}) must match the year in the admission date (${y}).`,
      };
    }
    normalizedDate = dateStr;
  }

  const normalizedCode = normalizeSectionCodeForStudentId(input.admissionSectionCode);
  if (!normalizedCode) {
    return {
      valid: false,
      error: 'Select a valid Admission Section from the school departments list.',
    };
  }

  const matchedDept = input.configuredDepartments.find(
    (dept) =>
      dept.isActive !== false &&
      normalizeSectionCodeForStudentId(dept.code) === normalizedCode
  );
  if (!matchedDept) {
    return {
      valid: false,
      error: `Admission section "${input.admissionSectionCode}" is not a valid active department in this school.`,
    };
  }

  return {
    valid: true,
    normalizedSectionCode: normalizedCode,
    normalizedSectionName: matchedDept.name,
    normalizedYear: year,
    normalizedDate,
  };
}

export interface ParsedBulkStudentRow {
  fullName: string;
  gender: Student['gender'];
  className?: string;
}

/**
 * Parses CSV or plain newline-separated student lists.
 * Supported formats:
 *   "Full Name"
 *   "Full Name, Female"
 *   "Full Name, Male, SS 2 Science"
 * Automatically skips common header rows (e.g. "Name, Gender, Class").
 */
export function parseBulkStudentLines(rawText: string): ParsedBulkStudentRow[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: ParsedBulkStudentRow[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cols = lines[i].split(/[,\t;]/).map((c) => c.trim().replace(/^"|"$/g, ''));
    const first = cols[0] ?? '';
    if (!first) continue;
    if (i === 0 && /^(full\s*name|student\s*name|name|s\/n)$/i.test(first)) {
      continue;
    }
    let name = first;
    let offset = 0;
    // If first column is a serial number (e.g. "1, Ada Obi, Female"), shift by 1
    if (/^\d+$/.test(first) && cols[1]) {
      name = cols[1];
      offset = 1;
    }
    if (name.length < 2) continue;

    const rawGender = (cols[1 + offset] ?? '').toLowerCase();
    let gender: Student['gender'] = 'Not specified';
    if (rawGender === 'f' || rawGender === 'female') gender = 'Female';
    else if (rawGender === 'm' || rawGender === 'male') gender = 'Male';
    else if (rawGender === 'other') gender = 'Other';

    const className = cols[2 + offset]?.trim() || undefined;
    parsed.push({ fullName: name, gender, className });
  }
  return parsed;
}

export type CorrectionWorkflowStatus =
  | 'Correction Requested'
  | 'Returned to Teacher'
  | 'Resubmitted to Class Master'
  | 'Forwarded to Exam Officer'
  | 'Under Review'
  | 'Correction Approved'
  | 'Correction Rejected'
  | 'Correction Applied'
  | 'Pending'
  | 'Pending Exam Officer'
  | 'Awaiting Principal Approval'
  | 'Approved'
  | 'Rejected';

/**
 * Normalizes legacy and intermediate correction statuses to the approved granular Exam Officer workflow.
 */
export function normalizeCorrectionStatus(
  status: CorrectionWorkflowStatus
):
  | 'Correction Requested'
  | 'Under Review'
  | 'Correction Approved'
  | 'Correction Rejected'
  | 'Correction Applied'
  | 'Pending Exam Officer'
  | 'Awaiting Principal Approval'
  | 'Approved'
  | 'Rejected' {
  if (status === 'Pending') return 'Correction Requested';
  if (status === 'Pending Exam Officer') return 'Correction Requested';
  if (status === 'Returned to Teacher') return 'Correction Requested';
  if (status === 'Resubmitted to Class Master') return 'Under Review';
  if (status === 'Forwarded to Exam Officer') return 'Under Review';
  if (status === 'Awaiting Principal Approval') return 'Under Review';
  if (status === 'Approved') return 'Correction Applied';
  if (status === 'Rejected') return 'Correction Rejected';
  return status;
}

/**
 * Normalizes a student name for class-specific duplicate detection:
 * trims outer whitespace, collapses internal whitespace, and lowercases.
 */
export function normalizeStudentNameForDuplicateCheck(name: string): string {
  return (name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Finds existing students in the SAME target class whose normalized name matches candidateName.
 * Does NOT match students in other classes. Identical names may still be registered after confirmation.
 */
export function findDuplicateStudentsInClass(
  students: Pick<Student, 'id' | 'classId' | 'fullName' | 'studentNumber' | 'status'>[],
  classId: string,
  candidateName: string,
  excludeStudentId?: string
): Pick<Student, 'id' | 'classId' | 'fullName' | 'studentNumber' | 'status'>[] {
  const normalized = normalizeStudentNameForDuplicateCheck(candidateName);
  if (!normalized || !classId) return [];
  return students.filter(
    (s) =>
      s.classId === classId &&
      (!excludeStudentId || s.id !== excludeStudentId) &&
      normalizeStudentNameForDuplicateCheck(s.fullName) === normalized
  );
}

/**
 * Enforces the approved granular Exam Officer correction workflow:
 * - Subject Teacher / Class Master creates 'Correction Requested'
 * - Exam Officer reviews ('Under Review'), approves & applies ('Correction Applied'), or rejects ('Correction Rejected')
 * - Principal monitors read-only (no approval gate for routine corrections).
 */
export function canPerformCorrectionStep(
  status: CorrectionWorkflowStatus,
  step: 'exam_officer_correct' | 'exam_officer_reject' | 'exam_officer_review' | 'principal_accept' | 'principal_reject'
): boolean {
  const normalized = normalizeCorrectionStatus(status);
  if (step === 'exam_officer_review') {
    return normalized === 'Correction Requested';
  }
  if (step === 'exam_officer_correct' || step === 'exam_officer_reject') {
    return (
      normalized === 'Correction Requested' ||
      normalized === 'Under Review' ||
      normalized === 'Correction Approved'
    );
  }
  // Routine corrections no longer require Principal acceptance.
  return false;
}

/**
 * Formats report card approval status for display and PDF export.
 * Published cards are presented simply as 'Approved' per school reporting convention.
 */
export function formatApprovalStatusDisplay(status: AssessmentStatus): string {
  return status === 'Published' ? 'Approved' : status;
}

/**
 * Formats a class name with its optional ARM code (e.g. "SS 2 (SCI)").
 */
export function formatClassWithArm(name: string, arm?: string): string {
  const cleanArm = arm?.trim().toUpperCase();
  if (!cleanArm) return name.trim();
  return `${name.trim()} (${cleanArm})`;
}

/**
 * Formats a subject label with its code and optional ARM tag (e.g. "PHY | Physics [SCI]").
 */
export function formatSubjectDisplay(code: string, name: string, arm?: string): string {
  const base = `${code.trim().toUpperCase()} | ${name.trim()}`;
  const cleanArm = arm?.trim().toUpperCase();
  return cleanArm ? `${base} [${cleanArm}]` : base;
}

/**
 * Generates continuous unique serial Staff IDs scoped to a school code and role prefix,
 * e.g., KMG-STF-001, KMG-STF-002.
 */
export function generateNextStaffIds(
  existingStaffIds: string[],
  schoolCode: string,
  count = 1,
  prefixTag = 'STF'
): string[] {
  const cleanSchool = (schoolCode || 'SCH')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6) || 'SCH';
  const cleanTag = prefixTag.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'STF';
  const prefix = `${cleanSchool}-${cleanTag}-`;

  let maxSeq = 0;
  for (const raw of existingStaffIds) {
    const normalized = raw.trim().toUpperCase();
    const tailMatch = normalized.match(/(\d+)$/);
    if (!tailMatch) continue;
    const seq = Number.parseInt(tailMatch[1], 10);
    if (Number.isFinite(seq) && (normalized.startsWith(`${cleanSchool}-`) || normalized.startsWith(prefix))) {
      if (seq > maxSeq) maxSeq = seq;
    }
  }

  const results: string[] = [];
  for (let i = 1; i <= Math.max(0, count); i++) {
    results.push(`${prefix}${String(maxSeq + i).padStart(3, '0')}`);
  }
  return results;
}

/**
 * Generates a human-friendly single-use staff activation code (e.g., "KMG-8F3K-29PQ").
 */
export function generateActivationCode(schoolCode: string): string {
  const cleanSchool = (schoolCode || 'SMR')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4) || 'SMR';
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  return `${cleanSchool}-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

/**
 * Formats a class name cleanly with its configured level/arm without department bracket tags,
 * e.g. "Model One - SS 1".
 */
export function formatClassFullLabel(name: string, arm?: string, _departmentCode?: string): string {
  const cleanName = name.trim();
  const cleanArm = arm?.trim();
  return cleanArm && !cleanName.toLowerCase().includes(cleanArm.toLowerCase())
    ? `${cleanName} - ${cleanArm}`
    : cleanName;
}

/**
 * Normalizes a report-card class label by stripping any legacy department section tags
 * (e.g. " [SCI]") and converting em-dash separators to " - ".
 */
export function formatReportCardClassLabel(rawClassName: string): string {
  return (rawClassName ?? '')
    .trim()
    .replace(/\s*\[[A-Za-z0-9_-]+\]\s*$/g, '')
    .replace(/\s*—\s*/g, ' - ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Returns the grading scale key bands sorted highest-to-lowest, ensuring every band's
 * displayed remark matches the real gradeRemark/gradeDescription printed on the report card.
 */
export function resolveReportCardGradingScale(
  gradingConfigSnapshot: GradeBand[] | undefined,
  subjects: Pick<ReportCardSubjectLine, 'grade' | 'gradeDescription' | 'gradeRemark'>[] = [],
  fallbackBands: GradeBand[] = []
): Array<{ label: string; minScore: number; maxScore: number; remark: string }> {
  const source =
    gradingConfigSnapshot && gradingConfigSnapshot.length > 0
      ? gradingConfigSnapshot
      : fallbackBands;
  if (!source || source.length === 0) return [];

  const remarkByGrade = new Map<string, string>();
  for (const line of subjects) {
    const key = (line.grade ?? '').trim().toUpperCase();
    const realRemark = (line.gradeRemark ?? line.gradeDescription ?? '').trim();
    if (key && realRemark && !remarkByGrade.has(key)) {
      remarkByGrade.set(key, realRemark);
    }
  }

  return [...source]
    .sort((a, b) => b.minScore - a.minScore)
    .map((b) => {
      const key = (b.label ?? '').trim().toUpperCase();
      const configuredRemark = (b.remark?.trim() || b.description || '').trim();
      return {
        label: b.label,
        minScore: b.minScore,
        maxScore: b.maxScore,
        remark: remarkByGrade.get(key) || configuredRemark,
      };
    });
}

/**
 * Case-insensitive alphabetical comparator used across all student and staff lists.
 */
export function compareByName(a?: string, b?: string): number {
  return (a ?? '').trim().localeCompare((b ?? '').trim(), undefined, { sensitivity: 'base' });
}

interface OrderableSubject {
  code?: string;
  name?: string;
  isCore?: boolean;
  sortOrder?: number;
}

const DEFAULT_CORE_CODES = new Set([
  'BIO', 'CHE', 'CHM', 'PHY', 'CIV', 'ECO', 'GOV', 'LIT', 'BSC', 'BTECH', 'SOS', 'ISC', 'FMTH',
]);

const DEFAULT_CORE_NAMES = [
  /^biology\b/i,
  /^chemistry\b/i,
  /^physics\b/i,
  /^civic\b/i,
  /^economics\b/i,
  /^government\b/i,
  /^literature\b/i,
  /^basic\s+science\b/i,
  /^basic\s+technology\b/i,
  /^social\s+studies\b/i,
  /^integrated\s+science\b/i,
  /^further\s+math/i,
];

function isEnglishSubject(sub: OrderableSubject): boolean {
  const code = (sub.code ?? '').trim().toUpperCase();
  const name = (sub.name ?? '').trim().toLowerCase();
  return code === 'ENG' || code === 'ENGL' || /^english\b/.test(name);
}

function isMathematicsSubject(sub: OrderableSubject): boolean {
  const code = (sub.code ?? '').trim().toUpperCase();
  const name = (sub.name ?? '').trim().toLowerCase();
  return (
    code === 'MTH' ||
    code === 'MATH' ||
    code === 'MATHS' ||
    /^mathematics\b/.test(name) ||
    /^general\s+math/i.test(name) ||
    /^maths?\b/.test(name)
  );
}

function isDefaultCoreSubject(sub: OrderableSubject): boolean {
  const code = (sub.code ?? '').trim().toUpperCase();
  const name = (sub.name ?? '').trim();
  if (DEFAULT_CORE_CODES.has(code)) return true;
  return DEFAULT_CORE_NAMES.some((re) => re.test(name));
}

function byOrderThenName(a: OrderableSubject, b: OrderableSubject): number {
  const ao = typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder) ? a.sortOrder : Number.POSITIVE_INFINITY;
  const bo = typeof b.sortOrder === 'number' && Number.isFinite(b.sortOrder) ? b.sortOrder : Number.POSITIVE_INFINITY;
  if (ao !== bo) return ao - bo;
  return compareByName(a.name, b.name);
}

/**
 * Orders subjects consistently across the Central Subject Register and Report Cards:
 * 1. English first
 * 2. Mathematics second
 * 3. Up to 4 Core subjects next (explicitly flagged `isCore`, or common core defaults if none flagged)
 * 4. Remaining subjects by custom `sortOrder` (if set), then alphabetically
 */
export function sortSubjectsByPriority<T extends OrderableSubject>(subjects: T[]): T[] {
  const english: T[] = [];
  const maths: T[] = [];
  const rest: T[] = [];

  for (const s of subjects) {
    if (isEnglishSubject(s)) english.push(s);
    else if (isMathematicsSubject(s)) maths.push(s);
    else rest.push(s);
  }

  english.sort(byOrderThenName);
  maths.sort(byOrderThenName);

  const hasExplicitCore = rest.some((s) => s.isCore === true);
  const corePool = rest
    .filter((s) => (hasExplicitCore ? s.isCore === true : isDefaultCoreSubject(s)))
    .sort(byOrderThenName);

  const coreTop4 = corePool.slice(0, 4);
  const coreTopSet = new Set<T>(coreTop4);
  const remaining = rest.filter((s) => !coreTopSet.has(s)).sort(byOrderThenName);

  return [...english, ...maths, ...coreTop4, ...remaining];
}

export function sortReportCardLines(
  lines: ReportCardSubjectLine[],
  subjectsCatalog?: Subject[]
): ReportCardSubjectLine[] {
  const catMap = subjectsCatalog
    ? new Map(subjectsCatalog.map((s) => [s.id, s]))
    : undefined;
  const wrapped = lines.map((line) => {
    const cat = catMap?.get(line.subjectId);
    return {
      line,
      code: cat?.code ?? line.subjectCode,
      name: cat?.name ?? line.subjectName,
      isCore: cat?.isCore,
      sortOrder: cat?.sortOrder,
    };
  });
  return sortSubjectsByPriority(wrapped).map((w) => w.line);
}

