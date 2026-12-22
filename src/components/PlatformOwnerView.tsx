import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  FlaskConical,
  GitBranch,
  History,
  ImagePlus,
  LogOut,
  RotateCcw,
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
  PlatformSettings,
  School as SchoolType,
  SchoolRegistrationRequest,
  SoftwareRelease,
} from '../types/smartreport';
import { MAINTENANCE_MODULES } from '../utils/permissions';
import { StatusText } from './StatusText';
import { ActionNotice } from './ActionNotice';
import { MyProfilePanel } from './school/OperationsAndProfilePanels';
import { PWAInstallButton } from './PWAInstallButton';
import { AppHeader } from './AppHeader';
import { isSafeDataImageUrl, makeUniqueId } from '../utils/security';
import type { OwnerNavSectionId } from '../utils/routing';

type OwnerSection = OwnerNavSectionId;

export function PlatformOwnerView({
  ownerName,
  ownerEmail,
  settings,
  releases,
  liveSchools,
  testingSchools,
  registrationRequests,
  linkedSchool,
  openingSchoolId,
  auditLogs,
  activeSection,
  onNavigateSection,
  onToggleRegistration,
  onToggleMaintenance,
  onUpdateSystemLogo,
  onOpenSchool,
  onToggleSchoolStatus,
  onApproveRegistration,
  onRejectRegistration,
  onCreateManualTestSchool,
  onResetTestingSchool,
  onCreateRelease,
  onUpdateRelease,
  onRollbackLive,
  onSaveOwnerProfile,
  onSignOut,
}: {
  ownerName: string;
  ownerEmail: string;
  settings: PlatformSettings;
  releases: SoftwareRelease[];
  liveSchools: SchoolType[];
  testingSchools: SchoolType[];
  registrationRequests: SchoolRegistrationRequest[];
  linkedSchool?: SchoolType | null;
  openingSchoolId?: string | null;
  auditLogs: AuditLogEntry[];
  activeSection?: OwnerNavSectionId;
  onNavigateSection?: (sec: OwnerNavSectionId) => void;
  onToggleRegistration: (open: boolean, reason: string) => void;
  onToggleMaintenance: (
    key: MaintenanceModuleKey,
    enabled: boolean,
    reason: string
  ) => void;
  onUpdateSystemLogo: (dataUrl: string | undefined) => void;
  onOpenSchool: (
    school: SchoolType,
    initialRole?: 'platform_owner' | 'principal' | 'exam_officer' | 'class_master' | 'subject_teacher'
  ) => void;
  onToggleSchoolStatus: (school: SchoolType) => void;
  onApproveRegistration: (
    req: SchoolRegistrationRequest,
    reviewNote: string
  ) => Promise<string | null>;
  onRejectRegistration: (
    req: SchoolRegistrationRequest,
    reviewNote: string
  ) => Promise<void>;
  onCreateManualTestSchool: (payload: {
    name: string;
    code: string;
    address: string;
    contactPhone: string;
    contactEmail: string;
    motto: string;
  }) => Promise<void>;
  onResetTestingSchool: (schoolId: string) => Promise<void>;
  onCreateRelease: (release: SoftwareRelease) => void;
  onUpdateRelease: (release: SoftwareRelease, auditAction: string) => void;
  onRollbackLive: (targetReleaseId: string, reason: string) => void;
  onSaveOwnerProfile: (patch: {
    displayName: string;
    phone: string;
    email: string;
  }) => Promise<void>;
  onSignOut: () => void;
}) {
  const [localSection, setLocalSection] = useState<OwnerSection>('overview');
  const section = activeSection ?? localSection;
  const setSection = (next: OwnerSection) => {
    setLocalSection(next);
    onNavigateSection?.(next);
  };
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [regReason, setRegReason] = useState('');
  const [maintReasons, setMaintReasons] = useState<Record<string, string>>({});
  const [auditSearch, setAuditSearch] = useState('');
  const [schoolSearch, setSchoolSearch] = useState('');
  const [logoError, setLogoError] = useState('');
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Registration review state
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [busyReqId, setBusyReqId] = useState<string | null>(null);
  const [reqError, setReqError] = useState('');

  // Test environment state
  const [showCreateTestForm, setShowCreateTestForm] = useState(false);
  const [creatingTestSchool, setCreatingTestSchool] = useState(false);
  const [testSchoolName, setTestSchoolName] = useState('');
  const [testSchoolCode, setTestSchoolCode] = useState('');
  const [testSchoolAddress, setTestSchoolAddress] = useState('');
  const [testSchoolPhone, setTestSchoolPhone] = useState('');
  const [testSchoolEmail, setTestSchoolEmail] = useState('');
  const [testSchoolMotto, setTestSchoolMotto] = useState('');
  const [testError, setTestError] = useState('');
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetting, setResetting] = useState(false);

  // Release form state
  const [verNum, setVerNum] = useState('');
  const [relName, setRelName] = useState('');
  const [relDesc, setRelDesc] = useState('');
  const [relChanges, setRelChanges] = useState('');
  const [testNote, setTestNote] = useState('');
  const [rollbackReason, setRollbackReason] = useState('');
  const [feedback, setFeedback] = useState('');

  const activeLiveRelease = releases.find(
    (r) => r.id === settings.activeLiveReleaseId
  );
  const maintenanceCount = Object.values(settings.maintenanceModules).filter(
    (m) => m.underMaintenance
  ).length;
  const pendingRegCount = registrationRequests.filter(
    (r) => r.status === 'Pending'
  ).length;

  const navItems: {
    key: OwnerSection;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }[] = [
    {
      key: 'overview',
      label: 'Platform Overview',
      icon: <Shield className="w-4 h-4" />,
    },
    {
      key: 'approvals',
      label: 'Registration Approvals',
      icon: <ClipboardList className="w-4 h-4" />,
      badge: pendingRegCount,
    },
    {
      key: 'schools',
      label: 'Live Schools',
      icon: <School className="w-4 h-4" />,
    },
    {
      key: 'testing',
      label: 'Test Environment',
      icon: <FlaskConical className="w-4 h-4" />,
    },
    {
      key: 'maintenance',
      label: 'Maintenance',
      icon: <Sliders className="w-4 h-4" />,
    },
    {
      key: 'releases',
      label: 'Releases & Rollback',
      icon: <GitBranch className="w-4 h-4" />,
    },
    {
      key: 'audit',
      label: 'Audit Logs',
      icon: <History className="w-4 h-4" />,
    },
    {
      key: 'profile',
      label: 'My Profile',
      icon: <UserCircle2 className="w-4 h-4" />,
    },
  ];

  const notify = (msg: string) => {
    setFeedback(msg);
  };

  const handleSystemLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLogoError('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setLogoError('Please upload a PNG, JPEG, or WebP icon image.');
      return;
    }
    if (file.size > 120 * 1024) {
      setLogoError(
        'Logo image must be 120 KB or smaller so it loads quickly across all dashboards.'
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!isSafeDataImageUrl(result)) {
        setLogoError('The selected file could not be read as a valid image.');
        return;
      }
      onUpdateSystemLogo(result);
      notify(
        'SmartReport system icon logo updated and applied across the platform.'
      );
    };
    reader.readAsDataURL(file);
    e.target.value = '';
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
      testingResults: 'Awaiting verification in Testing Environment.',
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
    notify(`Prepared release ${release.versionNumber}.`);
  };

  const filteredLogs = auditLogs.filter((l) => {
    if (!auditSearch.trim()) return true;
    const q = auditSearch.toLowerCase();
    return (
      l.action.toLowerCase().includes(q) ||
      l.actorName.toLowerCase().includes(q) ||
      (l.reason ?? '').toLowerCase().includes(q) ||
      l.targetId.toLowerCase().includes(q)
    );
  });

  const filteredSchools = liveSchools.filter((s) => {
    if (!schoolSearch.trim()) return true;
    const q = schoolSearch.toLowerCase();
    return (
      s.name.toLowerCase().includes(q) ||
      s.code.toLowerCase().includes(q) ||
      (s.contactEmail ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-slate-950 text-slate-100 flex flex-col transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            {isSafeDataImageUrl(settings.systemLogoDataUrl) && (
              <img
                src={settings.systemLogoDataUrl}
                alt="SmartReport system icon"
                className="w-8 h-8 object-contain rounded bg-white p-0.5 shrink-0"
              />
            )}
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
          brandLogoUrl={settings.systemLogoDataUrl}
          brandTitle="SmartReport"
          brandSubtitle="Production Platform"
          currentModuleTitle={navItems.find((n) => n.key === section)?.label ?? 'Platform Overview'}
          displayName={ownerName}
          roleLabel="System Owner"
          showNotifications={false}
          badgeText={`Release v${activeLiveRelease?.versionNumber ?? '1.0.0'}`}
          badgeTone="emerald"
          onOpenMobileMenu={() => setMobileNavOpen(true)}
          onProfileClick={() => setSection('profile')}
          onSignOut={onSignOut}
        />

        <ActionNotice
          message={feedback}
          kind="success"
          duration="4s"
          onDismiss={() => setFeedback('')}
          className="mx-6 mt-4 rounded-md"
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full space-y-6">
          {section === 'overview' && (
            <>
              <div>
                <h2 className="text-2xl font-bold text-slate-950">
                  Platform Status
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Manage system branding, registration approval queue, Test Environment sandbox, selective module maintenance, and production releases.
                </p>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">School Registration</p>
                  <p className="text-lg font-semibold mt-1">
                    <StatusText
                      status={settings.registrationOpen ? 'Active' : 'Closed'}
                    />
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {settings.registrationOpen
                      ? 'Accepting requests'
                      : 'Closed to public'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('approvals')}
                  className="text-left bg-white border border-slate-200 hover:border-blue-950 rounded-lg p-4 transition-colors"
                >
                  <p className="text-xs text-slate-500">Pending Approvals</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-950 mt-1">
                    {pendingRegCount}
                  </p>
                  <p className="text-xs font-medium text-blue-900 mt-1">
                    Review queue →
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('schools')}
                  className="text-left bg-white border border-slate-200 hover:border-blue-950 rounded-lg p-4 transition-colors"
                >
                  <p className="text-xs text-slate-500">Live Schools</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-950 mt-1">
                    {liveSchools.length}
                  </p>
                  <p className="text-xs font-medium text-blue-900 mt-1">
                    Manage all schools →
                  </p>
                </button>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">
                    Modules in Maintenance
                  </p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-950 mt-1">
                    {maintenanceCount}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Of {MAINTENANCE_MODULES.length} modules
                  </p>
                </div>
              </div>

              {liveSchools.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-slate-950">
                        Quick Access to Registered Schools
                      </h2>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Open any school workspace directly with full System Owner permissions.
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
                            {linkedSchool?.id === sch.id && (
                              <span className="ml-2 text-blue-900 font-medium">
                                Your linked school
                              </span>
                            )}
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

              {/* System Icon Logo Configuration */}
              <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-950">
                    System Icon Logo
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    Upload the official SmartReport icon logo (PNG, JPEG, or WebP, max 120 KB). It updates the browser favicon, public landing page, and Owner Console.
                  </p>
                </div>

                <ActionNotice
                  message={logoError}
                  kind="error"
                  duration="6s"
                  onDismiss={() => setLogoError('')}
                  className="rounded"
                />

                <div className="flex flex-wrap items-center gap-5">
                  <div className="w-20 h-20 border border-slate-300 bg-slate-50 rounded-lg flex items-center justify-center p-2 shrink-0">
                    {isSafeDataImageUrl(settings.systemLogoDataUrl) ? (
                      <img
                        src={settings.systemLogoDataUrl}
                        alt="Uploaded SmartReport system icon"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="text-xs font-medium text-slate-400 text-center">
                        No icon set
                      </span>
                    )}
                  </div>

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
                      onClick={() => logoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800"
                    >
                      <ImagePlus className="w-4 h-4" aria-hidden="true" />
                      {settings.systemLogoDataUrl
                        ? 'Replace Icon Logo'
                        : 'Upload Icon Logo'}
                    </button>
                    {settings.systemLogoDataUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateSystemLogo(undefined);
                          notify('System icon logo removed.');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium border border-red-300 text-red-700 rounded-md hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                        Remove Logo
                      </button>
                    )}
                  </div>
                </div>
              </section>

              {/* Registration Gate Control */}
              <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-950">
                      School Registration Gate
                    </h2>
                    <p className="text-sm text-slate-600 mt-1">
                      Control whether new schools can submit onboarding requests. Every change is audited.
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
                    placeholder="Reason for opening or closing registration (logged in audit trail)"
                    className="flex-1 px-3 py-2 border border-slate-300 rounded-md text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next = !settings.registrationOpen;
                      onToggleRegistration(
                        next,
                        regReason.trim() ||
                          (next
                            ? 'Owner opened school registration'
                            : 'Owner closed school registration')
                      );
                      setRegReason('');
                      notify(
                        next
                          ? 'School registration is now OPEN.'
                          : 'School registration is now CLOSED.'
                      );
                    }}
                    className={`px-4 py-2 text-sm font-medium rounded-md whitespace-nowrap shrink-0 ${
                      settings.registrationOpen
                        ? 'bg-red-700 text-white hover:bg-red-800'
                        : 'bg-blue-900 text-white hover:bg-blue-800'
                    }`}
                  >
                    {settings.registrationOpen
                      ? 'Close Registration'
                      : 'Open Registration'}
                  </button>
                </div>
              </section>
            </>
          )}

          {/* === SCHOOL REGISTRATION APPROVALS === */}
          {section === 'approvals' && (
            <section className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-950">
                  School Registration Approvals
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  Approving a request provisions the live school workspace with a restricted temporary Common Staff onboarding account. Once the approved Principal activates their personal invitation, the temporary account is automatically suspended and revoked.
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
                <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-600">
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
                                    `Approved ${req.schoolName}. Open it from Live Schools to issue the Principal takeover invitation.`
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

          {/* === LIVE SCHOOLS === */}
          {section === 'schools' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-slate-950">
                    All Schools — Full Owner Control
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Open any school workspace with full System Owner permissions to issue Principal takeover invites, manage staff, classes, results, and report cards.
                  </p>
                </div>
                <input
                  type="search"
                  value={schoolSearch}
                  onChange={(e) => setSchoolSearch(e.target.value)}
                  placeholder="Search school name or code..."
                  aria-label="Search registered schools"
                  className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white w-64"
                />
              </div>
              {filteredSchools.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-600">
                  {liveSchools.length === 0 ? (
                    <>
                      No live schools have been approved yet. Registration is currently{' '}
                      <strong>
                        {settings.registrationOpen ? 'OPEN' : 'CLOSED'}
                      </strong>
                      .
                    </>
                  ) : (
                    'No schools match your search.'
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
                        <th className="py-3 px-4">Contact</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Registered</th>
                        <th className="py-3 px-4 text-right">Owner Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredSchools.map((sch, idx) => (
                        <tr key={sch.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono text-xs text-slate-500">{idx + 1}</td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900">
                              {sch.name}
                            </p>
                            {linkedSchool?.id === sch.id && (
                              <p className="text-xs text-blue-900 font-medium">
                                Your linked school account
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs">
                            {sch.code}
                          </td>
                          <td className="py-3 px-4 text-slate-600 text-xs">
                            {sch.contactEmail || sch.contactPhone || '—'}
                          </td>
                          <td className="py-3 px-4">
                            <StatusText status={sch.status} className="text-xs" />
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-500">
                            {new Date(sch.createdAt).toLocaleDateString()}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={openingSchoolId === sch.id}
                                onClick={() => onOpenSchool(sch)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-blue-950 text-white rounded hover:bg-blue-900 disabled:opacity-50"
                              >
                                {openingSchoolId === sch.id
                                  ? 'Opening...'
                                  : 'Manage School'}
                                <ArrowRight
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onToggleSchoolStatus(sch);
                                  notify(
                                    sch.status === 'Active'
                                      ? `${sch.name} suspended.`
                                      : `${sch.name} reactivated.`
                                  );
                                }}
                                className={`px-2.5 py-1.5 text-xs font-medium rounded border ${
                                  sch.status === 'Active'
                                    ? 'border-red-200 text-red-700 hover:bg-red-50'
                                    : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                }`}
                              >
                                {sch.status === 'Active'
                                  ? 'Suspend'
                                  : 'Activate'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* === TEST ENVIRONMENT === */}
          {section === 'testing' && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-slate-950">
                    Test Environment
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Isolated workspace for manual verification. Live school records are completely separate and never affected by changes made here.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateTestForm((v) => !v);
                    setTestError('');
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-blue-950 text-white rounded-md hover:bg-blue-900"
                >
                  <FlaskConical className="w-4 h-4" aria-hidden="true" />
                  {showCreateTestForm ? 'Close Form' : 'Create Test School'}
                </button>
              </div>

              <ActionNotice
                message={testError}
                kind="error"
                duration="6s"
                onDismiss={() => setTestError('')}
                className="rounded-md"
              />

              {showCreateTestForm && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setTestError('');
                    if (testSchoolName.trim().length < 3 || testSchoolCode.trim().length < 2) {
                      setTestError('Enter a valid school name and code (at least 2 characters).');
                      return;
                    }
                    setCreatingTestSchool(true);
                    try {
                      await onCreateManualTestSchool({
                        name: testSchoolName.trim(),
                        code: testSchoolCode.trim().toUpperCase(),
                        address: testSchoolAddress.trim(),
                        contactPhone: testSchoolPhone.trim(),
                        contactEmail: testSchoolEmail.trim() || ownerEmail,
                        motto: testSchoolMotto.trim(),
                      });
                      notify(
                        `Created clean test school "${testSchoolName.trim()}". No sample staff, students, classes, subjects, or scores were added.`
                      );
                      setTestSchoolName('');
                      setTestSchoolCode('');
                      setTestSchoolAddress('');
                      setTestSchoolPhone('');
                      setTestSchoolEmail('');
                      setTestSchoolMotto('');
                      setShowCreateTestForm(false);
                    } catch (err) {
                      setTestError(
                        err instanceof Error
                          ? err.message
                          : 'Unable to create test school. Please try again.'
                      );
                    } finally {
                      setCreatingTestSchool(false);
                    }
                  }}
                  className="bg-white border border-slate-300 rounded-lg p-5 space-y-4 shadow-sm"
                >
                  <div className="border-b border-slate-100 pb-3">
                    <h2 className="text-base font-bold text-slate-950">
                      Register a Test School Manually
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Creates an empty test school workspace with zero pre-created staff, students, classes, subjects, invitations, or academic scores. You can configure and test every workflow manually.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label htmlFor="test-sch-name" className="block text-xs font-semibold text-slate-700 mb-1">
                        School Name
                      </label>
                      <input
                        id="test-sch-name"
                        required
                        value={testSchoolName}
                        onChange={(e) => setTestSchoolName(e.target.value)}
                        placeholder="Enter test school name"
                        className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="test-sch-code" className="block text-xs font-semibold text-slate-700 mb-1">
                        School Code
                      </label>
                      <input
                        id="test-sch-code"
                        required
                        maxLength={20}
                        value={testSchoolCode}
                        onChange={(e) => setTestSchoolCode(e.target.value.toUpperCase())}
                        placeholder="e.g. TST"
                        className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label htmlFor="test-sch-addr" className="block text-xs font-semibold text-slate-700 mb-1">
                        School Address
                      </label>
                      <input
                        id="test-sch-addr"
                        required
                        value={testSchoolAddress}
                        onChange={(e) => setTestSchoolAddress(e.target.value)}
                        placeholder="Enter school address"
                        className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="test-sch-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                        Contact Phone
                      </label>
                      <input
                        id="test-sch-phone"
                        required
                        value={testSchoolPhone}
                        onChange={(e) => setTestSchoolPhone(e.target.value)}
                        placeholder="Enter contact phone"
                        className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="test-sch-email" className="block text-xs font-semibold text-slate-700 mb-1">
                        Contact Email (Optional)
                      </label>
                      <input
                        id="test-sch-email"
                        type="email"
                        value={testSchoolEmail}
                        onChange={(e) => setTestSchoolEmail(e.target.value)}
                        placeholder="Defaults to owner email"
                        className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="test-sch-motto" className="block text-xs font-semibold text-slate-700 mb-1">
                        Motto (Optional)
                      </label>
                      <input
                        id="test-sch-motto"
                        value={testSchoolMotto}
                        onChange={(e) => setTestSchoolMotto(e.target.value)}
                        placeholder="Optional school motto"
                        className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={creatingTestSchool}
                      className="px-4 py-2 text-sm font-semibold bg-blue-950 text-white rounded-md hover:bg-blue-900 disabled:opacity-60"
                    >
                      {creatingTestSchool ? 'Creating Test School...' : 'Create Clean Test School'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCreateTestForm(false)}
                      className="px-4 py-2 text-sm font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {testingSchools.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
                  <FlaskConical className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
                  <div className="space-y-1">
                    <h2 className="text-base font-semibold text-slate-900">
                      No schools registered yet
                    </h2>
                    <p className="text-sm text-slate-600 max-w-md mx-auto">
                      The Test Environment is completely empty and ready for manual testing. Create a test school to begin configuring staff, departments, classes, subjects, and assessments manually.
                    </p>
                  </div>
                  {!showCreateTestForm && (
                    <button
                      type="button"
                      onClick={() => setShowCreateTestForm(true)}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-blue-950 text-white rounded-md hover:bg-blue-900"
                    >
                      Create First Test School
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {testingSchools.map((sch) => (
                    <div
                      key={sch.id}
                      className="bg-white border border-amber-300 rounded-lg p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 text-[11px] font-bold bg-amber-100 text-amber-900 rounded">
                              TEST ENV
                            </span>
                            <h3 className="text-base font-bold text-slate-950">
                              {sch.name}
                            </h3>
                            <span className="font-mono text-xs text-slate-600">
                              {sch.code}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-1">
                            {sch.address || 'Test school workspace'}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={openingSchoolId === sch.id}
                            onClick={() => onOpenSchool(sch, 'platform_owner')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-blue-950 text-white rounded hover:bg-blue-900 disabled:opacity-50"
                          >
                            {openingSchoolId === sch.id
                              ? 'Opening...'
                              : 'Open Workspace'}
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetTargetId(
                                resetTargetId === sch.id ? null : sch.id
                              );
                              setResetConfirmText('');
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold border border-red-300 text-red-700 rounded hover:bg-red-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            Reset Test Data
                          </button>
                        </div>
                      </div>

                      <div className="border-t border-amber-200 pt-3 flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-900 mr-1">
                          Test as Role:
                        </span>
                        {([
                          ['principal', 'Principal'],
                          ['exam_officer', 'Exam Officer'],
                          ['class_master', 'Class Master'],
                          ['subject_teacher', 'Subject Teacher'],
                          ['platform_owner', 'System Owner'],
                        ] as const).map(([roleKey, roleLabel]) => (
                          <button
                            key={roleKey}
                            type="button"
                            disabled={openingSchoolId === sch.id}
                            onClick={() => onOpenSchool(sch, roleKey)}
                            className="px-2.5 py-1 text-xs font-semibold bg-amber-50 border border-amber-300 text-amber-950 rounded hover:bg-amber-100 disabled:opacity-50"
                          >
                            {roleLabel}
                          </button>
                        ))}
                      </div>

                      {resetTargetId === sch.id && (
                        <div className="border-t border-red-200 pt-3 flex flex-col sm:flex-row sm:items-center gap-2.5 bg-red-50 p-3 rounded">
                          <p className="text-xs text-red-900 flex-1">
                            Type <strong>RESET</strong> to permanently wipe this testing sandbox school. Live schools are unaffected.
                          </p>
                          <input
                            type="text"
                            value={resetConfirmText}
                            onChange={(e) => setResetConfirmText(e.target.value)}
                            placeholder="Type RESET"
                            className="px-2.5 py-1 border border-red-300 rounded text-xs w-32 bg-white"
                          />
                          <button
                            type="button"
                            disabled={
                              resetConfirmText.trim().toUpperCase() !== 'RESET' ||
                              resetting
                            }
                            onClick={async () => {
                              setResetting(true);
                              try {
                                await onResetTestingSchool(sch.id);
                                setResetTargetId(null);
                                setResetConfirmText('');
                                notify('Testing sandbox data reset cleanly.');
                              } finally {
                                setResetting(false);
                              }
                            }}
                            className="px-3 py-1.5 text-xs font-semibold bg-red-700 text-white rounded hover:bg-red-800 disabled:opacity-40"
                          >
                            {resetting ? 'Resetting...' : 'Confirm Reset'}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* === MAINTENANCE (10 MODULES) === */}
          {section === 'maintenance' && (
            <section className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-950">
                  Selective Module Maintenance
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  Pause individual modules without shutting down the entire platform. System Owner recovery access is always preserved.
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
                          {state.underMaintenance
                            ? 'Restore Module'
                            : 'Pause Module'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* === RELEASES & ROLLBACK === */}
          {section === 'releases' && (
            <section className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold text-slate-950">
                  Software Version &amp; Release Control
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  Prepare, verify in Testing, approve, publish to Live, or roll back releases when required.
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
                    placeholder="Reason for emergency rollback (required in production)"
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
                      <th className="py-3 px-4">Test Results</th>
                      <th className="py-3 px-4 text-right">Workflow</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {releases.map((rel, idx) => (
                      <tr key={rel.id} className="align-top hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono text-xs text-slate-500">{idx + 1}</td>
                        <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                          {rel.versionNumber}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">
                            {rel.releaseName}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5 max-w-xs">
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
                        <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">
                          {rel.testingResults}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                          {rel.deploymentStatus === 'Prepared' && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateRelease(
                                  {
                                    ...rel,
                                    approvalStatus: 'In Testing',
                                    deploymentStatus: 'Testing',
                                  },
                                  `Deployed ${rel.versionNumber} to Testing`
                                )
                              }
                              className="px-2.5 py-1 text-xs font-medium bg-amber-600 text-white rounded hover:bg-amber-700"
                            >
                              Deploy to Testing
                            </button>
                          )}
                          {rel.deploymentStatus === 'Testing' &&
                            rel.approvalStatus !== 'Approved' && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateRelease(
                                    {
                                      ...rel,
                                      testingPassed: true,
                                      testingResults:
                                        testNote.trim() ||
                                        'Verified calculation, security & print checks in Testing.',
                                      approvalStatus: 'Approved',
                                      approvedBy: ownerName,
                                    },
                                    `Approved Release ${rel.versionNumber}`
                                  )
                                }
                                className="px-2.5 py-1 text-xs font-medium bg-blue-900 text-white rounded hover:bg-blue-800"
                              >
                                Approve Release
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
                                Publish to Live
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
                <h2 className="text-base font-semibold text-slate-950">
                  Prepare New Software Release
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="rel-ver"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Version Number
                    </label>
                    <input
                      id="rel-ver"
                      required
                      value={verNum}
                      onChange={(e) => setVerNum(e.target.value)}
                      placeholder="1.2.0"
                      className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="rel-name"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Release Name
                    </label>
                    <input
                      id="rel-name"
                      required
                      value={relName}
                      onChange={(e) => setRelName(e.target.value)}
                      placeholder="Academic Term Archive Improvements"
                      className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="rel-desc"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Description
                  </label>
                  <input
                    id="rel-desc"
                    required
                    value={relDesc}
                    onChange={(e) => setRelDesc(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="rel-changes"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Changes (one per line)
                    </label>
                    <textarea
                      id="rel-changes"
                      rows={3}
                      value={relChanges}
                      onChange={(e) => setRelChanges(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="rel-testnote"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Verification Note (applied on approval)
                    </label>
                    <textarea
                      id="rel-testnote"
                      rows={3}
                      value={testNote}
                      onChange={(e) => setTestNote(e.target.value)}
                      placeholder="Optional note when approving a release in Testing"
                      className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
                >
                  Create Draft Release
                </button>
              </form>
            </section>
          )}

          {/* === AUDIT LOGS === */}
          {section === 'audit' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-slate-950">
                    Platform Audit Logs
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Immutable record of registration decisions, maintenance actions, releases, and Testing resets.
                  </p>
                </div>
                <input
                  type="search"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filter audit logs..."
                  aria-label="Filter platform audit logs"
                  className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white w-64"
                />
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
                          No audit log entries match your filter.
                        </td>
                      </tr>
                    ) : (
                      filteredLogs.map((log, idx) => (
                        <tr key={log.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-500">{idx + 1}</td>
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

          {/* === MY PROFILE (SYSTEM OWNER) === */}
          {section === 'profile' && (
            <MyProfilePanel
              displayName={ownerName}
              staffId="SYS-001"
              roleLabel="System Administrator (System Owner)"
              responsibilities={['Platform Governance', 'All Schools Oversight']}
              status="Active"
              email={ownerEmail}
              authEmail={ownerEmail}
              schoolName="SmartReport Platform"
              onSaveProfile={onSaveOwnerProfile}
            />
          )}
        </main>
      </div>
    </div>
  );
}
