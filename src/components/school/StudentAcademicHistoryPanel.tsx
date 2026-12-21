import React, { useMemo, useState } from 'react';
import { Download, GraduationCap, Printer, TrendingUp } from 'lucide-react';
import type { SchoolDataset } from '../../types/smartreport';
import {
  formatClassFullLabel,
  formatSubjectDisplay,
  sortReportCardLines,
  sortSubjectsByPriority,
} from '../../utils/academicEngine';
import { escapeCsvCell } from '../../utils/security';

export function StudentAcademicHistoryPanel({
  dataset,
  scopedClassIds,
  initialStudentId,
}: {
  dataset: SchoolDataset;
  scopedClassIds?: string[];
  initialStudentId?: string;
}) {
  const availableClasses = useMemo(() => {
    if (!scopedClassIds) return dataset.classes;
    const allowed = new Set(scopedClassIds);
    return dataset.classes.filter((c) => allowed.has(c.id));
  }, [dataset.classes, scopedClassIds]);

  const availableStudents = useMemo(() => {
    const allowedClassIds = scopedClassIds ? new Set(scopedClassIds) : null;
    return dataset.students
      .filter((s) => !allowedClassIds || allowedClassIds.has(s.classId))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [dataset.students, scopedClassIds]);

  const [classFilter, setClassFilter] = useState('all');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => {
    if (initialStudentId && initialStudentId !== 'all') {
      return initialStudentId;
    }
    return '';
  });

  const filteredStudents = useMemo(() => {
    if (classFilter === 'all') return availableStudents;
    return availableStudents.filter((s) => s.classId === classFilter);
  }, [availableStudents, classFilter]);

  const activeStudent = useMemo(() => {
    if (selectedStudentId) {
      return availableStudents.find((s) => s.id === selectedStudentId) ?? filteredStudents[0] ?? null;
    }
    return filteredStudents[0] ?? null;
  }, [selectedStudentId, availableStudents, filteredStudents]);

  const sessionMap = useMemo(
    () => new Map(dataset.sessions.map((s) => [s.id, s])),
    [dataset.sessions]
  );
  const termMap = useMemo(
    () => new Map(dataset.terms.map((t) => [t.id, t])),
    [dataset.terms]
  );
  const classMap = useMemo(
    () => new Map(dataset.classes.map((c) => [c.id, c])),
    [dataset.classes]
  );
  const subjectMap = useMemo(
    () => new Map(dataset.subjects.map((s) => [s.id, s])),
    [dataset.subjects]
  );

  // Build longitudinal term-by-term records from published/generated report cards AND recorded assessments
  const termRecords = useMemo(() => {
    if (!activeStudent) return [];

    const byKey = new Map<
      string,
      {
        key: string;
        sessionId: string;
        termId: string;
        sessionName: string;
        termName: string;
        className: string;
        average: number | null;
        aggregate: number | null;
        positionDisplay: string;
        status: string;
        teacherRemark: string;
        principalRemark: string;
        subjectLines: Array<{
          code: string;
          name: string;
          ca1: number | null;
          ca2: number | null;
          exam: number | null;
          total: number | null;
          grade: string;
        }>;
      }
    >();

    // Prefer finalized report card snapshots for each session/term
    const studentCards = dataset.reportCards
      .filter((rc) => rc.studentId === activeStudent.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    for (const rc of studentCards) {
      const key = `${rc.sessionId}__${rc.termId}`;
      if (byKey.has(key)) continue;
      byKey.set(key, {
        key,
        sessionId: rc.sessionId,
        termId: rc.termId,
        sessionName: rc.sessionName || sessionMap.get(rc.sessionId)?.name || 'Session',
        termName: rc.termName || termMap.get(rc.termId)?.name || 'Term',
        className: rc.className,
        average: rc.average,
        aggregate: rc.aggregate,
        positionDisplay: rc.positionDisplay,
        status: rc.status,
        teacherRemark: rc.teacherRemark,
        principalRemark: rc.principalRemark,
        subjectLines: sortReportCardLines(rc.subjects, dataset.subjects).map((line) => ({
          code: line.subjectCode,
          name: line.subjectName,
          ca1: line.ca1,
          ca2: line.ca2,
          exam: line.exam,
          total: line.totalScore,
          grade: line.grade,
        })),
      });
    }

    // Also include terms that have assessments recorded even if no report card snapshot exists yet
    const assessmentGroups = new Map<string, typeof dataset.assessments>();
    for (const a of dataset.assessments) {
      if (a.studentId !== activeStudent.id) continue;
      const key = `${a.sessionId}__${a.termId}`;
      if (byKey.has(key)) continue;
      const list = assessmentGroups.get(key) ?? [];
      list.push(a);
      assessmentGroups.set(key, list);
    }

    for (const [key, list] of assessmentGroups.entries()) {
      const first = list[0];
      const cls = classMap.get(first.classId);
      const totals = list.map((x) => x.totalScore).filter((v): v is number => v !== null);
      const aggregate = totals.length
        ? Math.round(totals.reduce((s, v) => s + v, 0) * 100) / 100
        : null;
      const average = totals.length
        ? Math.round((aggregate! / totals.length) * 100) / 100
        : null;

      byKey.set(key, {
        key,
        sessionId: first.sessionId,
        termId: first.termId,
        sessionName: sessionMap.get(first.sessionId)?.name || 'Session',
        termName: termMap.get(first.termId)?.name || 'Term',
        className: cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : 'Class',
        average,
        aggregate,
        positionDisplay: '—',
        status: first.status,
        teacherRemark: '',
        principalRemark: '',
        subjectLines: sortSubjectsByPriority(
          list.map((item) => {
            const sub = subjectMap.get(item.subjectId);
            return {
              code: sub?.code ?? 'SUB',
              name: sub?.name ?? 'Subject',
              isCore: sub?.isCore,
              sortOrder: sub?.sortOrder,
              ca1: item.ca1,
              ca2: item.ca2,
              exam: item.exam,
              total: item.totalScore,
              grade: item.grade ?? '—',
            };
          })
        ),
      });
    }

    return [...byKey.values()].sort((a, b) =>
      `${b.sessionName} ${b.termName}`.localeCompare(`${a.sessionName} ${a.termName}`)
    );
  }, [activeStudent, dataset.reportCards, dataset.assessments, dataset.subjects, sessionMap, termMap, classMap, subjectMap]);

  const cumulativeMetrics = useMemo(() => {
    const withAvg = termRecords.filter((t) => t.average !== null) as Array<
      (typeof termRecords)[number] & { average: number }
    >;
    const overallAvg = withAvg.length
      ? Math.round((withAvg.reduce((s, t) => s + t.average, 0) / withAvg.length) * 100) / 100
      : null;
    const highestAvg = withAvg.length
      ? Math.max(...withAvg.map((t) => t.average))
      : null;
    const publishedCount = termRecords.filter((t) => t.status === 'Published').length;
    return {
      termsRecorded: termRecords.length,
      overallAvg,
      highestAvg,
      publishedCount,
    };
  }, [termRecords]);

  const handleExportCsv = () => {
    if (!activeStudent) return;
    const header = [
      'Student ID',
      'Student Name',
      'Session',
      'Term',
      'Class',
      'Subject Code',
      'Subject Name',
      'CA 1',
      'CA 2',
      'Exam',
      'Total',
      'Grade',
      'Term Average (%)',
      'Status',
    ];
    const rows: string[] = [header.map(escapeCsvCell).join(',')];
    for (const term of termRecords) {
      for (const line of term.subjectLines) {
        rows.push(
          [
            activeStudent.studentNumber,
            activeStudent.fullName,
            term.sessionName,
            term.termName,
            term.className,
            line.code,
            line.name,
            line.ca1 ?? '',
            line.ca2 ?? '',
            line.exam ?? '',
            line.total ?? '',
            line.grade,
            term.average ?? '',
            term.status,
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }
    }
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeStudent.fullName.replace(/[^a-zA-Z0-9]+/g, '_')}_Academic_History.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Student Academic History</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Longitudinal term-by-term academic transcript, cumulative average trends, and subject performance history across sessions.
          </p>
        </div>
        {activeStudent && termRecords.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2A44] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163A5F]"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              Print Summary
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3">
        <div className="min-w-[200px]">
          <label htmlFor="hist-class" className="block text-xs font-semibold text-slate-600 mb-1">
            Filter Class
          </label>
          <select
            id="hist-class"
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setSelectedStudentId('');
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="all">{scopedClassIds ? 'All Assigned Classes' : 'All Classes'}</option>
            {availableClasses.map((c) => (
              <option key={c.id} value={c.id}>
                {formatClassFullLabel(c.name, c.arm, c.departmentCode)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex-1 min-w-[240px]">
          <label htmlFor="hist-student" className="block text-xs font-semibold text-slate-600 mb-1">
            Select Student
          </label>
          <select
            id="hist-student"
            value={activeStudent?.id ?? ''}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {filteredStudents.length === 0 ? (
              <option value="">No students available</option>
            ) : (
              filteredStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({s.studentNumber})
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      {!activeStudent ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Select a student to view their cumulative academic history across terms and sessions.
        </div>
      ) : (
        <div className="print-timetable-sheet space-y-5">
          {/* Student Banner */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-lg bg-[#0F2A44]/10 text-[#0F2A44] flex items-center justify-center shrink-0">
                <GraduationCap className="w-6 h-6" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[#0F2A44]">{activeStudent.fullName}</h3>
                <p className="text-xs text-slate-600 font-mono">
                  {activeStudent.studentNumber} ·{' '}
                  {classMap.get(activeStudent.classId)
                    ? formatClassFullLabel(
                        classMap.get(activeStudent.classId)!.name,
                        classMap.get(activeStudent.classId)!.arm,
                        classMap.get(activeStudent.classId)!.departmentCode
                      )
                    : 'Unassigned'}{' '}
                  · {activeStudent.status}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Terms Recorded</div>
                <div className="text-lg font-bold font-mono text-slate-950">
                  {cumulativeMetrics.termsRecorded}
                </div>
              </div>
              <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Cumulative Avg</div>
                <div className="text-lg font-bold font-mono text-[#0F2A44]">
                  {cumulativeMetrics.overallAvg !== null ? `${cumulativeMetrics.overallAvg}%` : '—'}
                </div>
              </div>
              <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Best Term</div>
                <div className="text-lg font-bold font-mono text-emerald-700">
                  {cumulativeMetrics.highestAvg !== null ? `${cumulativeMetrics.highestAvg}%` : '—'}
                </div>
              </div>
              <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Published</div>
                <div className="text-lg font-bold font-mono text-slate-950">
                  {cumulativeMetrics.publishedCount}
                </div>
              </div>
            </div>
          </div>

          {termRecords.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              No assessments or report card records have been recorded for {activeStudent.fullName} yet.
            </div>
          ) : (
            termRecords.map((term) => (
              <section
                key={term.key}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm"
              >
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-[#0F2A44]" aria-hidden="true" />
                    <h4 className="text-sm font-bold text-[#0F2A44]">
                      {term.sessionName} — {term.termName}
                    </h4>
                    <span className="text-xs text-slate-500">({term.className})</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
                    <span className="text-slate-700">
                      Aggregate: <strong>{term.aggregate ?? '—'}</strong>
                    </span>
                    <span className="text-[#0F2A44]">
                      Average: <strong>{term.average !== null ? `${term.average}%` : '—'}</strong>
                    </span>
                    <span className="text-slate-700">
                      Position: <strong>{term.positionDisplay}</strong>
                    </span>
                    <span className="font-sans font-semibold text-emerald-700">{term.status}</span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="bg-white border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                        <th className="py-2.5 px-3 w-12">S/N</th>
                        <th className="py-2.5 px-4">SUBJECT</th>
                        <th className="py-2.5 px-3 text-right">CA 1</th>
                        <th className="py-2.5 px-3 text-right">CA 2</th>
                        <th className="py-2.5 px-3 text-right">EXAM</th>
                        <th className="py-2.5 px-3 text-right">TOTAL</th>
                        <th className="py-2.5 px-4 text-center">GRADE</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {term.subjectLines.map((line, idx) => (
                        <tr key={`${term.key}-${line.code}-${line.name}`} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 font-mono text-xs text-slate-500">{idx + 1}</td>
                          <td className="py-2 px-4 font-medium text-slate-800">
                            {formatSubjectDisplay(line.code, line.name)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-xs text-slate-600">
                            {line.ca1 ?? '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-xs text-slate-600">
                            {line.ca2 ?? '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-xs text-slate-600">
                            {line.exam ?? '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-xs font-semibold text-[#0F2A44]">
                            {line.total ?? '—'}
                          </td>
                          <td className="py-2 px-4 text-center font-mono text-xs font-bold text-slate-800">
                            {line.grade}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {(term.teacherRemark || term.principalRemark) && (
                  <div className="px-5 py-3 bg-slate-50/60 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-700">
                    {term.teacherRemark && (
                      <p>
                        <strong className="text-slate-900">Class Master Remark:</strong> {term.teacherRemark}
                      </p>
                    )}
                    {term.principalRemark && (
                      <p>
                        <strong className="text-slate-900">Principal Remark:</strong> {term.principalRemark}
                      </p>
                    )}
                  </div>
                )}
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
}
