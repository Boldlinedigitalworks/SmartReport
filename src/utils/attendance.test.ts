import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendAttendanceAudit,
  applyBulkAttendanceSelection,
  buildAttendanceRecordsCsv,
  computeAttendanceSummary,
  isSessionRegisterClosed,
  makeAttendanceRecordId,
} from './attendance';
import type { AttendanceRecord, AttendanceRegister, AttendanceStatus } from '../types/smartreport';

test('makeAttendanceRecordId creates deterministic school/session/class/date/student key', () => {
  const id = makeAttendanceRecordId('ses_1', 'cls_a', '2026-03-01', 'stu_9');
  assert.equal(id, 'ses_1__cls_a__2026-03-01__stu_9');
});

test('isSessionRegisterClosed returns true only for Closed registers', () => {
  const registers: AttendanceRegister[] = [
    {
      id: 'ses_open',
      schoolId: 'sch_1',
      sessionId: 'ses_open',
      sessionName: '2025/2026',
      status: 'Open',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    {
      id: 'ses_closed',
      schoolId: 'sch_1',
      sessionId: 'ses_closed',
      sessionName: '2024/2025',
      status: 'Closed',
      closedAt: '2025-08-01',
      createdAt: '2024-09-01',
      updatedAt: '2025-08-01',
    },
  ];
  assert.equal(isSessionRegisterClosed(registers, 'ses_open'), false);
  assert.equal(isSessionRegisterClosed(registers, 'ses_missing'), false);
  assert.equal(isSessionRegisterClosed(registers, 'ses_closed'), true);
});

test('computeAttendanceSummary never treats unmarked students as Absent', () => {
  const summary = computeAttendanceSummary(5, ['Present', 'Present', 'Excused', undefined, null]);
  assert.equal(summary.totalStudents, 5);
  assert.equal(summary.present, 2);
  assert.equal(summary.absent, 0);
  assert.equal(summary.excused, 1);
  assert.equal(summary.recorded, 3);
  assert.equal(summary.unmarked, 2);
  assert.equal(summary.attendancePercentage, 66.67);
});

test('applyBulkAttendanceSelection updates only selected students and detects overwrites', () => {
  const currentDraft: Record<string, AttendanceStatus | undefined> = {
    s1: 'Present',
    s2: undefined,
    s3: 'Absent',
  };
  const checkOnly = applyBulkAttendanceSelection({
    currentDraft,
    selectedStudentIds: ['s1', 's2'],
    nextStatus: 'Excused',
    allowOverwrite: false,
  });
  assert.equal(checkOnly.wouldOverwriteCount, 1);
  assert.equal(checkOnly.affectedCount, 0);
  assert.equal(checkOnly.nextDraft.s1, 'Present');
  assert.equal(checkOnly.nextDraft.s2, undefined);

  const applied = applyBulkAttendanceSelection({
    currentDraft,
    selectedStudentIds: ['s1', 's2'],
    nextStatus: 'Excused',
    allowOverwrite: true,
  });
  assert.equal(applied.affectedCount, 2);
  assert.equal(applied.nextDraft.s1, 'Excused');
  assert.equal(applied.nextDraft.s2, 'Excused');
  assert.equal(applied.nextDraft.s3, 'Absent');
});

test('appendAttendanceAudit appends change history without losing prior entries', () => {
  const first: AttendanceRecord = {
    id: 'r1',
    schoolId: 'sch_1',
    sessionId: 'ses_1',
    termId: 'trm_1',
    classId: 'cls_1',
    studentId: 's1',
    studentName: 'Student One',
    studentNumber: '001',
    date: '2026-03-01',
    status: 'Present',
    markedByUid: 'u1',
    markedByName: 'Master One',
    markedAt: '2026-03-01T08:00:00Z',
    updatedAt: '2026-03-01T08:00:00Z',
    auditHistory: appendAttendanceAudit(
      undefined,
      'Present',
      'u1',
      'Master One',
      '2026-03-01T08:00:00Z',
      ''
    ),
  };
  const next = appendAttendanceAudit(
    first,
    'Excused',
    'u1',
    'Master One',
    '2026-03-01T09:00:00Z',
    'Clinic visit'
  );
  assert.equal(next.length, 2);
  assert.equal(next[1].previousStatus, 'Present');
  assert.equal(next[1].newStatus, 'Excused');
  assert.equal(next[1].reason, 'Clinic visit');
});

test('buildAttendanceRecordsCsv escapes commas and quotes safely', () => {
  const rec: AttendanceRecord = {
    id: 'r1',
    schoolId: 'sch_1',
    sessionId: 'ses_1',
    termId: 'trm_1',
    classId: 'cls_1',
    studentId: 's1',
    studentName: 'Bello, Amina',
    studentNumber: 'STD-001',
    date: '2026-03-01',
    status: 'Present',
    markedByUid: 'u1',
    markedByName: 'Teacher A',
    markedAt: '2026-03-01T08:00:00Z',
    updatedAt: '2026-03-01T08:00:00Z',
    auditHistory: [],
  };
  const csv = buildAttendanceRecordsCsv({
    records: [rec],
    students: [
      {
        id: 's1',
        schoolId: 'sch_1',
        classId: 'cls_1',
        studentNumber: 'STD-001',
        fullName: 'Bello, Amina',
        gender: 'Female',
        status: 'Active',
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
    ],
    classes: [
      {
        id: 'cls_1',
        schoolId: 'sch_1',
        name: 'SS 1, "Science"',
        code: 'SS1',
        level: 'Senior Secondary',
        subjectIds: [],
        createdAt: '2026-01-01',
      },
    ],
  });
  assert.match(csv, /"Bello, Amina"/);
  assert.match(csv, /"SS 1, ""Science"""/);
});
