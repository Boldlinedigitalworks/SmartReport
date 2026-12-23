/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  linkWithCredential,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import { ShieldAlert } from 'lucide-react';
import {
  auth,
  authPersistenceReady,
  googleProvider,
  PLATFORM_OWNER_EMAIL,
  testConnection,
} from './lib/firebase';
import {
  appendPlatformAuditLog,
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
  persistSchoolDocsBatch,
  provisionNewSchool,
  redeemStaffInvitation,
  resetTestingSchool,
  savePlatformRelease,
  savePlatformSettings,
  submitSchoolRegistrationRequest,
  subscribeToSchoolDataset,
  updateRegistrationRequest,
  updateSchoolRoot,
} from './lib/dataService';
import { SetPasswordGate } from './components/SetPasswordGate';
import { ActionNotice } from './components/ActionNotice';
import { isEmailAlreadyInUseError } from './utils/activationRecovery';
import {
  canStartManualRefresh,
  resolveSchoolReadScopes,
  shouldApplySnapshotPatch,
} from './utils/syncState';
import {
  getInvitationStatusMessage,
  logSafeDiagnostic,
  toUserFriendlyMessage,
} from './utils/userMessages';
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
  mergeRoleTemplatesPermissions,
  ROLE_TEMPLATE_PERMISSIONS,
  resolveStaffDisplayRole,
} from './utils/permissions';
import {
  buildOwnerPath,
  buildSchoolPath,
  navigateAppPath,
  parseAppRoute,
  type OwnerNavSectionId,
} from './utils/routing';
import type { SchoolNavSectionId } from './utils/permissions';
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
  const initialRouteRef = useRef(
    parseAppRoute(window.location.pathname, window.location.search)
  );
  const [ownerSection, setOwnerSection] = useState<OwnerNavSectionId>(() =>
    initialRouteRef.current.kind === 'owner'
      ? initialRouteRef.current.section
      : 'overview'
  );
  const [schoolSection, setSchoolSection] = useState<SchoolNavSectionId>(() =>
    initialRouteRef.current.kind === 'school'
      ? initialRouteRef.current.section
      : 'overview'
  );
  const [accessDeniedMessage, setAccessDeniedMessage] = useState('');
  const [testRoleView, setTestRoleView] = useState<
    'principal' | 'exam_officer' | 'class_master' | 'subject_teacher'
  >(() =>
    initialRouteRef.current.kind === 'school' &&
    initialRouteRef.current.testRole &&
    initialRouteRef.current.testRole !== 'platform_owner'
      ? initialRouteRef.current.testRole
      : 'principal'
  );

  // Prevents onAuthStateChanged from hijacking state during staff activation
  const activatingInviteRef = useRef(false);
  const refreshingRef = useRef(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [workspaceNotice, setWorkspaceNotice] = useState<{
    message: string;
    kind: 'success' | 'error';
  } | null>(null);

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

  // Boot Firebase Auth with explicit persistence & restore exact route BEFORE showing UI
  useEffect(() => {
    let cancelled = false;
    let unsubAuth: (() => void) | null = null;

    testConnection().catch(() => undefined);
    fetchPlatformSettings()
      .then((s) => {
        if (!cancelled) setPlatformSettings(s);
      })
      .catch(() => undefined);

    authPersistenceReady.then(() => {
      if (cancelled) return;
      unsubAuth = onAuthStateChanged(auth, async (user) => {
        if (cancelled) return;
        setFirebaseUser(user);

        if (!user) {
          setLinkedSchool(null);
          setActiveDataset(null);
          setAccessDeniedMessage('');
          setViewMode('auth');
          setAuthReady(true);
          return;
        }

        if (activatingInviteRef.current) {
          setAuthReady(true);
          return;
        }

        const route = parseAppRoute(window.location.pathname, window.location.search);
        const ownerCheck =
          user.emailVerified &&
          user.email?.toLowerCase() === PLATFORM_OWNER_EMAIL.toLowerCase();

        if (ownerCheck) {
          try {
            await loadOwnerConsoleData(user);
            if (cancelled) return;
            if (route.kind === 'school') {
              const ds = await loadSchoolDataset(route.env, route.schoolId, {
                actorUid: user.uid,
                isPlatformOwner: true,
              }).catch(() => null);
              if (cancelled) return;
              if (ds) {
                const nextRole =
                  route.env === 'testing' &&
                  route.testRole &&
                  route.testRole !== 'platform_owner'
                    ? route.testRole
                    : 'principal';
                setTestRoleView(nextRole);
                setSchoolSection(route.section);
                setActiveDataset(ds);
                setAccessDeniedMessage('');
                setViewMode('school');
                setAuthReady(true);
                return;
              }
            }
            const nextOwnerSection = route.kind === 'owner' ? route.section : 'overview';
            setOwnerSection(nextOwnerSection);
            setAccessDeniedMessage('');
            setViewMode('owner');
            navigateAppPath(buildOwnerPath(nextOwnerSection), true);
          } catch (err) {
            console.error('Owner load error:', err);
            setViewMode('owner');
          } finally {
            if (!cancelled) setAuthReady(true);
          }
          return;
        }

        // Regular school staff member login
        try {
          const userLink = await getUserSchoolLink(user.uid);
          if (cancelled) return;
          if (userLink) {
            if (userLink.environment === 'testing') {
              setAuthError(
                'The Test Environment is restricted exclusively to the System Owner account.'
              );
              await signOut(auth).catch(() => undefined);
              setViewMode('auth');
              return;
            }
            // Enforce tenant / environment isolation on direct deep links
            if (
              route.kind === 'owner' ||
              (route.kind === 'school' &&
                (route.env !== 'live' || route.schoolId !== userLink.schoolId))
            ) {
              setAccessDeniedMessage(
                route.kind === 'owner'
                  ? 'Access denied. Only the SmartReport System Owner can access the Owner Console.'
                  : route.kind === 'school' && route.env === 'testing'
                  ? 'Access denied. The Test Environment is restricted exclusively to the System Owner.'
                  : 'Access denied. You do not have permission to open another school workspace.'
              );
            } else {
              setAccessDeniedMessage('');
            }
            const ds = await loadSchoolDataset(
              userLink.environment,
              userLink.schoolId,
              { actorUid: user.uid, isPlatformOwner: false }
            );
            if (cancelled) return;
            if (ds) {
              const member = ds.members.find((m) => m.uid === user.uid);
              if (member && member.status === 'Suspended') {
                setAuthError(
                  member.isCommonStaff
                    ? 'This temporary Common Staff onboarding account has been revoked following Principal takeover. Please sign in with your personal Staff ID.'
                    : `Your account is currently ${member.status.toLowerCase()}. Please contact your school Principal.`
                );
                await signOut(auth).catch(() => undefined);
                setViewMode('auth');
                return;
              }
              if (ds.school.status !== 'Active') {
                setAuthError(
                  'Your school workspace is currently suspended. Contact the SmartReport System Owner.'
                );
                await signOut(auth).catch(() => undefined);
                setViewMode('auth');
                return;
              }
              const targetSection =
                route.kind === 'school' &&
                route.env === 'live' &&
                route.schoolId === ds.school.id
                  ? route.section
                  : 'overview';
              setLinkedSchool(ds.school);
              setActiveDataset(ds);
              setSchoolSection(targetSection);
              setViewMode('school');
              if (route.kind === 'auth') {
                navigateAppPath(buildSchoolPath('live', ds.school.id, targetSection), true);
              }
              return;
            }
          }
          setViewMode('auth');
          setAuthError(
            'Your account is not yet linked to a school. Submit a school registration request or activate a staff invitation using your QR link or Activation Code.'
          );
        } catch (err) {
          console.error('School link lookup failed:', err);
          setViewMode('auth');
          setAuthError(
            'Unable to load your school account right now. Please try again.'
          );
        } finally {
          if (!cancelled) setAuthReady(true);
        }
      });
    });

    return () => {
      cancelled = true;
      unsubAuth?.();
    };
  }, [loadOwnerConsoleData]);

  // Listen to browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      const route = parseAppRoute(window.location.pathname, window.location.search);
      if (route.kind === 'owner' && isVerifiedOwner) {
        setOwnerSection(route.section);
        setViewMode('owner');
        setAccessDeniedMessage('');
      } else if (route.kind === 'school' && activeDataset) {
        if (
          route.env === activeDataset.school.environment &&
          route.schoolId === activeDataset.school.id
        ) {
          setSchoolSection(route.section);
          if (route.env === 'testing' && isVerifiedOwner) {
            setTestRoleView(
              route.testRole && route.testRole !== 'platform_owner'
                ? route.testRole
                : 'principal'
            );
          }
          setViewMode('school');
          setAccessDeniedMessage('');
        } else if (!isVerifiedOwner) {
          setAccessDeniedMessage(
            'Access denied. You can only access your assigned school workspace.'
          );
        }
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [activeDataset, isVerifiedOwner]);

  // Targeted realtime Firestore sync while viewing an active school workspace
  const activeEnv = activeDataset?.school.environment;
  const activeSchoolId = activeDataset?.school.id;
  const authUid = firebaseUser?.uid ?? null;
  const authEmail = firebaseUser?.email ?? null;
  const authEmailVerified = Boolean(firebaseUser?.emailVerified);
  const isVerifiedOwnerEmail = Boolean(
    authEmailVerified &&
      authEmail?.toLowerCase() === PLATFORM_OWNER_EMAIL.toLowerCase()
  );
  const currentActorMember = activeDataset?.members.find((m) => m.uid === authUid);
  const readScopes = resolveSchoolReadScopes({
    isPlatformOwner: isVerifiedOwnerEmail,
    member: currentActorMember,
  });
  const canViewDraftTimetables = readScopes.canViewAllTimetables;
  const canViewInvitations = readScopes.canViewInvitations;
  const canViewUnpublishedReportCards = readScopes.canViewUnpublishedReportCards;
  useEffect(() => {
    if (viewMode !== 'school' || !activeEnv || !activeSchoolId || !authUid) {
      return;
    }
    const ownerViewing = isVerifiedOwnerEmail;

    const unsub = subscribeToSchoolDataset(activeEnv, activeSchoolId, {
      canViewDraftTimetables,
      canViewInvitations,
      canViewUnpublishedReportCards,
      onPatch: (patch, meta) => {
        setActiveDataset((prev) => {
          if (!prev || prev.school.id !== activeSchoolId) return prev;
          const safePatch: Partial<SchoolDataset> = {};
          for (const [key, value] of Object.entries(patch) as Array<
            [keyof SchoolDataset, SchoolDataset[keyof SchoolDataset]]
          >) {
            if (Array.isArray(value)) {
              const existingVal = prev[key];
              const existingCount = Array.isArray(existingVal) ? existingVal.length : 0;
              if (
                !shouldApplySnapshotPatch({
                  fromCache: meta.fromCache,
                  incomingCount: value.length,
                  existingCount,
                })
              ) {
                continue;
              }
            }
            (safePatch as Record<string, unknown>)[key] = value;
          }
          if (Object.keys(safePatch).length === 0) return prev;
          return { ...prev, ...safePatch };
        });

        // Immediate school suspension enforcement for non-owner users (server-confirmed only)
        if (!meta.fromCache && !ownerViewing && patch.school && patch.school.status !== 'Active') {
          setAuthError(
            'Your school workspace has been suspended. Contact the SmartReport System Owner.'
          );
          setActiveDataset(null);
          setViewMode('auth');
          navigateAppPath('/', true);
          signOut(auth).catch(() => undefined);
          return;
        }

        // Immediate account suspension / revocation enforcement (server-confirmed only)
        if (!meta.fromCache && !ownerViewing && patch.members) {
          const liveSelf = patch.members.find((m) => m.uid === authUid);
          if (liveSelf && liveSelf.status === 'Suspended') {
            setAuthError(
              liveSelf.isCommonStaff
                ? 'This temporary Common Staff account has been revoked.'
                : 'Your account has been suspended by your school Principal.'
            );
            setActiveDataset(null);
            setViewMode('auth');
            navigateAppPath('/', true);
            signOut(auth).catch(() => undefined);
          }
        }
      },
      onSchoolDeleted: () => {
        setActiveDataset(null);
        if (ownerViewing) {
          setViewMode('owner');
          navigateAppPath(buildOwnerPath('overview'), true);
        } else {
          setViewMode('auth');
          navigateAppPath('/', true);
        }
      },
      onError: (err) => {
        logSafeDiagnostic('realtime_sync', err);
        const msg = err.message || '';
        if (/permission[-_ ]denied|missing or insufficient permissions/i.test(msg)) {
          setWorkspaceNotice({
            message: 'Some live updates could not be synced right now. Tap Refresh to reload your authorized records.',
            kind: 'error',
          });
        } else if (/resource[-_ ]exhausted|quota exceeded/i.test(msg)) {
          setWorkspaceNotice({
            message: toUserFriendlyMessage(err, 'general'),
            kind: 'error',
          });
        }
      },
    });

    return () => unsub();
  }, [
    viewMode,
    activeEnv,
    activeSchoolId,
    authUid,
    isVerifiedOwnerEmail,
    canViewDraftTimetables,
    canViewInvitations,
    canViewUnpublishedReportCards,
  ]);

  // --- Auth handlers (Central Role-Based Login) ---
  const handleGoogleSignIn = async () => {
    setAuthError('');
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      logSafeDiagnostic('google_sign_in', err);
      setAuthError(toUserFriendlyMessage(err, 'google_sign_in'));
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
        // Resolve Staff ID -> auth email via hashed get-only index
        const idx = await lookupStaffAuthEmailByStaffId(authEmail);
        if (!idx?.authEmail) {
          setAuthError(
            'Staff ID not found. Confirm your Staff ID with your school Principal or activate your invitation first.'
          );
          return;
        }
        authEmail = idx.authEmail;
      }
      await signInWithEmailAndPassword(auth, authEmail, password);
    } catch (err) {
      logSafeDiagnostic('identifier_sign_in', err);
      setAuthError(toUserFriendlyMessage(err, 'sign_in'));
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
      logSafeDiagnostic('school_registration', err);
      return toUserFriendlyMessage(err, 'school_registration');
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
            error: getInvitationStatusMessage('NotFound'),
          };
        }
        if (record.status === 'Used') {
          return {
            record: null,
            error: getInvitationStatusMessage('Used'),
          };
        }
        if (record.status === 'Revoked') {
          return {
            record: null,
            error: getInvitationStatusMessage('Revoked'),
          };
        }
        if (record.status !== 'Pending') {
          return {
            record: null,
            error: getInvitationStatusMessage('Invalid'),
          };
        }
        if (new Date(record.expiresAt).getTime() < Date.now()) {
          return {
            record: null,
            error: getInvitationStatusMessage('Expired'),
          };
        }
        return { record };
      } catch (err) {
        logSafeDiagnostic('invite_lookup', err);
        return {
          record: null,
          error: toUserFriendlyMessage(err, 'invite_lookup'),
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
      let user: User;
      try {
        const cred = await createUserWithEmailAndPassword(
          auth,
          authEmail,
          password
        );
        user = cred.user;
        await updateProfile(user, {
          displayName: record.teacherName,
        }).catch(() => undefined);
      } catch (authErr) {
        if (!isEmailAlreadyInUseError(authErr)) {
          throw authErr;
        }
        // Safe recovery for an interrupted prior activation: prove ownership via
        // the exact same email + password before resuming any school linkage.
        try {
          const existingCred = await signInWithEmailAndPassword(
            auth,
            authEmail,
            password
          );
          user = existingCred.user;
        } catch (signInErr) {
          logSafeDiagnostic('invite_recovery_signin', signInErr);
          return 'An account is already registered with this email address. Enter the same password you created earlier to complete activation, or contact your school Principal for help.';
        }
      }

      await redeemStaffInvitation({
        record,
        uid: user.uid,
        authEmail,
        optionalDisplayEmail: optionalEmail.trim(),
        phone,
        activationMethod: 'qr_invite',
        passwordSetupRequired: false,
      });

      // Clear ?invite= query string cleanly
      if (window.location.search.includes('invite=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }

      const ds = await loadSchoolDataset(record.environment, record.schoolId, {
        actorUid: user.uid,
        isPlatformOwner: false,
      });
      if (ds) {
        setLinkedSchool(ds.school);
        setActiveDataset(ds);
        setSchoolSection('overview');
        setAccessDeniedMessage('');
        setViewMode('school');
        navigateAppPath(buildSchoolPath(ds.school.environment, ds.school.id, 'overview'), true);
      }
      return null;
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      if (raw === 'INVITATION_USED') return getInvitationStatusMessage('Used');
      if (raw === 'INVITATION_REVOKED') return getInvitationStatusMessage('Revoked');
      if (raw === 'INVITATION_EXPIRED') return getInvitationStatusMessage('Expired');
      if (raw === 'INVITATION_NOT_FOUND') return getInvitationStatusMessage('NotFound');
      if (raw === 'INVITATION_INVALID') return getInvitationStatusMessage('Invalid');
      if (raw === 'ACCOUNT_LINKED_OTHER_SCHOOL') {
        await signOut(auth).catch(() => undefined);
        return 'This account is already linked to another school and cannot be used for this invitation.';
      }
      if (raw === 'STAFF_ID_MISMATCH') {
        await signOut(auth).catch(() => undefined);
        return 'This account is already associated with a different Staff ID. Please contact your school Principal.';
      }
      logSafeDiagnostic('invite_activation', err);
      return toUserFriendlyMessage(err, 'invite_activation');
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
      const hasPasswordMethod = cred.user.providerData.some(
        (p) => p.providerId === 'password'
      );

      await redeemStaffInvitation({
        record,
        uid: cred.user.uid,
        authEmail,
        optionalDisplayEmail: optionalEmail.trim() || cred.user.email || '',
        phone,
        activationMethod: 'qr_invite',
        passwordSetupRequired: !hasPasswordMethod,
      });

      if (window.location.search.includes('invite=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }

      const ds = await loadSchoolDataset(record.environment, record.schoolId, {
        actorUid: cred.user.uid,
        isPlatformOwner: false,
      });
      if (ds) {
        setLinkedSchool(ds.school);
        setActiveDataset(ds);
        setSchoolSection('overview');
        setAccessDeniedMessage('');
        setViewMode('school');
        navigateAppPath(buildSchoolPath(ds.school.environment, ds.school.id, 'overview'), true);
      }
      return null;
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      if (raw === 'INVITATION_USED') return getInvitationStatusMessage('Used');
      if (raw === 'INVITATION_REVOKED') return getInvitationStatusMessage('Revoked');
      if (raw === 'INVITATION_EXPIRED') return getInvitationStatusMessage('Expired');
      if (raw === 'INVITATION_NOT_FOUND') return getInvitationStatusMessage('NotFound');
      if (raw === 'INVITATION_INVALID') return getInvitationStatusMessage('Invalid');
      if (raw === 'ACCOUNT_LINKED_OTHER_SCHOOL') {
        await signOut(auth).catch(() => undefined);
        return 'This Google account is already linked to another school and cannot be used for this invitation.';
      }
      if (raw === 'STAFF_ID_MISMATCH') {
        await signOut(auth).catch(() => undefined);
        return 'This account is already associated with a different Staff ID. Please contact your school Principal.';
      }
      logSafeDiagnostic('invite_google_activation', err);
      return toUserFriendlyMessage(err, 'invite_activation');
    } finally {
      activatingInviteRef.current = false;
    }
  };

  const handleSignOut = async () => {
    setActiveDataset(null);
    setLinkedSchool(null);
    setAccessDeniedMessage('');
    setSchoolSection('overview');
    setOwnerSection('overview');
    setTestRoleView('principal');
    setViewMode('auth');
    setAuthError('');
    navigateAppPath('/', true);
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

  const handleCreateManualTestSchool = async (payload: {
    name: string;
    code: string;
    address: string;
    contactPhone: string;
    contactEmail: string;
    motto: string;
  }) => {
    if (!firebaseUser) {
      throw new Error('Please sign in as the System Owner first.');
    }
    const ds = await provisionNewSchool({
      env: 'testing',
      ownerUid: firebaseUser.uid,
      ownerName: firebaseUser.displayName || 'System Owner',
      ownerEmail: firebaseUser.email || PLATFORM_OWNER_EMAIL,
      name: payload.name,
      code: payload.code,
      address: payload.address,
      contactEmail: payload.contactEmail || firebaseUser.email || PLATFORM_OWNER_EMAIL,
      contactPhone: payload.contactPhone,
      motto: payload.motto,
      isCommonStaffOnboarding: false,
    });
    setTestingSchools((prev) => [ds.school, ...prev.filter((s) => s.id !== ds.school.id)]);
    await appendOwnerAudit(
      'Created Manual Test School',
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
      'Reset Testing Environment School',
      'testing_school',
      schoolId,
      'Wiped testing environment records cleanly'
    );
  };

  const handleOpenSchool = async (
    school: School,
    initialRole: 'principal' | 'exam_officer' | 'class_master' | 'subject_teacher' = 'principal'
  ) => {
    setOpeningSchoolId(school.id);
    setAuthError('');
    try {
      const ds = await loadSchoolDataset(school.environment, school.id, {
        isPlatformOwner: true,
      });
      if (!ds) {
        setAuthError('Could not load the selected school workspace.');
        return;
      }
      const nextRole = school.environment === 'testing' ? initialRole : 'principal';
      setTestRoleView(nextRole);
      setSchoolSection('overview');
      setAccessDeniedMessage('');
      setActiveDataset(ds);
      setViewMode('school');
      navigateAppPath(buildSchoolPath(school.environment, school.id, 'overview', nextRole));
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
    deleteOps?: Array<{ sub: string; id: string }>,
    options?: { commitBeforeOptimistic?: boolean; onError?: (message: string) => void }
  ): Promise<boolean> => {
    const previousDataset = activeDataset;
    const previousLiveSchools = liveSchools;
    const previousTestingSchools = testingSchools;

    const applyState = () => {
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
    };

    if (!firebaseUser || !options?.commitBeforeOptimistic) {
      applyState();
    }

    if (firebaseUser) {
      try {
        if (schoolPatch) {
          await updateSchoolRoot(
            next.school.environment,
            next.school.id,
            schoolPatch
          );
        }
        if (persistOps && persistOps.length > 0) {
          const memberOps = persistOps.filter((op) => op.sub === 'members');
          const otherOps = persistOps.filter((op) => op.sub !== 'members');
          if (memberOps.length > 0) {
            await persistSchoolDocsBatch(
              next.school.environment,
              next.school.id,
              memberOps
            );
          }
          if (otherOps.length > 0) {
            await persistSchoolDocsBatch(
              next.school.environment,
              next.school.id,
              otherOps
            );
          }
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
        if (options?.commitBeforeOptimistic) {
          applyState();
        }
        return true;
      } catch (err) {
        logSafeDiagnostic('dataset_mutation', err);
        if (!options?.commitBeforeOptimistic) {
          if (previousDataset) setActiveDataset(previousDataset);
          setLiveSchools(previousLiveSchools);
          setTestingSchools(previousTestingSchools);
        }
        const message = toUserFriendlyMessage(err, 'general');
        if (options?.onError) {
          options.onError(message);
        } else {
          setWorkspaceNotice({ message, kind: 'error' });
        }
        return false;
      }
    }
    return true;
  };

  const handleRefreshOwnerConsole = async () => {
    const check = canStartManualRefresh({
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      isRefreshing: refreshingRef.current,
    });
    if (!check.allowed) {
      if (check.reason) {
        setWorkspaceNotice({ message: check.reason, kind: 'error' });
      }
      return;
    }
    const user = auth.currentUser;
    if (!user) return;
    refreshingRef.current = true;
    setIsRefreshing(true);
    try {
      await user.reload().catch(() => undefined);
      await loadOwnerConsoleData(user);
      setWorkspaceNotice({
        message: 'Platform data refreshed.',
        kind: 'success',
      });
    } catch (err) {
      logSafeDiagnostic('owner_refresh', err);
      setWorkspaceNotice({
        message: 'Unable to refresh right now. Showing your last loaded records.',
        kind: 'error',
      });
    } finally {
      refreshingRef.current = false;
      setIsRefreshing(false);
    }
  };

  const handleRefreshSchoolWorkspace = async () => {
    const check = canStartManualRefresh({
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      isRefreshing: refreshingRef.current,
    });
    if (!check.allowed) {
      if (check.reason) {
        setWorkspaceNotice({ message: check.reason, kind: 'error' });
      }
      return;
    }
    if (!activeDataset) return;
    const user = auth.currentUser;
    if (!user) return;
    refreshingRef.current = true;
    setIsRefreshing(true);
    try {
      await user.reload().catch(() => undefined);
      const ownerViewing =
        Boolean(user.emailVerified) &&
        user.email?.toLowerCase() === PLATFORM_OWNER_EMAIL.toLowerCase();
      const [settings, ds] = await Promise.all([
        fetchPlatformSettings(),
        loadSchoolDataset(
          activeDataset.school.environment,
          activeDataset.school.id,
          { actorUid: user.uid, isPlatformOwner: ownerViewing }
        ),
      ]);
      setPlatformSettings(settings);
      if (!ds) {
        setWorkspaceNotice({
          message: 'This school workspace could not be found. Please contact your System Owner.',
          kind: 'error',
        });
        return;
      }
      if (!ownerViewing && ds.school.status !== 'Active') {
        setAuthError(
          'Your school workspace has been suspended. Contact the SmartReport System Owner.'
        );
        setActiveDataset(null);
        setViewMode('auth');
        navigateAppPath('/', true);
        await signOut(auth).catch(() => undefined);
        return;
      }
      if (!ownerViewing) {
        const liveSelf = ds.members.find((m) => m.uid === user.uid);
        if (liveSelf && liveSelf.status === 'Suspended') {
          setAuthError(
            liveSelf.isCommonStaff
              ? 'This temporary Common Staff account has been revoked.'
              : 'Your account has been suspended by your school Principal.'
          );
          setActiveDataset(null);
          setViewMode('auth');
          navigateAppPath('/', true);
          await signOut(auth).catch(() => undefined);
          return;
        }
      }
      setActiveDataset(ds);
      setLinkedSchool(ds.school);
      setWorkspaceNotice({
        message: 'Records refreshed.',
        kind: 'success',
      });
    } catch (err) {
      logSafeDiagnostic('school_refresh', err);
      setWorkspaceNotice({
        message: 'Unable to refresh right now. Showing your last loaded records.',
        kind: 'error',
      });
    } finally {
      refreshingRef.current = false;
      setIsRefreshing(false);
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
      <>
        {workspaceNotice && (
          <div className="no-print fixed top-16 right-4 z-50 w-full max-w-sm shadow-lg rounded-lg">
            <ActionNotice
              message={workspaceNotice.message}
              kind={workspaceNotice.kind}
              duration={workspaceNotice.kind === 'error' ? '6s' : '4s'}
              onDismiss={() => setWorkspaceNotice(null)}
            />
          </div>
        )}
        <PlatformOwnerView
        ownerName={firebaseUser?.displayName ?? 'System Owner'}
        ownerEmail={firebaseUser?.email ?? PLATFORM_OWNER_EMAIL}
        settings={platformSettings}
        releases={releases}
        activeSection={ownerSection}
        onNavigateSection={(sec) => {
          setOwnerSection(sec);
          navigateAppPath(buildOwnerPath(sec));
        }}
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
        onCreateManualTestSchool={handleCreateManualTestSchool}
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
        onRefresh={handleRefreshOwnerConsole}
        isRefreshing={isRefreshing}
        onSignOut={handleSignOut}
      />
      </>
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
    const isImpersonatingTestRole = isTestingSandboxOwner;

    const impersonatedMember: SchoolMember | undefined = (() => {
      if (!isImpersonatingTestRole) return undefined;
      const matchedRoleMember =
        activeDataset.members.find((m) =>
          m.roleTemplates.includes(testRoleView)
        ) ?? null;
      const fallbackRoleTitles: Record<typeof testRoleView, string> = {
        principal: 'Principal',
        exam_officer: 'Exam Officer',
        class_master: 'Class Master',
        subject_teacher: 'Subject Teacher',
      };
      const defaultName: Record<typeof testRoleView, string> = {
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
          permissions: mergeRoleTemplatesPermissions([...safeTemplates]),
        }
      : matchedMember ?? activeDataset.members[0];

    if (!currentMember) {
      return null;
    }

    if (accessDeniedMessage) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
          <div className="bg-white border border-rose-200 rounded-xl shadow-sm max-w-md w-full p-6 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">Access Denied</h1>
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                {accessDeniedMessage}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setAccessDeniedMessage('');
                  setSchoolSection('overview');
                  navigateAppPath(
                    buildSchoolPath(
                      activeDataset.school.environment,
                      activeDataset.school.id,
                      'overview'
                    ),
                    true
                  );
                }}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
              >
                Return to My Dashboard
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (
      !isImpersonatingTestRole &&
      !isVerifiedOwner &&
      currentMember.passwordSetupRequired === true &&
      auth.currentUser
    ) {
      return (
        <SetPasswordGate
          displayName={currentMember.displayName}
          staffId={currentMember.staffId}
          schoolName={activeDataset.school.name}
          onSignOut={handleSignOut}
          onComplete={async (newPassword) => {
            const user = auth.currentUser;
            if (!user) return 'Please sign in again to complete password setup.';
            try {
              const hasPwProvider = user.providerData.some(
                (p) => p.providerId === 'password'
              );
              if (hasPwProvider) {
                await updatePassword(user, newPassword);
              } else if (user.email) {
                const cred = EmailAuthProvider.credential(user.email, newPassword);
                await linkWithCredential(user, cred);
              } else {
                return 'No email is attached to this sign-in session. Please contact your school Principal.';
              }
              const completedAt = new Date().toISOString();
              const updatedMember: SchoolMember = {
                ...currentMember,
                passwordSetupRequired: false,
                passwordSetupCompletedAt: completedAt,
                updatedAt: completedAt,
              };
              await persistSchoolDoc(
                activeDataset.school.environment,
                activeDataset.school.id,
                'members',
                updatedMember
              );
              setActiveDataset((prev) =>
                prev
                  ? {
                      ...prev,
                      members: prev.members.map((m) =>
                        m.uid === updatedMember.uid ? updatedMember : m
                      ),
                    }
                  : prev
              );
              return null;
            } catch (err) {
              logSafeDiagnostic('first_login_password_setup', err);
              return toUserFriendlyMessage(err, 'password_setup');
            }
          }}
        />
      );
    }

    return (
      <>
        {workspaceNotice && (
          <div className="no-print fixed top-16 right-4 z-50 w-full max-w-sm shadow-lg rounded-lg">
            <ActionNotice
              message={workspaceNotice.message}
              kind={workspaceNotice.kind}
              duration={workspaceNotice.kind === 'error' ? '6s' : '4s'}
              onDismiss={() => setWorkspaceNotice(null)}
            />
          </div>
        )}
        <SchoolWorkspace
        dataset={activeDataset}
        currentMember={currentMember}
        platformSettings={platformSettings}
        activeSection={schoolSection}
        onNavigateSection={(sec) => {
          setSchoolSection(sec);
          navigateAppPath(
            buildSchoolPath(
              activeDataset.school.environment,
              activeDataset.school.id,
              sec,
              isTestingSandboxOwner ? testRoleView : undefined
            )
          );
        }}
        canReturnToOwner={isVerifiedOwner && !isImpersonatingTestRole}
        activeTestRole={isTestingSandboxOwner ? testRoleView : undefined}
        onSwitchTestRole={
          isTestingSandboxOwner
            ? (role) => {
                setTestRoleView(role);
                navigateAppPath(
                  buildSchoolPath(
                    activeDataset.school.environment,
                    activeDataset.school.id,
                    schoolSection,
                    role
                  ),
                  true
                );
              }
            : undefined
        }
        onMutateDataset={handleMutateDataset}
        onBackToOwner={async () => {
          setTestRoleView('principal');
          setViewMode('owner');
          navigateAppPath(buildOwnerPath(ownerSection));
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
        onRefresh={handleRefreshSchoolWorkspace}
        isRefreshing={isRefreshing}
        onSignOut={handleSignOut}
      />
      </>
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
