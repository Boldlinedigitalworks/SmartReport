/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  auth,
  googleProvider,
  PLATFORM_OWNER_EMAIL,
  testConnection,
} from './lib/firebase';
import {
  appendPlatformAuditLog,
  buildDemoTestingSchoolDataset,
  deleteSchoolDoc,
  fetchPlatformAuditLogs,
  fetchPlatformReleases,
  fetchPlatformSettings,
  getUserSchoolLink,
  listRegistrationRequests,
  listSchoolsInEnv,
  loadSchoolDataset,
  lookupInvitationByCode,
  lookupInvitationByToken,
  lookupStaffAuthEmailByStaffId,
  persistSchoolDoc,
  persistTestingDataset,
  provisionNewSchool,
  redeemStaffInvitation,
  resetTestingSchool,
  savePlatformRelease,
  savePlatformSettings,
  submitSchoolRegistrationRequest,
  updateRegistrationRequest,
  updateSchoolRoot,
} from './lib/dataService';
import type {
  AuditLogEntry,
  MaintenanceModuleKey,
  PlatformSettings,
  School,
  SchoolDataset,
  SchoolMember,
  SchoolRegistrationRequest,
  SoftwareRelease,
  StaffInvitationPublicRecord,
} from './types/smartreport';
import {
  buildDefaultPlatformSettings,
  buildDefaultReleases,
} from './utils/defaults';
import {
  ALL_PERMISSIONS,
  ROLE_TEMPLATE_PERMISSIONS,
  resolveStaffDisplayRole,
} from './utils/permissions';
import { isSafeDataImageUrl, makeUniqueId } from './utils/security';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthLandingView } from './components/AuthLandingView';
import { PlatformOwnerView } from './components/PlatformOwnerView';
import { SchoolWorkspace } from './components/SchoolWorkspace';
import { OfflineIndicator } from './components/OfflineIndicator';

