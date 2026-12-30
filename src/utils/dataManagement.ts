/**
 * Pure, unit-testable rules for System Owner data management,
 * safe controlled system reset, individual Live School reset,
 * and explicit test-data cleanup.
 */

export const RESET_CONFIRMATION_PHRASE = 'RESET SMARTREPORT';

export const SCHOOL_SUBCOLLECTIONS = [
  'members',
  'invitations',
  'sessions',
  'terms',
  'departments',
  'arms',
  'classes',
  'subjects',
  'subject_assignments',
  'students',
  'student_id_counters',
  'exam_schedules',
  'timetable_configs',
  'timetables',
  'notifications',
  'assessment_configs',
  'grading_configs',
  'remark_configs',
  'assessments',
  'report_cards',
  'corrections',
  'attendance_registers',
  'attendance_records',
  'signatures',
  'audit_logs',
] as const;

export const TEST_DATA_SCANNABLE_SUBCOLLECTIONS = [
  'members',
  'invitations',
  'students',
  'assessments',
  'report_cards',
  'corrections',
  'notifications',
  'timetables',
  'audit_logs',
] as const;

export interface IndividualResetScope {
  academic: boolean;
  operational: boolean;
  configuration: boolean;
}

export const INDIVIDUAL_RESET_SUBCOLLECTIONS: Record<
  keyof IndividualResetScope,
  readonly string[]
> = {
  academic: [
    'students',
    'student_id_counters',
    'assessments',
    'report_cards',
    'corrections',
    'attendance_registers',
    'attendance_records',
    'exam_schedules',
    'timetable_configs',
    'timetables',
    'sessions',
    'terms',
  ],
  operational: [
    'members',
    'subject_assignments',
    'invitations',
    'notifications',
    'audit_logs',
    'signatures',
  ],
  configuration: [
    'classes',
    'departments',
    'arms',
    'subjects',
    'assessment_configs',
    'grading_configs',
    'remark_configs',
  ],
};

export function resolveResetSubcollections(scope: IndividualResetScope): string[] {
  const result = new Set<string>();
  if (scope.academic) {
    INDIVIDUAL_RESET_SUBCOLLECTIONS.academic.forEach((s) => result.add(s));
  }
  if (scope.operational) {
    INDIVIDUAL_RESET_SUBCOLLECTIONS.operational.forEach((s) => result.add(s));
  }
  if (scope.configuration) {
    INDIVIDUAL_RESET_SUBCOLLECTIONS.configuration.forEach((s) => result.add(s));
  }
  return Array.from(result);
}

export function resolveResetTopCollections(scope: IndividualResetScope): string[] {
  const result = new Set<string>();
  if (scope.academic) {
    result.add('report_verifications');
  }
  if (scope.operational) {
    result.add('user_school_links');
    result.add('staff_invitations');
    result.add('activation_codes');
    result.add('staff_id_index');
  }
  return Array.from(result);
}

export function isDocOwnedBySchool(
  data: Record<string, unknown> | null | undefined,
  expectedSchoolId: string
): boolean {
  if (!data || typeof data !== 'object') return false;
  const cleanExpected = expectedSchoolId.trim();
  if (!cleanExpected) return false;
  return typeof data.schoolId === 'string' && data.schoolId.trim() === cleanExpected;
}

export function isSchoolNameConfirmed(
  input: string,
  expectedSchoolName: string
): boolean {
  const cleanInput = input.trim();
  const cleanExpected = expectedSchoolName.trim();
  return cleanExpected.length > 0 && cleanInput === cleanExpected;
}

export function validateIndividualResetPreconditions(params: {
  schoolId: string;
  schoolName: string;
  scope: IndividualResetScope;
  typedSchoolName: string;
  backupSchoolId?: string;
  backupChecksumHex?: string;
}): { valid: boolean; error?: string } {
  if (!params.schoolId.trim() || !params.schoolName.trim()) {
    return { valid: false, error: 'Select a valid Live School before resetting.' };
  }
  if (!params.scope.academic && !params.scope.operational && !params.scope.configuration) {
    return { valid: false, error: 'Select at least one reset scope category.' };
  }
  if (
    !params.backupChecksumHex ||
    params.backupChecksumHex.trim().length < 16 ||
    params.backupSchoolId !== params.schoolId
  ) {
    return {
      valid: false,
      error: 'A verified backup exported for this exact school is required before resetting.',
    };
  }
  if (!isSchoolNameConfirmed(params.typedSchoolName, params.schoolName)) {
    return {
      valid: false,
      error: `Type the exact school name "${params.schoolName}" to confirm.`,
    };
  }
  return { valid: true };
}

export function isResetPhraseConfirmed(input: string): boolean {
  return input.trim() === RESET_CONFIRMATION_PHRASE;
}

/**
 * Strict explicit-flag check for Clear Test Data from Live Schools.
 * NEVER guesses by school name, staff email, student name, or timestamp.
 */
export function isExplicitlyFlaggedTestRecord(
  record: Record<string, unknown> | null | undefined
): boolean {
  if (!record || typeof record !== 'object') return false;
  if (record.isTestData === true) return true;
  if (typeof record.testBatchId === 'string' && record.testBatchId.trim().length > 0) return true;
  if (typeof record.testSessionId === 'string' && record.testSessionId.trim().length > 0) return true;
  return false;
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildResetSummaryText(params: {
  liveSchoolsDeleted: number;
  testingSchoolsDeleted: number;
  totalDocumentsDeleted: number;
  errorsCount: number;
}): string {
  const base = `Deleted ${params.liveSchoolsDeleted} live school(s), ${params.testingSchoolsDeleted} legacy test school(s), and ${params.totalDocumentsDeleted} total document(s).`;
  if (params.errorsCount > 0) {
    return `${base} Partial failure: ${params.errorsCount} operation(s) reported errors.`;
  }
  return `${base} System initialized cleanly for Live Schools only.`;
}

export interface LiveSchoolActivityCounts {
  assessments: number;
  reportCards: number;
  attendanceRegisters: number;
  corrections: number;
  timetables: number;
  examSchedules: number;
}

/**
 * Sums real live SmartReport operational activities across schools and platform queues.
 * Deliberately excludes database audit logs (`audit_logs` / `platform_audit_logs`) so the
 * System Activities metric reflects actual live app activity rather than raw DB log entries.
 */
export function computeLivePlatformActivities(params: {
  schools: LiveSchoolActivityCounts[];
  pendingRegistrations: number;
  unreadMessages: number;
}): {
  schoolActivities: number;
  platformActivities: number;
  totalActivities: number;
} {
  let schoolActivities = 0;
  for (const s of params.schools) {
    schoolActivities +=
      Math.max(0, Math.floor(s.assessments)) +
      Math.max(0, Math.floor(s.reportCards)) +
      Math.max(0, Math.floor(s.attendanceRegisters)) +
      Math.max(0, Math.floor(s.corrections)) +
      Math.max(0, Math.floor(s.timetables)) +
      Math.max(0, Math.floor(s.examSchedules));
  }
  const platformActivities =
    Math.max(0, Math.floor(params.pendingRegistrations)) +
    Math.max(0, Math.floor(params.unreadMessages));
  return {
    schoolActivities,
    platformActivities,
    totalActivities: schoolActivities + platformActivities,
  };
}
