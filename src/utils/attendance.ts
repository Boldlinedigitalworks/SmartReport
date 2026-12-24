import type {
  AttendanceAuditEntry,
  AttendanceRecord,
  AttendanceRegister,
  AttendanceStatus,
  Department,
  SchoolClass,
  Student,
} from '../types/smartreport';
import { escapeCsvCell } from './security';

export const ALLOWED_ATTENDANCE_STATUSES: readonly AttendanceStatus[] = [
  'Present',
  'Absent',
  'Excused',
] as const;

export function makeAttendanceRecordId(
  sessionId: string,
  classId: string,
  date: string,
  studentId: string
): string {
  const safe = (v: string) => v.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${safe(sessionId)}__${safe(classId)}__${safe(date)}__${safe(studentId)}`;
}

export function isSessionRegisterClosed(
  registers: AttendanceRegister[] | undefined,
  sessionId: string
): boolean {
  if (!registers || !sessionId) return false;
  const reg = registers.find((r) => r.sessionId === sessionId || r.id === sessionId);
  return reg?.status === 'Closed';
}

export interface DailyAttendanceSummary {
  totalStudents: number;
  present: number;
  absent: number;
  excused: number;
  unmarked: number;
  recorded: number;
  attendancePercentage: number | null;
}

/**
 * Calculates daily or aggregate attendance metrics.
 * IMPORTANT: Unmarked students are NEVER treated as Absent.
 * Percentage is computed from recorded statuses only: Present / (Present + Absent + Excused) * 100.
 */
export function computeAttendanceSummary(
  totalStudents: number,
  statuses: Array<AttendanceStatus | undefined | null>
): DailyAttendanceSummary {
  let present = 0;
  let absent = 0;
  let excused = 0;
  for (const s of statuses) {
    if (s === 'Present') present += 1;
    else if (s === 'Absent') absent += 1;
    else if (s === 'Excused') excused += 1;
  }
  const recorded = present + absent + excused;
  const unmarked = Math.max(0, totalStudents - recorded);
  const attendancePercentage =
    recorded > 0 ? Math.round((present / recorded) * 10000) / 100 : null;
  return {
    totalStudents,
    present,
    absent,
    excused,
    unmarked,
    recorded,
    attendancePercentage,
  };
}

/**
 * Applies a bulk status ONLY to the explicitly selected student IDs.
 * Never mutates unselected students and never marks unmarked students as Absent.
 */
export function applyBulkAttendanceSelection(params: {
  currentDraft: Record<string, AttendanceStatus | undefined>;
  selectedStudentIds: string[];
  nextStatus: AttendanceStatus;
  allowOverwrite: boolean;
}): {
  nextDraft: Record<string, AttendanceStatus | undefined>;
  affectedCount: number;
  wouldOverwriteCount: number;
} {
  const { currentDraft, selectedStudentIds, nextStatus, allowOverwrite } = params;
  const selected = new Set(selectedStudentIds);
  let wouldOverwriteCount = 0;
  for (const sid of selected) {
    const existing = currentDraft[sid];
    if (existing && existing !== nextStatus) {
      wouldOverwriteCount += 1;
    }
  }
  if (wouldOverwriteCount > 0 && !allowOverwrite) {
    return {
      nextDraft: { ...currentDraft },
      affectedCount: 0,
      wouldOverwriteCount,
    };
  }
  const nextDraft: Record<string, AttendanceStatus | undefined> = { ...currentDraft };
  let affectedCount = 0;
  for (const sid of selected) {
    if (nextDraft[sid] !== nextStatus) {
      nextDraft[sid] = nextStatus;
      affectedCount += 1;
    }
  }
  return { nextDraft, affectedCount, wouldOverwriteCount };
}

export function appendAttendanceAudit(
  existing: AttendanceRecord | undefined,
  nextStatus: AttendanceStatus,
  actorUid: string,
  actorName: string,
  nowIso: string,
  reason: string
): AttendanceAuditEntry[] {
  const history: AttendanceAuditEntry[] = [...(existing?.auditHistory ?? [])];
  if (existing && existing.status === nextStatus) {
    return history;
  }
  history.push({
    previousStatus: existing ? existing.status : null,
    newStatus: nextStatus,
    changedByUid: actorUid,
    changedByName: actorName,
    changedAt: nowIso,
    reason: reason.trim() || (existing ? 'Attendance status corrected' : 'Initial attendance entry'),
  });
  return history;
}

export interface ClassAttendanceReportRow {
  classId: string;
  className: string;
  sectionName: string;
  totalStudents: number;
  present: number;
  absent: number;
  excused: number;
  recorded: number;
  attendancePercentage: number | null;
}

export function buildClassAttendanceReportRows(params: {
  classes: SchoolClass[];
  departments: Department[];
  students: Student[];
  records: AttendanceRecord[];
  sessionId?: string;
  dateFrom?: string;
  dateTo?: string;
}): ClassAttendanceReportRow[] {
  const deptMap = new Map(params.departments.map((d) => [d.id, d.name]));
  const filteredRecords = params.records.filter((r) => {
    if (params.sessionId && r.sessionId !== params.sessionId) return false;
    if (params.dateFrom && r.date < params.dateFrom) return false;
    if (params.dateTo && r.date > params.dateTo) return false;
    return true;
  });

  return params.classes.map((cls) => {
    const activeStudents = params.students.filter(
      (s) => s.classId === cls.id && s.status === 'Active'
    );
    const classRecs = filteredRecords.filter((r) => r.classId === cls.id);
    const summary = computeAttendanceSummary(
      activeStudents.length,
      classRecs.map((r) => r.status)
    );
    return {
      classId: cls.id,
      className: `${cls.name}${cls.arm ? ` — ${cls.arm}` : ''}`,
      sectionName: (cls.departmentId && deptMap.get(cls.departmentId)) || cls.departmentCode || 'General',
      totalStudents: activeStudents.length,
      present: summary.present,
      absent: summary.absent,
      excused: summary.excused,
      recorded: summary.recorded,
      attendancePercentage: summary.attendancePercentage,
    };
  });
}

export function buildAttendanceRecordsCsv(params: {
  records: AttendanceRecord[];
  students: Student[];
  classes: SchoolClass[];
}): string {
  const studentMap = new Map(params.students.map((s) => [s.id, s]));
  const classMap = new Map(params.classes.map((c) => [c.id, c]));
  const header = [
    'Date',
    'Class',
    'Student ID',
    'Student Name',
    'Status',
    'Previous Status',
    'Recorded By',
    'Updated By',
    'Correction Reason',
  ].map(escapeCsvCell);
  const lines = [header.join(',')];
  const sorted = [...params.records].sort((a, b) =>
    a.date === b.date
      ? (a.studentName ?? '').localeCompare(b.studentName ?? '')
      : b.date.localeCompare(a.date)
  );
  for (const r of sorted) {
    const stu = studentMap.get(r.studentId);
    const cls = classMap.get(r.classId);
    lines.push(
      [
        r.date,
        cls ? `${cls.name}${cls.arm ? ` — ${cls.arm}` : ''}` : r.classId,
        stu?.studentNumber ?? r.studentNumber ?? '',
        stu?.fullName ?? r.studentName ?? r.studentId,
        r.status,
        r.previousStatus ?? '',
        r.markedByName,
        r.updatedByName ?? '',
        r.correctionReason ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}
