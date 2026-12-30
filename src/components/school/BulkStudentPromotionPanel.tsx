import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type {
  SchoolDataset,
  SchoolMember,
  Student,
} from '../../types/smartreport';
import { compareByName } from '../../utils/academicEngine';
import { formatClassHierarchyLabel } from '../../utils/academicStructure';
import {
  buildPromotionPlan,
  validatePromotionRequest,
} from '../../utils/studentRegistry';
import type { BulkPromotionExecutionResult } from '../../lib/dataService';
import { ActionNotice } from '../ActionNotice';
import { MaintenanceNotice, StatusText } from '../StatusText';

export function BulkStudentPromotionPanel({
  dataset,
  currentMember,
  isSchoolWideManager,
  authorizedSourceClassIds,
  loadedClassIds,
  loadingClassId,
  onLoadClassData,
  maintenance,
  onExecutePromotion,
}: {
  dataset: SchoolDataset;
  currentMember: SchoolMember;
  isSchoolWideManager: boolean;
  authorizedSourceClassIds: string[];
  loadedClassIds?: string[];
  loadingClassId?: string | null;
  onLoadClassData?: (classId: string, options?: { force?: boolean }) => Promise<void>;
  maintenance?: { underMaintenance: boolean; reason: string };
  onExecutePromotion: (params: {
    sourceClassId: string;
    destinationClassId: string;
    studentsToMove: Student[];
    totalInSource: number;
    remainingInSource: number;
    reason?: string;
    operationId?: string;
    onProgress?: (progress: {
      batchesCompleted: number;
      batchesTotal: number;
      movedCount: number;
      totalToMove: number;
    }) => void;
  }) => Promise<BulkPromotionExecutionResult>;
}) {
  const sourceClasses = useMemo(() => {
    const active = dataset.classes.filter((c) => !c.isArchived);
    if (isSchoolWideManager) return active;
    const allowed = new Set(authorizedSourceClassIds);
    return active.filter((c) => allowed.has(c.id));
  }, [dataset.classes, isSchoolWideManager, authorizedSourceClassIds]);

  const destinationClasses = useMemo(
    () => dataset.classes.filter((c) => !c.isArchived && c.isActive !== false),
    [dataset.classes]
  );

  const [sourceClassId, setSourceClassId] = useState(sourceClasses[0]?.id ?? '');
  const [destinationClassId, setDestinationClassId] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Active' | 'all'>('Active');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [reason, setReason] = useState('');

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [progress, setProgress] = useState<{
    batchesCompleted: number;
    batchesTotal: number;
    movedCount: number;
    totalToMove: number;
  } | null>(null);
  const [lastResult, setLastResult] = useState<BulkPromotionExecutionResult | null>(null);
  const [pendingRetry, setPendingRetry] = useState<{
    operationId: string;
    sourceClassId: string;
    destinationClassId: string;
    students: Student[];
    totalInSource: number;
    remainingInSource: number;
    reason: string;
  } | null>(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const effectiveSourceClassId = sourceClasses.some((c) => c.id === sourceClassId)
    ? sourceClassId
    : sourceClasses[0]?.id ?? '';

  const validDestinations = useMemo(
    () => destinationClasses.filter((c) => c.id !== effectiveSourceClassId),
    [destinationClasses, effectiveSourceClassId]
  );

  const effectiveDestinationClassId = validDestinations.some(
    (c) => c.id === destinationClassId
  )
    ? destinationClassId
    : '';

  const loadedSet = useMemo(() => new Set(loadedClassIds ?? []), [loadedClassIds]);

  useEffect(() => {
    if (!onLoadClassData || !effectiveSourceClassId) return;
    if (!loadedSet.has(effectiveSourceClassId)) {
      void onLoadClassData(effectiveSourceClassId);
    }
  }, [effectiveSourceClassId, loadedSet, onLoadClassData]);

  // Reset selections whenever source class changes.
  useEffect(() => {
    setSelectedIds([]);
  }, [effectiveSourceClassId]);

  const classLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of dataset.classes) {
      map.set(c.id, formatClassHierarchyLabel(c, dataset.departments));
    }
    return map;
  }, [dataset.classes, dataset.departments]);

  const allSourceStudents = useMemo(
    () =>
      dataset.students
        .filter((s) => s.classId === effectiveSourceClassId)
        .sort((a, b) => compareByName(a.fullName, b.fullName)),
    [dataset.students, effectiveSourceClassId]
  );

  const visibleSourceStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allSourceStudents.filter((s) => {
      if (statusFilter === 'Active' && s.status !== 'Active') return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.studentNumber.toLowerCase().includes(q)
      );
    });
  }, [allSourceStudents, statusFilter, search]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allVisibleSelected =
    visibleSourceStudents.length > 0 &&
    visibleSourceStudents.every((s) => selectedSet.has(s.id));

  const plan = useMemo(
    () =>
      buildPromotionPlan({
        allStudents: dataset.students,
        sourceClassId: effectiveSourceClassId,
        destinationClassId: effectiveDestinationClassId,
        selectedStudentIds: selectedIds,
      }),
    [dataset.students, effectiveSourceClassId, effectiveDestinationClassId, selectedIds]
  );

  const toggleOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleIds = new Set(visibleSourceStudents.map((s) => s.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.has(id)));
    } else {
      const merged = new Set(selectedIds);
      for (const s of visibleSourceStudents) merged.add(s.id);
      setSelectedIds(Array.from(merged));
    }
  };

  const handleOpenConfirm = () => {
    setError('');
    setFeedback('');
    const check = validatePromotionRequest({
      sourceClassId: effectiveSourceClassId,
      destinationClassId: effectiveDestinationClassId,
      selectedStudentIds: plan.selectedStudents.map((s) => s.id),
      classes: dataset.classes,
      isSchoolWideManager,
      authorizedSourceClassIds,
    });
    if (!check.valid) {
      setError(check.error ?? 'Invalid promotion selection.');
      return;
    }
    setConfirmOpen(true);
  };

  const runTransfer = async (params: {
    operationId?: string;
    sourceClassId: string;
    destinationClassId: string;
    studentsToMove: Student[];
    totalInSource: number;
    remainingInSource: number;
    reason: string;
  }) => {
    setExecuting(true);
    setConfirmOpen(false);
    setError('');
    setFeedback('');
    setProgress({
      batchesCompleted: 0,
      batchesTotal: Math.max(1, Math.ceil(params.studentsToMove.length / 380)),
      movedCount: 0,
      totalToMove: params.studentsToMove.length,
    });

    try {
      const result = await onExecutePromotion({
        sourceClassId: params.sourceClassId,
        destinationClassId: params.destinationClassId,
        studentsToMove: params.studentsToMove,
        totalInSource: params.totalInSource,
        remainingInSource: params.remainingInSource,
        reason: params.reason,
        operationId: params.operationId,
        onProgress: (p) => setProgress(p),
      });

      setLastResult(result);
      const movedIds = new Set(result.movedStudents.map((s) => s.id));
      setSelectedIds((prev) => prev.filter((id) => !movedIds.has(id)));

      if (result.failedStudents.length > 0) {
        setPendingRetry({
          operationId: result.operationId,
          sourceClassId: params.sourceClassId,
          destinationClassId: params.destinationClassId,
          students: result.failedStudents,
          totalInSource: params.totalInSource,
          remainingInSource: params.remainingInSource,
          reason: params.reason,
        });
        setError(
          `Partial transfer completed: ${result.movedStudents.length} moved, ${result.failedStudents.length} pending retry. ${result.errorMessage ?? ''}`.trim()
        );
      } else {
        setPendingRetry(null);
        const destName = classLabelById.get(params.destinationClassId) ?? 'Destination Class';
        const skippedNote =
          result.skippedAlreadyInDestinationIds.length > 0
            ? ` (${result.skippedAlreadyInDestinationIds.length} already in destination, safely skipped)`
            : '';
        setFeedback(
          `Successfully moved ${result.movedStudents.length} student(s) to ${destName}${skippedNote}. ${params.remainingInSource} remained in ${classLabelById.get(params.sourceClassId) ?? 'source class'}. Permanent Student IDs and academic history preserved.`
        );
        setReason('');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not complete student transfer. Please try again.'
      );
    } finally {
      setExecuting(false);
      setProgress(null);
    }
  };

  if (sourceClasses.length === 0) {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950">Student Promotion, Repeat &amp; Transfer</h2>
        <div
          role="alert"
          className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-900"
        >
          No authorized source classes are assigned to your account ({currentMember.displayName}).
          Class Masters can promote, repeat, or transfer students only from their assigned Class Master class(es).
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-950">Student Promotion, Repeat &amp; Transfer</h2>
        <p className="text-sm text-slate-600 mt-0.5">
          {isSchoolWideManager
            ? 'Move selected students between any active classes school-wide (promote forward or repeat/return to a previous class). Only Current Class is updated.'
            : 'Promote, repeat (return to a previous class such as SS 1), or transfer selected students out of your assigned Class Master class(es) into any valid active class.'}
        </p>
      </div>

      {maintenance?.underMaintenance && (
        <MaintenanceNotice moduleLabel="Student Management" reason={maintenance.reason} />
      )}
      <ActionNotice message={error} kind="error" duration="6s" onDismiss={() => setError('')} />
      <ActionNotice message={feedback} kind="success" duration="6s" onDismiss={() => setFeedback('')} />

      {/* Academic integrity guarantee */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg flex items-start gap-2.5 text-xs text-slate-700">
        <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong className="text-slate-900">Academic Integrity Protected:</strong> Transfers update{' '}
          <strong>Current Class only</strong>. Permanent Student IDs, admission section, admission
          class, admission year, admission academic session, and all previous examination results,
          CA scores, positions, and report cards remain untouched. Every operation is logged in
          Audit History.
        </p>
      </div>

      {/* Retry banner after partial batch failure */}
      {pendingRetry && (
        <div
          role="alert"
          className="p-4 bg-amber-50 border border-amber-300 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950"
        >
          <div className="flex items-start gap-2 max-w-2xl">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold text-sm">
                Partial Transfer Needs Retry ({pendingRetry.students.length} remaining)
              </p>
              <p className="mt-0.5">
                Operation <span className="font-mono">{pendingRetry.operationId}</span> paused
                after committing earlier batches. Retrying will safely move only the remaining{' '}
                {pendingRetry.students.length} student(s) and skip anyone already moved.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={executing}
            onClick={() =>
              void runTransfer({
                operationId: pendingRetry.operationId,
                sourceClassId: pendingRetry.sourceClassId,
                destinationClassId: pendingRetry.destinationClassId,
                studentsToMove: pendingRetry.students,
                totalInSource: pendingRetry.totalInSource,
                remainingInSource: pendingRetry.remainingInSource,
                reason: pendingRetry.reason,
              })
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-700 text-white rounded-md hover:bg-amber-800 disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Retry Remaining {pendingRetry.students.length} Student
            {pendingRetry.students.length === 1 ? '' : 's'}
          </button>
        </div>
      )}

      {/* Source & Destination Class Selector */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
        <div className="md:col-span-4">
          <label htmlFor="promo-source" className="block text-xs font-semibold text-slate-700 mb-1">
            Source Class (From)
          </label>
          <select
            id="promo-source"
            value={effectiveSourceClassId}
            onChange={(e) => setSourceClassId(e.target.value)}
            disabled={executing}
            className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white"
          >
            {sourceClasses.map((c) => (
              <option key={c.id} value={c.id}>
                {formatClassHierarchyLabel(c, dataset.departments)}
              </option>
            ))}
          </select>
        </div>

        <div className="hidden md:flex md:col-span-1 justify-center pb-2.5 text-slate-400">
          <ArrowRight className="w-5 h-5" aria-hidden="true" />
        </div>

        <div className="md:col-span-4">
          <label htmlFor="promo-dest" className="block text-xs font-semibold text-slate-700 mb-1">
            Destination Class (To)
          </label>
          <select
            id="promo-dest"
            value={effectiveDestinationClassId}
            onChange={(e) => setDestinationClassId(e.target.value)}
            disabled={executing}
            className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white"
          >
            <option value="">Select destination class...</option>
            {validDestinations.map((c) => (
              <option key={c.id} value={c.id}>
                {formatClassHierarchyLabel(c, dataset.departments)}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <label htmlFor="promo-reason" className="block text-xs font-semibold text-slate-700 mb-1">
            Promotion Note (optional)
          </label>
          <input
            id="promo-reason"
            type="text"
            maxLength={140}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. 2025/2026 Promotion"
            disabled={executing}
            className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white"
          />
        </div>
      </section>

      {/* Live Review Summary Bar */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-[11px] font-medium text-slate-500">Total in Source Class</p>
          <p className="text-2xl font-bold text-slate-950 font-mono tabular-nums mt-0.5">
            {plan.totalInSource}
          </p>
          <p className="text-[11px] text-slate-500 truncate mt-0.5">
            {classLabelById.get(effectiveSourceClassId) ?? '—'}
          </p>
        </div>
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
          <p className="text-[11px] font-medium text-blue-800">Selected to Transfer</p>
          <p className="text-2xl font-bold text-blue-950 font-mono tabular-nums mt-0.5">
            {plan.selectedStudents.length}
          </p>
          <p className="text-[11px] text-blue-800 truncate mt-0.5">
            → {classLabelById.get(effectiveDestinationClassId) ?? 'Choose destination'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-[11px] font-medium text-slate-500">Remaining in Source</p>
          <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-0.5">
            {plan.remainingStudents.length}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Stay unchanged</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between">
          <p className="text-[11px] font-medium text-slate-500">Action</p>
          <button
            type="button"
            disabled={
              executing ||
              Boolean(maintenance?.underMaintenance) ||
              plan.selectedStudents.length === 0 ||
              !effectiveDestinationClassId
            }
            onClick={handleOpenConfirm}
            className="w-full py-2.5 px-4 text-sm font-semibold bg-blue-900 text-white rounded-md hover:bg-blue-800 disabled:opacity-40 inline-flex items-center justify-center gap-2 mt-1"
          >
            {executing && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            {executing && progress
              ? `Batch ${progress.batchesCompleted}/${progress.batchesTotal}...`
              : `Review & Transfer (${plan.selectedStudents.length})`}
          </button>
        </div>
      </section>

      {executing && progress && (
        <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg space-y-2 text-xs text-blue-950">
          <div className="flex items-center justify-between font-semibold">
            <span>
              Transferring students in safe batches ({progress.batchesCompleted} /{' '}
              {progress.batchesTotal})
            </span>
            <span className="font-mono">
              {progress.movedCount} / {progress.totalToMove}
            </span>
          </div>
          <div className="w-full h-2 bg-blue-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-900 transition-all"
              style={{
                width: `${
                  progress.totalToMove > 0
                    ? Math.round((progress.movedCount / progress.totalToMove) * 100)
                    : 0
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Source class student checklist */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search source class..."
                aria-label="Search students in source class"
                className="pl-9 pr-3 py-1.5 border border-slate-300 rounded-md text-xs bg-white w-56"
              />
            </div>
            <select
              aria-label="Filter source class students by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'Active' | 'all')}
              className="px-2.5 py-1.5 border border-slate-300 rounded-md text-xs bg-white"
            >
              <option value="Active">Active Students Only</option>
              <option value="all">All Statuses</option>
            </select>
          </div>

          <div className="flex items-center gap-3 text-xs">
            {loadingClassId === effectiveSourceClassId && (
              <span className="inline-flex items-center gap-1 text-blue-800">
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                Loading class roster...
              </span>
            )}
            <button
              type="button"
              onClick={toggleSelectAllVisible}
              disabled={visibleSourceStudents.length === 0 || executing}
              className="font-semibold text-blue-900 hover:underline disabled:opacity-40"
            >
              {allVisibleSelected ? 'Clear Shown' : `Select All Shown (${visibleSourceStudents.length})`}
            </button>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                disabled={executing}
                className="text-slate-600 hover:text-slate-900"
              >
                Clear All
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-left font-semibold text-slate-700 sticky top-0">
              <tr>
                <th className="py-2.5 px-4 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all visible students"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    disabled={visibleSourceStudents.length === 0 || executing}
                  />
                </th>
                <th className="py-2.5 px-3 w-12">S/N</th>
                <th className="py-2.5 px-3">Student ID</th>
                <th className="py-2.5 px-3">Student Name</th>
                <th className="py-2.5 px-3">Adm. Section</th>
                <th className="py-2.5 px-3">Gender</th>
                <th className="py-2.5 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleSourceStudents.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 text-sm">
                    <Users className="w-5 h-5 mx-auto mb-2 text-slate-400" aria-hidden="true" />
                    No students found in {classLabelById.get(effectiveSourceClassId) ?? 'this class'}.
                  </td>
                </tr>
              ) : (
                visibleSourceStudents.map((stu, idx) => {
                  const checked = selectedSet.has(stu.id);
                  return (
                    <tr
                      key={stu.id}
                      onClick={() => !executing && toggleOne(stu.id)}
                      className={`cursor-pointer transition-colors ${
                        checked ? 'bg-blue-50/70 hover:bg-blue-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 px-4" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${stu.fullName}`}
                          checked={checked}
                          disabled={executing}
                          onChange={() => toggleOne(stu.id)}
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-500">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-blue-950 whitespace-nowrap">
                        {stu.studentNumber}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900">{stu.fullName}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-700">
                        {stu.admissionSectionCode ?? 'Legacy'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">{stu.gender}</td>
                      <td className="py-2.5 px-3">
                        <StatusText status={stu.status} className="text-xs" />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {lastResult && lastResult.failedStudents.length === 0 && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2 text-xs text-emerald-950">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
          <span>
            Last operation <strong className="font-mono">{lastResult.operationId}</strong>{' '}
            completed: {lastResult.movedStudents.length} moved,{' '}
            {lastResult.batchesCompleted}/{lastResult.batchesTotal} batch(es) committed and logged
            to Audit History.
          </span>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="promo-confirm-title"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-300 rounded-xl shadow-xl max-w-lg w-full p-6 space-y-4">
            <div>
              <h3 id="promo-confirm-title" className="text-base font-bold text-slate-950">
                Confirm Bulk Student Transfer
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Review the summary carefully before moving students. This action is recorded
                permanently in Audit History.
              </p>
            </div>

            <dl className="grid grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs">
              <div>
                <dt className="text-slate-500">Source Class</dt>
                <dd className="font-semibold text-slate-900">
                  {classLabelById.get(effectiveSourceClassId)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Destination Class</dt>
                <dd className="font-semibold text-blue-950">
                  {classLabelById.get(effectiveDestinationClassId)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Selected to Move</dt>
                <dd className="text-base font-bold font-mono text-blue-950">
                  {plan.selectedStudents.length}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Remaining in Source</dt>
                <dd className="text-base font-bold font-mono text-slate-900">
                  {plan.remainingStudents.length}
                </dd>
              </div>
            </dl>

            <div className="text-xs text-slate-600 space-y-1">
              <p className="font-semibold text-slate-800">
                Sample selected students ({Math.min(8, plan.selectedStudents.length)} of{' '}
                {plan.selectedStudents.length}):
              </p>
              <div className="max-h-28 overflow-y-auto border border-slate-200 rounded p-2 font-mono text-[11px] text-slate-700 space-y-0.5">
                {plan.selectedStudents.slice(0, 8).map((s) => (
                  <p key={s.id}>
                    {s.studentNumber} — {s.fullName}
                  </p>
                ))}
                {plan.selectedStudents.length > 8 && (
                  <p className="text-slate-500">
                    ...and {plan.selectedStudents.length - 8} more student(s)
                  </p>
                )}
              </div>
            </div>

            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-950">
              Only <strong>Current Class</strong> will be updated. Permanent Student IDs,
              admission records, CA scores, exam results, positions, and report cards are preserved.
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={executing}
                onClick={() =>
                  void runTransfer({
                    sourceClassId: effectiveSourceClassId,
                    destinationClassId: effectiveDestinationClassId,
                    studentsToMove: plan.selectedStudents,
                    totalInSource: plan.totalInSource,
                    remainingInSource: plan.remainingStudents.length,
                    reason,
                  })
                }
                className="px-4 py-2 text-xs font-semibold bg-blue-900 text-white rounded-md hover:bg-blue-800 disabled:opacity-50"
              >
                Confirm & Transfer {plan.selectedStudents.length} Student
                {plan.selectedStudents.length === 1 ? '' : 's'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
