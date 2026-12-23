/**
 * Pure, unit-testable rules for System Owner data management,
 * safe controlled system reset, and explicit test-data cleanup.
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
