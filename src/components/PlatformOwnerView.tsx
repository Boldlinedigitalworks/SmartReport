import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Database,
  Download,
  Eye,
  GitBranch,
  History,
  ImagePlus,
  LogOut,
  School,
  Shield,
  Sliders,
  Trash2,
  UserCircle2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AuditLogEntry,
  MaintenanceModuleKey,
  OwnerDirectMessage,
  OwnerDirectMessageStatus,
  PlatformSettings,
  School as SchoolType,
  SchoolRegistrationRequest,
  SoftwareRelease,
  SystemOwnerProfile,
} from '../types/smartreport';
import { MAINTENANCE_MODULES } from '../utils/permissions';
import { StatusText } from './StatusText';
import { ActionNotice } from './ActionNotice';
import { MyProfilePanel } from './school/OperationsAndProfilePanels';
import { PWAInstallButton } from './PWAInstallButton';
import { AppHeader } from './AppHeader';
import { DataManagementPanel } from './owner/DataManagementPanel';
import { DEFAULT_OWNER_PROFILE, OwnerProfilePanel } from './owner/OwnerProfilePanel';
import {
  compressImageFileToDataUrl,
  isSafeDataImageUrl,
  makeUniqueId,
  MAX_IMAGE_UPLOAD_BYTES,
  validateImageUpload,
} from '../utils/security';
import {
  downloadPwaIconZip,
  generatePwaIconPackFromDataUrl,
  normalizeIconBgColor,
  type GeneratedPwaIconPack,
  type IconBgColor,
} from '../utils/pwaIcons';
import type { OwnerNavSectionId } from '../utils/routing';
import {
  clearAllSystemActivities,
  type BackupExportResult,
  type ClearSystemActivitiesResult,
  type ExplicitTestDataClearResult,
  type PlatformDataSummary,
  type SystemResetResult,
} from '../lib/ownerDataService';

type OwnerSection = OwnerNavSectionId;

