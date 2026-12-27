import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  GraduationCap,
  Printer,
  TrendingUp,
} from 'lucide-react';
import type { SchoolDataset } from '../../types/smartreport';
import {
  formatClassFullLabel,
  formatSubjectDisplay,
} from '../../utils/academicEngine';
import {
  buildStudentHistorySummaries,
  compareClassLabels,
  getSharedSubjectOptions,
  type HistorySortMode,
  type StudentHistorySummaryRow,
} from '../../utils/academicHistory';
import { escapeCsvCell } from '../../utils/security';
import { StatusText } from '../StatusText';

export function StudentAcademicHistoryPanel({
  dataset,
  scopedClassIds,
  initialStudentId,
  historicalRecordsLoaded,
  onLoadHistoricalRecords,
}: {
  dataset: SchoolDataset;
  scopedClassIds?: string[];
  initialStudentId?: string;
  historicalRecordsLoaded?: boolean;
  onLoadHistoricalRecords?: () => Promise<void>;
}) {
  const isUnscopedPrincipalOrExam = !scopedClassIds;
  const triggeredHistoryLoadRef = useRef(false);

  useEffect(() => {
    if (historicalRecordsLoaded || !onLoadHistoricalRecords || triggeredHistoryLoadRef.current) {
      return;
    }
    triggeredHistoryLoadRef.current = true;
    void onLoadHistoricalRecords();
  }, [historicalRecordsLoaded, onLoadHistoricalRecords]);

  const availableClasses = useMemo(() => {
    const base = scopedClassIds
      ? dataset.classes.filter((c) => new Set(scopedClassIds).has(c.id))
      : dataset.classes;
    return [...base].sort((a, b) =>
      compareClassLabels(
        formatClassFullLabel(a.name, a.arm, a.departmentCode),
        formatClassFullLabel(b.name, b.arm, b.departmentCode)
      )
    );
  }, [dataset.classes, scopedClassIds]);

  const subjectOptions = useMemo(
    () => getSharedSubjectOptions(availableClasses, dataset.subjects),
    [availableClasses, dataset.subjects]
  );

  const generalSubjectOptions = useMemo(
    () => subjectOptions.filter((o) => o.isGeneralAcrossClasses),
    [subjectOptions]
  );
  const specificSubjectOptions = useMemo(
    () => subjectOptions.filter((o) => !o.isGeneralAcrossClasses),
    [subjectOptions]
  );

  const [classFilter, setClassFilter] = useState('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [sessionFilter, setSessionFilter] = useState('all');
  const [termFilter, setTermFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<HistorySortMode>('class_name');
  const [pageSize, setPageSize] = useState<number>(50);
  const [page, setPage] = useState(1);

  const [selectedStudentId, setSelectedStudentId] = useState<string>(() =>
    initialStudentId && initialStudentId !== 'all' ? initialStudentId : ''
  );

  const availableTerms = useMemo(
    () =>
      sessionFilter === 'all'
        ? dataset.terms
        : dataset.terms.filter((t) => t.sessionId === sessionFilter),
    [dataset.terms, sessionFilter]
  );

  const allSummaries = useMemo(
    () =>
      buildStudentHistorySummaries({
        students: dataset.students,
        classes: dataset.classes,
        subjects: dataset.subjects,
        sessions: dataset.sessions,
        terms: dataset.terms,
        reportCards: dataset.reportCards,
        assessments: dataset.assessments,
        scopedClassIds,
        classFilter,
        sessionFilter,
        termFilter,
        subjectFilter,
        search,
        sortMode: subjectFilter !== 'all' && sortMode === 'class_name' ? 'subject_score_desc' : sortMode,
      }),
    [
      dataset.students,
      dataset.classes,
      dataset.subjects,
      dataset.sessions,
      dataset.terms,
      dataset.reportCards,
      dataset.assessments,
      scopedClassIds,
      classFilter,
      sessionFilter,
      termFilter,
      subjectFilter,
      search,
      sortMode,
    ]
  );

  const activeSubjectMeta = useMemo(
    () => subjectOptions.find((o) => o.subject.id === subjectFilter) ?? null,
    [subjectOptions, subjectFilter]
  );

  const effectivePageSize = pageSize <= 0 ? Math.max(allSummaries.length, 1) : pageSize;
  const totalPages = Math.max(1, Math.ceil(allSummaries.length / effectivePageSize));
  const safePage = Math.min(page, totalPages);
  const pagedSummaries = useMemo(() => {
    const start = (safePage - 1) * effectivePageSize;
    return allSummaries.slice(start, start + effectivePageSize);
  }, [allSummaries, safePage, effectivePageSize]);

  const activeStudentRow: StudentHistorySummaryRow | null = useMemo(() => {
    if (!selectedStudentId) return null;
    // Allow viewing an initially passed student even outside current search filter
    const matchInCurrent = allSummaries.find((r) => r.student.id === selectedStudentId);
    if (matchInCurrent) return matchInCurrent;
    const allUnfiltered = buildStudentHistorySummaries({
      students: dataset.students,
      classes: dataset.classes,
      subjects: dataset.subjects,
      sessions: dataset.sessions,
      terms: dataset.terms,
      reportCards: dataset.reportCards,
      assessments: dataset.assessments,
      scopedClassIds,
    });
    return allUnfiltered.find((r) => r.student.id === selectedStudentId) ?? null;
  }, [
    selectedStudentId,
    allSummaries,
    dataset.students,
    dataset.classes,
    dataset.subjects,
    dataset.sessions,
    dataset.terms,
    dataset.reportCards,
    dataset.assessments,
    scopedClassIds,
  ]);

  const summaryMetrics = useMemo(() => {
    const classSet = new Set(allSummaries.map((r) => r.classId));
    const withHistory = allSummaries.filter((r) => r.termsRecorded > 0);
    const metricValues =
      subjectFilter !== 'all'
        ? allSummaries
            .map((r) => r.subjectLatestTotal ?? r.subjectAverage)
            .filter((v): v is number => v !== null)
        : allSummaries
            .map((r) => r.cumulativeAverage)
            .filter((v): v is number => v !== null);
    const meanValue =
      metricValues.length > 0
        ? Math.round((metricValues.reduce((s, v) => s + v, 0) / metricValues.length) * 100) / 100
        : null;
    return {
      totalStudents: allSummaries.length,
      classesCovered: classSet.size,
      recordedCount: withHistory.length,
      meanValue,
    };
  }, [allSummaries, subjectFilter]);

  const handleExportTableCsv = () => {
    const header =
      subjectFilter !== 'all'
        ? [
            'S/N',
            'Student ID',
            'Student Name',
            'Class',
            'Subject',
            'Terms Recorded',
            'Latest C.A',
            'Latest Exam',
            'Latest Total',
            'Grade',
            'Subject Avg',
            'Status',
          ]
        : [
            'S/N',
            'Student ID',
            'Student Name',
            'Class',
            'Terms Recorded',
            'Latest Term',
            'Latest Avg (%)',
            'Cumulative Avg (%)',
            'Best Avg (%)',
            'Issued Terms',
            'Status',
          ];

    const csvRows = [header.map(escapeCsvCell).join(',')];
    allSummaries.forEach((row, idx) => {
      const cells =
        subjectFilter !== 'all'
          ? [
              idx + 1,
              row.student.studentNumber,
              row.student.fullName,
              row.classLabel,
              activeSubjectMeta?.subject.name ?? '',
              row.subjectTermsCount,
              row.subjectLatestCa ?? '',
              row.subjectLatestExam ?? '',
              row.subjectLatestTotal ?? '',
              row.subjectLatestGrade,
              row.subjectAverage ?? '',
              row.latestStatus,
            ]
          : [
              idx + 1,
              row.student.studentNumber,
              row.student.fullName,
              row.classLabel,
              row.termsRecorded,
              row.latestTermLabel,
              row.latestAverage ?? '',
              row.cumulativeAverage ?? '',
              row.bestAverage ?? '',
              row.publishedCount,
              row.latestStatus,
            ];
      csvRows.push(cells.map(escapeCsvCell).join(','));
    });
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const tag = activeSubjectMeta ? `_${activeSubjectMeta.subject.code}` : '';
    a.download = `Student_Academic_History${tag}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportStudentCsv = (row: StudentHistorySummaryRow) => {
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
      'C.A',
      'Exam',
      'Total',
      'Grade',
      'Term Average (%)',
      'Status',
    ];
    const rows: string[] = [header.map(escapeCsvCell).join(',')];
    for (const term of row.termRecords) {
      for (const line of term.subjectLines) {
        rows.push(
          [
            row.student.studentNumber,
            row.student.fullName,
            term.sessionName,
            term.termName,
            term.className,
            line.code,
            line.name,
            line.ca1 ?? '',
            line.ca2 ?? '',
            line.combinedCa ?? '',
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
    a.download = `${row.student.fullName.replace(/[^a-zA-Z0-9]+/g, '_')}_Academic_History.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // --- INDIVIDUAL STUDENT TRANSCRIPT VIEW ---
  if (activeStudentRow) {
    return (
      <div className="space-y-6">
        <div className="no-print flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setSelectedStudentId('')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-900 hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Back to All Students ({allSummaries.length})
            </button>
            <h2 className="text-xl font-bold text-slate-950">Student Academic Transcript</h2>
            <p className="text-sm text-slate-600">
              Complete term-by-term academic history for {activeStudentRow.student.fullName}.
            </p>
          </div>
          {activeStudentRow.termRecords.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleExportStudentCsv(activeStudentRow)}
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

        <div className="print-timetable-sheet space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-lg bg-[#0F2A44]/10 text-[#0F2A44] flex items-center justify-center shrink-0">
                <GraduationCap className="w-6 h-6" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[#0F2A44]">
                  {activeStudentRow.student.fullName}
                </h3>
                <p className="text-xs text-slate-600 font-mono">
                  {activeStudentRow.student.studentNumber} · {activeStudentRow.classLabel} ·{' '}
                  {activeStudentRow.student.status}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Terms Recorded</div>
                <div className="text-lg font-bold font-mono text-slate-950">
                  {activeStudentRow.termsRecorded}
                </div>
              </div>
              <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Cumulative Avg</div>
                <div className="text-lg font-bold font-mono text-[#0F2A44]">
                  {activeStudentRow.cumulativeAverage !== null
                    ? `${activeStudentRow.cumulativeAverage}%`
                    : '—'}
                </div>
              </div>
              <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Best Term</div>
                <div className="text-lg font-bold font-mono text-emerald-700">
                  {activeStudentRow.bestAverage !== null ? `${activeStudentRow.bestAverage}%` : '—'}
                </div>
              </div>
              <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Issued</div>
                <div className="text-lg font-bold font-mono text-slate-950">
                  {activeStudentRow.publishedCount}
                </div>
              </div>
            </div>
          </div>

          {activeStudentRow.termRecords.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              No assessments or report card records have been recorded for{' '}
              {activeStudentRow.student.fullName} yet.
            </div>
          ) : (
            activeStudentRow.termRecords.map((term) => (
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
                    <StatusText status={term.status} className="text-xs" />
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
                        <th className="py-2.5 px-3 text-right">C.A</th>
                        <th className="py-2.5 px-3 text-right">EXAM</th>
                        <th className="py-2.5 px-3 text-right">TOTAL</th>
                        <th className="py-2.5 px-4 text-center">GRADE</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {term.subjectLines.map((line, idx) => (
                        <tr
                          key={`${term.key}-${line.code}-${line.name}`}
                          className="hover:bg-slate-50/70"
                        >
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
                          <td className="py-2 px-3 text-right font-mono text-xs font-semibold text-slate-800">
                            {line.combinedCa ?? '—'}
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
                        <strong className="text-slate-900">Class Master Remark:</strong>{' '}
                        {term.teacherRemark}
                      </p>
                    )}
                    {term.principalRemark && (
                      <p>
                        <strong className="text-slate-900">Principal Remark:</strong>{' '}
                        {term.principalRemark}
                      </p>
                    )}
                  </div>
                )}
              </section>
            ))
          )}
        </div>
      </div>
    );
  }

  // --- ALL STUDENTS / SHARED SUBJECT TABLE VIEW (DEFAULT) ---
  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Student Academic History</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {isUnscopedPrincipalOrExam
              ? 'View all students sorted by class, inspect any class, or compare overall student performance on shared/general subjects across all classes and sections.'
              : 'View academic history for students in your assigned classes, sorted by class and name.'}
          </p>
        </div>
        {allSummaries.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportTableCsv}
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
              Print Table
            </button>
          </div>
        )}
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Students Listed</p>
          <p className="text-2xl font-bold font-mono text-slate-950 mt-1">
            {summaryMetrics.totalStudents}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Classes Covered</p>
          <p className="text-2xl font-bold font-mono text-slate-950 mt-1">
            {summaryMetrics.classesCovered}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">With Academic History</p>
          <p className="text-2xl font-bold font-mono text-emerald-700 mt-1">
            {summaryMetrics.recordedCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">
            {activeSubjectMeta ? `${activeSubjectMeta.subject.code} Mean Score` : 'Overall Mean Average'}
          </p>
          <p className="text-2xl font-bold font-mono text-[#0F2A44] mt-1">
            {summaryMetrics.meanValue !== null
              ? `${summaryMetrics.meanValue}${subjectFilter === 'all' ? '%' : ''}`
              : '—'}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <div>
          <label htmlFor="hist-class" className="block text-xs font-semibold text-slate-600 mb-1">
            Class
          </label>
          <select
            id="hist-class"
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setPage(1);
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

        <div className="lg:col-span-2">
          <label htmlFor="hist-subject" className="block text-xs font-semibold text-slate-600 mb-1">
            Shared / General Subject View
          </label>
          <select
            id="hist-subject"
            value={subjectFilter}
            onChange={(e) => {
              const next = e.target.value;
              setSubjectFilter(next);
              if (next !== 'all') setSortMode('subject_score_desc');
              else if (sortMode === 'subject_score_desc') setSortMode('class_name');
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="all">All Subjects (Overall Student History)</option>
            {generalSubjectOptions.length > 0 && (
              <optgroup label="General / Shared Across Classes">
                {generalSubjectOptions.map((opt) => (
                  <option key={opt.subject.id} value={opt.subject.id}>
                    {opt.subject.code} — {opt.subject.name} ({opt.classCount} class{opt.classCount === 1 ? '' : 'es'})
                  </option>
                ))}
              </optgroup>
            )}
            {specificSubjectOptions.length > 0 && (
              <optgroup label="Other Subjects">
                {specificSubjectOptions.map((opt) => (
                  <option key={opt.subject.id} value={opt.subject.id}>
                    {opt.subject.code} — {opt.subject.name} ({opt.classCount} class{opt.classCount === 1 ? '' : 'es'})
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>

        <div>
          <label htmlFor="hist-session" className="block text-xs font-semibold text-slate-600 mb-1">
            Session
          </label>
          <select
            id="hist-session"
            value={sessionFilter}
            onChange={(e) => {
              setSessionFilter(e.target.value);
              setTermFilter('all');
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="all">All Sessions</option>
            {dataset.sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="hist-term" className="block text-xs font-semibold text-slate-600 mb-1">
            Term
          </label>
          <select
            id="hist-term"
            value={termFilter}
            onChange={(e) => {
              setTermFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="all">All Terms</option>
            {availableTerms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="hist-sort" className="block text-xs font-semibold text-slate-600 mb-1">
            Sort Order
          </label>
          <select
            id="hist-sort"
            value={sortMode}
            onChange={(e) => {
              setSortMode(e.target.value as HistorySortMode);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="class_name">Class → Student Name</option>
            <option value="class_avg_desc">Class → Highest Average</option>
            <option value="avg_desc">Overall Highest Average</option>
            {subjectFilter !== 'all' && (
              <option value="subject_score_desc">Highest Subject Score</option>
            )}
            <option value="name_asc">Student Name (A–Z)</option>
          </select>
        </div>

        <div className="sm:col-span-2 lg:col-span-4">
          <label htmlFor="hist-search" className="block text-xs font-semibold text-slate-600 mb-1">
            Search Students
          </label>
          <input
            id="hist-search"
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by student name, ID, or class..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </div>

        <div className="lg:col-span-2">
          <label htmlFor="hist-pagesize" className="block text-xs font-semibold text-slate-600 mb-1">
            Rows Shown Per Page
          </label>
          <select
            id="hist-pagesize"
            value={String(pageSize)}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="50">50 students per page</option>
            <option value="100">100 students per page</option>
            <option value="0">Show all students</option>
          </select>
        </div>
      </div>

      {/* Main Multi-Student Academic History Table */}
      <div className="print-timetable-sheet bg-white border border-slate-200 rounded-xl overflow-hidden">
        {allSummaries.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No students match the selected class, subject, or search filters.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600 uppercase">
                  {subjectFilter !== 'all' ? (
                    <tr>
                      <th className="py-3 px-4 w-12">S/N</th>
                      <th className="py-3 px-4">STUDENT</th>
                      <th className="py-3 px-4">CLASS</th>
                      <th className="py-3 px-4">SUBJECT</th>
                      <th className="py-3 px-3 text-right">TERMS</th>
                      <th className="py-3 px-3 text-right">C.A</th>
                      <th className="py-3 px-3 text-right">EXAM</th>
                      <th className="py-3 px-3 text-right">TOTAL</th>
                      <th className="py-3 px-3 text-center">GRADE</th>
                      <th className="py-3 px-3 text-right">AVG</th>
                      <th className="no-print py-3 px-4 text-right">ACTION</th>
                    </tr>
                  ) : (
                    <tr>
                      <th className="py-3 px-4 w-12">S/N</th>
                      <th className="py-3 px-4">STUDENT</th>
                      <th className="py-3 px-4">CLASS</th>
                      <th className="py-3 px-3 text-right">TERMS</th>
                      <th className="py-3 px-4">LATEST TERM</th>
                      <th className="py-3 px-3 text-right">LATEST AVG</th>
                      <th className="py-3 px-3 text-right">CUM. AVG</th>
                      <th className="py-3 px-3 text-right">BEST AVG</th>
                      <th className="py-3 px-4">STATUS</th>
                      <th className="no-print py-3 px-4 text-right">ACTION</th>
                    </tr>
                  )}
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {pagedSummaries.map((row, idx) => {
                    const serial = (safePage - 1) * effectivePageSize + idx + 1;
                    return (
                      <tr key={row.student.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-500">{serial}</td>
                        <td className="py-2.5 px-4">
                          <p className="font-semibold text-slate-900">{row.student.fullName}</p>
                          <p className="font-mono text-xs text-slate-500">{row.student.studentNumber}</p>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                          {row.classLabel}
                        </td>
                        {subjectFilter !== 'all' ? (
                          <>
                            <td className="py-2.5 px-4 text-xs font-medium text-slate-800 whitespace-nowrap">
                              {activeSubjectMeta
                                ? `${activeSubjectMeta.subject.code} — ${activeSubjectMeta.subject.name}`
                                : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-700">
                              {row.subjectTermsCount}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-700">
                              {row.subjectLatestCa ?? '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-700">
                              {row.subjectLatestExam ?? '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-xs font-bold text-[#0F2A44]">
                              {row.subjectLatestTotal ?? '—'}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono text-xs font-bold text-slate-900">
                              {row.subjectLatestGrade}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-700">
                              {row.subjectAverage ?? '—'}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-700">
                              {row.termsRecorded}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                              {row.latestTermLabel}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-700">
                              {row.latestAverage !== null ? `${row.latestAverage}%` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-xs font-bold text-[#0F2A44]">
                              {row.cumulativeAverage !== null ? `${row.cumulativeAverage}%` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-xs text-emerald-700">
                              {row.bestAverage !== null ? `${row.bestAverage}%` : '—'}
                            </td>
                            <td className="py-2.5 px-4 text-xs">
                              <StatusText status={row.latestStatus} className="text-xs" />
                            </td>
                          </>
                        )}
                        <td className="no-print py-2.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedStudentId(row.student.id)}
                            className="text-xs font-semibold text-blue-900 hover:underline"
                          >
                            View History
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination bar */}
            <div className="no-print px-4 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                Showing{' '}
                <strong className="text-slate-900">
                  {(safePage - 1) * effectivePageSize + 1}–
                  {Math.min(safePage * effectivePageSize, allSummaries.length)}
                </strong>{' '}
                of <strong className="text-slate-900">{allSummaries.length}</strong> student(s)
              </span>
              {totalPages > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1 rounded border border-slate-300 bg-white font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span className="font-mono">
                    Page {safePage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-3 py-1 rounded border border-slate-300 bg-white font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
