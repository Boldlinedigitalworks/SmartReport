import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck,
  CheckSquare,
  Download,
  History,
  Lock,
  Save,
  Square,
  BarChart3,
  AlertTriangle,
} from 'lucide-react';
import type {
  AttendanceRecord,
  AttendanceRegister,
  AttendanceStatus,
  SchoolDataset,
  SchoolMember,
} from '../../types/smartreport';
import {
  appendAttendanceAudit,
  applyBulkAttendanceSelection,
  buildAttendanceRecordsCsv,
  buildClassAttendanceReportRows,
  computeAttendanceSummary,
  isSessionRegisterClosed,
  makeAttendanceRecordId,
} from '../../utils/attendance';
import { formatClassFullLabel, compareByName } from '../../utils/academicEngine';
import { ActionNotice } from '../ActionNotice';
import { StatusText } from '../StatusText';

type AttendanceTab = 'take' | 'history' | 'summary' | 'reports';

export function AttendancePanel({
  dataset,
  actor,
  isPrincipal,
  scopedClassIds,
  onSaveAttendance,
  onCloseRegister,
}: {
  dataset: SchoolDataset;
  actor: SchoolMember;
  isPrincipal: boolean;
  scopedClassIds?: string[]; // undefined = school-wide (Principal)
  onSaveAttendance: (records: AttendanceRecord[], summaryMessage: string) => Promise<boolean>;
  onCloseRegister: (sessionId: string, sessionName: string) => Promise<boolean>;
}) {
  const [tab, setTab] = useState<AttendanceTab>('take');
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const sessions = dataset.sessions;
  const activeSessionId = dataset.school.activeSessionId;
  const [selectedSessionId, setSelectedSessionId] = useState(activeSessionId || sessions[0]?.id || '');

  const activeSession = sessions.find((s) => s.id === selectedSessionId) ?? sessions[0];
  const activeTerm = dataset.terms.find((t) => t.id === dataset.school.activeTermId);
  const registers: AttendanceRegister[] = dataset.attendanceRegisters ?? [];
  const allRecords: AttendanceRecord[] = dataset.attendanceRecords ?? [];

  const availableClasses = useMemo(() => {
    const active = dataset.classes.filter((c) => !c.isArchived && c.isActive !== false);
    if (scopedClassIds === undefined) return active;
    const set = new Set(scopedClassIds);
    return active.filter((c) => set.has(c.id));
  }, [dataset.classes, scopedClassIds]);

  // Auto-select assigned class cleanly when Class Master has only 1 class
  const [classId, setClassId] = useState(availableClasses[0]?.id ?? '');
  useEffect(() => {
    if (availableClasses.length === 1 && classId !== availableClasses[0].id) {
      setClassId(availableClasses[0].id);
    } else if (classId && !availableClasses.some((c) => c.id === classId)) {
      setClassId(availableClasses[0]?.id ?? '');
    }
  }, [availableClasses, classId]);

  const [date, setDate] = useState(todayIso);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [draft, setDraft] = useState<Record<string, AttendanceStatus | undefined>>({});
  const [correctionReason, setCorrectionReason] = useState('');
  const [pendingBulkOverwrite, setPendingBulkOverwrite] = useState<{
    status: AttendanceStatus;
    count: number;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [closingRegister, setClosingRegister] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // History / Report Filters
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [historyStudentQuery, setHistoryStudentQuery] = useState('');
  const [reportSectionFilter, setReportSectionFilter] = useState('all');

  const sessionRegister = registers.find(
    (r) => r.sessionId === selectedSessionId || r.id === selectedSessionId
  );
  const isRegisterClosed = isSessionRegisterClosed(registers, selectedSessionId);
  const canTakeAttendance = !isRegisterClosed && availableClasses.length > 0 && Boolean(selectedSessionId);

  const classStudents = useMemo(
    () =>
      dataset.students
        .filter((s) => s.status === 'Active' && s.classId === classId)
        .sort((a, b) => compareByName(a.fullName, b.fullName)),
    [dataset.students, classId]
  );

  // Load saved records for the current (sessionId, classId, date)
  const existingDayRecordMap = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const r of allRecords) {
      if (r.sessionId === selectedSessionId && r.classId === classId && r.date === date) {
        map.set(r.studentId, r);
      }
    }
    return map;
  }, [allRecords, selectedSessionId, classId, date]);

  useEffect(() => {
    const nextDraft: Record<string, AttendanceStatus | undefined> = {};
    for (const stu of classStudents) {
      const existing = existingDayRecordMap.get(stu.id);
      if (existing) nextDraft[stu.id] = existing.status;
    }
    setDraft(nextDraft);
    setSelectedStudentIds([]);
    setPendingBulkOverwrite(null);
    setCorrectionReason('');
  }, [selectedSessionId, classId, date, existingDayRecordMap, classStudents.length]);

  const dailySummary = useMemo(
    () =>
      computeAttendanceSummary(
        classStudents.length,
        classStudents.map((s) => draft[s.id])
      ),
    [classStudents, draft]
  );

  const hasCorrectionChanges = useMemo(() => {
    for (const stu of classStudents) {
      const prev = existingDayRecordMap.get(stu.id);
      const next = draft[stu.id];
      if (prev && next && prev.status !== next) return true;
    }
    return false;
  }, [classStudents, existingDayRecordMap, draft]);

  const allSelected =
    classStudents.length > 0 && classStudents.every((s) => selectedStudentIds.includes(s.id));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedStudentIds([]);
    } else {
      setSelectedStudentIds(classStudents.map((s) => s.id));
    }
    setPendingBulkOverwrite(null);
  };

  const toggleStudentSelect = (sid: string) => {
    setSelectedStudentIds((prev) =>
      prev.includes(sid) ? prev.filter((id) => id !== sid) : [...prev, sid]
    );
    setPendingBulkOverwrite(null);
  };

  const setStudentStatus = (sid: string, status: AttendanceStatus) => {
    if (!canTakeAttendance) return;
    setDraft((prev) => ({
      ...prev,
      [sid]: prev[sid] === status ? undefined : status,
    }));
  };

  const handleBulkApply = (status: AttendanceStatus, allowOverwrite = false) => {
    setError('');
    setFeedback('');
    if (selectedStudentIds.length === 0) {
      setError('Select at least one student checkbox before applying a bulk attendance status.');
      return;
    }
    const res = applyBulkAttendanceSelection({
      currentDraft: draft,
      selectedStudentIds,
      nextStatus: status,
      allowOverwrite,
    });
    if (res.wouldOverwriteCount > 0 && !allowOverwrite) {
      setPendingBulkOverwrite({ status, count: res.wouldOverwriteCount });
      return;
    }
    setDraft(res.nextDraft);
    setPendingBulkOverwrite(null);
    setFeedback(`Marked ${res.affectedCount} selected student(s) as ${status}. Click Save Attendance to confirm.`);
  };

  const handleSave = async () => {
    setError('');
    setFeedback('');
    if (isRegisterClosed) {
      setError('This academic session attendance register is permanently closed and cannot be modified.');
      return;
    }
    if (!selectedSessionId || !classId || !date) {
      setError('Select a session, class, and date before saving attendance.');
      return;
    }
    if (hasCorrectionChanges && !correctionReason.trim()) {
      setError('Enter a brief reason for correcting previously saved attendance status(es).');
      return;
    }

    const nowIso = new Date().toISOString();
    const toWrite: AttendanceRecord[] = [];
    for (const stu of classStudents) {
      const nextStatus = draft[stu.id];
      if (!nextStatus) continue; // NEVER auto-mark unmarked students as Absent
      const existing = existingDayRecordMap.get(stu.id);
      if (existing && existing.status === nextStatus) continue;
      const auditHistory = appendAttendanceAudit(
        existing,
        nextStatus,
        actor.uid,
        actor.displayName,
        nowIso,
        correctionReason
      );
      toWrite.push({
        id: makeAttendanceRecordId(selectedSessionId, classId, date, stu.id),
        schoolId: dataset.school.id,
        sessionId: selectedSessionId,
        termId: existing?.termId ?? dataset.school.activeTermId,
        classId,
        date,
        studentId: stu.id,
        studentName: stu.fullName,
        studentNumber: stu.studentNumber,
        status: nextStatus,
        markedByUid: existing?.markedByUid ?? actor.uid,
        markedByName: existing?.markedByName ?? actor.displayName,
        markedAt: existing?.markedAt ?? nowIso,
        ...(existing ? { updatedByUid: actor.uid, updatedByName: actor.displayName, updatedAt: nowIso, previousStatus: existing.status } : {}),
        ...(existing && correctionReason.trim() ? { correctionReason: correctionReason.trim() } : {}),
        auditHistory,
      });
    }

    if (toWrite.length === 0) {
      setFeedback('No new or changed attendance marks to save.');
      return;
    }

    setSaving(true);
    try {
      const ok = await onSaveAttendance(
        toWrite,
        `Saved attendance for ${toWrite.length} student(s) on ${date}`
      );
      if (ok) {
        setFeedback(`Attendance saved for ${toWrite.length} student(s) on ${date}.`);
        setCorrectionReason('');
        setSelectedStudentIds([]);
      } else {
        setError('Attendance could not be saved right now. Your selections have been preserved — please retry.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmCloseRegister = async () => {
    if (!isPrincipal || !selectedSessionId || !activeSession) return;
    setClosingRegister(true);
    setError('');
    try {
      const ok = await onCloseRegister(selectedSessionId, activeSession.name);
      if (ok) {
        setFeedback(`Attendance register for ${activeSession.name} is now permanently closed.`);
        setConfirmCloseOpen(false);
      } else {
        setError('Unable to close the attendance register right now. Please try again.');
      }
    } finally {
      setClosingRegister(false);
    }
  };

  const scopedRecords = useMemo(() => {
    const allowedClassSet = scopedClassIds === undefined ? null : new Set(scopedClassIds);
    const q = historyStudentQuery.trim().toLowerCase();
    return allRecords
      .filter((r) => {
        if (selectedSessionId && r.sessionId !== selectedSessionId) return false;
        if (allowedClassSet && !allowedClassSet.has(r.classId)) return false;
        if (tab === 'history' && classId && r.classId !== classId && !isPrincipal) return false;
        if (filterDateFrom && r.date < filterDateFrom) return false;
        if (filterDateTo && r.date > filterDateTo) return false;
        if (q) {
          const hay = `${r.studentName ?? ''} ${r.studentNumber ?? ''} ${r.date}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.date === b.date ? compareByName(a.studentName, b.studentName) : b.date.localeCompare(a.date)));
  }, [allRecords, selectedSessionId, scopedClassIds, classId, isPrincipal, tab, filterDateFrom, filterDateTo, historyStudentQuery]);

  const classReportRows = useMemo(() => {
    const rows = buildClassAttendanceReportRows({
      classes: availableClasses,
      departments: dataset.departments,
      students: dataset.students,
      records: allRecords,
      sessionId: selectedSessionId,
      dateFrom: filterDateFrom || undefined,
      dateTo: filterDateTo || undefined,
    });
    if (reportSectionFilter === 'all') return rows;
    return rows.filter((r) => r.sectionName === reportSectionFilter);
  }, [availableClasses, dataset.departments, dataset.students, allRecords, selectedSessionId, filterDateFrom, filterDateTo, reportSectionFilter]);

  const uniqueSections = useMemo(
    () => Array.from(new Set(dataset.departments.map((d) => d.name))).sort(),
    [dataset.departments]
  );

  const exportCsv = () => {
    const csv = buildAttendanceRecordsCsv({
      records: scopedRecords,
      students: dataset.students,
      classes: dataset.classes,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SmartReport_Attendance_${selectedSessionId}_${date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedClass = dataset.classes.find((c) => c.id === classId);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F2A44]">Attendance Register</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {activeSession?.name ?? 'Current Session'} · {activeTerm?.name ?? 'Current Term'} · Statuses: Present, Absent, Excused
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select academic session for attendance"
            value={selectedSessionId}
            onChange={(e) => setSelectedSessionId(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white"
          >
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} {isSessionRegisterClosed(registers, s.id) ? '(Closed)' : '(Open)'}
              </option>
            ))}
          </select>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-xs">
            <StatusText status={isRegisterClosed ? 'Closed' : 'Open'} />
            <span>Register</span>
          </span>
          {isPrincipal && !isRegisterClosed && activeSession && (
            <button
              type="button"
              onClick={() => setConfirmCloseOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-red-300 text-red-800 bg-white hover:bg-red-50"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Close Attendance Register
            </button>
          )}
        </div>
      </div>

      {isRegisterClosed && (
        <div
          role="alert"
          className="p-3.5 rounded-lg border border-slate-300 bg-slate-100 text-slate-800 text-xs flex items-start gap-2.5"
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-slate-600" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              Attendance Register Permanently Closed ({activeSession?.name})
            </p>
            <p className="mt-0.5 text-slate-600">
              {sessionRegister?.closedByName
                ? `Closed by ${sessionRegister.closedByName}${sessionRegister.closedAt ? ` on ${new Date(sessionRegister.closedAt).toLocaleString()}` : ''}. `
                : ''}
              Historical records remain viewable read-only. No new entries, edits, or deletions are permitted for this session.
            </p>
          </div>
        </div>
      )}

      {confirmCloseOpen && activeSession && (
        <div className="p-4 rounded-lg border border-red-300 bg-red-50 text-red-950 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 shrink-0 text-red-700 mt-0.5" aria-hidden="true" />
            <div className="text-sm">
              <p className="font-bold">Permanently close the attendance register for {activeSession.name}?</p>
              <p className="text-xs text-red-900 mt-1">
                Once closed, attendance records for this session are locked permanently at the server level. Nobody — including the Principal, Class Master, or System Owner — can add, edit, or delete records for this session. Historical reports will remain readable.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmCloseOpen(false)}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={closingRegister}
              onClick={() => void handleConfirmCloseRegister()}
              className="px-3 py-1.5 text-xs font-semibold bg-red-700 text-white rounded-md hover:bg-red-800 disabled:opacity-50"
            >
              {closingRegister ? 'Closing...' : 'Confirm Permanent Closure'}
            </button>
          </div>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {(
          [
            { id: 'take', label: 'Take Attendance', icon: CalendarCheck },
            { id: 'history', label: 'Attendance History', icon: History },
            { id: 'summary', label: 'Attendance Summary', icon: CheckSquare },
            { id: 'reports', label: 'Attendance Reports', icon: BarChart3 },
          ] as Array<{ id: AttendanceTab; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                active
                  ? 'bg-[#0F2A44] text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              {t.label}
            </button>
          );
        })}
      </div>

      <ActionNotice message={error} kind="error" duration="6s" onDismiss={() => setError('')} />
      <ActionNotice message={feedback} kind="success" duration="4s" onDismiss={() => setFeedback('')} />

      {availableClasses.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-6 text-sm text-slate-600">
          No active classes are assigned to your account for attendance. Contact your school Principal.
        </div>
      ) : tab === 'take' ? (
        <div className="space-y-4">
          {/* Controls */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="att-class" className="block text-xs font-medium text-slate-600 mb-1">
                Class
              </label>
              <select
                id="att-class"
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                disabled={availableClasses.length === 1}
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white disabled:bg-slate-50"
              >
                {availableClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatClassFullLabel(c.name, c.arm, c.departmentCode)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="att-date" className="block text-xs font-medium text-slate-600 mb-1">
                Date
              </label>
              <input
                id="att-date"
                type="date"
                value={date}
                max={todayIso}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
              />
            </div>
            <div className="flex flex-col justify-end">
              <div className="text-xs text-slate-600">
                Showing <strong className="font-mono text-slate-900">{classStudents.length}</strong> active student(s) in{' '}
                <strong>{selectedClass ? selectedClass.name : 'class'}</strong>
              </div>
              {existingDayRecordMap.size > 0 && (
                <div className="text-[11px] text-blue-800 mt-0.5">
                  {existingDayRecordMap.size} saved record(s) loaded for {date}
                </div>
              )}
            </div>
          </div>

          {/* Daily Summary Bar */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
            {[
              { label: 'Total', value: dailySummary.totalStudents, cls: 'text-[#0F2A44]' },
              { label: 'Present', value: dailySummary.present, cls: 'text-emerald-700' },
              { label: 'Absent', value: dailySummary.absent, cls: 'text-red-700' },
              { label: 'Excused', value: dailySummary.excused, cls: 'text-amber-800' },
              { label: 'Unmarked', value: dailySummary.unmarked, cls: 'text-slate-600' },
              {
                label: 'Rate',
                value: dailySummary.attendancePercentage === null ? '—' : `${dailySummary.attendancePercentage}%`,
                cls: 'text-[#0F2A44]',
              },
            ].map((item) => (
              <div key={item.label} className="bg-white border border-slate-200 rounded-md py-2 px-1">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  {item.label}
                </p>
                <p className={`text-lg font-bold font-mono tabular-nums ${item.cls}`}>{item.value}</p>
              </div>
            ))}
          </div>

          {/* Bulk Action Bar */}
          {canTakeAttendance && classStudents.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded bg-white hover:bg-slate-50"
                  >
                    {allSelected ? (
                      <CheckSquare className="w-3.5 h-3.5 text-[#0F2A44]" aria-hidden="true" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    )}
                    {allSelected ? 'Deselect All' : 'Select All'}
                  </button>
                  <span className="text-xs text-slate-500">
                    {selectedStudentIds.length} selected
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 mr-0.5">Mark selected:</span>
                  {(['Present', 'Absent', 'Excused'] as AttendanceStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={selectedStudentIds.length === 0}
                      onClick={() => handleBulkApply(st, false)}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded border disabled:opacity-40 ${
                        st === 'Present'
                          ? 'border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100'
                          : st === 'Absent'
                          ? 'border-red-300 text-red-800 bg-red-50 hover:bg-red-100'
                          : 'border-amber-300 text-amber-900 bg-amber-50 hover:bg-amber-100'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {pendingBulkOverwrite && (
                <div className="p-2.5 rounded border border-amber-300 bg-amber-50 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                  <span>
                    Overwrite existing status for <strong>{pendingBulkOverwrite.count}</strong> selected student(s) with{' '}
                    <strong>{pendingBulkOverwrite.status}</strong>?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingBulkOverwrite(null)}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded font-medium text-slate-700"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBulkApply(pendingBulkOverwrite.status, true)}
                      className="px-2.5 py-1 bg-amber-800 text-white rounded font-semibold"
                    >
                      Confirm Overwrite
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Horizontal Single-Row Student Attendance List (Desktop, Tablet & narrow Android) */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden divide-y divide-slate-200">
            {classStudents.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No active students found in this class.
              </p>
            ) : (
              classStudents.map((stu, idx) => {
                const status = draft[stu.id];
                const saved = existingDayRecordMap.get(stu.id);
                const checked = selectedStudentIds.includes(stu.id);
                const changed = Boolean(saved && status && saved.status !== status);
                return (
                  <div
                    key={stu.id}
                    className={`flex items-center justify-between gap-2 px-2.5 sm:px-4 py-2.5 ${
                      checked ? 'bg-blue-50/50' : idx % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'
                    }`}
                  >
                    {/* LEFT: Checkbox + Student Name (single horizontal row) */}
                    <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!canTakeAttendance}
                        onChange={() => toggleStudentSelect(stu.id)}
                        className="w-4 h-4 shrink-0 accent-[#0F2A44] rounded"
                        aria-label={`Select ${stu.fullName}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-slate-900 truncate">
                          {stu.fullName}
                        </span>
                        <span className="block text-[10px] font-mono text-slate-500 truncate">
                          {stu.studentNumber}
                          {changed && saved ? ` · was ${saved.status}` : ''}
                        </span>
                      </span>
                    </label>

                    {/* RIGHT: Touch-friendly 3-status control on the SAME horizontal row */}
                    <div
                      className="flex items-center gap-1 shrink-0"
                      role="group"
                      aria-label={`Attendance status for ${stu.fullName}`}
                    >
                      {(['Present', 'Absent', 'Excused'] as AttendanceStatus[]).map((st) => {
                        const selected = status === st;
                        const shortLabel = st === 'Present' ? 'P' : st === 'Absent' ? 'A' : 'E';
                        const activeCls =
                          st === 'Present'
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : st === 'Absent'
                            ? 'bg-red-700 text-white border-red-700'
                            : 'bg-amber-600 text-white border-amber-600';
                        return (
                          <button
                            key={st}
                            type="button"
                            disabled={!canTakeAttendance}
                            aria-label={`${stu.fullName}: ${st}`}
                            aria-pressed={selected}
                            onClick={() => setStudentStatus(stu.id, st)}
                            className={`h-8 min-w-[32px] sm:min-w-[68px] px-1.5 sm:px-2.5 text-xs font-semibold rounded border transition-colors whitespace-nowrap disabled:opacity-50 ${
                              selected
                                ? activeCls
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            <span className="sm:hidden">{shortLabel}</span>
                            <span className="hidden sm:inline">{st}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Correction Reason + Save Bar */}
          {canTakeAttendance && classStudents.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              {hasCorrectionChanges ? (
                <input
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  placeholder="Required reason for changing previously saved attendance..."
                  className="flex-1 px-3 py-2 border border-amber-300 bg-amber-50/40 rounded-md text-sm"
                />
              ) : (
                <p className="text-xs text-slate-500">
                  Unmarked students are never auto-marked Absent. Only checked/marked entries are saved.
                </p>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#0F2A44] text-white rounded-md hover:bg-[#163A5F] disabled:opacity-50 whitespace-nowrap"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                {saving ? 'Saving...' : 'Save Attendance'}
              </button>
            </div>
          )}
        </div>
      ) : tab === 'history' ? (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={historyStudentQuery}
              onChange={(e) => setHistoryStudentQuery(e.target.value)}
              placeholder="Search student name, ID, or date..."
              className="flex-1 min-w-[180px] px-3 py-1.5 border border-slate-300 rounded text-sm"
            />
            <input
              type="date"
              aria-label="From date"
              value={filterDateFrom}
              onChange={(e) => setFilterDateFrom(e.target.value)}
              className="px-3 py-1.5 border border-slate-300 rounded text-sm"
            />
            <input
              type="date"
              aria-label="To date"
              value={filterDateTo}
              onChange={(e) => setFilterDateTo(e.target.value)}
              className="px-3 py-1.5 border border-slate-300 rounded text-sm"
            />
            <button
              type="button"
              onClick={exportCsv}
              disabled={scopedRecords.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded bg-white hover:bg-slate-50 disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export CSV
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Student</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Audit Trail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {scopedRecords.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      No attendance records match the selected filters.
                    </td>
                  </tr>
                ) : (
                  scopedRecords.slice(0, 200).map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">{r.date}</td>
                      <td className="py-2.5 px-3">
                        <p className="font-medium text-slate-900">{r.studentName || r.studentId}</p>
                        <p className="text-[11px] font-mono text-slate-500">{r.studentNumber || '—'}</p>
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusText status={r.status} className="text-xs" />
                        {r.previousStatus && (
                          <p className="text-[11px] text-slate-500">
                            was {r.previousStatus}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">
                        <p>By {r.updatedByName || r.markedByName}</p>
                        {r.correctionReason && (
                          <p className="text-slate-500 italic">{r.correctionReason}</p>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {isPrincipal && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  aria-label="Filter report by section"
                  value={reportSectionFilter}
                  onChange={(e) => setReportSectionFilter(e.target.value)}
                  className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
                >
                  <option value="all">All Sections</option>
                  {uniqueSections.map((sec) => (
                    <option key={sec} value={sec}>{sec}</option>
                  ))}
                </select>
                <input
                  type="date"
                  value={filterDateFrom}
                  onChange={(e) => setFilterDateFrom(e.target.value)}
                  className="px-3 py-1.5 border border-slate-300 rounded text-sm"
                />
                <input
                  type="date"
                  value={filterDateTo}
                  onChange={(e) => setFilterDateTo(e.target.value)}
                  className="px-3 py-1.5 border border-slate-300 rounded text-sm"
                />
              </div>
              <button
                type="button"
                onClick={exportCsv}
                disabled={scopedRecords.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0F2A44] text-white rounded hover:bg-[#163A5F] disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Export CSV Report
              </button>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="py-2.5 px-3">Class</th>
                  <th className="py-2.5 px-3">Section</th>
                  <th className="py-2.5 px-3 text-right">Students</th>
                  <th className="py-2.5 px-3 text-right">Present</th>
                  <th className="py-2.5 px-3 text-right">Absent</th>
                  <th className="py-2.5 px-3 text-right">Excused</th>
                  <th className="py-2.5 px-3 text-right">Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {classReportRows.map((row) => (
                  <tr key={row.classId}>
                    <td className="py-2.5 px-3 font-medium text-slate-900">{row.className}</td>
                    <td className="py-2.5 px-3 text-slate-600">{row.sectionName}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{row.totalStudents}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-700">{row.present}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-red-700">{row.absent}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-amber-800">{row.excused}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-[#0F2A44]">
                      {row.attendancePercentage === null ? '—' : `${row.attendancePercentage}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
