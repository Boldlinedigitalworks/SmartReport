import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { PlatformSettings, School } from '../../types/smartreport';
import {
  formatByteSize,
  isResetPhraseConfirmed,
  isSchoolNameConfirmed,
  RESET_CONFIRMATION_PHRASE,
  type IndividualResetScope,
} from '../../utils/dataManagement';
import {
  clearAllSystemActivities,
  clearExplicitTestDataInLiveSchools,
  executeCompleteSystemReset,
  executeIndividualLiveSchoolReset,
  exportFullPlatformBackup,
  exportSingleSchoolBackup,
  fetchSingleSchoolResetPreview,
  scanExplicitTestDataInLiveSchools,
  type BackupExportResult,
  type ClearSystemActivitiesResult,
  type ExplicitTestDataClearResult,
  type ExplicitTestDataScanResult,
  type IndividualSchoolResetPreview,
  type IndividualSchoolResetResult,
  type PlatformDataSummary,
  type ResetProgressEvent,
  type SingleSchoolBackupResult,
  type SystemResetResult,
} from '../../lib/ownerDataService';
import { ActionNotice } from '../ActionNotice';

export function DataManagementPanel({
  ownerUid,
  ownerName,
  ownerEmail,
  liveSchools,
  settings,
  summary,
  summaryLoading,
  onRefreshSummary,
  onBackupCompleted,
  onResetCompleted,
  onTestDataCleared,
  onActivitiesCleared,
  onAuditEvent,
}: {
  ownerUid: string;
  ownerName: string;
  ownerEmail: string;
  liveSchools: School[];
  settings: PlatformSettings;
  summary: PlatformDataSummary | null;
  summaryLoading: boolean;
  onRefreshSummary: () => Promise<void>;
  onBackupCompleted: (result: BackupExportResult) => Promise<void>;
  onResetCompleted: (result: SystemResetResult) => Promise<void>;
  onTestDataCleared: (result: ExplicitTestDataClearResult, affectedSchools: string[]) => Promise<void>;
  onActivitiesCleared?: (result: ClearSystemActivitiesResult) => Promise<void>;
  onAuditEvent: (action: string, targetType: string, targetId: string, reason: string) => Promise<void>;
}) {
  const [notice, setNotice] = useState<{ message: string; kind: 'success' | 'error' } | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [lastBackupResult, setLastBackupResult] = useState<BackupExportResult | null>(null);

  // Two-stage system reset modal state
  const [resetStage, setResetStage] = useState<0 | 1 | 2>(0);
  const [resetPhrase, setResetPhrase] = useState('');
  const [resetRunning, setResetRunning] = useState(false);
  const [resetProgress, setResetProgress] = useState<ResetProgressEvent | null>(null);
  const [resetResult, setResetResult] = useState<SystemResetResult | null>(null);

  // Clear explicitly flagged test data in Live Schools state
  const [scanningTestData, setScanningTestData] = useState(false);
  const [scanResult, setScanResult] = useState<ExplicitTestDataScanResult | null>(null);
  const [showClearTestModal, setShowClearTestModal] = useState(false);
  const [clearingTestData, setClearingTestData] = useState(false);
  const [clearTestResult, setClearTestResult] = useState<ExplicitTestDataClearResult | null>(null);

  // Clear all System Activities (school + platform audit logs)
  const [showClearActivitiesModal, setShowClearActivitiesModal] = useState(false);
  const [clearingActivities, setClearingActivities] = useState(false);
  const [clearActivitiesProgress, setClearActivitiesProgress] = useState('');

  const handleConfirmClearActivities = async () => {
    if (clearingActivities) return;
    setClearingActivities(true);
    setClearActivitiesProgress('Starting activity log cleanup...');
    setNotice(null);
    try {
      const res = await clearAllSystemActivities({
        liveSchoolIds: liveSchools.map((s) => s.id),
        onProgress: (msg) => setClearActivitiesProgress(msg),
      });
      setShowClearActivitiesModal(false);
      if (onActivitiesCleared) {
        await onActivitiesCleared(res);
      } else {
        await onRefreshSummary();
      }
      if (res.success) {
        setNotice({
          message: `Cleared ${res.deletedSchoolLogs} school and ${res.deletedPlatformLogs} platform activity log(s). System Activities is now 0 school · 0 platform.`,
          kind: 'success',
        });
      } else {
        setNotice({
          message: `Partially cleared logs (${res.deletedSchoolLogs} school, ${res.deletedPlatformLogs} platform). ${res.errors[0] ?? ''}`,
          kind: 'error',
        });
      }
    } catch (err) {
      setNotice({
        message:
          err instanceof Error
            ? `Failed to clear system activities: ${err.message}`
            : 'Failed to clear system activities.',
        kind: 'error',
      });
    } finally {
      setClearingActivities(false);
      setClearActivitiesProgress('');
    }
  };

  // Individual Live School Reset state (school identity strictly preserved by default)
  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [schoolScope, setSchoolScope] = useState<IndividualResetScope>({
    academic: true,
    operational: false,
    configuration: false,
  });
  const [schoolPreviewLoading, setSchoolPreviewLoading] = useState(false);
  const [schoolPreview, setSchoolPreview] = useState<IndividualSchoolResetPreview | null>(null);
  const [schoolBackupLoading, setSchoolBackupLoading] = useState(false);
  const [schoolBackup, setSchoolBackup] = useState<SingleSchoolBackupResult | null>(null);
  const [showSingleResetModal, setShowSingleResetModal] = useState(false);
  const [typedSchoolName, setTypedSchoolName] = useState('');
  const [singleResetRunning, setSingleResetRunning] = useState(false);
  const [singleResetProgress, setSingleResetProgress] = useState<ResetProgressEvent | null>(null);
  const [singleResetResult, setSingleResetResult] = useState<IndividualSchoolResetResult | null>(null);

  const selectedSchool = liveSchools.find((s) => s.id === selectedSchoolId) ?? null;
  const hasSelectedScope = schoolScope.academic || schoolScope.operational || schoolScope.configuration;
  const hasVerifiedSchoolBackup = Boolean(
    schoolBackup && selectedSchool && schoolBackup.schoolId === selectedSchool.id && schoolBackup.checksumHex.length >= 16
  );

  const handleExportBackup = async () => {
    if (backingUp) return;
    setBackingUp(true);
    setNotice(null);
    try {
      const result = await exportFullPlatformBackup(ownerName);
      setLastBackupResult(result);
      await onBackupCompleted(result);
      setNotice({
        message: `Backup downloaded: ${result.filename} (${formatByteSize(result.totalBytes)}).`,
        kind: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to export backup.';
      setNotice({ message: `Backup failed: ${msg}`, kind: 'error' });
      await onAuditEvent('Backup Export Failed', 'platform_data', 'full_backup', msg).catch(() => undefined);
    } finally {
      setBackingUp(false);
    }
  };

  const handleRunCompleteReset = async () => {
    if (resetRunning || !isResetPhraseConfirmed(resetPhrase)) return;
    setResetRunning(true);
    setResetResult(null);
    setResetProgress({ stage: 'Starting controlled reset...', completedDocs: 0 });
    try {
      const result = await executeCompleteSystemReset({
        onProgress: (ev) => setResetProgress(ev),
      });
      setResetResult(result);
      await onResetCompleted(result);
      setResetStage(0);
      setResetPhrase('');
      setNotice({
        message: result.success
          ? result.summaryText
          : `${result.summaryText} Review the detailed report below before retrying.`,
        kind: result.success ? 'success' : 'error',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'System reset encountered an unexpected error.';
      await onAuditEvent('Complete System Reset Failed', 'platform_data', 'full_reset', msg).catch(() => undefined);
      setNotice({ message: `Reset failed: ${msg}`, kind: 'error' });
    } finally {
      setResetRunning(false);
      setResetProgress(null);
    }
  };

  const handleScanTestData = async () => {
    if (scanningTestData) return;
    setScanningTestData(true);
    setClearTestResult(null);
    setNotice(null);
    try {
      const result = await scanExplicitTestDataInLiveSchools();
      setScanResult(result);
      if (result.totalFlaggedDocs === 0 && result.flaggedSchools.length === 0) {
        setNotice({
          message: `Scan complete: No explicitly flagged test records found across ${result.scannedSchools} Live School(s).`,
          kind: 'success',
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Scan failed.';
      setNotice({ message: `Could not scan Live Schools: ${msg}`, kind: 'error' });
    } finally {
      setScanningTestData(false);
    }
  };

  const handleConfirmClearTestData = async () => {
    if (!scanResult || clearingTestData) return;
    setClearingTestData(true);
    try {
      const affectedSchools = Array.from(
        new Set([
          ...scanResult.flaggedSchools.map((s) => s.schoolName),
          ...scanResult.countsBySchoolAndCategory.map((c) => c.schoolName),
        ])
      );
      const res = await clearExplicitTestDataInLiveSchools(scanResult);
      setClearTestResult(res);
      setShowClearTestModal(false);
      setScanResult(null);
      await onTestDataCleared(res, affectedSchools);
      setNotice({
        message: res.success
          ? `Cleared ${res.deletedCount} explicitly flagged test record(s) from Live Schools.`
          : `Partial cleanup: ${res.deletedCount} deleted, ${res.failedCount} failed.`,
        kind: res.success ? 'success' : 'error',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cleanup failed.';
      await onAuditEvent('Test Data Cleanup Failed', 'live_schools', 'flagged_test_data', msg).catch(() => undefined);
      setNotice({ message: `Cleanup failed: ${msg}`, kind: 'error' });
    } finally {
      setClearingTestData(false);
    }
  };

  const handleSelectIndividualSchool = (nextId: string) => {
    setSelectedSchoolId(nextId);
    setSchoolPreview(null);
    setSchoolBackup(null);
    setSingleResetResult(null);
    setTypedSchoolName('');
    setShowSingleResetModal(false);
  };

  const handlePreviewIndividualSchool = async () => {
    if (!selectedSchool || schoolPreviewLoading) return;
    setSchoolPreviewLoading(true);
    setNotice(null);
    try {
      const preview = await fetchSingleSchoolResetPreview(selectedSchool.id);
      setSchoolPreview(preview);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to scan selected school.';
      setNotice({ message: `School scan failed: ${msg}`, kind: 'error' });
    } finally {
      setSchoolPreviewLoading(false);
    }
  };

  const handleExportIndividualBackup = async () => {
    if (!selectedSchool || schoolBackupLoading) return;
    setSchoolBackupLoading(true);
    setNotice(null);
    try {
      const result = await exportSingleSchoolBackup(selectedSchool.id, ownerName);
      setSchoolBackup(result);
      setNotice({
        message: `School backup downloaded: ${result.filename} (${formatByteSize(result.totalBytes)}).`,
        kind: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to export school backup.';
      setNotice({ message: `School backup failed: ${msg}`, kind: 'error' });
    } finally {
      setSchoolBackupLoading(false);
    }
  };

  const handleExecuteIndividualReset = async () => {
    if (
      !selectedSchool ||
      !schoolBackup ||
      !hasSelectedScope ||
      singleResetRunning ||
      !isSchoolNameConfirmed(typedSchoolName, selectedSchool.name)
    ) {
      return;
    }
    setSingleResetRunning(true);
    setSingleResetResult(null);
    setSingleResetProgress({
      stage: 'Verifying target school and backup...',
      completedDocs: 0,
      detail: selectedSchool.name,
    });
    try {
      const res = await executeIndividualLiveSchoolReset({
        schoolId: selectedSchool.id,
        schoolName: selectedSchool.name,
        scope: schoolScope,
        typedSchoolName,
        backup: schoolBackup,
        actorUid: ownerUid,
        actorName: ownerName,
        onProgress: (ev) => setSingleResetProgress(ev),
      });
      setSingleResetResult(res);
      setShowSingleResetModal(false);
      setTypedSchoolName('');
      setSchoolPreview(null);
      await onRefreshSummary();
      setNotice({
        message: res.summaryText,
        kind: res.status === 'Success' ? 'success' : 'error',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Individual school reset failed.';
      await onAuditEvent(
        'Individual Live School Reset Failed',
        'live_school_reset',
        selectedSchool.id,
        msg
      ).catch(() => undefined);
      setNotice({ message: `School reset failed: ${msg}`, kind: 'error' });
    } finally {
      setSingleResetRunning(false);
      setSingleResetProgress(null);
    }
  };

  const lastBackupDisplay = settings.lastBackupAt
    ? new Date(settings.lastBackupAt).toLocaleString()
    : 'Not recorded yet';
  const lastResetDisplay = settings.lastResetAt
    ? new Date(settings.lastResetAt).toLocaleString()
    : 'Not recorded yet';

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">Data Management &amp; System Reset</h1>
          <p className="text-sm text-slate-600 mt-1">
            Inspect live database counts, download a recoverable backup, run explicit test-data cleanup, or perform a controlled reset for clean Live Schools operation.
          </p>
        </div>
        <button
          type="button"
          disabled={summaryLoading}
          onClick={onRefreshSummary}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${summaryLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          {summaryLoading ? 'Refreshing...' : 'Refresh Counts'}
        </button>
      </div>

      {notice && (
        <ActionNotice
          message={notice.message}
          kind={notice.kind}
          duration={notice.kind === 'error' ? '6s' : '4s'}
          onDismiss={() => setNotice(null)}
          className="rounded-md"
        />
      )}

      {/* Real Database Statistics Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <StatCard
          label="Total Live Schools"
          value={summary ? String(summary.totalSchools) : '—'}
          sub={summary ? `${summary.activeSchools} active · ${summary.suspendedSchools} suspended` : 'Loading...'}
        />
        <StatCard
          label="Pending Registrations"
          value={summary ? String(summary.pendingRegistrations) : '—'}
          sub={summary ? `Of ${summary.totalRegistrations} total requests` : 'Loading...'}
        />
        <StatCard
          label="Active School Staff"
          value={summary ? String(summary.totalActiveStaff) : '—'}
          sub="Across all Live Schools"
        />
        <StatCard
          label="Total Students"
          value={summary ? String(summary.totalStudents) : '—'}
          sub="Across all Live Schools"
        />
        <StatCard
          label="System Activities"
          value={
            summary
              ? String(summary.liveSchoolActivityCount + summary.livePlatformActivityCount)
              : '—'
          }
          sub={
            summary
              ? `${summary.liveSchoolActivityCount} school · ${summary.livePlatformActivityCount} platform`
              : 'Loading...'
          }
        />
        <StatCard
          label="Database Status"
          value={summary ? (summary.dbConnected ? 'Connected' : 'Offline') : 'Checking...'}
          sub={summary?.dbCheckedAt ? `Checked ${new Date(summary.dbCheckedAt).toLocaleTimeString()}` : 'Firebase Spark'}
          tone={summary ? (summary.dbConnected ? 'emerald' : 'red') : 'slate'}
        />
        <StatCard
          label="Last Backup"
          value={settings.lastBackupAt ? 'Saved' : 'None'}
          sub={lastBackupDisplay}
        />
        <StatCard
          label="System Mode"
          value="Live Only"
          sub={
            summary && summary.legacyTestingSchools > 0
              ? `${summary.legacyTestingSchools} legacy test school(s) to clear`
              : `Last reset: ${lastResetDisplay}`
          }
          tone={summary && summary.legacyTestingSchools > 0 ? 'amber' : 'emerald'}
        />
      </div>

      {/* Legacy Test Environment Alert */}
      {summary && summary.legacyTestingSchools > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-xs text-amber-950 space-y-1">
            <p className="font-semibold">
              {summary.legacyTestingSchools} legacy Test Environment school record(s) still exist in the database.
            </p>
            <p>
              The Test Environment UI and creation rules have been permanently removed. Download a backup below and run the Controlled System Reset to clear all legacy test records safely.
            </p>
          </div>
        </div>
      )}

      {/* Recoverable Backup Export */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-base font-semibold text-slate-950 flex items-center gap-2">
              <Database className="w-4 h-4 text-blue-900" aria-hidden="true" />
              Step 1 — Export Recoverable Backup (JSON)
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Downloads a complete local snapshot of all Live Schools, legacy Test Environment schools, all 24 academic and operational subcollections, registration requests, staff invitation/activation records, platform settings, releases, and audit logs. Zero cloud storage cost.
            </p>
          </div>
          <button
            type="button"
            disabled={backingUp}
            onClick={handleExportBackup}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-blue-950 text-white rounded-md hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            {backingUp ? 'Preparing Backup...' : 'Download Full Backup (.json)'}
          </button>
        </div>
        {lastBackupResult && (
          <div className="bg-emerald-50 border border-emerald-200 rounded p-3 text-xs text-emerald-950 space-y-1">
            <p className="font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              Backup verified and downloaded: <span className="font-mono">{lastBackupResult.filename}</span> ({formatByteSize(lastBackupResult.totalBytes)})
            </p>
            <p className="text-emerald-900">
              Captured {lastBackupResult.counts.liveSchools} live school(s), {lastBackupResult.counts.legacyTestingSchools} legacy test school(s), {lastBackupResult.counts.totalSubcollectionDocs} subcollection document(s), {lastBackupResult.counts.registrations} registration(s), and {lastBackupResult.counts.platformAuditLogs} platform audit log(s).
            </p>
            <p className="font-mono text-[11px] text-emerald-800 break-all">
              SHA-256: {lastBackupResult.checksumHex}
            </p>
          </div>
        )}
      </div>

      {/* Clear All Stored Audit Logs (0 school · 0 platform) */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-base font-semibold text-slate-950 flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-slate-700" aria-hidden="true" />
              Clear Database Audit Logs
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Permanently deletes stored database audit history entries (separate from live SmartReport activities above). Real schools, staff, students, academic results, and report cards are never touched.
            </p>
          </div>
          <button
            type="button"
            disabled={
              clearingActivities ||
              (summary !== null &&
                summary.totalSchoolActivities === 0 &&
                summary.totalPlatformActivities === 0)
            }
            onClick={() => setShowClearActivitiesModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border border-red-300 bg-white text-red-800 rounded-md hover:bg-red-50 disabled:opacity-40 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            {clearingActivities ? 'Clearing...' : 'Clear Audit Logs'}
          </button>
        </div>
        {summary && (
          <p className="text-xs text-slate-500">
            Stored database audit logs: <strong>{summary.totalSchoolActivities}</strong> school ·{' '}
            <strong>{summary.totalPlatformActivities}</strong> platform
          </p>
        )}
      </div>

      {/* Clear Explicit Test Data from Live Schools */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-base font-semibold text-slate-950 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-slate-700" aria-hidden="true" />
              Clear Test Data from Live Schools (Explicit Flags Only)
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Scans Live Schools strictly for records explicitly tagged as test data (<span className="font-mono">isTestData = true</span>, <span className="font-mono">testBatchId</span>, or <span className="font-mono">testSessionId</span>). Real records are never guessed by name, email, or date, and unmarked records are always excluded.
            </p>
          </div>
          <button
            type="button"
            disabled={scanningTestData || clearingTestData}
            onClick={handleScanTestData}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border border-slate-300 bg-white text-slate-900 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanningTestData ? 'animate-spin' : ''}`} aria-hidden="true" />
            {scanningTestData ? 'Scanning Live Schools...' : 'Scan for Flagged Test Data'}
          </button>
        </div>

        {scanResult && (
          <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <p className="font-semibold text-slate-900">
                Scan Preview ({new Date(scanResult.scannedAt).toLocaleTimeString()}) — {scanResult.scannedSchools} school(s) inspected
              </p>
              <span className="text-slate-600">
                <strong>{scanResult.excludedUnmarkedDocs}</strong> unmarked record(s) excluded for safety
              </span>
            </div>

            {scanResult.totalFlaggedDocs === 0 && scanResult.flaggedSchools.length === 0 ? (
              <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded p-3">
                Zero explicitly tagged test records were found. No Live School records will be deleted.
              </p>
            ) : (
              <>
                {scanResult.flaggedSchools.length > 0 && (
                  <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded p-2.5">
                    Flagged school record(s): {scanResult.flaggedSchools.map((s) => s.schoolName).join(', ')}
                  </p>
                )}
                <div className="overflow-x-auto bg-white border border-slate-200 rounded">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-left font-semibold text-slate-600">
                      <tr>
                        <th className="py-2 px-3">School</th>
                        <th className="py-2 px-3">Category</th>
                        <th className="py-2 px-3 text-right">Flagged Records</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {scanResult.countsBySchoolAndCategory.map((row) => (
                        <tr key={`${row.schoolId}-${row.category}`}>
                          <td className="py-2 px-3 text-slate-900 font-medium">{row.schoolName}</td>
                          <td className="py-2 px-3 font-mono text-slate-600">{row.category}</td>
                          <td className="py-2 px-3 text-right font-mono font-semibold text-red-700">{row.count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setScanResult(null)}
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white rounded hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowClearTestModal(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-amber-700 text-white rounded hover:bg-amber-800"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Delete {scanResult.totalFlaggedDocs} Flagged Record(s)
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {clearTestResult && (
          <div
            className={`rounded p-3 text-xs border ${
              clearTestResult.success
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <p className="font-semibold">
              Cleanup Result: {clearTestResult.deletedCount} deleted, {clearTestResult.failedCount} failed.
            </p>
            {clearTestResult.errors.length > 0 && (
              <ul className="list-disc pl-5 mt-1 space-y-0.5">
                {clearTestResult.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Individual Live School Reset (System Owner Only) */}
      <div className="bg-white border-2 border-amber-300 rounded-lg p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-base font-bold text-slate-950 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-700" aria-hidden="true" />
              Individual Live School Reset (Single School Only)
            </h2>
            <p className="text-xs text-slate-700 leading-relaxed">
              Reset selected data categories for one specific Live School without affecting any other school. Every deleted record is checked for an exact <span className="font-mono">schoolId</span> match. The school&apos;s identity and registration document (name, logo, code, contact details, status, and creation metadata) are strictly preserved by default.
            </p>
          </div>
        </div>

        {liveSchools.length === 0 ? (
          <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-3">
            No Live Schools are currently registered.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-800">Select Target Live School</span>
                <select
                  value={selectedSchoolId}
                  onChange={(e) => handleSelectIndividualSchool(e.target.value)}
                  disabled={singleResetRunning}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  <option value="">-- Choose one Live School --</option>
                  {liveSchools.map((sch) => (
                    <option key={sch.id} value={sch.id}>
                      {sch.name} — {sch.id} ({sch.status})
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!selectedSchool || schoolPreviewLoading || singleResetRunning}
                  onClick={handlePreviewIndividualSchool}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${schoolPreviewLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {schoolPreviewLoading ? 'Scanning...' : 'Scan / Preview Counts'}
                </button>
                <button
                  type="button"
                  disabled={!selectedSchool || schoolBackupLoading || singleResetRunning}
                  onClick={handleExportIndividualBackup}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-blue-950 text-white rounded-md hover:bg-blue-900 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  {schoolBackupLoading ? 'Exporting Backup...' : 'Export & Verify School Backup (.json)'}
                </button>
              </div>
            </div>

            {selectedSchool && (
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 text-xs flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="font-semibold text-slate-950">{selectedSchool.name}</p>
                  <p className="text-slate-600 font-mono">
                    ID: {selectedSchool.id} · Status: {selectedSchool.status}
                  </p>
                </div>
                <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded">
                  School Identity &amp; Registration Preserved
                </span>
              </div>
            )}

            {/* Reset Scope Checkboxes */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <label className="flex items-start gap-2.5 p-3 border border-slate-200 rounded-md cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={schoolScope.academic}
                  disabled={singleResetRunning}
                  onChange={(e) => setSchoolScope((prev) => ({ ...prev, academic: e.target.checked }))}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>
                  <span className="font-semibold text-slate-900 block">Academic Records</span>
                  <span className="text-[11px] text-slate-600">
                    Students, assessments, report cards, corrections, attendance registers/records, timetables, exam schedules, sessions, terms, and linked QR verifications.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 p-3 border border-slate-200 rounded-md cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={schoolScope.operational}
                  disabled={singleResetRunning}
                  onChange={(e) => setSchoolScope((prev) => ({ ...prev, operational: e.target.checked }))}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>
                  <span className="font-semibold text-slate-900 block">Operational Records</span>
                  <span className="text-[11px] text-slate-600">
                    Staff members, subject assignments, invitations, notifications, school audit logs, signatures, and linked user links/activation codes/Staff ID index.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 p-3 border border-slate-200 rounded-md cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={schoolScope.configuration}
                  disabled={singleResetRunning}
                  onChange={(e) => setSchoolScope((prev) => ({ ...prev, configuration: e.target.checked }))}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>
                  <span className="font-semibold text-slate-900 block">Configuration Records</span>
                  <span className="text-[11px] text-slate-600">
                    Classes, departments/sections, arms, subjects, assessment configs, grading scales, and remark configurations.
                  </span>
                </span>
              </label>
            </div>

            {schoolPreview && selectedSchool && schoolPreview.schoolId === selectedSchool.id && (
              <div className="border border-slate-200 rounded-md p-4 bg-slate-50 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-slate-900">
                    Preview for {schoolPreview.schoolName} ({schoolPreview.totalDocs} total scoped doc(s) across school)
                  </p>
                  <span className="text-slate-500">
                    Scanned {new Date(schoolPreview.scannedAt).toLocaleTimeString()}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {Object.entries(schoolPreview.subcollectionCounts)
                    .filter(([, count]) => count > 0)
                    .map(([name, count]) => (
                      <div key={name} className="bg-white border border-slate-200 rounded px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-slate-600 truncate">{name}</span>
                        <span className="font-mono font-semibold text-slate-900">{count}</span>
                      </div>
                    ))}
                  {Object.entries(schoolPreview.topCollectionCounts)
                    .filter(([, count]) => count > 0)
                    .map(([name, count]) => (
                      <div key={name} className="bg-white border border-amber-200 rounded px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-amber-800 truncate">{name}</span>
                        <span className="font-mono font-semibold text-amber-950">{count}</span>
                      </div>
                    ))}
                </div>
                {schoolPreview.totalDocs === 0 && (
                  <p className="text-emerald-800">No subcollection or linked operational documents currently exist for this school.</p>
                )}
              </div>
            )}

            {hasVerifiedSchoolBackup && schoolBackup && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-md p-3 text-xs text-emerald-950 space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                  Verified school backup ready: <span className="font-mono">{schoolBackup.filename}</span> ({formatByteSize(schoolBackup.totalBytes)})
                </p>
                <p className="text-emerald-900">
                  Bound to <span className="font-mono">{schoolBackup.schoolId}</span> · {schoolBackup.subcollectionDocCount} subcollection doc(s) · {schoolBackup.linkedTopDocCount} linked top-level doc(s)
                </p>
                <p className="font-mono text-[11px] text-emerald-800 break-all">
                  SHA-256: {schoolBackup.checksumHex}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-slate-600">
                {!selectedSchool
                  ? 'Select a school, select at least one scope, and export a verified backup to enable reset.'
                  : !hasSelectedScope
                  ? 'Select at least one reset scope category above.'
                  : !hasVerifiedSchoolBackup
                  ? 'Step required: Export & verify a backup for this exact school before resetting.'
                  : 'Backup verified for this school. Click Reset Selected School to confirm by exact school name.'}
              </p>
              <button
                type="button"
                disabled={!selectedSchool || !hasSelectedScope || !hasVerifiedSchoolBackup || singleResetRunning}
                onClick={() => {
                  setTypedSchoolName('');
                  setShowSingleResetModal(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-700 text-white rounded-md hover:bg-amber-800 disabled:opacity-40 whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                Reset Selected School...
              </button>
            </div>
          </div>
        )}

        {singleResetResult && (
          <div
            className={`rounded-md border p-4 text-xs space-y-1.5 ${
              singleResetResult.status === 'Success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <p className="font-semibold">{singleResetResult.summaryText}</p>
            <p className="font-mono text-[11px]">
              Operation ID: {singleResetResult.operationId} · Status: {singleResetResult.status} · Total Deleted: {singleResetResult.totalDeleted} · Skipped Ambiguous: {singleResetResult.skippedAmbiguousDocs}
            </p>
            <p className="text-[11px]">
              Recorded permanently in <span className="font-mono">platform_audit_logs</span> with backup checksum <span className="font-mono">{singleResetResult.backupChecksumHex.slice(0, 24)}...</span>
            </p>
            {singleResetResult.errors.length > 0 && (
              <ul className="list-disc pl-5 space-y-0.5 text-red-800">
                {singleResetResult.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Controlled Complete System Reset */}
      <div className="bg-white border-2 border-red-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-base font-bold text-red-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-700" aria-hidden="true" />
              Step 2 — Complete Controlled System Reset
            </h2>
            <p className="text-xs text-slate-700 leading-relaxed">
              Permanently deletes all existing Live Schools, legacy Test Environment schools, student records, academic scores, report cards, timetables, notifications, school audit logs, registration requests, invitations, activation codes, and school membership links so SmartReport starts fresh for Live Schools only.
            </p>
          </div>
          <button
            type="button"
            disabled={resetRunning}
            onClick={() => {
              setResetPhrase('');
              setResetStage(1);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-red-700 text-white rounded-md hover:bg-red-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            Reset SmartReport Data
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="bg-red-50 border border-red-200 rounded-md p-3.5 space-y-1.5">
            <p className="font-semibold text-red-950">Deleted by this reset</p>
            <ul className="list-disc pl-4 text-red-900 space-y-0.5">
              <li>All legacy Test Environment schools and subcollections</li>
              <li>All Live Schools and all 24 academic/operational subcollections</li>
              <li>All school registration requests (<span className="font-mono">school_registrations</span>)</li>
              <li>All staff invitations, activation codes &amp; Staff ID lookup records</li>
              <li>All <span className="font-mono">user_school_links</span> (revokes all old school logins)</li>
            </ul>
          </div>
          <div className="bg-emerald-50 border border-emerald-200 rounded-md p-3.5 space-y-1.5">
            <p className="font-semibold text-emerald-950">Strictly preserved</p>
            <ul className="list-disc pl-4 text-emerald-900 space-y-0.5">
              <li>System Owner account (<span className="font-mono">{ownerEmail}</span>)</li>
              <li>Platform branding &amp; system icon logo (<span className="font-mono">platform/settings</span>)</li>
              <li>Software releases (<span className="font-mono">platform_releases</span>)</li>
              <li>Protected platform audit trail (<span className="font-mono">platform_audit_logs</span>)</li>
              <li>Firebase config, security rules, Cloudflare Worker &amp; GitHub repo</li>
            </ul>
          </div>
        </div>

        <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded p-3">
          <strong>Important note about Firebase Authentication accounts:</strong> On the free Firebase Spark plan without a server-side Admin SDK, old school staff Auth profiles cannot be deleted from the browser. Resetting clears every school membership link, invitation, Staff ID index, and staff document so those accounts have zero access to SmartReport. If you also want old Auth email entries removed, delete them manually in the Firebase Console under Authentication &rarr; Users (keep <span className="font-mono">{ownerEmail}</span>).
        </p>

        {settings.lastResetSummary && (
          <p className="text-xs text-slate-700">
            <strong>Last recorded reset:</strong> {settings.lastResetSummary}
            {settings.lastResetAt ? ` (${new Date(settings.lastResetAt).toLocaleString()})` : ''}
          </p>
        )}

        {resetResult && (
          <div
            className={`rounded-md border p-4 text-xs space-y-2 ${
              resetResult.success
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <p className="font-semibold">{resetResult.summaryText}</p>
            <p>
              Deleted: {resetResult.deleted.liveSchools} live school(s), {resetResult.deleted.legacyTestingSchools} legacy test school(s), {resetResult.deleted.schoolSubDocs} school subcollection doc(s), {resetResult.deleted.registrations} registration(s), {resetResult.deleted.userSchoolLinks} user link(s), {resetResult.deleted.staffInvitations} invitation(s), {resetResult.deleted.activationCodes} activation code(s), {resetResult.deleted.staffIdIndex} Staff ID index entry(ies).
            </p>
            <p>
              Remaining check: Live={resetResult.remaining.liveSchools}, Test={resetResult.remaining.legacyTestingSchools}, Registrations={resetResult.remaining.registrations}, Links={resetResult.remaining.userSchoolLinks}, Invites={resetResult.remaining.staffInvitations}, Codes={resetResult.remaining.activationCodes}, StaffIndex={resetResult.remaining.staffIdIndex}.
            </p>
            {resetResult.errors.length > 0 && (
              <ul className="list-disc pl-5 space-y-0.5 text-red-800">
                {resetResult.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Stage 1 Reset Confirmation Modal */}
      {resetStage === 1 && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-stage1-title"
        >
          <div className="bg-white rounded-lg border border-slate-200 shadow-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h3 id="reset-stage1-title" className="text-base font-bold text-red-900 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-red-700" aria-hidden="true" />
                Confirm System Reset
              </h3>
              <button
                type="button"
                onClick={() => setResetStage(0)}
                aria-label="Close reset dialog"
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-800 leading-relaxed">
              Are you sure you want to reset SmartReport? All existing Test and Live School records, academic data and system activities will be permanently cleared.
            </p>
            <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs text-slate-700 space-y-1">
              <p>
                Current counts to clear: <strong>{summary?.totalSchools ?? 0}</strong> live school(s),{' '}
                <strong>{summary?.legacyTestingSchools ?? 0}</strong> legacy test school(s),{' '}
                <strong>{summary?.totalRegistrations ?? 0}</strong> registration(s),{' '}
                <strong>{summary?.totalActiveStaff ?? 0}</strong> active staff,{' '}
                <strong>{summary?.totalStudents ?? 0}</strong> students.
              </p>
              <p>Last backup: <strong>{lastBackupDisplay}</strong></p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleExportBackup}
                disabled={backingUp}
                className="px-3.5 py-2 text-xs font-semibold border border-blue-900 text-blue-900 rounded-md hover:bg-blue-50 mr-auto"
              >
                {backingUp ? 'Exporting...' : 'Download Backup First'}
              </button>
              <button
                type="button"
                onClick={() => setResetStage(0)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setResetStage(2)}
                className="px-4 py-2 text-xs font-semibold bg-red-700 text-white rounded-md hover:bg-red-800"
              >
                Continue to Final Confirmation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stage 2 Final Typed Phrase Modal */}
      {resetStage === 2 && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-stage2-title"
        >
          <div className="bg-white rounded-lg border-2 border-red-300 shadow-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h3 id="reset-stage2-title" className="text-base font-bold text-red-900">
                Final Reset Confirmation
              </h3>
              {!resetRunning && (
                <button
                  type="button"
                  onClick={() => setResetStage(0)}
                  aria-label="Close final confirmation"
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>
            <p className="text-sm text-slate-700">
              Type <strong className="font-mono text-red-900">{RESET_CONFIRMATION_PHRASE}</strong> exactly below to authorize permanent deletion of all Test and Live School records and reset SmartReport to a clean Live Schools state.
            </p>
            <input
              type="text"
              autoFocus
              disabled={resetRunning}
              value={resetPhrase}
              onChange={(e) => setResetPhrase(e.target.value)}
              placeholder={RESET_CONFIRMATION_PHRASE}
              aria-label="Type RESET SMARTREPORT to confirm"
              className="w-full px-3 py-2 border border-red-300 rounded-md text-sm font-mono focus:outline-none focus:ring-2 focus:ring-red-500"
            />
            {resetProgress && (
              <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs text-slate-800 space-y-1">
                <p className="font-semibold flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-red-700" aria-hidden="true" />
                  {resetProgress.stage}
                </p>
                <p className="text-slate-600 font-mono">
                  Documents cleared so far: {resetProgress.completedDocs}
                  {resetProgress.detail ? ` (${resetProgress.detail})` : ''}
                </p>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={resetRunning}
                onClick={() => setResetStage(0)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetRunning || !isResetPhraseConfirmed(resetPhrase)}
                onClick={handleRunCompleteReset}
                className="px-4 py-2 text-xs font-semibold bg-red-700 text-white rounded-md hover:bg-red-800 disabled:opacity-40"
              >
                {resetRunning ? 'Resetting System...' : 'Confirm Permanent Reset'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear Flagged Test Data Confirmation Modal */}
      {showClearTestModal && scanResult && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-test-title"
        >
          <div className="bg-white rounded-lg border border-amber-300 shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 id="clear-test-title" className="text-base font-bold text-slate-950">
              Confirm Flagged Test Data Cleanup
            </h3>
            <p className="text-sm text-slate-700">
              Delete <strong>{scanResult.totalFlaggedDocs}</strong> explicitly flagged test record(s)
              {scanResult.flaggedSchools.length > 0
                ? ` and ${scanResult.flaggedSchools.length} flagged school(s)`
                : ''}
              ? All <strong>{scanResult.excludedUnmarkedDocs}</strong> unmarked Live School records will remain untouched.
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={clearingTestData}
                onClick={() => setShowClearTestModal(false)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingTestData}
                onClick={handleConfirmClearTestData}
                className="px-4 py-2 text-xs font-semibold bg-amber-700 text-white rounded-md hover:bg-amber-800 disabled:opacity-50"
              >
                {clearingTestData ? 'Clearing...' : 'Confirm Cleanup'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Individual Live School Reset Final Confirmation Modal */}
      {showSingleResetModal && selectedSchool && schoolBackup && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="single-reset-title"
        >
          <div className="bg-white rounded-lg border-2 border-amber-400 shadow-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h3 id="single-reset-title" className="text-base font-bold text-slate-950 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-700" aria-hidden="true" />
                Confirm Individual Live School Reset
              </h3>
              {!singleResetRunning && (
                <button
                  type="button"
                  onClick={() => setShowSingleResetModal(false)}
                  aria-label="Close individual reset confirmation"
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded p-3 text-xs text-amber-950 space-y-1">
              <p>
                Target school: <strong>{selectedSchool.name}</strong> (<span className="font-mono">{selectedSchool.id}</span>)
              </p>
              <p>
                Selected scope:{' '}
                <strong>
                  {[
                    schoolScope.academic ? 'Academic' : '',
                    schoolScope.operational ? 'Operational' : '',
                    schoolScope.configuration ? 'Configuration' : '',
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </strong>
              </p>
              <p>
                Verified backup: <span className="font-mono">{schoolBackup.filename}</span>
              </p>
              <p className="text-emerald-900 font-semibold">
                Other schools and this school&apos;s identity/registration root record remain strictly preserved.
              </p>
            </div>
            <p className="text-sm text-slate-700">
              Type the exact school name <strong className="text-slate-950">{selectedSchool.name}</strong> below to authorize this scoped reset.
            </p>
            <input
              type="text"
              autoFocus
              disabled={singleResetRunning}
              value={typedSchoolName}
              onChange={(e) => setTypedSchoolName(e.target.value)}
              placeholder={selectedSchool.name}
              aria-label={`Type ${selectedSchool.name} to confirm`}
              className="w-full px-3 py-2 border border-amber-400 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
            {singleResetProgress && (
              <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs text-slate-800 space-y-1">
                <p className="font-semibold flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-700" aria-hidden="true" />
                  {singleResetProgress.stage}
                </p>
                <p className="text-slate-600 font-mono">
                  Documents removed so far: {singleResetProgress.completedDocs}
                </p>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={singleResetRunning}
                onClick={() => setShowSingleResetModal(false)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={singleResetRunning || !isSchoolNameConfirmed(typedSchoolName, selectedSchool.name)}
                onClick={handleExecuteIndividualReset}
                className="px-4 py-2 text-xs font-semibold bg-amber-700 text-white rounded-md hover:bg-amber-800 disabled:opacity-40"
              >
                {singleResetRunning ? 'Resetting School...' : 'Confirm Scoped School Reset'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear All System Activities Confirmation Modal */}
      {showClearActivitiesModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-activities-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <h3 id="clear-activities-modal-title" className="text-base font-bold text-slate-950">
                Clear All System Activities
              </h3>
              <button
                type="button"
                disabled={clearingActivities}
                onClick={() => setShowClearActivitiesModal(false)}
                className="p-1 text-slate-500 hover:text-slate-800"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">
              This will permanently delete{' '}
              <strong>{summary?.totalSchoolActivities ?? 'all'}</strong> school activity log(s) and{' '}
              <strong>{summary?.totalPlatformActivities ?? 'all'}</strong> platform activity log(s) so
              System Activities resets to <strong>0 school · 0 platform</strong>. This cannot be undone.
            </p>
            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-2.5">
              Schools, staff accounts, students, assessments, attendance, and report cards are completely unaffected.
            </p>
            {clearActivitiesProgress && (
              <p className="text-xs text-blue-900 font-medium">{clearActivitiesProgress}</p>
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={clearingActivities}
                onClick={() => setShowClearActivitiesModal(false)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 bg-white text-slate-700 rounded-md hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingActivities}
                onClick={() => {
                  void handleConfirmClearActivities();
                }}
                className="px-4 py-2 text-xs font-semibold bg-red-700 text-white rounded-md hover:bg-red-800 disabled:opacity-50"
              >
                {clearingActivities ? 'Clearing...' : 'Confirm & Clear All'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function StatCard({
  label,
  value,
  sub,
  tone = 'slate',
}: {
  label: string;
  value: string;
  sub: string;
  tone?: 'slate' | 'emerald' | 'amber' | 'red';
}) {
  const valueTone =
    tone === 'emerald'
      ? 'text-emerald-800'
      : tone === 'amber'
      ? 'text-amber-800'
      : tone === 'red'
      ? 'text-red-800'
      : 'text-slate-950';
  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-xl font-bold tabular-nums mt-1 ${valueTone}`}>{value}</p>
      <p className="text-[11px] text-slate-500 mt-1 leading-snug">{sub}</p>
    </div>
  );
}