function SmartReportApp() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [viewMode, setViewMode] = useState<'auth' | 'owner' | 'school'>('auth');
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(
    () => buildDefaultPlatformSettings('System Default')
  );
  const [releases, setReleases] = useState<SoftwareRelease[]>(() =>
    buildDefaultReleases()
  );
  const [platformAuditLogs, setPlatformAuditLogs] = useState<AuditLogEntry[]>(
    []
  );
  const [liveSchools, setLiveSchools] = useState<School[]>([]);
  const [testingSchools, setTestingSchools] = useState<School[]>([]);
  const [registrationRequests, setRegistrationRequests] = useState<
    SchoolRegistrationRequest[]
  >([]);
  const [linkedSchool, setLinkedSchool] = useState<School | null>(null);
  const [openingSchoolId, setOpeningSchoolId] = useState<string | null>(null);
  const [activeDataset, setActiveDataset] = useState<SchoolDataset | null>(
    null
  );
  const [testRoleView, setTestRoleView] = useState<
    'platform_owner' | 'principal' | 'exam_officer' | 'class_master' | 'subject_teacher'
  >('platform_owner');

  // Prevents onAuthStateChanged from hijacking state during staff activation
  const activatingInviteRef = useRef(false);

  const urlParams = new URLSearchParams(window.location.search);
  const inviteTokenFromUrl = urlParams.get('invite') ?? '';

  const isVerifiedOwner =
    Boolean(firebaseUser?.emailVerified) &&
    firebaseUser?.email?.toLowerCase() === PLATFORM_OWNER_EMAIL.toLowerCase();

  // Apply System Owner's uploaded icon logo dynamically as the browser favicon
  useEffect(() => {
    const logo = platformSettings.systemLogoDataUrl;
    if (!logo || !isSafeDataImageUrl(logo)) return;
    let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = logo;
  }, [platformSettings.systemLogoDataUrl]);

  const loadOwnerConsoleData = useCallback(async (user: User) => {
    const [settings, rels, logs, lSchools, tSchools, reqs] = await Promise.all([
      fetchPlatformSettings(),
      fetchPlatformReleases(),
      fetchPlatformAuditLogs().catch(() => []),
      listSchoolsInEnv('live').catch(() => []),
      listSchoolsInEnv('testing').catch(() => []),
      listRegistrationRequests().catch(() => []),
    ]);
    setPlatformSettings(settings);
    setReleases(rels);
    setPlatformAuditLogs(logs);
    setLiveSchools(lSchools);
    setTestingSchools(tSchools);
    setRegistrationRequests(reqs);

    let userLink: {
      uid: string;
      schoolId: string;
      environment: 'live' | 'testing';
    } | null = null;
    try {
      userLink = await getUserSchoolLink(user.uid);
    } catch {
      userLink = null;
    }
    const matchedLinked = userLink
      ? lSchools.find((s) => s.id === userLink?.schoolId) ?? null
      : lSchools.find((s) => s.ownerUid === user.uid) ?? null;
    setLinkedSchool(matchedLinked);
  }, []);

  // Boot Firebase Auth & platform settings
  useEffect(() => {
    testConnection().catch(() => undefined);
    fetchPlatformSettings()
      .then((s) => setPlatformSettings(s))
      .catch(() => undefined);

    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setLinkedSchool(null);
        return;
      }

      if (activatingInviteRef.current) {
        return;
      }

      const ownerCheck =
        user.emailVerified &&
        user.email?.toLowerCase() === PLATFORM_OWNER_EMAIL.toLowerCase();

      if (ownerCheck) {
        try {
          await loadOwnerConsoleData(user);
          setViewMode('owner');
        } catch (err) {
          console.error('Owner load error:', err);
          setViewMode('owner');
        }
        return;
      }

      // Regular school staff member login
      try {
        const userLink = await getUserSchoolLink(user.uid);
        if (userLink) {
          if (userLink.environment === 'testing') {
            setAuthError(
              'The Test Environment sandbox is restricted exclusively to the System Owner account.'
            );
            await signOut(auth).catch(() => undefined);
            return;
          }
          const ds = await loadSchoolDataset(
            userLink.environment,
            userLink.schoolId
          );
          if (ds) {
            const member = ds.members.find((m) => m.uid === user.uid);
            if (member && member.status === 'Suspended') {
              setAuthError(
                member.isCommonStaff
                  ? 'This temporary Common Staff onboarding account has been revoked following Principal takeover. Please sign in with your personal Staff ID.'
                  : `Your account is currently ${member.status.toLowerCase()}. Please contact your school Principal.`
              );
              await signOut(auth).catch(() => undefined);
              return;
            }
            if (ds.school.status !== 'Active') {
              setAuthError(
                'Your school workspace is currently suspended. Contact the SmartReport System Owner.'
              );
              await signOut(auth).catch(() => undefined);
              return;
            }
            setLinkedSchool(ds.school);
            setActiveDataset(ds);
            setViewMode('school');
            return;
          }
        }
        setAuthError(
          'Your account is not yet linked to a school. Submit a school registration request or activate a staff invitation using your QR link or Activation Code.'
        );
      } catch (err) {
        console.error('School link lookup failed:', err);
        setAuthError(
          'Unable to load your school account right now. Please try again.'
        );
      }
    });
    return () => unsub();
  }, [loadOwnerConsoleData]);

  // --- Auth handlers (Central Role-Based Login) ---
  const handleGoogleSignIn = async () => {
    setAuthError('');
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setAuthError(`Sign-in failed: ${msg}`);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleIdentifierSignIn = async (
    rawIdentifier: string,
    password: string
  ) => {
    setAuthError('');
    setAuthLoading(true);
    try {
      let authEmail = rawIdentifier.trim();
      if (!authEmail.includes('@')) {
        // Resolve Staff ID -> synthetic or real auth email via hashed get-only index
        const idx = await lookupStaffAuthEmailByStaffId(authEmail);
        if (!idx?.authEmail) {
          setAuthError(
            'Staff ID not found. Confirm your Staff ID with your Principal or activate your invitation first.'
          );
          return;
        }
        authEmail = idx.authEmail;
      }
      await signInWithEmailAndPassword(auth, authEmail, password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('operation-not-allowed')) {
        setAuthError(
          'Email/Password sign-in is not yet enabled in Firebase Console. Use Google Sign-In or enable Email/Password under Firebase Authentication → Sign-in method.'
        );
      } else if (
        msg.includes('invalid-credential') ||
        msg.includes('wrong-password') ||
        msg.includes('user-not-found')
      ) {
        setAuthError(
          'Invalid Staff ID/Email or Password. Please double-check your credentials.'
        );
      } else {
        setAuthError(`Sign-in failed: ${msg}`);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSubmitRegistrationRequest = async (payload: {
    schoolName: string;
    schoolCode: string;
    address: string;
    contactPhone: string;
    contactEmail: string;
    motto: string;
    applicantName: string;
    applicantPhone: string;
    applicantEmail: string;
    principalName: string;
    principalPhone: string;
    principalEmail: string;
  }): Promise<string | null> => {
    if (!platformSettings.registrationOpen) {
      return 'School registration is currently closed by the System Owner.';
    }
    try {
      const req: SchoolRegistrationRequest = {
        id: makeUniqueId('reg'),
        schoolName: payload.schoolName,
        schoolCode: payload.schoolCode.toUpperCase(),
        address: payload.address,
        contactPhone: payload.contactPhone,
        contactEmail: payload.contactEmail || undefined,
        motto: payload.motto || undefined,
        applicantName: payload.applicantName,
        applicantPhone: payload.applicantPhone || undefined,
        applicantEmail: payload.applicantEmail || undefined,
        applicantUid: auth.currentUser?.uid,
        principalName: payload.principalName,
        principalPhone: payload.principalPhone || undefined,
        principalEmail: payload.principalEmail || undefined,
        status: 'Pending',
        createdAt: new Date().toISOString(),
      };
      await submitSchoolRegistrationRequest(req);
      return null;
    } catch (err) {
      return err instanceof Error
        ? err.message
        : 'Unable to submit registration request right now.';
    }
  };

  const handleLookupInvitation = useCallback(
    async (
      tokenOrCode: string,
      mode: 'token' | 'code'
    ): Promise<{ record: StaffInvitationPublicRecord | null; error?: string }> => {
      try {
        const record =
          mode === 'code'
            ? await lookupInvitationByCode(tokenOrCode)
            : await lookupInvitationByToken(tokenOrCode);
        if (!record) {
          return {
            record: null,
            error:
              mode === 'code'
                ? 'Activation code not found. Double-check the code from your Principal.'
                : 'Invitation token not found. Make sure you opened the complete QR link.',
          };
        }
        if (record.status !== 'Pending') {
          return {
            record: null,
            error: `This invitation is already ${record.status.toLowerCase()}. Ask your Principal for a new invitation.`,
          };
        }
        if (new Date(record.expiresAt).getTime() < Date.now()) {
          return {
            record: null,
            error:
              'This invitation has expired. Ask your Principal to generate a new one.',
          };
        }
        return { record };
      } catch (err) {
        return {
          record: null,
          error:
            err instanceof Error
              ? err.message
              : 'Unable to verify invitation right now.',
        };
      }
    },
    []
  );

  const handleActivateInvite = async (payload: {
    record: StaffInvitationPublicRecord;
    password: string;
    phone: string;
    optionalEmail: string;
  }): Promise<string | null> => {
    const { record, password, phone, optionalEmail } = payload;
    if (platformSettings.maintenanceModules.staff_activation?.underMaintenance) {
      return 'Staff account activation is currently under maintenance. Please try again later.';
    }
    const cleanSchoolCode = record.schoolCode
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    const cleanStaffId = record.staffId
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    const authEmail =
      optionalEmail.trim().toLowerCase() ||
      `${cleanStaffId}.${cleanSchoolCode}@staff.smartreport.local`;

    activatingInviteRef.current = true;
    setAuthError('');
    try {
      const cred = await createUserWithEmailAndPassword(
        auth,
        authEmail,
        password
      );
      await updateProfile(cred.user, {
        displayName: record.teacherName,
      }).catch(() => undefined);

      await redeemStaffInvitation({
        record,
        uid: cred.user.uid,
        authEmail,
        optionalDisplayEmail: optionalEmail.trim(),
        phone,
        activationMethod: 'qr_invite',
      });

      // Clear ?invite= query string cleanly
      if (window.location.search.includes('invite=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }

      const ds = await loadSchoolDataset(record.environment, record.schoolId);
      if (ds) {
        setLinkedSchool(ds.school);
        setActiveDataset(ds);
        setViewMode('school');
      }
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('operation-not-allowed')) {
        return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method).';
      }
      if (msg.includes('email-already-in-use')) {
        return 'An account using that email or Staff ID already exists. Sign in via Central Login instead.';
      }
      return `Activation failed: ${msg}`;
    } finally {
      activatingInviteRef.current = false;
    }
  };

  const handleActivateInviteWithGoogle = async (payload: {
    record: StaffInvitationPublicRecord;
    phone: string;
    optionalEmail: string;
  }): Promise<string | null> => {
    const { record, phone, optionalEmail } = payload;
    if (platformSettings.maintenanceModules.staff_activation?.underMaintenance) {
      return 'Staff account activation is currently under maintenance. Please try again later.';
    }

    activatingInviteRef.current = true;
    setAuthError('');
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const authEmail =
        cred.user.email?.trim().toLowerCase() ||
        optionalEmail.trim().toLowerCase() ||
        `${record.staffId.toLowerCase().replace(/[^a-z0-9]/g, '')}@staff.smartreport.local`;

      await redeemStaffInvitation({
        record,
        uid: cred.user.uid,
        authEmail,
        optionalDisplayEmail: optionalEmail.trim() || cred.user.email || '',
        phone,
        activationMethod: 'qr_invite',
      });

      if (window.location.search.includes('invite=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }

      const ds = await loadSchoolDataset(record.environment, record.schoolId);
      if (ds) {
        setLinkedSchool(ds.school);
        setActiveDataset(ds);
        setViewMode('school');
      }
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('popup-closed-by-user')) {
        return 'Google sign-in popup was closed before completing activation.';
      }
      return `Google activation failed: ${msg}`;
    } finally {
      activatingInviteRef.current = false;
    }
  };

  const handleSignOut = async () => {
    setActiveDataset(null);
    setViewMode('auth');
    setAuthError('');
    if (auth.currentUser) {
      await signOut(auth).catch(() => undefined);
    }
  };

  // --- Platform Owner actions ---
  const appendOwnerAudit = async (
    action: string,
    targetType: string,
    targetId: string,
    reason?: string
  ) => {
    const entry: AuditLogEntry = {
      id: makeUniqueId('paud'),
      scope: 'platform',
      environment: 'platform',
      actorUid: firebaseUser?.uid ?? 'owner',
      actorName: firebaseUser?.displayName ?? 'System Owner',
      action,
      targetType,
      targetId,
      reason,
      timestamp: new Date().toISOString(),
    };
    setPlatformAuditLogs((prev) => [entry, ...prev]);
    if (isVerifiedOwner) {
      await appendPlatformAuditLog(entry).catch((e) => console.error(e));
    }
  };

  const handleUpdateSettings = async (
    next: PlatformSettings,
    auditAction: string,
    targetId: string,
    reason: string
  ) => {
    const sanitized: PlatformSettings = { ...next };
    if (!sanitized.systemLogoDataUrl) {
      delete sanitized.systemLogoDataUrl;
    }
    setPlatformSettings(sanitized);
    if (isVerifiedOwner) {
      await savePlatformSettings(sanitized);
    }
    await appendOwnerAudit(auditAction, 'platform_settings', targetId, reason);
  };

  const handleUpdateSystemLogo = async (dataUrl: string | undefined) => {
    const next: PlatformSettings = {
      ...platformSettings,
      updatedAt: new Date().toISOString(),
      updatedBy: firebaseUser?.displayName ?? 'System Owner',
    };
    if (dataUrl) {
      next.systemLogoDataUrl = dataUrl;
    } else {
      delete next.systemLogoDataUrl;
    }
    await handleUpdateSettings(
      next,
      dataUrl ? 'Updated System Icon Logo' : 'Removed System Icon Logo',
      'systemLogoDataUrl',
      dataUrl
        ? 'Owner uploaded official SmartReport system icon logo'
        : 'Owner cleared system icon logo'
    );
  };

  const handleApproveRegistration = async (
    req: SchoolRegistrationRequest,
    reviewNote: string
  ): Promise<string | null> => {
    if (!isVerifiedOwner || !firebaseUser) {
      return 'Only the verified System Owner can approve schools.';
    }
    try {
      const ds = await provisionNewSchool({
        env: 'live',
        ownerUid: req.applicantUid || firebaseUser.uid,
        ownerName: `${req.applicantName} (Onboarding)`,
        ownerEmail: req.applicantEmail || req.contactEmail || '',
        name: req.schoolName,
        code: req.schoolCode,
        address: req.address,
        contactEmail: req.contactEmail || '',
        contactPhone: req.contactPhone,
        motto: req.motto,
        isCommonStaffOnboarding: true,
      });

      const patch: Partial<SchoolRegistrationRequest> = {
        status: 'Approved',
        reviewNote,
        provisionedSchoolId: ds.school.id,
        provisionedCommonStaffId: ds.members[0]?.staffId,
        reviewedBy: firebaseUser.displayName || 'System Owner',
        reviewedAt: new Date().toISOString(),
      };
      await updateRegistrationRequest(req.id, patch);

      setRegistrationRequests((prev) =>
        prev.map((r) => (r.id === req.id ? { ...r, ...patch } : r))
      );
      setLiveSchools((prev) => [ds.school, ...prev]);

      await appendOwnerAudit(
        'Approved School Registration',
        'school',
        ds.school.id,
        `${req.schoolName} (${req.schoolCode}) — ${reviewNote}`
      );
      return null;
    } catch (err) {
      return err instanceof Error
        ? err.message
        : 'Failed to provision approved school.';
    }
  };

  const handleRejectRegistration = async (
    req: SchoolRegistrationRequest,
    reviewNote: string
  ) => {
    if (!isVerifiedOwner || !firebaseUser) return;
    const patch: Partial<SchoolRegistrationRequest> = {
      status: 'Rejected',
      reviewNote,
      reviewedBy: firebaseUser.displayName || 'System Owner',
      reviewedAt: new Date().toISOString(),
    };
    await updateRegistrationRequest(req.id, patch);
    setRegistrationRequests((prev) =>
      prev.map((r) => (r.id === req.id ? { ...r, ...patch } : r))
    );
    await appendOwnerAudit(
      'Rejected School Registration',
      'school_registration',
      req.id,
      `${req.schoolName} — ${reviewNote}`
    );
  };

  const handleCreateDemoTestSchool = async () => {
    if (!firebaseUser) return;
    const ds = buildDemoTestingSchoolDataset(
      firebaseUser.uid,
      firebaseUser.displayName || 'Alh. Isyaku Ibrahim Tofa',
      firebaseUser.email || PLATFORM_OWNER_EMAIL
    );
    await persistTestingDataset(ds);
    setTestingSchools((prev) => [ds.school, ...prev.filter((s) => s.id !== ds.school.id)]);
    await appendOwnerAudit(
      'Seeded Testing Sandbox',
      'testing_school',
      ds.school.id,
      `${ds.school.name} (${ds.school.code})`
    );
  };

  const handleResetTestingSchool = async (schoolId: string) => {
    await resetTestingSchool(schoolId);
    setTestingSchools((prev) => prev.filter((s) => s.id !== schoolId));
    if (activeDataset?.school.id === schoolId) {
      setActiveDataset(null);
    }
    await appendOwnerAudit(
      'Reset Testing Sandbox',
      'testing_school',
      schoolId,
      'Wiped testing environment records cleanly'
    );
  };

  const handleOpenSchool = async (
    school: School,
    initialRole: 'platform_owner' | 'principal' | 'exam_officer' | 'class_master' | 'subject_teacher' = 'platform_owner'
  ) => {
    setOpeningSchoolId(school.id);
    setAuthError('');
    try {
      const ds = await loadSchoolDataset(school.environment, school.id);
      if (!ds) {
        setAuthError('Could not load the selected school workspace.');
        return;
      }
      setTestRoleView(school.environment === 'testing' ? initialRole : 'platform_owner');
      setActiveDataset(ds);
      setViewMode('school');
      await appendOwnerAudit(
        'Entered School Workspace',
        'school',
        school.id,
        `${school.name} (${school.code}) [${school.environment}]`
      );
    } catch (err) {
      console.error('Failed to open school:', err);
      setAuthError('Failed to open school workspace.');
    } finally {
      setOpeningSchoolId(null);
    }
  };

  const handleToggleSchoolStatus = async (school: School) => {
    const nextStatus: School['status'] =
      school.status === 'Active' ? 'Suspended' : 'Active';
    setLiveSchools((prev) =>
      prev.map((s) => (s.id === school.id ? { ...s, status: nextStatus } : s))
    );
    if (linkedSchool?.id === school.id) {
      setLinkedSchool({ ...linkedSchool, status: nextStatus });
    }
    if (isVerifiedOwner) {
      await updateSchoolRoot(school.environment, school.id, {
        status: nextStatus,
      });
    }
    await appendOwnerAudit(
      nextStatus === 'Suspended' ? 'Suspended School' : 'Activated School',
      'school',
      school.id,
      `${school.name} (${school.code}) -> ${nextStatus}`
    );
  };

  const handleMutateDataset = async (
    next: SchoolDataset,
    persistOps?: Array<{ sub: string; doc: { id?: string; uid?: string } }>,
    schoolPatch?: Partial<School>,
    deleteOps?: Array<{ sub: string; id: string }>
  ) => {
    setActiveDataset(next);
    if (next.school.id) {
      if (next.school.environment === 'testing') {
        setTestingSchools((prev) =>
          prev.map((s) => (s.id === next.school.id ? next.school : s))
        );
      } else {
        setLiveSchools((prev) =>
          prev.map((s) => (s.id === next.school.id ? next.school : s))
        );
      }
    }
    if (firebaseUser) {
      if (schoolPatch) {
        await updateSchoolRoot(
          next.school.environment,
          next.school.id,
          schoolPatch
        );
      }
      if (persistOps) {
        await Promise.all(
          persistOps.map((op) =>
            persistSchoolDoc(
              next.school.environment,
              next.school.id,
              op.sub,
              op.doc
            )
          )
        );
      }
      if (deleteOps && deleteOps.length > 0) {
        await Promise.all(
          deleteOps.map((op) =>
            deleteSchoolDoc(
              next.school.environment,
              next.school.id,
              op.sub,
              op.id
            )
          )
        );
      }
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 text-sm text-slate-600">
        {isSafeDataImageUrl(platformSettings.systemLogoDataUrl) && (
          <img
            src={platformSettings.systemLogoDataUrl}
            alt="SmartReport logo"
            className="w-12 h-12 object-contain"
          />
        )}
        <span>Loading SmartReport...</span>
      </div>
    );
  }

  if (viewMode === 'owner') {
    return (
      <PlatformOwnerView
        ownerName={firebaseUser?.displayName ?? 'System Owner'}
        ownerEmail={firebaseUser?.email ?? PLATFORM_OWNER_EMAIL}
        settings={platformSettings}
        releases={releases}
        liveSchools={liveSchools}
        testingSchools={testingSchools}
        registrationRequests={registrationRequests}
        linkedSchool={linkedSchool}
        openingSchoolId={openingSchoolId}
        auditLogs={platformAuditLogs}
        onOpenSchool={handleOpenSchool}
        onToggleSchoolStatus={handleToggleSchoolStatus}
        onApproveRegistration={handleApproveRegistration}
        onRejectRegistration={handleRejectRegistration}
        onCreateDemoTestSchool={handleCreateDemoTestSchool}
        onResetTestingSchool={handleResetTestingSchool}
        onToggleRegistration={(open, reason) =>
          handleUpdateSettings(
            {
              ...platformSettings,
              registrationOpen: open,
              updatedAt: new Date().toISOString(),
              updatedBy: firebaseUser?.displayName ?? 'System Owner',
            },
            open ? 'Opened School Registration' : 'Closed School Registration',
            'registrationOpen',
            reason
          )
        }
        onToggleMaintenance={(
          key: MaintenanceModuleKey,
          enabled: boolean,
          reason: string
        ) => {
          const now = new Date().toISOString();
          const actor = firebaseUser?.displayName ?? 'System Owner';
          handleUpdateSettings(
            {
              ...platformSettings,
              maintenanceModules: {
                ...platformSettings.maintenanceModules,
                [key]: {
                  ...platformSettings.maintenanceModules[key],
                  underMaintenance: enabled,
                  reason,
                  updatedBy: actor,
                  updatedAt: now,
                },
              },
              updatedAt: now,
              updatedBy: actor,
            },
            enabled ? `Paused Module: ${key}` : `Restored Module: ${key}`,
            key,
            reason
          );
        }}
        onUpdateSystemLogo={handleUpdateSystemLogo}
        onCreateRelease={async (rel) => {
          setReleases((prev) => [rel, ...prev]);
          if (isVerifiedOwner) await savePlatformRelease(rel);
          await appendOwnerAudit(
            `Prepared Release ${rel.versionNumber}`,
            'release',
            rel.id,
            rel.releaseName
          );
        }}
        onUpdateRelease={async (rel, auditAction) => {
          setReleases((prev) => prev.map((r) => (r.id === rel.id ? rel : r)));
          if (isVerifiedOwner) await savePlatformRelease(rel);
          if (rel.deploymentStatus === 'Live') {
            const prevId = platformSettings.activeLiveReleaseId;
            await handleUpdateSettings(
              {
                ...platformSettings,
                previousStableReleaseId: prevId,
                activeLiveReleaseId: rel.id,
                updatedAt: new Date().toISOString(),
                updatedBy: firebaseUser?.displayName ?? 'System Owner',
              },
              auditAction,
              rel.id,
              `Promoted ${rel.versionNumber} to Live`
            );
          } else {
            await appendOwnerAudit(
              auditAction,
              'release',
              rel.id,
              rel.testingResults
            );
          }
        }}
        onRollbackLive={async (targetReleaseId, reason) => {
          const target = releases.find((r) => r.id === targetReleaseId);
          if (!target) return;
          const prevLive = platformSettings.activeLiveReleaseId;
          setReleases((prev) =>
            prev.map((r) => {
              if (r.id === prevLive)
                return { ...r, deploymentStatus: 'Rolled Back' };
              if (r.id === targetReleaseId)
                return { ...r, deploymentStatus: 'Live' };
              return r;
            })
          );
          await handleUpdateSettings(
            {
              ...platformSettings,
              activeLiveReleaseId: targetReleaseId,
              previousStableReleaseId: prevLive,
              updatedAt: new Date().toISOString(),
              updatedBy: firebaseUser?.displayName ?? 'System Owner',
            },
            `Rolled Back Live to ${target.versionNumber}`,
            targetReleaseId,
            reason
          );
        }}
        onSaveOwnerProfile={async (patch) => {
          if (auth.currentUser) {
            await updateProfile(auth.currentUser, {
              displayName: patch.displayName,
            });
            setFirebaseUser({ ...auth.currentUser } as User);
          }
          await appendOwnerAudit(
            'Updated Owner Profile',
            'platform_owner',
            firebaseUser?.uid ?? 'owner',
            patch.displayName
          );
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  if (viewMode === 'school' && activeDataset) {
    const matchedMember =
      activeDataset.members.find((m) => m.uid === firebaseUser?.uid) ??
      (firebaseUser?.email
        ? activeDataset.members.find(
            (m) => m.email?.toLowerCase() === firebaseUser.email?.toLowerCase()
          )
        : undefined);

    const effectiveTemplates = matchedMember?.roleTemplates?.length
      ? matchedMember.roleTemplates.filter(
          (t) => t !== 'platform_owner' && t !== 'school_admin'
        )
      : [];
    const safeTemplates =
      effectiveTemplates.length > 0
        ? effectiveTemplates
        : (['principal'] as const);

    const isTestingSandboxOwner =
      isVerifiedOwner && activeDataset.school.environment === 'testing';
    const isImpersonatingTestRole =
      isTestingSandboxOwner && testRoleView !== 'platform_owner';

    const impersonatedMember: SchoolMember | undefined = (() => {
      if (!isImpersonatingTestRole) return undefined;
      const matchedRoleMember =
        activeDataset.members.find((m) =>
          m.roleTemplates.includes(testRoleView)
        ) ?? null;
      const fallbackRoleTitles: Record<Exclude<typeof testRoleView, 'platform_owner'>, string> = {
        principal: 'Principal',
        exam_officer: 'Exam Officer',
        class_master: 'Class Master',
        subject_teacher: 'Subject Teacher',
      };
      const defaultName: Record<Exclude<typeof testRoleView, 'platform_owner'>, string> = {
        principal: 'Alh. Isyaku Ibrahim Tofa',
        exam_officer: 'Mal. Sadiq Abdullahi',
        class_master: 'Mal. Musa Garba',
        subject_teacher: 'Mal. Bello Danjuma',
      };
      const firstClassId = activeDataset.classes[0]?.id;
      const firstSubjectId = activeDataset.subjects[0]?.id;
      return {
        ...(matchedRoleMember ?? {
          uid: `test_${testRoleView}`,
          schoolId: activeDataset.school.id,
          displayName: defaultName[testRoleView],
          staffId: `TST-${testRoleView.slice(0, 3).toUpperCase()}`,
          email: '',
          emailVerified: false,
          assignedClassIds: firstClassId ? [firstClassId] : [],
          assignedSubjectAssignments:
            firstClassId && firstSubjectId
              ? [{ classId: firstClassId, subjectId: firstSubjectId }]
              : [],
          classMasterClassIds: firstClassId ? [firstClassId] : [],
          status: 'Active' as const,
          activationMethod: 'google' as const,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }),
        roleLabel: fallbackRoleTitles[testRoleView],
        roleTemplates: [testRoleView],
        permissions: [...ROLE_TEMPLATE_PERMISSIONS[testRoleView]],
        isApprovedPrincipal: testRoleView === 'principal',
        isCommonStaff: false,
      };
    })();

    const currentMember: SchoolMember | undefined = impersonatedMember
      ? impersonatedMember
      : isVerifiedOwner
      ? {
          ...(matchedMember ?? {
            uid: firebaseUser?.uid ?? 'owner',
            schoolId: activeDataset.school.id,
            displayName: firebaseUser?.displayName || 'Principal',
            staffId: 'PRN-001',
            email: firebaseUser?.email || PLATFORM_OWNER_EMAIL,
            emailVerified: true,
            assignedClassIds: [],
            assignedSubjectAssignments: [],
            classMasterClassIds: [],
            status: 'Active' as const,
            activationMethod: 'google' as const,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          }),
          uid: firebaseUser?.uid ?? matchedMember?.uid ?? 'owner',
          displayName:
            matchedMember?.displayName ||
            firebaseUser?.displayName ||
            'Principal',
          staffId: matchedMember?.staffId || 'PRN-001',
          email:
            firebaseUser?.email ||
            matchedMember?.email ||
            PLATFORM_OWNER_EMAIL,
          roleLabel: matchedMember
            ? resolveStaffDisplayRole(matchedMember)
            : 'Principal',
          roleTemplates: [...safeTemplates],
          permissions: ALL_PERMISSIONS.map((p) => p.key),
        }
      : matchedMember ?? activeDataset.members[0];

    if (!currentMember) {
      return null;
    }

    return (
      <SchoolWorkspace
        dataset={activeDataset}
        currentMember={currentMember}
        platformSettings={platformSettings}
        canReturnToOwner={isVerifiedOwner && !isImpersonatingTestRole}
        activeTestRole={isTestingSandboxOwner ? testRoleView : undefined}
        onSwitchTestRole={
          isTestingSandboxOwner ? (role) => setTestRoleView(role) : undefined
        }
        onMutateDataset={handleMutateDataset}
        onBackToOwner={async () => {
          setTestRoleView('platform_owner');
          setViewMode('owner');
          if (isVerifiedOwner) {
            const [lSchools, tSchools, reqs] = await Promise.all([
              listSchoolsInEnv('live').catch(() => liveSchools),
              listSchoolsInEnv('testing').catch(() => testingSchools),
              listRegistrationRequests().catch(() => registrationRequests),
            ]);
            setLiveSchools(lSchools);
            setTestingSchools(tSchools);
            setRegistrationRequests(reqs);
          }
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <AuthLandingView
      platformSettings={platformSettings}
      inviteTokenFromUrl={inviteTokenFromUrl}
      authError={authError}
      authLoading={authLoading}
      onGoogleSignIn={handleGoogleSignIn}
      onIdentifierSignIn={handleIdentifierSignIn}
      onSubmitRegistrationRequest={handleSubmitRegistrationRequest}
      onLookupInvitation={handleLookupInvitation}
      onActivateInvite={handleActivateInvite}
      onActivateInviteWithGoogle={handleActivateInviteWithGoogle}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SmartReportApp />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
