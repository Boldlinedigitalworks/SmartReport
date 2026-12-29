import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  Filter,
  Loader2,
  Lock,
  Pencil,
  RotateCcw,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  SchoolDataset,
  Student,
} from '../../types/smartreport';
import {
  findDuplicateStudentsInClass,
} from '../../utils/academicEngine';
import { formatClassHierarchyLabel } from '../../utils/academicStructure';
import {
  buildMasterRegistryCsv,
  DEFAULT_STUDENT_REGISTRY_FILTERS,
  filterAndSortMasterRegistry,
  getRegistryFilterOptions,
  resolveAdmissionClassLabel,
  resolveAdmissionSectionLabel,
  resolveAdmissionSessionLabel,
  type StudentRegistryFilters,
  type StudentRegistrySortKey,
} from '../../utils/studentRegistry';
import { formatPersonName } from '../../utils/formatting';
import { ActionNotice } from '../ActionNotice';
import { StatusText } from '../StatusText';

export function MasterStudentsRegistry({
  dataset,
  canManage,
  totalSchoolStudents,
  loadedClassIds,
  loadingClassId,
  onLoadClassData,
  onLoadFullRegistry,
  onSaveStudent,
  onViewStudentHistory,
  onOpenPromotion,
}: {
  dataset: SchoolDataset;
  canManage: boolean;
  totalSchoolStudents?: number | null;
  loadedClassIds?: string[];
  loadingClassId?: string | null;
  onLoadClassData?: (classId: string, options?: { force?: boolean }) => Promise<void>;
  onLoadFullRegistry?: (options: {
    onProgress: (loaded: number) => void;
    shouldCancel: () => boolean;
  }) => Promise<{ loaded: number; cancelled: boolean; truncated: boolean } | null>;
  onSaveStudent: (student: Student) => void;
  onViewStudentHistory: (studentId: string) => void;
  onOpenPromotion?: () => void;
}) {
  const [filters, setFilters] = useState<StudentRegistryFilters>(
    DEFAULT_STUDENT_REGISTRY_FILTERS
  );
  const [sortBy, setSortBy] = useState<StudentRegistrySortKey>('name');
  const [page, setPage] = useState(0);
  const pageSize = 25;

  const [showFilters, setShowFilters] = useState(true);
  const [loadingFull, setLoadingFull] = useState(false);
  const [fullLoadCount, setFullLoadCount] = useState(0);
  const cancelFullLoadRef = useRef(false);

  const [profileStudentId, setProfileStudentId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [isEditingName, setIsEditingName] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const classLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of dataset.classes) {
      map.set(c.id, formatClassHierarchyLabel(c, dataset.departments));
    }
    return map;
  }, [dataset.classes, dataset.departments]);

  const filterOptions = useMemo(
    () =>
      getRegistryFilterOptions(
        dataset.students,
        dataset.classes,
        dataset.departments,
        dataset.sessions
      ),
    [dataset.students, dataset.classes, dataset.departments, dataset.sessions]
  );

  const filtered = useMemo(
    () =>
      filterAndSortMasterRegistry(
        dataset.students,
        filters,
        sortBy,
        dataset.classes,
        dataset.sessions,
        dataset.departments
      ),
    [dataset.students, filters, sortBy, dataset.classes, dataset.sessions, dataset.departments]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const paged = filtered.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const isPartialRegistry =
    typeof totalSchoolStudents === 'number' &&
    totalSchoolStudents > dataset.students.length;

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (filters.sectionId !== 'all') n += 1;
    if (filters.classLevel !== 'all') n += 1;
    if (filters.streamArm !== 'all') n += 1;
    if (filters.currentClassId !== 'all') n += 1;
    if (filters.admissionClassId !== 'all') n += 1;
    if (filters.admissionSectionCode !== 'all') n += 1;
    if (filters.admissionYear !== 'all') n += 1;
    if (filters.admissionSession !== 'all') n += 1;
    if (filters.gender !== 'all') n += 1;
    if (filters.status !== 'all') n += 1;
    if (filters.search.trim()) n += 1;
    return n;
  }, [filters]);

  const profileStudent = useMemo(
    () => dataset.students.find((s) => s.id === profileStudentId) ?? null,
    [dataset.students, profileStudentId]
  );

  const updateFilter = <K extends keyof StudentRegistryFilters>(
    key: K,
    value: StudentRegistryFilters[K]
  ) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(0);
    if (
      key === 'currentClassId' &&
      typeof value === 'string' &&
      value !== 'all' &&
      onLoadClassData &&
      !loadedClassIds?.includes(value)
    ) {
      void onLoadClassData(value);
    }
  };

  const handleResetFilters = () => {
    setFilters(DEFAULT_STUDENT_REGISTRY_FILTERS);
    setPage(0);
  };

  const handleLoadFull = async () => {
    if (!onLoadFullRegistry || loadingFull) return;
    setError('');
    setFeedback('');
    cancelFullLoadRef.current = false;
    setLoadingFull(true);
    setFullLoadCount(0);
    try {
      const res = await onLoadFullRegistry({
        onProgress: (loaded) => setFullLoadCount(loaded),
        shouldCancel: () => cancelFullLoadRef.current,
      });
      if (!res) return;
      if (res.cancelled) {
        setFeedback(`Stopped loading after ${res.loaded.toLocaleString()} student records.`);
      } else if (res.truncated) {
        setFeedback(
          `Loaded ${res.loaded.toLocaleString()} student records (reached safety cap). Use class filters for targeted lookup.`
        );
      } else {
        setFeedback(`Loaded complete school-wide registry (${res.loaded.toLocaleString()} students).`);
      }
    } catch {
      setError('Could not load the full school registry. Check your connection and try again.');
    } finally {
      setLoadingFull(false);
    }
  };

  const handleExportCsv = () => {
    setError('');
    if (filtered.length === 0) {
      setError('No student records match the current filter to export.');
      return;
    }
    const csv = buildMasterRegistryCsv(
      filtered,
      dataset.classes,
      dataset.departments,
      dataset.sessions
    );
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const code = (dataset.school.code || 'SCHOOL').replace(/[^A-Z0-9_-]/gi, '');
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `${code}-Master-Students-Registry-${dateStamp}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setFeedback(`Exported ${filtered.length.toLocaleString()} student record(s) to CSV.`);
  };

  const handleOpenProfile = (stu: Student) => {
    setProfileStudentId(stu.id);
    setEditingName(stu.fullName);
    setIsEditingName(false);
    setError('');
  };

  const handleSaveProfileRename = () => {
    if (!profileStudent || !canManage) return;
    const formatted = formatPersonName(editingName);
    if (!formatted.trim()) {
      setError('Enter a valid student full name before saving.');
      return;
    }
    if (formatted === profileStudent.fullName) {
      setIsEditingName(false);
      return;
    }
    const dups = findDuplicateStudentsInClass(
      dataset.students,
      profileStudent.classId,
      formatted,
      profileStudent.id
    );
    if (dups.length > 0) {
      setError(
        `Warning: "${formatted}" already exists in ${classLabelById.get(profileStudent.classId) ?? 'this class'} (${dups.map((d) => d.studentNumber).join(', ')}). Update cancelled to avoid accidental duplicate renaming.`
      );
      return;
    }
    onSaveStudent({
      ...profileStudent,
      fullName: formatted,
      updatedAt: new Date().toISOString(),
    });
    setIsEditingName(false);
    setFeedback(
      `Updated student name for permanent ID ${profileStudent.studentNumber} (ID and admission metadata preserved).`
    );
  };

  const handleUpdateProfileStatus = (status: Student['status']) => {
    if (!profileStudent || !canManage) return;
    onSaveStudent({
      ...profileStudent,
      status,
      updatedAt: new Date().toISOString(),
    });
    setFeedback(`Updated status for ${profileStudent.studentNumber} to ${status}.`);
  };

  const formatTimestamp = (iso?: string): string => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="space-y-4">
      <ActionNotice message={error} kind="error" duration="6s" onDismiss={() => setError('')} />
      <ActionNotice message={feedback} kind="success" duration="4s" onDismiss={() => setFeedback('')} />

      {/* Large-school explicit full registry loader */}
      {isPartialRegistry && (
        <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs text-blue-950">
          <div className="space-y-0.5 max-w-2xl">
            <p className="font-semibold text-sm text-blue-950">
              Showing {dataset.students.length.toLocaleString()} of{' '}
              {totalSchoolStudents!.toLocaleString()} total students
            </p>
            <p className="text-blue-900/90 leading-relaxed">
              Daily login loads a bounded subset to conserve your Firebase daily read quota.
              Load the full school-wide registry on demand (uses roughly{' '}
              <strong>~{totalSchoolStudents!.toLocaleString()} reads</strong>, about{' '}
              <strong>
                {Math.min(100, Math.round((totalSchoolStudents! / 50000) * 1000) / 10)}%
              </strong>{' '}
              of the daily Spark limit) when you need school-wide cross-class filtering or export.
            </p>
          </div>
          {onLoadFullRegistry && (
            <div className="flex items-center gap-2 shrink-0">
              {loadingFull ? (
                <>
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs text-blue-900">
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    Loaded {fullLoadCount.toLocaleString()}...
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      cancelFullLoadRef.current = true;
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-white border border-blue-300 text-blue-900 rounded hover:bg-blue-100"
                  >
                    Stop
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleLoadFull()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-blue-900 text-white rounded-md hover:bg-blue-800 whitespace-nowrap"
                >
                  Load Full Registry ({totalSchoolStudents!.toLocaleString()})
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Search & action bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={filters.search}
              onChange={(e) => updateFilter('search', e.target.value)}
              placeholder="Search student name or permanent Student ID..."
              aria-label="Search master students registry"
              className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-md text-sm bg-white"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Sort master students registry"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as StudentRegistrySortKey);
                setPage(0);
              }}
              className="px-3 py-2 border border-slate-300 rounded-md text-xs font-medium bg-white text-slate-800"
            >
              <option value="name">Sort: Student Name (A–Z)</option>
              <option value="id">Sort: Student ID</option>
              <option value="current_class">Sort: Current Class</option>
              <option value="admission_year_desc">Sort: Admission Year (Newest)</option>
              <option value="admission_year_asc">Sort: Admission Year (Oldest)</option>
              <option value="admission_section">Sort: Admission Section</option>
            </select>

            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50"
            >
              <Filter className="w-3.5 h-3.5" aria-hidden="true" />
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </button>

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset
              </button>
            )}

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-md hover:bg-emerald-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export CSV
            </button>

            {onOpenPromotion && canManage && (
              <button
                type="button"
                onClick={onOpenPromotion}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-blue-900 text-white rounded-md hover:bg-blue-800 whitespace-nowrap"
              >
                <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Bulk Promote
              </button>
            )}
          </div>
        </div>

        {/* Combined Filters (including Section, Class Level & Arm) */}
        {showFilters && (
          <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <div>
              <label htmlFor="mr-current-section" className="block text-[11px] font-medium text-slate-600 mb-1">
                Section / Department
              </label>
              <select
                id="mr-current-section"
                value={filters.sectionId}
                onChange={(e) => updateFilter('sectionId', e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              >
                <option value="all">All Sections</option>
                {filterOptions.sections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="mr-class-level" className="block text-[11px] font-medium text-slate-600 mb-1">
                Class Level
              </label>
              <select
                id="mr-class-level"
                value={filters.classLevel}
                onChange={(e) => updateFilter('classLevel', e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              >
                <option value="all">All Levels</option>
                {filterOptions.classLevels.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="mr-stream-arm" className="block text-[11px] font-medium text-slate-600 mb-1">
                Arm / Stream
              </label>
              <select
                id="mr-stream-arm"
                value={filters.streamArm}
                onChange={(e) => updateFilter('streamArm', e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              >
                <option value="all">All Arms</option>
                {filterOptions.streamArms.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
                <option value="none">No Arm</option>
              </select>
            </div>

            <div>
              <label htmlFor="mr-current-class" className="block text-[11px] font-medium text-slate-600 mb-1">
                Current Class
              </label>
              <select
                id="mr-current-class"
                value={filters.currentClassId}
                onChange={(e) => updateFilter('currentClassId', e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              >
                <option value="all">All Classes</option>
                {dataset.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatClassHierarchyLabel(c, dataset.departments)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="mr-adm-class" className="block text-[11px] font-medium text-slate-600 mb-1">
                Admission Class
              </label>
              <select
                id="mr-adm-class"
                value={filters.admissionClassId}
                onChange={(e) => updateFilter('admissionClassId', e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              >
                <option value="all">All Admission Classes</option>
                {filterOptions.admissionClasses.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
                {filterOptions.hasUnrecordedAdmission && (
                  <option value="unrecorded">Legacy / Unrecorded</option>
                )}
              </select>
            </div>

            <div>
              <label htmlFor="mr-adm-section" className="block text-[11px] font-medium text-slate-600 mb-1">
                Admission Section
              </label>
              <select
                id="mr-adm-section"
                value={filters.admissionSectionCode}
                onChange={(e) => updateFilter('admissionSectionCode', e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              >
                <option value="all">All Sections</option>
                {filterOptions.admissionSections.map((sec) => (
                  <option key={sec.code} value={sec.code}>
                    {sec.label}
                  </option>
                ))}
                {filterOptions.hasUnrecordedAdmission && (
                  <option value="unrecorded">Legacy / Unrecorded</option>
                )}
              </select>
            </div>

            <div>
              <label htmlFor="mr-adm-year" className="block text-[11px] font-medium text-slate-600 mb-1">
                Admission Year
              </label>
              <select
                id="mr-adm-year"
                value={filters.admissionYear}
                onChange={(e) => updateFilter('admissionYear', e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              >
                <option value="all">All Years</option>
                {filterOptions.admissionYears.map((yr) => (
                  <option key={yr} value={String(yr)}>
                    {yr}
                  </option>
                ))}
                {filterOptions.hasUnrecordedAdmission && (
                  <option value="unrecorded">Legacy / Unrecorded</option>
                )}
              </select>
            </div>

            <div>
              <label htmlFor="mr-adm-session" className="block text-[11px] font-medium text-slate-600 mb-1">
                Admission Session
              </label>
              <select
                id="mr-adm-session"
                value={filters.admissionSession}
                onChange={(e) => updateFilter('admissionSession', e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              >
                <option value="all">All Sessions</option>
                {filterOptions.admissionSessions.map((ses) => (
                  <option key={ses} value={ses}>
                    {ses}
                  </option>
                ))}
                {filterOptions.hasUnrecordedAdmission && (
                  <option value="unrecorded">Legacy / Unrecorded</option>
                )}
              </select>
            </div>

            <div>
              <label htmlFor="mr-gender" className="block text-[11px] font-medium text-slate-600 mb-1">
                Gender
              </label>
              <select
                id="mr-gender"
                value={filters.gender}
                onChange={(e) => updateFilter('gender', e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              >
                <option value="all">All Genders</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
                <option value="Not specified">Not specified</option>
              </select>
            </div>

            <div>
              <label htmlFor="mr-status" className="block text-[11px] font-medium text-slate-600 mb-1">
                Status
              </label>
              <select
                id="mr-status"
                value={filters.status}
                onChange={(e) => updateFilter('status', e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              >
                <option value="all">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Transferred">Transferred</option>
                <option value="Graduated">Graduated</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 font-mono tabular-nums pt-1">
          <span>
            {filtered.length.toLocaleString()} matching record{filtered.length === 1 ? '' : 's'}
            {isPartialRegistry
              ? ` (from ${dataset.students.length.toLocaleString()} loaded of ${totalSchoolStudents!.toLocaleString()} total)`
              : ` · ${dataset.students.length.toLocaleString()} total`}
          </span>
          <span className="flex items-center gap-2">
            {loadingClassId && (
              <span className="inline-flex items-center gap-1 text-blue-800">
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                Loading class...
              </span>
            )}
            Page {safePage + 1} of {totalPages}
          </span>
        </div>
      </div>

      {/* Desktop/Tablet 10-column table */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-left font-semibold text-slate-700">
            <tr>
              <th className="py-3 px-3 w-12">S/N</th>
              <th className="py-3 px-3 whitespace-nowrap">Student ID</th>
              <th className="py-3 px-3">Student Name</th>
              <th className="py-3 px-3">Gender</th>
              <th className="py-3 px-3">Adm. Section</th>
              <th className="py-3 px-3">Adm. Class</th>
              <th className="py-3 px-3">Current Class</th>
              <th className="py-3 px-3 whitespace-nowrap">Adm. Year</th>
              <th className="py-3 px-3">Adm. Session</th>
              <th className="py-3 px-3">Status</th>
              <th className="py-3 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {paged.length === 0 ? (
              <tr>
                <td colSpan={11} className="py-10 text-center text-slate-500 text-sm">
                  No students match the selected filters and search term.
                </td>
              </tr>
            ) : (
              paged.map((stu, idx) => (
                <tr key={stu.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-mono text-slate-500">
                    {safePage * pageSize + idx + 1}
                  </td>
                  <td className="py-2.5 px-3 font-mono font-semibold text-blue-950 whitespace-nowrap">
                    {stu.studentNumber}
                  </td>
                  <td className="py-2.5 px-3 font-medium text-slate-900">
                    {stu.fullName}
                  </td>
                  <td className="py-2.5 px-3 text-slate-700">{stu.gender}</td>
                  <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                    {stu.admissionSectionCode ? (
                      <span className="font-mono font-medium text-slate-900">
                        {stu.admissionSectionCode}
                      </span>
                    ) : (
                      <span className="text-slate-400">Legacy</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-slate-700">
                    {stu.admissionClassName || stu.admissionClassId
                      ? resolveAdmissionClassLabel(stu, dataset.classes, dataset.departments)
                      : <span className="text-slate-400">Legacy</span>}
                  </td>
                  <td className="py-2.5 px-3 font-medium text-slate-900">
                    {classLabelById.get(stu.classId) ?? 'Unassigned'}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-700">
                    {stu.admissionYear ?? <span className="text-slate-400">—</span>}
                  </td>
                  <td className="py-2.5 px-3 text-slate-700">
                    {stu.admissionSessionName || stu.admissionSessionId
                      ? resolveAdmissionSessionLabel(stu, dataset.sessions)
                      : <span className="text-slate-400">—</span>}
                  </td>
                  <td className="py-2.5 px-3">
                    <StatusText status={stu.status} className="text-xs" />
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleOpenProfile(stu)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-900 hover:underline mr-2.5"
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      Profile
                    </button>
                    <button
                      type="button"
                      onClick={() => onViewStudentHistory(stu.id)}
                      className="text-xs font-medium text-slate-700 hover:text-blue-900 hover:underline"
                    >
                      History
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile card list (Android friendly) */}
      <div className="md:hidden space-y-2.5">
        {paged.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-6 text-center text-sm text-slate-500">
            No students match the selected filters and search term.
          </div>
        ) : (
          paged.map((stu, idx) => (
            <article
              key={stu.id}
              className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-950 truncate">
                    {safePage * pageSize + idx + 1}. {stu.fullName}
                  </p>
                  <p className="text-xs font-mono font-semibold text-blue-900 mt-0.5">
                    {stu.studentNumber}
                  </p>
                </div>
                <StatusText status={stu.status} className="text-xs shrink-0" />
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-600 pt-1 border-t border-slate-100">
                <div>
                  <dt className="text-slate-400">Current Class</dt>
                  <dd className="font-medium text-slate-800">
                    {classLabelById.get(stu.classId) ?? 'Unassigned'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Gender</dt>
                  <dd className="text-slate-800">{stu.gender}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">Adm. Section / Year</dt>
                  <dd className="font-mono text-slate-800">
                    {stu.admissionSectionCode ?? 'Legacy'}
                    {stu.admissionYear ? ` · ${stu.admissionYear}` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Adm. Class</dt>
                  <dd className="text-slate-800">
                    {stu.admissionClassName || stu.admissionClassId
                      ? resolveAdmissionClassLabel(stu, dataset.classes, dataset.departments)
                      : 'Legacy'}
                  </dd>
                </div>
              </dl>
              <div className="flex justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => handleOpenProfile(stu)}
                  className="text-xs font-semibold text-blue-900 hover:underline"
                >
                  View Profile
                </button>
                <button
                  type="button"
                  onClick={() => onViewStudentHistory(stu.id)}
                  className="text-xs font-medium text-slate-700 hover:underline"
                >
                  Academic History
                </button>
              </div>
            </article>
          ))
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            Showing {safePage * pageSize + 1}–
            {Math.min(filtered.length, (safePage + 1) * pageSize)} of{' '}
            {filtered.length.toLocaleString()}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded disabled:opacity-40"
            >
              Previous
            </button>
            <span className="text-xs text-slate-600 font-mono">
              {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Student Profile Modal */}
      {profileStudent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="student-profile-title"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-300 rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-blue-900" aria-hidden="true" />
                  <span className="font-mono text-sm font-bold text-blue-950">
                    {profileStudent.studentNumber}
                  </span>
                </div>
                {isEditingName ? (
                  <div className="flex items-center gap-2 mt-2">
                    <input
                      type="text"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="px-3 py-1.5 border border-blue-400 rounded text-base font-bold text-slate-950"
                      aria-label="Edit student full name"
                    />
                    <button
                      type="button"
                      onClick={handleSaveProfileRename}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-blue-900 text-white rounded hover:bg-blue-800"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingName(false);
                        setEditingName(profileStudent.fullName);
                      }}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 mt-1">
                    <h3 id="student-profile-title" className="text-xl font-bold text-slate-950">
                      {profileStudent.fullName}
                    </h3>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingName(profileStudent.fullName);
                          setIsEditingName(true);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-900 hover:underline"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                        Rename
                      </button>
                    )}
                  </div>
                )}
              </div>
              <button
                type="button"
                aria-label="Close student profile"
                onClick={() => setProfileStudentId(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
              <strong className="text-slate-900">Permanent Identity Protected:</strong> Student ID
              and historical admission details are locked permanently at registration and enforced
              by Firestore security rules. Promotions update Current Class only.
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <section className="border border-slate-200 rounded-lg p-4 space-y-2.5">
                <h4 className="font-semibold text-slate-900 text-sm">Current Placement</h4>
                <dl className="space-y-1.5">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Current Class</dt>
                    <dd className="font-semibold text-slate-900">
                      {classLabelById.get(profileStudent.classId) ?? 'Unassigned'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Gender</dt>
                    <dd className="text-slate-900">{profileStudent.gender}</dd>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <dt className="text-slate-500">Status</dt>
                    <dd>
                      {canManage ? (
                        <select
                          aria-label="Update student status"
                          value={profileStudent.status}
                          onChange={(e) =>
                            handleUpdateProfileStatus(e.target.value as Student['status'])
                          }
                          className="px-2 py-1 border border-slate-300 rounded text-xs bg-white"
                        >
                          <option value="Active">Active</option>
                          <option value="Transferred">Transferred</option>
                          <option value="Graduated">Graduated</option>
                          <option value="Inactive">Inactive</option>
                        </select>
                      ) : (
                        <StatusText status={profileStudent.status} className="text-xs" />
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Last Promoted</dt>
                    <dd className="text-slate-800">{formatTimestamp(profileStudent.lastPromotedAt)}</dd>
                  </div>
                </dl>
              </section>

              <section className="border border-slate-200 rounded-lg p-4 space-y-2.5">
                <h4 className="font-semibold text-slate-900 text-sm">
                  Permanent Admission Record
                </h4>
                <dl className="space-y-1.5">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Admission Section</dt>
                    <dd className="font-medium text-slate-900">
                      {resolveAdmissionSectionLabel(profileStudent, dataset.departments)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Admission Class</dt>
                    <dd className="font-medium text-slate-900">
                      {resolveAdmissionClassLabel(profileStudent, dataset.classes, dataset.departments)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Actual Adm. Date</dt>
                    <dd className="font-mono text-slate-900">
                      {profileStudent.admissionDate ?? 'Legacy / Unrecorded'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Admission Year</dt>
                    <dd className="font-mono text-slate-900">
                      {profileStudent.admissionYear ?? 'Legacy / Unrecorded'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Adm. Session</dt>
                    <dd className="text-slate-900">
                      {resolveAdmissionSessionLabel(profileStudent, dataset.sessions)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 pt-1 border-t border-slate-100">
                    <dt className="text-slate-500">Registered in App</dt>
                    <dd className="text-slate-700">{formatTimestamp(profileStudent.createdAt)}</dd>
                  </div>
                </dl>
              </section>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  const sid = profileStudent.id;
                  setProfileStudentId(null);
                  onViewStudentHistory(sid);
                }}
                className="px-4 py-2 text-xs font-semibold bg-blue-900 text-white rounded-md hover:bg-blue-800"
              >
                Open Academic History
              </button>
              <button
                type="button"
                onClick={() => setProfileStudentId(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