export function PlatformOwnerView({
  ownerName,
  ownerEmail,
  settings,
  releases,
  liveSchools,
  registrationRequests,
  linkedSchool,
  openingSchoolId,
  auditLogs,
  dataSummary,
  dataSummaryLoading,
  activeSection,
  onNavigateSection,
  onToggleRegistration,
  onToggleMaintenance,
  onUpdateSystemLogo,
  onOpenSchool,
  onToggleSchoolStatus,
  onDeleteLiveSchool,
  onApproveRegistration,
  onRejectRegistration,
  onCreateRelease,
  onUpdateRelease,
  onRollbackLive,
  onSaveOwnerProfile,
  ownerProfile,
  onSaveOwnerPublicProfile,
  onRefreshSummary,
  onBackupCompleted,
  onResetCompleted,
  onTestDataCleared,
  onActivitiesCleared,
  onAuditEvent,
  onRefresh,
  isRefreshing,
  onSignOut,
}: {
  ownerName: string;
  ownerEmail: string;
  settings: PlatformSettings;
  releases: SoftwareRelease[];
  liveSchools: SchoolType[];
  registrationRequests: SchoolRegistrationRequest[];
  linkedSchool?: SchoolType | null;
  openingSchoolId?: string | null;
  auditLogs: AuditLogEntry[];
  dataSummary: PlatformDataSummary | null;
  dataSummaryLoading: boolean;
  ownerMessages?: OwnerDirectMessage[];
  onMarkMessageStatus?: (id: string, status: OwnerDirectMessageStatus) => Promise<void>;
  onDeleteMessage?: (id: string) => Promise<void>;
  onRefreshMessages?: () => Promise<void>;
  activeSection?: OwnerNavSectionId;
  onNavigateSection?: (sec: OwnerNavSectionId) => void;
  onToggleRegistration: (open: boolean, reason: string) => Promise<void> | void;
  onToggleMaintenance: (
    key: MaintenanceModuleKey,
    enabled: boolean,
    reason: string
  ) => void;
  onUpdateSystemLogo: (
    dataUrl: string | undefined,
    bgColor?: IconBgColor
  ) => Promise<void> | void;
  onOpenSchool: (school: SchoolType) => void;
  onToggleSchoolStatus: (school: SchoolType) => Promise<void> | void;
  onDeleteLiveSchool: (school: SchoolType) => Promise<void>;
  onApproveRegistration: (
    req: SchoolRegistrationRequest,
    reviewNote: string
  ) => Promise<string | null>;
  onRejectRegistration: (
    req: SchoolRegistrationRequest,
    reviewNote: string
  ) => Promise<void>;
  onCreateRelease: (release: SoftwareRelease) => void;
  onUpdateRelease: (release: SoftwareRelease, auditAction: string) => void;
  onRollbackLive: (targetReleaseId: string, reason: string) => void;
  onSaveOwnerProfile: (patch: {
    displayName: string;
    phone: string;
    email: string;
  }) => Promise<void>;
  ownerProfile?: SystemOwnerProfile;
  onSaveOwnerPublicProfile?: (next: SystemOwnerProfile) => Promise<void>;
  onRefreshSummary: () => Promise<void>;
  onBackupCompleted: (result: BackupExportResult) => Promise<void>;
  onResetCompleted: (result: SystemResetResult) => Promise<void>;
  onTestDataCleared: (
    result: ExplicitTestDataClearResult,
    affectedSchools: string[]
  ) => Promise<void>;
  onActivitiesCleared?: (result: ClearSystemActivitiesResult) => Promise<void>;
  onAuditEvent: (
    action: string,
    targetType: string,
    targetId: string,
    reason: string
  ) => Promise<void>;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  onSignOut: () => void;
}) {
  const [localSection, setLocalSection] = useState<OwnerSection>('overview');
  const rawSection = activeSection ?? localSection;
  const section: OwnerSection = rawSection === 'messages' ? 'overview' : rawSection;
  const setSection = (next: OwnerSection) => {
    setLocalSection(next);
    onNavigateSection?.(next);
  };

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [regReason, setRegReason] = useState('');
  const [regConfirmTarget, setRegConfirmTarget] = useState<boolean | null>(null);
  const [regBusy, setRegBusy] = useState(false);

  const [maintReasons, setMaintReasons] = useState<Record<string, string>>({});
  const [auditSearch, setAuditSearch] = useState('');
  const [schoolSearch, setSchoolSearch] = useState('');
  const [schoolStatusFilter, setSchoolStatusFilter] = useState<'All' | 'Active' | 'Suspended'>('All');
  const [selectedSchoolDetails, setSelectedSchoolDetails] = useState<SchoolType | null>(null);
  const [statusConfirmSchool, setStatusConfirmSchool] = useState<SchoolType | null>(null);
  const [deleteConfirmSchool, setDeleteConfirmSchool] = useState<SchoolType | null>(null);
  const [deleteConfirmCode, setDeleteConfirmCode] = useState('');
  const [schoolActionBusy, setSchoolActionBusy] = useState(false);

  const [logoError, setLogoError] = useState('');
  const [logoBusy, setLogoBusy] = useState(false);
  const [iconPreviewPack, setIconPreviewPack] = useState<GeneratedPwaIconPack | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const selectedIconBg: IconBgColor = normalizeIconBgColor(settings.systemLogoBgColor);

  useEffect(() => {
    const logo = settings.systemLogoDataUrl;
    if (!logo || !isSafeDataImageUrl(logo)) {
      setIconPreviewPack(null);
      return;
    }
    let cancelled = false;
    void generatePwaIconPackFromDataUrl(logo, {
      bgColor: selectedIconBg,
      version: settings.systemLogoVersion,
    })
      .then((pack) => {
        if (!cancelled) setIconPreviewPack(pack);
      })
      .catch(() => {
        if (!cancelled) setIconPreviewPack(null);
      });
    return () => {
      cancelled = true;
    };
  }, [settings.systemLogoDataUrl, settings.systemLogoVersion, selectedIconBg]);

  // Registration review state
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [busyReqId, setBusyReqId] = useState<string | null>(null);
  const [reqError, setReqError] = useState('');

  // Release form state (inside System Settings)
  const [verNum, setVerNum] = useState('');
  const [relName, setRelName] = useState('');
  const [relDesc, setRelDesc] = useState('');
  const [relChanges, setRelChanges] = useState('');
  const [testNote, setTestNote] = useState('');
  const [rollbackReason, setRollbackReason] = useState('');
  const [feedback, setFeedback] = useState('');
  const [errorNotice, setErrorNotice] = useState('');

  const activeLiveRelease = releases.find(
    (r) => r.id === settings.activeLiveReleaseId
  );
  const maintenanceCount = Object.values(settings.maintenanceModules).filter(
    (m) => m.underMaintenance
  ).length;
  const pendingRegCount = registrationRequests.filter(
    (r) => r.status === 'Pending'
  ).length;
  const activeSchoolsCount = liveSchools.filter((s) => s.status === 'Active').length;
  const suspendedSchoolsCount = liveSchools.filter((s) => s.status === 'Suspended').length;

  const navItems: {
    key: OwnerSection;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }[] = [
    {
      key: 'overview',
      label: 'Dashboard',
      icon: <Shield className="w-4 h-4" />,
    },
    {
      key: 'schools',
      label: 'Schools',
      icon: <School className="w-4 h-4" />,
    },
    {
      key: 'approvals',
      label: 'School Registrations',
      icon: <ClipboardList className="w-4 h-4" />,
      badge: pendingRegCount,
    },
    {
      key: 'data_management',
      label: 'Data Management',
      icon: <Database className="w-4 h-4" />,
      badge: dataSummary && dataSummary.legacyTestingSchools > 0 ? dataSummary.legacyTestingSchools : undefined,
    },
    {
      key: 'audit',
      label: 'System Activities',
      icon: <History className="w-4 h-4" />,
    },
    {
      key: 'maintenance',
      label: 'System Settings',
      icon: <Sliders className="w-4 h-4" />,
    },
    {
      key: 'profile',
      label: 'My Profile',
      icon: <UserCircle2 className="w-4 h-4" />,
    },
  ];

  const notify = (msg: string) => {
    setErrorNotice('');
    setFeedback(msg);
  };

  const handleSystemLogoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setLogoError('');
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const check = validateImageUpload(file, MAX_IMAGE_UPLOAD_BYTES);
    if (!check.valid) {
      setLogoError(check.error ?? 'Please upload a valid PNG, JPEG, or WebP icon image (max 2 MB).');
      return;
    }
    setLogoBusy(true);
    try {
      const optimized = await compressImageFileToDataUrl(file, {
        maxDimension: 512,
        targetChars: 420_000,
      });
      if (!isSafeDataImageUrl(optimized.dataUrl)) {
        setLogoError('The selected file could not be read as a valid image.');
        return;
      }
      await onUpdateSystemLogo(optimized.dataUrl, selectedIconBg);
      notify(
        optimized.compressed
          ? `System icon logo updated and PWA icons regenerated (optimized from ${Math.round(optimized.originalBytes / 1024)} KB to ${Math.round(optimized.outputBytes / 1024)} KB).`
          : 'SmartReport system icon logo updated and PWA icons regenerated.'
      );
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Unable to process system logo image.');
    } finally {
      setLogoBusy(false);
    }
  };

  const handleSelectIconBg = async (bg: IconBgColor) => {
    if (!settings.systemLogoDataUrl || bg === selectedIconBg || logoBusy) return;
    setLogoBusy(true);
    setLogoError('');
    try {
      await onUpdateSystemLogo(settings.systemLogoDataUrl, bg);
      notify(`Updated app icon backdrop to ${bg === '#FFFFFF' ? 'White' : 'SmartReport Navy'}.`);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Could not update icon backdrop.');
    } finally {
      setLogoBusy(false);
    }
  };

  const handleDownloadIconPack = () => {
    if (!iconPreviewPack) return;
    try {
      downloadPwaIconZip(iconPreviewPack);
      notify('Downloaded static PWA icon pack ZIP (extract PNGs into public/ before deploying).');
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Failed to build icon pack ZIP.');
    }
  };

  const handleConfirmRegistrationToggle = async () => {
    if (regConfirmTarget === null || regBusy) return;
    setRegBusy(true);
    try {
      const next = regConfirmTarget;
      await onToggleRegistration(
        next,
        regReason.trim() ||
          (next
            ? 'System Owner opened school registration'
            : 'System Owner closed school registration')
      );
      setRegReason('');
      setRegConfirmTarget(null);
      notify(
        next
          ? 'School Registration is now Open.'
          : 'School Registration is now Closed. Existing approved schools continue operating normally.'
      );
    } catch (err) {
      setErrorNotice(
        err instanceof Error
          ? `Failed to update registration status: ${err.message}`
          : 'Failed to update registration status.'
      );
    } finally {
      setRegBusy(false);
    }
  };

  const [showClearActivitiesModal, setShowClearActivitiesModal] = useState(false);
  const [clearingActivities, setClearingActivities] = useState(false);

  const handleConfirmClearAllActivities = async () => {
    if (clearingActivities) return;
    setClearingActivities(true);
    setErrorNotice('');
    try {
      const res = await clearAllSystemActivities({
        liveSchoolIds: liveSchools.map((s) => s.id),
      });
      setShowClearActivitiesModal(false);
      if (onActivitiesCleared) {
        await onActivitiesCleared(res);
      } else {
        await onRefreshSummary();
      }
      if (res.success) {
        notify(
          `Cleared ${res.deletedSchoolLogs} school and ${res.deletedPlatformLogs} platform activity log(s). System Activities is now 0 school · 0 platform.`
        );
      } else {
        setErrorNotice(
          `Partially cleared logs (${res.deletedSchoolLogs} school, ${res.deletedPlatformLogs} platform). ${res.errors[0] ?? ''}`
        );
      }
    } catch (err) {
      setErrorNotice(
        err instanceof Error
          ? `Failed to clear system activities: ${err.message}`
          : 'Failed to clear system activities.'
      );
    } finally {
      setClearingActivities(false);
    }
  };

  const handleConfirmSchoolStatusToggle = async () => {
    if (!statusConfirmSchool || schoolActionBusy) return;
    setSchoolActionBusy(true);
    try {
      const target = statusConfirmSchool;
      await onToggleSchoolStatus(target);
      setStatusConfirmSchool(null);
      notify(
        target.status === 'Active'
          ? `${target.name} has been suspended.`
          : `${target.name} has been reactivated.`
      );
    } catch (err) {
      setErrorNotice(
        err instanceof Error ? err.message : 'Unable to update school status.'
      );
    } finally {
      setSchoolActionBusy(false);
    }
  };

  const handleConfirmDeleteSchool = async () => {
    if (!deleteConfirmSchool || schoolActionBusy) return;
    if (deleteConfirmCode.trim().toUpperCase() !== deleteConfirmSchool.code.toUpperCase()) return;
    setSchoolActionBusy(true);
    try {
      const target = deleteConfirmSchool;
      await onDeleteLiveSchool(target);
      setDeleteConfirmSchool(null);
      setDeleteConfirmCode('');
      notify(`Deleted school "${target.name}" and its records.`);
    } catch (err) {
      setErrorNotice(
        err instanceof Error ? err.message : 'Unable to delete school.'
      );
    } finally {
      setSchoolActionBusy(false);
    }
  };

  const handleNewRelease = (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date().toISOString();
    const release: SoftwareRelease = {
      id: makeUniqueId('rel'),
      versionNumber: verNum.trim(),
      releaseName: relName.trim(),
      description: relDesc.trim(),
      changes: relChanges
        .split('\n')
        .map((c) => c.trim())
        .filter(Boolean),
      testingResults: testNote.trim() || 'Prepared for live rollout verification.',
      testingPassed: false,
      approvalStatus: 'Draft',
      deploymentStatus: 'Prepared',
      previousStableVersion: activeLiveRelease?.versionNumber,
      createdAt: now,
      createdBy: ownerName,
    };
    onCreateRelease(release);
    setVerNum('');
    setRelName('');
    setRelDesc('');
    setRelChanges('');
    setTestNote('');
    notify(`Prepared release ${release.versionNumber}.`);
  };

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.actorName.toLowerCase().includes(q) ||
        (l.reason ?? '').toLowerCase().includes(q) ||
        l.targetId.toLowerCase().includes(q) ||
        l.targetType.toLowerCase().includes(q)
    );
  }, [auditLogs, auditSearch]);

  const filteredSchools = useMemo(() => {
    const q = schoolSearch.trim().toLowerCase();
    return liveSchools.filter((s) => {
      if (schoolStatusFilter !== 'All' && s.status !== schoolStatusFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        (s.contactEmail ?? '').toLowerCase().includes(q) ||
        (s.contactPhone ?? '').toLowerCase().includes(q)
      );
    });
  }, [liveSchools, schoolSearch, schoolStatusFilter]);

  const renderLogoCard = () => (
    <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-950">System Icon Logo &amp; App Icons</h2>
          <p className="text-sm text-slate-600 mt-1">
            Upload the official SmartReport logo (PNG, JPEG, or WebP, max 2 MB). This exact System Owner logo — never school logos — is automatically sized for the browser favicon, Android/Desktop install icons (192×192, 512×512), iOS home screen (180×180), and Android adaptive maskable safe zone.
          </p>
        </div>
        {settings.systemLogoVersion && (
          <span className="text-xs font-mono text-slate-500 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded">
            v{settings.systemLogoVersion}
          </span>
        )}
      </div>

      <ActionNotice
        message={logoError}
        kind="error"
        duration="6s"
        onDismiss={() => setLogoError('')}
        className="rounded"
      />

      <div className="flex flex-wrap items-center gap-5">
        <div
          className="w-20 h-20 border border-slate-300 rounded-lg flex items-center justify-center p-2 shrink-0"
          style={{ backgroundColor: selectedIconBg }}
        >
          <img
            src={
              isSafeDataImageUrl(settings.systemLogoDataUrl)
                ? settings.systemLogoDataUrl
                : '/pwa-192x192.png'
            }
            alt="SmartReport system icon"
            className="w-full h-full object-contain"
          />
        </div>

        <div className="space-y-3 flex-1 min-w-[240px]">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={logoInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleSystemLogoFile}
              className="sr-only"
              aria-label="Upload system icon logo"
            />
            <button
              type="button"
              disabled={logoBusy}
              onClick={() => logoInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800 disabled:opacity-50"
            >
              <ImagePlus className="w-4 h-4" aria-hidden="true" />
              {logoBusy
                ? 'Generating Icons...'
                : settings.systemLogoDataUrl
                ? 'Replace Icon Logo'
                : 'Upload Icon Logo'}
            </button>
            {iconPreviewPack && (
              <button
                type="button"
                disabled={logoBusy}
                onClick={handleDownloadIconPack}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50 disabled:opacity-50"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                Download Icon Pack (.zip)
              </button>
            )}
            {settings.systemLogoDataUrl && (
              <button
                type="button"
                disabled={logoBusy}
                onClick={() => {
                  void onUpdateSystemLogo(undefined);
                  notify('System icon logo removed.');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium border border-red-300 text-red-700 rounded-md hover:bg-red-50 disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                Remove Logo
              </button>
            )}
          </div>

          {settings.systemLogoDataUrl && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="font-medium text-slate-700">Icon backdrop:</span>
              <button
                type="button"
                disabled={logoBusy}
                onClick={() => void handleSelectIconBg('#0F2A44')}
                className={`px-2.5 py-1 rounded border font-medium transition-colors ${
                  selectedIconBg === '#0F2A44'
                    ? 'border-blue-900 bg-[#0F2A44] text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                SmartReport Navy
              </button>
              <button
                type="button"
                disabled={logoBusy}
                onClick={() => void handleSelectIconBg('#FFFFFF')}
                className={`px-2.5 py-1 rounded border font-medium transition-colors ${
                  selectedIconBg === '#FFFFFF'
                    ? 'border-blue-900 bg-slate-100 text-slate-950 ring-1 ring-blue-900'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                White
              </button>
            </div>
          )}
        </div>
      </div>

      {iconPreviewPack && (
        <div className="border-t border-slate-200 pt-4 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Generated App Icon Previews
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="border border-slate-200 rounded-md p-3 bg-slate-50 flex items-center gap-3">
              <div className="w-10 h-10 rounded border border-slate-300 bg-white flex items-center justify-center p-1 shrink-0">
                <img
                  src={iconPreviewPack.favicon64DataUrl}
                  alt="Browser favicon preview"
                  className="w-7 h-7 object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900">Browser Favicon</p>
                <p className="text-xs text-slate-500">64×64 PNG</p>
              </div>
            </div>

            <div className="border border-slate-200 rounded-md p-3 bg-slate-50 flex items-center gap-3">
              <img
                src={iconPreviewPack.icon192DataUrl}
                alt="Home screen 192x192 icon preview"
                className="w-12 h-12 rounded-xl border border-slate-300 shrink-0"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900">Home Screen Icon</p>
                <p className="text-xs text-slate-500">192×192 &amp; 512×512 PNG</p>
              </div>
            </div>

            <div className="border border-slate-200 rounded-md p-3 bg-slate-50 flex items-center gap-3">
              <img
                src={iconPreviewPack.maskable512DataUrl}
                alt="Android circular maskable icon preview"
                className="w-12 h-12 rounded-full border border-slate-300 shrink-0"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900">Android Circle Crop</p>
                <p className="text-xs text-slate-500">Maskable 512×512 (16% pad)</p>
              </div>
            </div>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            Browser tabs, bookmarks, favicon, login, header, and desktop installs update immediately when you replace this logo. For mobile home-screen installed apps (Android &amp; iOS), download the ZIP pack above, replace the matching files in <span className="font-mono text-slate-700">public/</span>, and redeploy so the OS can refresh its static app icon.
          </p>
        </div>
      )}
    </section>
  );

  return (
    <div className="min-h-[100dvh] w-full max-w-full bg-slate-50 flex">
      {/* Sidebar */}
      <aside
        className={`safe-top safe-bottom fixed inset-y-0 left-0 z-40 w-64 bg-slate-950 text-slate-100 flex flex-col transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={
                isSafeDataImageUrl(settings.systemLogoDataUrl)
                  ? settings.systemLogoDataUrl
                  : '/pwa-192x192.png'
              }
              alt="SmartReport system icon"
              className="w-8 h-8 object-contain rounded-full bg-white p-0.5 shrink-0"
            />
            <span className="text-lg font-bold tracking-tight text-white truncate">
              SmartReport
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden text-slate-400 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-slate-800 text-xs text-slate-400">
          <p className="font-medium text-slate-200">
            System Administrator (System Owner)
          </p>
          <p className="truncate mt-0.5">{ownerEmail}</p>
        </div>

        <nav
          className="flex-1 p-3 space-y-1 overflow-y-auto"
          aria-label="Platform owner navigation"
        >
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setSection(item.key);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                section === item.key
                  ? 'bg-blue-900 text-white'
                  : 'text-slate-300 hover:bg-slate-900 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                {item.icon}
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge ? (
                <span className="px-1.5 py-0.5 text-[11px] font-bold bg-amber-400 text-slate-950 rounded-full">
                  {item.badge}
                </span>
              ) : null}
            </button>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-800 space-y-2">
          <PWAInstallButton variant="sidebar" />
          {linkedSchool && (
            <button
              type="button"
              disabled={openingSchoolId === linkedSchool.id}
              onClick={() => onOpenSchool(linkedSchool)}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-amber-300 bg-white/5 hover:bg-white/10 rounded-md transition-colors"
            >
              <span className="truncate">Open {linkedSchool.code}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}
          <button
            type="button"
            onClick={onSignOut}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-300 hover:text-white hover:bg-slate-900 rounded-md"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <AppHeader
          brandLogoUrl={settings.systemLogoDataUrl || '/pwa-192x192.png'}
          brandTitle="SmartReport"
          brandSubtitle="Live Schools Platform"
          currentModuleTitle={
            navItems.find((n) => n.key === section)?.label ?? 'Dashboard'
          }
          displayName={ownerName}
          roleLabel="System Owner"
          showNotifications={false}
          badgeText={`v${activeLiveRelease?.versionNumber ?? '1.0.0'}`}
          badgeTone="emerald"
          onOpenMobileMenu={() => setMobileNavOpen(true)}
          onProfileClick={() => setSection('profile')}
          onRefresh={onRefresh}
          isRefreshing={isRefreshing}
          onSignOut={onSignOut}
        />

        <ActionNotice
          message={errorNotice}
          kind="error"
          duration="6s"
          onDismiss={() => setErrorNotice('')}
          className="mx-4 sm:mx-6 mt-4 rounded-md"
        />
        <ActionNotice
          message={feedback}
          kind="success"
          duration="4s"
          onDismiss={() => setFeedback('')}
          className="mx-4 sm:mx-6 mt-4 rounded-md"
        />

        <main className="safe-bottom flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full space-y-6">
          {/* === DASHBOARD === */}
          {section === 'overview' && (
            <>
              <div>
                <h1 className="text-2xl font-bold text-slate-950">
                  System Owner Dashboard
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  Live Schools oversight, registration control, service status, and protected audit logs.
                </p>
              </div>

              {dataSummary && dataSummary.legacyTestingSchools > 0 && (
                <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs text-amber-950">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <p>
                      <strong>{dataSummary.legacyTestingSchools}</strong> legacy Test Environment school record(s) still remain. Open <strong>Data Management</strong> to back up and complete the controlled system reset.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('data_management')}
                    className="px-3 py-1.5 text-xs font-semibold bg-amber-800 text-white rounded hover:bg-amber-900 whitespace-nowrap"
                  >
                    Open Data Management
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <button
                  type="button"
                  onClick={() => setSection('schools')}
                  className="text-left bg-white border border-slate-200 hover:border-blue-950 rounded-lg p-4 transition-colors"
                >
                  <p className="text-xs text-slate-500">Live Schools</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-950 mt-1">
                    {liveSchools.length}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {activeSchoolsCount} active · {suspendedSchoolsCount} suspended
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('approvals')}
                  className="text-left bg-white border border-slate-200 hover:border-blue-950 rounded-lg p-4 transition-colors"
                >
                  <p className="text-xs text-slate-500">Pending Registrations</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-950 mt-1">
                    {pendingRegCount}
                  </p>
                  <p className="text-xs font-medium text-blue-900 mt-1">
                    Review queue &rarr;
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('data_management')}
                  className="text-left bg-white border border-slate-200 hover:border-blue-950 rounded-lg p-4 transition-colors"
                >
                  <p className="text-xs text-slate-500">Active Staff / Students</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-950 mt-1">
                    {dataSummary
                      ? `${dataSummary.totalActiveStaff} / ${dataSummary.totalStudents}`
                      : '—'}
                  </p>
                  <p className="text-xs font-medium text-blue-900 mt-1">
                    Data Management &rarr;
                  </p>
                </button>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">System &amp; Maintenance</p>
                  <p className="text-lg font-semibold mt-1">
                    <StatusText
                      status={
                        dataSummary?.dbConnected === false ? 'Suspended' : 'Active'
                      }
                    />
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {maintenanceCount} of {MAINTENANCE_MODULES.length} module(s) paused
                  </p>
                </div>
              </div>

              {/* Professional School Registration Open/Close Control Card */}
              <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <h2 className="text-base font-semibold text-slate-950">
                      School Registration Control
                    </h2>
                    <p
                      className={`text-sm font-semibold ${
                        settings.registrationOpen
                          ? 'text-emerald-800'
                          : 'text-slate-700'
                      }`}
                    >
                      {settings.registrationOpen
                        ? 'School Registration is Open'
                        : 'School Registration is Currently Closed'}
                    </p>
                    <p className="text-xs text-slate-600">
                      {settings.registrationOpen
                        ? 'New schools can submit registration requests for System Owner approval.'
                        : 'New school registration requests are paused. Existing approved schools continue operating normally.'}
                    </p>
                  </div>
                  <StatusText
                    status={settings.registrationOpen ? 'Active' : 'Closed'}
                  />
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={regReason}
                    onChange={(e) => setRegReason(e.target.value)}
                    placeholder="Optional note for audit trail"
                    className="flex-1 px-3 py-2 border border-slate-300 rounded-md text-sm"
                  />
                  <button
                    type="button"
                    disabled={regBusy}
                    onClick={() => setRegConfirmTarget(!settings.registrationOpen)}
                    className={`px-4 py-2 text-sm font-semibold rounded-md whitespace-nowrap shrink-0 disabled:opacity-50 ${
                      settings.registrationOpen
                        ? 'bg-red-700 text-white hover:bg-red-800'
                        : 'bg-blue-950 text-white hover:bg-blue-900'
                    }`}
                  >
                    {settings.registrationOpen
                      ? 'Close Registration'
                      : 'Open Registration'}
                  </button>
                </div>
              </section>

              {liveSchools.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-slate-950">
                        Registered Live Schools
                      </h2>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Quick access to active and suspended school workspaces.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSection('schools')}
                      className="text-xs font-semibold text-blue-900 hover:underline"
                    >
                      View all ({liveSchools.length})
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {liveSchools.slice(0, 5).map((sch) => (
                      <div
                        key={sch.id}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {sch.name}
                          </p>
                          <p className="text-xs text-slate-500">
                            <span className="font-mono">{sch.code}</span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <StatusText status={sch.status} className="text-xs" />
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={openingSchoolId === sch.id}
                          onClick={() => onOpenSchool(sch)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-blue-950 text-white rounded hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap"
                        >
                          {openingSchoolId === sch.id
                            ? 'Opening...'
                            : 'Manage School'}
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {/* === SCHOOLS === */}
          {section === 'schools' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-slate-950">Schools</h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Manage approved Live Schools, inspect activity summaries, suspend/reactivate access, or remove schools safely.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={schoolStatusFilter}
                    onChange={(e) =>
                      setSchoolStatusFilter(e.target.value as 'All' | 'Active' | 'Suspended')
                    }
                    aria-label="Filter schools by status"
                    className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white"
                  >
                    <option value="All">All Statuses</option>
                    <option value="Active">Active Only</option>
                    <option value="Suspended">Suspended Only</option>
                  </select>
                  <input
                    type="search"
                    value={schoolSearch}
                    onChange={(e) => setSchoolSearch(e.target.value)}
                    placeholder="Search name, code, or contact..."
                    aria-label="Search registered schools"
                    className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white w-64"
                  />
                </div>
              </div>

              {filteredSchools.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-600">
                  {liveSchools.length === 0 ? (
                    <>
                      No live schools are currently registered. School registration is{' '}
                      <strong>{settings.registrationOpen ? 'Open' : 'Closed'}</strong>.
                    </>
                  ) : (
                    'No schools match your current search or filter.'
                  )}
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="py-3 px-4 w-12">S/N</th>
                        <th className="py-3 px-4">School</th>
                        <th className="py-3 px-4">Code</th>
                        <th className="py-3 px-4">Staff / Students</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Registered</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredSchools.map((sch, idx) => {
                        const counts = dataSummary?.perSchoolCounts[sch.id];
                        return (
                          <tr key={sch.id} className="hover:bg-slate-50">
                            <td className="py-3 px-4 font-mono text-xs text-slate-500">
                              {idx + 1}
                            </td>
                            <td className="py-3 px-4">
                              <p className="font-semibold text-slate-900">{sch.name}</p>
                              <p className="text-xs text-slate-500">
                                {sch.contactEmail || sch.contactPhone || '—'}
                              </p>
                            </td>
                            <td className="py-3 px-4 font-mono text-xs">{sch.code}</td>
                            <td className="py-3 px-4 text-xs font-mono text-slate-700">
                              {counts ? `${counts.activeStaff} / ${counts.students}` : '—'}
                            </td>
                            <td className="py-3 px-4">
                              <StatusText status={sch.status} className="text-xs" />
                            </td>
                            <td className="py-3 px-4 font-mono text-xs text-slate-500">
                              {new Date(sch.createdAt).toLocaleDateString()}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setSelectedSchoolDetails(sch)}
                                  title="View school details"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded hover:bg-slate-100"
                                >
                                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                  Details
                                </button>
                                <button
                                  type="button"
                                  disabled={openingSchoolId === sch.id}
                                  onClick={() => onOpenSchool(sch)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-blue-950 text-white rounded hover:bg-blue-900 disabled:opacity-50"
                                >
                                  {openingSchoolId === sch.id ? 'Opening...' : 'Manage'}
                                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setStatusConfirmSchool(sch)}
                                  className={`px-2.5 py-1.5 text-xs font-medium rounded border ${
                                    sch.status === 'Active'
                                      ? 'border-amber-300 text-amber-800 hover:bg-amber-50'
                                      : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                                  }`}
                                >
                                  {sch.status === 'Active' ? 'Suspend' : 'Reactivate'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteConfirmSchool(sch);
                                    setDeleteConfirmCode('');
                                  }}
                                  title="Delete school permanently"
                                  className="px-2 py-1.5 text-xs font-medium border border-red-200 text-red-700 rounded hover:bg-red-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* === SCHOOL REGISTRATIONS === */}
          {section === 'approvals' && (
            <section className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-950">
                  School Registrations
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  Approving a request provisions the Live School workspace with a restricted temporary onboarding account until the approved Principal activates their personal invitation.
                </p>
              </div>

              <ActionNotice
                message={reqError}
                kind="error"
                duration="6s"
                onDismiss={() => setReqError('')}
                className="rounded-md"
              />

              {registrationRequests.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-600">
                  No school registration requests have been submitted yet.
                </div>
              ) : (
                <div className="space-y-4">
                  {registrationRequests.map((req) => (
                    <article
                      key={req.id}
                      className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base font-bold text-slate-950">
                              {req.schoolName}
                            </h2>
                            <span className="font-mono text-xs px-2 py-0.5 bg-slate-100 rounded text-slate-700">
                              {req.schoolCode}
                            </span>
                            <StatusText status={req.status} className="text-xs" />
                          </div>
                          <p className="text-xs text-slate-600 mt-1">
                            {req.address} · Phone: {req.contactPhone}
                            {req.contactEmail ? ` · ${req.contactEmail}` : ''}
                          </p>
                        </div>
                        <span className="font-mono text-xs text-slate-500">
                          {new Date(req.createdAt).toLocaleString()}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded p-3">
                        <div>
                          <p className="font-semibold text-slate-700">Applicant</p>
                          <p className="text-slate-900 mt-0.5">{req.applicantName}</p>
                          <p className="text-slate-600">
                            {req.applicantPhone || 'No phone'} ·{' '}
                            {req.applicantEmail || 'No email'}
                          </p>
                        </div>
                        <div>
                          <p className="font-semibold text-slate-700">
                            Proposed Approved Principal
                          </p>
                          <p className="text-slate-900 mt-0.5">{req.principalName}</p>
                          <p className="text-slate-600">
                            {req.principalPhone || 'No phone'} ·{' '}
                            {req.principalEmail || 'No email'}
                          </p>
                        </div>
                      </div>

                      {req.status === 'Pending' ? (
                        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                          <input
                            type="text"
                            value={reviewNotes[req.id] ?? ''}
                            onChange={(e) =>
                              setReviewNotes((prev) => ({
                                ...prev,
                                [req.id]: e.target.value,
                              }))
                            }
                            placeholder="Optional review note (logged on approve/reject)"
                            className="flex-1 px-3 py-1.5 border border-slate-300 rounded text-xs"
                          />
                          <button
                            type="button"
                            disabled={busyReqId === req.id}
                            onClick={async () => {
                              setReqError('');
                              setBusyReqId(req.id);
                              try {
                                const err = await onApproveRegistration(
                                  req,
                                  reviewNotes[req.id]?.trim() ||
                                    'Approved by System Owner'
                                );
                                if (err) {
                                  setReqError(err);
                                } else {
                                  notify(
                                    `Approved ${req.schoolName}. Open it from Schools to issue the Principal takeover invitation.`
                                  );
                                }
                              } finally {
                                setBusyReqId(null);
                              }
                            }}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded hover:bg-emerald-800 disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            {busyReqId === req.id
                              ? 'Provisioning...'
                              : 'Approve & Provision'}
                          </button>
                          <button
                            type="button"
                            disabled={busyReqId === req.id}
                            onClick={async () => {
                              setReqError('');
                              setBusyReqId(req.id);
                              try {
                                await onRejectRegistration(
                                  req,
                                  reviewNotes[req.id]?.trim() ||
                                    'Rejected by System Owner'
                                );
                                notify(`Rejected registration for ${req.schoolName}.`);
                              } finally {
                                setBusyReqId(null);
                              }
                            }}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold border border-red-300 text-red-700 rounded hover:bg-red-50 disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            Reject
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-600">
                          Reviewed by <strong>{req.reviewedBy || ownerName}</strong>
                          {req.reviewNote ? ` — ${req.reviewNote}` : ''}
                          {req.provisionedSchoolId
                            ? ` (School ID: ${req.provisionedSchoolId})`
                            : ''}
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* === DATA MANAGEMENT & SYSTEM RESET === */}
          {section === 'data_management' && (
            <DataManagementPanel
              ownerName={ownerName}
              ownerEmail={ownerEmail}
              ownerUid={ownerEmail}
              liveSchools={liveSchools}
              settings={settings}
              summary={dataSummary}
              summaryLoading={dataSummaryLoading}
              onRefreshSummary={onRefreshSummary}
              onBackupCompleted={onBackupCompleted}
              onResetCompleted={onResetCompleted}
              onTestDataCleared={onTestDataCleared}
              onActivitiesCleared={onActivitiesCleared}
              onAuditEvent={onAuditEvent}
            />
          )}

          {/* === SYSTEM ACTIVITIES / AUDIT LOGS === */}
          {section === 'audit' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-slate-950">
                    System Activities &amp; Audit Trail
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Stored audit history of platform actions (backups, resets, registration gate toggles, school actions, and maintenance). Live SmartReport operational counts are shown on Data Management &rarr; System Activities.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Filter activities..."
                    aria-label="Filter platform audit logs"
                    className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white w-64"
                  />
                  <button
                    type="button"
                    disabled={
                      clearingActivities ||
                      (auditLogs.length === 0 &&
                        (dataSummary === null ||
                          (dataSummary.totalSchoolActivities === 0 &&
                            dataSummary.totalPlatformActivities === 0)))
                    }
                    onClick={() => setShowClearActivitiesModal(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-red-300 bg-white text-red-800 rounded-md hover:bg-red-50 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    {clearingActivities ? 'Clearing...' : 'Clear All Activities'}
                  </button>
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="py-3 px-4 w-12">S/N</th>
                      <th className="py-3 px-4">Timestamp</th>
                      <th className="py-3 px-4">Actor</th>
                      <th className="py-3 px-4">Action</th>
                      <th className="py-3 px-4">Target</th>
                      <th className="py-3 px-4">Details / Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredLogs.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-8 text-center text-slate-500"
                        >
                          No system activities match your filter.
                        </td>
                      </tr>
                    ) : (
                      filteredLogs.map((log, idx) => (
                        <tr key={log.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                            {new Date(log.timestamp).toLocaleString()}
                          </td>
                          <td className="py-2.5 px-4 text-slate-900">
                            {log.actorName}
                          </td>
                          <td className="py-2.5 px-4 font-medium text-slate-900">
                            {log.action}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-600">
                            {log.targetId}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600 text-xs">
                            {log.reason || log.newValue || '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* === SYSTEM SETTINGS (Logo + Module Maintenance + Releases) === */}
          {section === 'maintenance' && (
            <div className="space-y-8">
              <div>
                <h1 className="text-2xl font-bold text-slate-950">System Settings</h1>
                <p className="text-sm text-slate-600 mt-1">
                  Configure platform branding, selective module maintenance, and Live software release records.
                </p>
              </div>

              {renderLogoCard()}

              <section className="space-y-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-950">
                    Selective Module Maintenance
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Pause individual modules without shutting down SmartReport. System Owner recovery access is always preserved.
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
                  {MAINTENANCE_MODULES.map((mod) => {
                    const state = settings.maintenanceModules[mod.key];
                    return (
                      <div
                        key={mod.key}
                        className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-3">
                            <h3 className="text-sm font-semibold text-slate-950">
                              {mod.label}
                            </h3>
                            <span className="text-xs text-slate-400" aria-hidden="true">
                              ·
                            </span>
                            <StatusText
                              status={state.underMaintenance ? 'Suspended' : 'Active'}
                              className="text-xs"
                            />
                          </div>
                          <p className="text-xs text-slate-600 mt-0.5">
                            {mod.description}
                          </p>
                          {state.underMaintenance && (
                            <p className="text-xs text-red-700 mt-1">
                              Paused by {state.updatedBy} on{' '}
                              {new Date(state.updatedAt).toLocaleString()}
                              {state.reason ? ` — ${state.reason}` : ''}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 lg:w-96">
                          <input
                            type="text"
                            value={maintReasons[mod.key] ?? ''}
                            onChange={(e) =>
                              setMaintReasons((prev) => ({
                                ...prev,
                                [mod.key]: e.target.value,
                              }))
                            }
                            placeholder="Maintenance reason (audited)"
                            className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const next = !state.underMaintenance;
                              onToggleMaintenance(
                                mod.key,
                                next,
                                maintReasons[mod.key]?.trim() ||
                                  (next
                                    ? 'Scheduled module maintenance'
                                    : 'Module restored')
                              );
                              setMaintReasons((prev) => ({
                                ...prev,
                                [mod.key]: '',
                              }));
                              notify(
                                `${mod.label} ${
                                  next ? 'placed under maintenance' : 'restored'
                                }.`
                              );
                            }}
                            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                              state.underMaintenance
                                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                                : 'bg-white border border-slate-300 text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            {state.underMaintenance ? 'Restore Module' : 'Pause Module'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-950 flex items-center gap-2">
                    <GitBranch className="w-4 h-4 text-slate-700" aria-hidden="true" />
                    Software Releases &amp; Rollback
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Track Live production versions and roll back when required.
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
                  <div className="flex-1 space-y-1">
                    <p className="text-sm font-semibold text-slate-950">
                      Production Live Version:{' '}
                      <span className="font-mono">
                        {activeLiveRelease?.versionNumber ?? '1.0.0'}
                      </span>
                    </p>
                    <p className="text-xs text-slate-600">
                      Previous stable version:{' '}
                      <span className="font-mono">
                        {settings.previousStableReleaseId || 'None recorded yet'}
                      </span>
                    </p>
                    <input
                      value={rollbackReason}
                      onChange={(e) => setRollbackReason(e.target.value)}
                      placeholder="Reason for emergency rollback"
                      className="mt-2 w-full max-w-md px-3 py-1.5 border border-slate-300 rounded text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!settings.previousStableReleaseId}
                    onClick={() => {
                      onRollbackLive(
                        settings.previousStableReleaseId,
                        rollbackReason.trim() ||
                          'Rolled back to previous stable release'
                      );
                      setRollbackReason('');
                      notify('Production rolled back to previous stable release.');
                    }}
                    className="px-4 py-2 text-xs font-medium border border-red-300 text-red-700 rounded-md hover:bg-red-50 disabled:opacity-40 whitespace-nowrap"
                  >
                    Roll Back Live Version
                  </button>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="py-3 px-4 w-12">S/N</th>
                        <th className="py-3 px-4">Version</th>
                        <th className="py-3 px-4">Release Name</th>
                        <th className="py-3 px-4">Approval</th>
                        <th className="py-3 px-4">Deployment</th>
                        <th className="py-3 px-4 text-right">Workflow</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {releases.map((rel, idx) => (
                        <tr key={rel.id} className="align-top hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono text-xs text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                            {rel.versionNumber}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-medium text-slate-900">
                              {rel.releaseName}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5 max-w-sm">
                              {rel.description}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <StatusText
                              status={rel.approvalStatus}
                              className="text-xs"
                            />
                          </td>
                          <td className="py-3 px-4">
                            <StatusText
                              status={rel.deploymentStatus}
                              className="text-xs"
                            />
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                            {rel.approvalStatus !== 'Approved' && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateRelease(
                                    {
                                      ...rel,
                                      testingPassed: true,
                                      approvalStatus: 'Approved',
                                      approvedBy: ownerName,
                                    },
                                    `Approved Release ${rel.versionNumber}`
                                  )
                                }
                                className="px-2.5 py-1 text-xs font-medium bg-blue-900 text-white rounded hover:bg-blue-800"
                              >
                                Approve
                              </button>
                            )}
                            {rel.approvalStatus === 'Approved' &&
                              rel.deploymentStatus !== 'Live' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateRelease(
                                      {
                                        ...rel,
                                        deploymentStatus: 'Live',
                                        deploymentDate: new Date().toISOString(),
                                        previousStableVersion:
                                          activeLiveRelease?.versionNumber,
                                      },
                                      `Published ${rel.versionNumber} to Live`
                                    )
                                  }
                                  className="px-2.5 py-1 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800"
                                >
                                  Publish Live
                                </button>
                              )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <form
                  onSubmit={handleNewRelease}
                  className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
                >
                  <h3 className="text-sm font-semibold text-slate-950">
                    Record New Release Version
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      required
                      value={verNum}
                      onChange={(e) => setVerNum(e.target.value)}
                      placeholder="Version (e.g. 1.2.0)"
                      className="px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                    />
                    <input
                      required
                      value={relName}
                      onChange={(e) => setRelName(e.target.value)}
                      placeholder="Release name"
                      className="sm:col-span-2 px-3 py-2 border border-slate-300 rounded-md text-sm"
                    />
                  </div>
                  <input
                    required
                    value={relDesc}
                    onChange={(e) => setRelDesc(e.target.value)}
                    placeholder="Release summary description"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <textarea
                      rows={2}
                      value={relChanges}
                      onChange={(e) => setRelChanges(e.target.value)}
                      placeholder="Changes (one per line)"
                      className="px-3 py-2 border border-slate-300 rounded-md text-sm"
                    />
                    <textarea
                      rows={2}
                      value={testNote}
                      onChange={(e) => setTestNote(e.target.value)}
                      placeholder="Verification note"
                      className="px-3 py-2 border border-slate-300 rounded-md text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
                  >
                    Save Release Record
                  </button>
                </form>
              </section>
            </div>
          )}

          {/* === MY PROFILE === */}
          {section === 'profile' && (
            <div className="space-y-6">
              <MyProfilePanel
                displayName={ownerName}
                staffId="SYS-001"
                roleLabel="System Administrator (System Owner)"
                responsibilities={['Platform Governance', 'Live Schools Oversight']}
                status="Active"
                email={ownerEmail}
                authEmail={ownerEmail}
                schoolName="SmartReport Platform"
                onSaveProfile={onSaveOwnerProfile}
              />
              {onSaveOwnerPublicProfile && (
                <OwnerProfilePanel
                  savedProfile={ownerProfile ?? DEFAULT_OWNER_PROFILE}
                  actorName={ownerName}
                  onSaveProfile={onSaveOwnerPublicProfile}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {/* Registration Open/Close Confirmation Modal */}
      {regConfirmTarget !== null && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reg-confirm-title"
        >
          <div className="bg-white rounded-lg border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 id="reg-confirm-title" className="text-base font-bold text-slate-950">
              {regConfirmTarget
                ? 'Open School Registration'
                : 'Close School Registration'}
            </h3>
            <p className="text-sm text-slate-700 leading-relaxed">
              {regConfirmTarget
                ? 'Are you sure you want to open school registration? New schools will be able to submit registration requests for approval.'
                : 'Are you sure you want to close school registration? Existing approved schools will continue operating normally.'}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={regBusy}
                onClick={() => setRegConfirmTarget(null)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={regBusy}
                onClick={handleConfirmRegistrationToggle}
                className={`px-4 py-2 text-xs font-semibold text-white rounded-md disabled:opacity-50 ${
                  regConfirmTarget
                    ? 'bg-blue-950 hover:bg-blue-900'
                    : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                {regBusy
                  ? 'Updating...'
                  : regConfirmTarget
                  ? 'Confirm and Open'
                  : 'Confirm and Close'}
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
          aria-labelledby="owner-clear-activities-title"
        >
          <div className="bg-white rounded-lg border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 id="owner-clear-activities-title" className="text-base font-bold text-slate-950">
              Clear All System Activities
            </h3>
            <p className="text-sm text-slate-700 leading-relaxed">
              This will permanently delete{' '}
              <strong>{dataSummary?.totalSchoolActivities ?? 'all'}</strong> school and{' '}
              <strong>{dataSummary?.totalPlatformActivities ?? auditLogs.length}</strong> platform
              activity log(s) so System Activities resets to <strong>0 school · 0 platform</strong>.
              This cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={clearingActivities}
                onClick={() => setShowClearActivitiesModal(false)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingActivities}
                onClick={() => {
                  void handleConfirmClearAllActivities();
                }}
                className="px-4 py-2 text-xs font-semibold bg-red-700 text-white rounded-md hover:bg-red-800 disabled:opacity-50"
              >
                {clearingActivities ? 'Clearing...' : 'Confirm & Clear All'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* School Details Modal */}
      {selectedSchoolDetails && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="school-details-title"
        >
          <div className="bg-white rounded-lg border border-slate-200 shadow-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="school-details-title" className="text-base font-bold text-slate-950">
                  {selectedSchoolDetails.name}
                </h3>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  Code: {selectedSchoolDetails.code} · ID: {selectedSchoolDetails.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSchoolDetails(null)}
                aria-label="Close school details"
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded p-4">
              <div>
                <p className="text-slate-500">Status</p>
                <p className="mt-0.5"><StatusText status={selectedSchoolDetails.status} className="text-xs" /></p>
              </div>
              <div>
                <p className="text-slate-500">Registered</p>
                <p className="font-mono text-slate-900 mt-0.5">
                  {new Date(selectedSchoolDetails.createdAt).toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Contact Email</p>
                <p className="text-slate-900 mt-0.5">{selectedSchoolDetails.contactEmail || '—'}</p>
              </div>
              <div>
                <p className="text-slate-500">Contact Phone</p>
                <p className="text-slate-900 mt-0.5">{selectedSchoolDetails.contactPhone || '—'}</p>
              </div>
              <div className="col-span-2">
                <p className="text-slate-500">Address</p>
                <p className="text-slate-900 mt-0.5">{selectedSchoolDetails.address || '—'}</p>
              </div>
              <div>
                <p className="text-slate-500">Active Staff</p>
                <p className="font-mono font-semibold text-slate-900 mt-0.5">
                  {dataSummary?.perSchoolCounts[selectedSchoolDetails.id]?.activeStaff ?? '—'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Students</p>
                <p className="font-mono font-semibold text-slate-900 mt-0.5">
                  {dataSummary?.perSchoolCounts[selectedSchoolDetails.id]?.students ?? '—'}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-slate-500">Recorded School Activities</p>
                <p className="font-mono font-semibold text-slate-900 mt-0.5">
                  {dataSummary?.perSchoolCounts[selectedSchoolDetails.id]?.activities ?? '—'}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedSchoolDetails(null)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = selectedSchoolDetails;
                  setSelectedSchoolDetails(null);
                  onOpenSchool(target);
                }}
                className="px-4 py-2 text-xs font-semibold bg-blue-950 text-white rounded-md hover:bg-blue-900"
              >
                Open Workspace
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Suspend / Reactivate School Confirmation Modal */}
      {statusConfirmSchool && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-lg border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-950">
              {statusConfirmSchool.status === 'Active'
                ? 'Confirm School Suspension'
                : 'Confirm School Reactivation'}
            </h3>
            <p className="text-sm text-slate-700">
              {statusConfirmSchool.status === 'Active'
                ? `Suspend ${statusConfirmSchool.name}? Staff will not be able to access this workspace until reactivated.`
                : `Reactivate ${statusConfirmSchool.name}? Authorized staff will regain access immediately.`}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={schoolActionBusy}
                onClick={() => setStatusConfirmSchool(null)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={schoolActionBusy}
                onClick={handleConfirmSchoolStatusToggle}
                className={`px-4 py-2 text-xs font-semibold text-white rounded-md disabled:opacity-50 ${
                  statusConfirmSchool.status === 'Active'
                    ? 'bg-amber-700 hover:bg-amber-800'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {schoolActionBusy
                  ? 'Updating...'
                  : statusConfirmSchool.status === 'Active'
                  ? 'Suspend School'
                  : 'Reactivate School'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permanent School Deletion Confirmation Modal */}
      {deleteConfirmSchool && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-lg border-2 border-red-200 shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-red-900">
              Delete School Permanently
            </h3>
            <p className="text-sm text-slate-700">
              This will permanently remove <strong>{deleteConfirmSchool.name}</strong> and all of its academic records. Type <strong className="font-mono">{deleteConfirmSchool.code}</strong> to confirm.
            </p>
            <input
              type="text"
              value={deleteConfirmCode}
              onChange={(e) => setDeleteConfirmCode(e.target.value)}
              placeholder={deleteConfirmSchool.code}
              className="w-full px-3 py-2 border border-red-300 rounded-md text-sm font-mono"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={schoolActionBusy}
                onClick={() => setDeleteConfirmSchool(null)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  schoolActionBusy ||
                  deleteConfirmCode.trim().toUpperCase() !==
                    deleteConfirmSchool.code.toUpperCase()
                }
                onClick={handleConfirmDeleteSchool}
                className="px-4 py-2 text-xs font-semibold bg-red-700 text-white rounded-md hover:bg-red-800 disabled:opacity-40"
              >
                {schoolActionBusy ? 'Deleting...' : 'Delete School'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
