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
  isTransientConnectionError,
  PLATFORM_OWNER_EMAIL,
} from './lib/firebase';
import {
  allocateStudentIdRange,
  appendPlatformAuditLog,
  deleteOwnerDirectMessage,
  deleteSchoolDoc,
  executeBulkStudentPromotion,
  fetchAllSchoolStudentsPaged,
  fetchClassAcademicRecords,
  fetchOwnerDirectMessages,
  fetchPlatformAuditLogs,
  fetchPlatformReleases,
  fetchPlatformSettings,
  fetchSchoolStudentCount,
  fetchStudentIdCounters,
  fetchStudentsByClass,
  fetchSystemOwnerProfile,
  getUserSchoolLink,
  listRegistrationRequests,
  listSchoolsInEnv,
  releaseStudentIdSerial,
  type BulkPromotionExecutionResult,
  loadHistoricalTermRecords,
  loadSchoolDataset,
  lookupInvitationByCode,
  lookupInvitationByToken,
  lookupStaffAuthEmailByStaffId,
  persistSchoolDoc,
  persistSchoolDocsBatch,
  provisionNewSchool,
  redeemStaffInvitation,
  savePlatformRelease,
  savePlatformSettings,
  saveSystemOwnerProfile,
  submitOwnerDirectMessage,
  submitSchoolRegistrationRequest,
  subscribeToSchoolDataset,
  updateOwnerDirectMessageStatus,
  updateRegistrationRequest,
  updateSchoolRoot,
} from './lib/dataService';
import {
  deleteSingleSchoolWithSubcollections,
  fetchPlatformDataSummary,
  type BackupExportResult,
  type ExplicitTestDataClearResult,
  type PlatformDataSummary,
  type SystemResetResult,
} from './lib/ownerDataService';
import { applyDynamicPwaBranding } from './lib/dynamicPwaBranding';
import {
  computeLogoVersionToken,
  normalizeIconBgColor,
  type IconBgColor,
} from './utils/pwaIcons';
import { SetPasswordGate } from './components/SetPasswordGate';
import { ActionNotice } from './components/ActionNotice';
import { buildInviteAuthEmail, isEmailAlreadyInUseError } from './utils/activationRecovery';
import {
  canStartManualRefresh,
  resolveEffectiveClassMasterIds,
  resolveSchoolReadScopes,
  shouldApplySnapshotPatch,
  shouldResetSchoolWorkspace,
  shouldResetSessionState,
} from './utils/syncState';
import {
  getInvitationStatusMessage,
  logSafeDiagnostic,
  toUserFriendlyMessage,
} from './utils/userMessages';
import type {
  AuditLogEntry,
  MaintenanceModuleKey,
  OwnerDirectMessage,
  OwnerDirectMessageStatus,
  PlatformSettings,
  School,
  SchoolDataset,
  SchoolMember,
  SchoolRegistrationRequest,
  SoftwareRelease,
  StaffInvitationPublicRecord,
  Student,
  StudentIdCounter,
  SystemOwnerProfile,
} from './types/smartreport';
import {
  buildDefaultPlatformSettings,
  buildDefaultReleases,
  mergePlatformSettingsDefaults,
} from './utils/defaults';
import {
  PUBLIC_CACHE_KEYS,
  readStalePublicCache,
} from './utils/safeCache';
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
import { ReportVerificationView } from './components/ReportVerificationView';
import { DEFAULT_OWNER_PROFILE } from './components/owner/OwnerProfilePanel';

function SmartReportApp() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [viewMode, setViewMode] = useState<'auth' | 'owner' | 'school'>('auth');
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(() => {
    const cached = readStalePublicCache<PlatformSettings>(
      PUBLIC_CACHE_KEYS.platformSettings
    );
    return cached
      ? mergePlatformSettingsDefaults(cached)
      : buildDefaultPlatformSettings('System Default');
  });
  const [platformSettingsLoaded, setPlatformSettingsLoaded] = useState<boolean>(() =>
    Boolean(
      readStalePublicCache<PlatformSettings>(PUBLIC_CACHE_KEYS.platformSettings)
    )
  );
  const [ownerProfile, setOwnerProfile] = useState<SystemOwnerProfile>(() => {
    const cached = readStalePublicCache<SystemOwnerProfile>(
      PUBLIC_CACHE_KEYS.ownerProfile
    );
    return cached ? { ...DEFAULT_OWNER_PROFILE, ...cached } : DEFAULT_OWNER_PROFILE;
  });
  const [verifyRef, setVerifyRef] = useState<string>(() => {
    const parsed = parseAppRoute(window.location.pathname, window.location.search);
    return parsed.kind === 'verify' ? parsed.verificationRef : '';
  });
  const [releases, setReleases] = useState<SoftwareRelease[]>(() =>
    buildDefaultReleases()
  );
  const [platformAuditLogs, setPlatformAuditLogs] = useState<AuditLogEntry[]>(
    []
  );
  const [liveSchools, setLiveSchools] = useState<School[]>([]);
  const [dataSummary, setDataSummary] = useState<PlatformDataSummary | null>(null);
  const [dataSummaryLoading, setDataSummaryLoading] = useState(false);
  const [registrationRequests, setRegistrationRequests] = useState<
    SchoolRegistrationRequest[]
  >([]);
  const [ownerMessages, setOwnerMessages] = useState<OwnerDirectMessage[]>([]);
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

  // Prevents onAuthStateChanged from hijacking state during staff activation
  const activatingInviteRef = useRef(false);
  const lastAuthUidRef = useRef<string | null>(null);
  const authSeqRef = useRef(0);
  const [historicalLoadedSchoolId, setHistoricalLoadedSchoolId] = useState<string | null>(null);
  const [totalStudentCount, setTotalStudentCount] = useState<number | null>(null);
  const [loadedClassIds, setLoadedClassIds] = useState<string[]>([]);
  const [loadingClassId, setLoadingClassId] = useState<string | null>(null);
  const [studentIdCounters, setStudentIdCounters] = useState<StudentIdCounter[]>([]);
  const countersLoadedSchoolRef = useRef<string | null>(null);
  const loadedClassIdsRef = useRef<Set<string>>(new Set());
  const inFlightClassLoadRef = useRef<Map<string, Promise<void>>>(new Map());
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

  // Apply System Owner's official logo to favicon, apple-touch-icon, and dynamic PWA manifest.
  // Never uses school-specific logos.
  useEffect(() => {
    if (
      !platformSettingsLoaded &&
      !isSafeDataImageUrl(platformSettings.systemLogoDataUrl)
    ) {
      return;
    }
    let cancelled = false;
    void applyDynamicPwaBranding({
      systemLogoDataUrl: platformSettings.systemLogoDataUrl,
      systemLogoVersion: platformSettings.systemLogoVersion,
      systemLogoBgColor: platformSettings.systemLogoBgColor,
    }).catch((err) => {
      if (!cancelled) {
        logSafeDiagnostic('pwa-branding-apply-failed', err);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    platformSettingsLoaded,
    platformSettings.systemLogoDataUrl,
    platformSettings.systemLogoVersion,
    platformSettings.systemLogoBgColor,
  ]);

  // Load public System Owner profile (cached 60m; skipped on standalone QR verification views)
  useEffect(() => {
    if (verifyRef) return;
    let cancelled = false;
    void fetchSystemOwnerProfile().then((prof) => {
      if (!cancelled && prof) {
        setOwnerProfile({ ...DEFAULT_OWNER_PROFILE, ...prof });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [verifyRef]);

  const handleSaveOwnerPublicProfile = useCallback(
    async (next: SystemOwnerProfile) => {
      await saveSystemOwnerProfile(next);
      setOwnerProfile(next);
      setWorkspaceNotice({
        message: 'Public System Owner profile saved.',
        kind: 'success',
      });
    },
    []
  );

  const refreshOwnerSummary = useCallback(async () => {
    setDataSummaryLoading(true);
    try {
      const summary = await fetchPlatformDataSummary();
      setDataSummary(summary);
    } catch {
      // leave previous summary intact on transient error
    } finally {
      setDataSummaryLoading(false);
    }
  }, []);

  const handleRefreshOwnerMessages = useCallback(async () => {
    const msgs = await fetchOwnerDirectMessages();
    setOwnerMessages(msgs);
  }, []);

  const handleMarkOwnerMessageStatus = useCallback(
    async (id: string, status: OwnerDirectMessageStatus) => {
      await updateOwnerDirectMessageStatus(id, status);
      const readAt = status === 'Read' ? new Date().toISOString() : '';
      setOwnerMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, status, readAt } : m))
      );
    },
    []
  );

  const handleDeleteOwnerMessage = useCallback(async (id: string) => {
    await deleteOwnerDirectMessage(id);
    setOwnerMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const handleSendDirectMessage = useCallback(
    async (payload: {
      senderName: string;
      senderContact: string;
      message: string;
    }) => {
      const msg: OwnerDirectMessage = {
        id: makeUniqueId('msg'),
        senderName: payload.senderName,
        senderContact: payload.senderContact || undefined,
        message: payload.message,
        status: 'Unread',
        createdAt: new Date().toISOString(),
      };
      await submitOwnerDirectMessage(msg);
    },
    []
  );

  const loadOwnerConsoleData = useCallback(async (user: User) => {
    const [settings, rels, logs, lSchools, reqs, msgs] = await Promise.all([
      fetchPlatformSettings({ forceRefresh: true }),
      fetchPlatformReleases(),
      fetchPlatformAuditLogs().catch(() => []),
      listSchoolsInEnv('live').catch(() => []),
      listRegistrationRequests().catch(() => []),
      fetchOwnerDirectMessages().catch(() => []),
    ]);
    setPlatformSettings(settings);
    setPlatformSettingsLoaded(true);
    setReleases(rels);
    setPlatformAuditLogs(logs);
    setLiveSchools(lSchools);
    setRegistrationRequests(reqs);
    setOwnerMessages(msgs);

    // Reuse already-loaded collections and aggregate heavy counts server-side.
    const summary = await fetchPlatformDataSummary({
      liveSchools: lSchools,
      registrationRequests: reqs,
      platformAuditLogs: logs,
    }).catch(() => null);
    if (summary) setDataSummary(summary);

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

    fetchPlatformSettings()
      .then((s) => {
        if (!cancelled) {
          setPlatformSettings(s);
          setPlatformSettingsLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) setPlatformSettingsLoaded(true);
      });

    authPersistenceReady.then(() => {
      if (cancelled) return;
      unsubAuth = onAuthStateChanged(auth, async (user) => {
        const mySeq = ++authSeqRef.current;
        const isStale = () => cancelled || authSeqRef.current !== mySeq;
        if (isStale()) return;
        const nextUid = user?.uid ?? null;
        if (
          shouldResetSessionState({
            previousUid: lastAuthUidRef.current,
            nextUid,
          })
        ) {
          setLinkedSchool(null);
          setActiveDataset(null);
          setHistoricalLoadedSchoolId(null);
          setLiveSchools([]);
          setRegistrationRequests([]);
          setPlatformAuditLogs([]);
          setOwnerMessages([]);
          setDataSummary(null);
          setAccessDeniedMessage('');
        }
        lastAuthUidRef.current = nextUid;
        setFirebaseUser(user);

        if (!user) {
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
            if (isStale()) return;
            if (route.kind === 'school') {
              const ds = await loadSchoolDataset(route.env, route.schoolId, {
                actorUid: user.uid,
                isPlatformOwner: true,
                skipLiveCollections: true,
              }).catch(() => null);
              if (isStale()) return;
              if (ds) {
                setHistoricalLoadedSchoolId(null);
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
            if (isStale()) return;
            console.error('Owner load error:', err);
            setViewMode('owner');
          } finally {
            if (!isStale()) setAuthReady(true);
          }
          return;
        }

        // Regular school staff member login
        try {
          const userLink = await getUserSchoolLink(user.uid);
          if (isStale()) return;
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
              {
                actorUid: user.uid,
                isPlatformOwner: false,
                skipLiveCollections: true,
              }
            );
            if (isStale()) return;
            if (ds) {
              const member = ds.members.find((m) => m.uid === user.uid);
              if (!member) {
                setAuthError(
                  'Your temporary onboarding account has been removed following Approved Principal takeover.'
                );
                await signOut(auth).catch(() => undefined);
                setViewMode('auth');
                return;
              }
              if (member.status === 'Suspended') {
                setAuthError(
                  member.isCommonStaff || member.isInitialRegistrant
                    ? 'Your temporary onboarding account has been suspended and logged out following Approved Principal takeover.'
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
              setHistoricalLoadedSchoolId(null);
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
            user.email
              ? `You are currently signed in as ${user.email}, which is not yet linked to a school. Submit a school registration request, activate a staff invitation, or sign out to switch accounts.`
              : 'Your account is not yet linked to a school. Submit a school registration request, activate a staff invitation, or sign out to switch accounts.'
          );
        } catch (err) {
          if (isStale()) return;
          console.error('School link lookup failed:', err);
          setViewMode('auth');
          setAuthError(
            'Unable to load your school account right now. Please try again.'
          );
        } finally {
          if (!isStale()) setAuthReady(true);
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
  const canViewAllCorrections = readScopes.canViewAllCorrections;
  const classMasterIdsKey = resolveEffectiveClassMasterIds({
    actorUid: authUid,
    member: currentActorMember,
    classes: activeDataset?.classes ?? [],
  }).join(',');
  const activeTermId = activeDataset?.school.activeTermId ?? '';
  // Fetch true school-wide student count via Firestore aggregation (~1 read per 1,000 docs)
  // so 5,000+ student schools show accurate enrollment and assign globally unique Student IDs.
  useEffect(() => {
    loadedClassIdsRef.current = new Set();
    inFlightClassLoadRef.current = new Map();
    countersLoadedSchoolRef.current = null;
    setStudentIdCounters([]);
    setLoadedClassIds([]);
    setLoadingClassId(null);
    if (viewMode !== 'school' || !activeEnv || !activeSchoolId || !authUid) {
      setTotalStudentCount(null);
      return;
    }
    let cancelled = false;
    void fetchSchoolStudentCount(activeEnv, activeSchoolId).then((count) => {
      if (!cancelled && count !== null) {
        setTotalStudentCount(count);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [viewMode, activeEnv, activeSchoolId, authUid]);

  const handleLoadClassData = useCallback(
    async (classId: string, options?: { force?: boolean }): Promise<void> => {
      const targetClassId = classId.trim();
      if (!targetClassId || !activeEnv || !activeSchoolId) return;
      const cacheKey = `${activeSchoolId}::${targetClassId}`;
      if (!options?.force && loadedClassIdsRef.current.has(targetClassId)) {
        return;
      }
      const existingPromise = inFlightClassLoadRef.current.get(cacheKey);
      if (existingPromise) {
        return existingPromise;
      }
      setLoadingClassId(targetClassId);
      const task = (async () => {
        try {
          const [classStudents, classAcademic] = await Promise.all([
            fetchStudentsByClass(activeEnv, activeSchoolId, targetClassId, 1000),
            fetchClassAcademicRecords(activeEnv, activeSchoolId, {
              classId: targetClassId,
              termId: activeTermId || undefined,
              canViewUnpublishedReportCards,
            }),
          ]);
          setActiveDataset((prev) => {
            if (!prev || prev.school.id !== activeSchoolId) return prev;
            const stuById = new Map(prev.students.map((s) => [s.id, s]));
            for (const s of classStudents) stuById.set(s.id, s);
            const mergedStudents = Array.from(stuById.values()).sort((a, b) =>
              (a.fullName ?? '')
                .trim()
                .localeCompare((b.fullName ?? '').trim(), undefined, {
                  sensitivity: 'base',
                })
            );
            const assessById = new Map(prev.assessments.map((r) => [r.id, r]));
            for (const r of classAcademic.assessments) assessById.set(r.id, r);
            const cardsById = new Map(prev.reportCards.map((r) => [r.id, r]));
            for (const r of classAcademic.reportCards) cardsById.set(r.id, r);
            const attById = new Map((prev.attendanceRecords ?? []).map((r) => [r.id, r]));
            for (const r of classAcademic.attendanceRecords) attById.set(r.id, r);
            return {
              ...prev,
              students: mergedStudents,
              assessments: Array.from(assessById.values()),
              reportCards: Array.from(cardsById.values()),
              attendanceRecords: Array.from(attById.values()),
            };
          });
          loadedClassIdsRef.current.add(targetClassId);
          setLoadedClassIds(Array.from(loadedClassIdsRef.current));
        } catch (err) {
          logSafeDiagnostic('class_data_load', err);
          setWorkspaceNotice({
            message: 'Unable to load the selected class records right now. Please try again.',
            kind: 'error',
          });
        } finally {
          inFlightClassLoadRef.current.delete(cacheKey);
          setLoadingClassId((cur) => (cur === targetClassId ? null : cur));
        }
      })();
      inFlightClassLoadRef.current.set(cacheKey, task);
      return task;
    },
    [activeEnv, activeSchoolId, activeTermId, canViewUnpublishedReportCards]
  );

  // Lazily load atomic Student ID counters only when opening Students or Promotion (0 reads on login).
  useEffect(() => {
    if (
      viewMode !== 'school' ||
      !activeEnv ||
      !activeSchoolId ||
      (schoolSection !== 'students' && schoolSection !== 'promotions')
    ) {
      return;
    }
    if (countersLoadedSchoolRef.current === activeSchoolId) return;
    let active = true;
    countersLoadedSchoolRef.current = activeSchoolId;
    void fetchStudentIdCounters(activeEnv, activeSchoolId)
      .then((list) => {
        if (!active) return;
        setStudentIdCounters(list);
      })
      .catch(() => {
        if (active) countersLoadedSchoolRef.current = null;
      });
    return () => {
      active = false;
    };
  }, [viewMode, activeEnv, activeSchoolId, schoolSection]);

  const handleAllocateStudentIds = useCallback(
    async (params: {
      sectionCode: string;
      admissionYear: number;
      count: number;
      seedFloor?: number;
    }) => {
      if (!activeDataset || !firebaseUser) {
        throw new Error('Sign in with an active school session to allocate Student IDs.');
      }
      const alloc = await allocateStudentIdRange({
        env: activeDataset.school.environment,
        schoolId: activeDataset.school.id,
        schoolCode: activeDataset.school.code,
        sectionCode: params.sectionCode,
        admissionYear: params.admissionYear,
        count: params.count,
        actorUid: firebaseUser.uid,
        seedFloor: params.seedFloor,
      });
      setStudentIdCounters((prev) => {
        const now = new Date().toISOString();
        const nextCounter: StudentIdCounter = {
          id: alloc.counterId,
          schoolId: activeDataset.school.id,
          sectionCode: params.sectionCode.trim().toUpperCase(),
          admissionYear: params.admissionYear,
          lastSeq: alloc.lastSeq,
          releasedSerials: alloc.releasedSerials,
          updatedAt: now,
          updatedByUid: firebaseUser.uid,
        };
        const rest = prev.filter((c) => c.id !== alloc.counterId);
        return [...rest, nextCounter];
      });
      return alloc;
    },
    [activeDataset, firebaseUser]
  );

  const handleReleaseStudentId = useCallback(
    async (params: {
      sectionCode: string;
      admissionYear: number;
      serial: number;
      seedFloor?: number;
    }) => {
      if (!activeDataset || !firebaseUser) return null;
      const updated = await releaseStudentIdSerial({
        env: activeDataset.school.environment,
        schoolId: activeDataset.school.id,
        sectionCode: params.sectionCode,
        admissionYear: params.admissionYear,
        serial: params.serial,
        actorUid: firebaseUser.uid,
        seedFloor: params.seedFloor,
      });
      if (updated) {
        setStudentIdCounters((prev) => {
          const rest = prev.filter((c) => c.id !== updated.id);
          return [...rest, updated];
        });
      }
      return updated;
    },
    [activeDataset, firebaseUser]
  );

  const handleLoadFullStudentRegistry = useCallback(
    async (options: {
      onProgress: (loaded: number) => void;
      shouldCancel: () => boolean;
    }) => {
      if (!activeEnv || !activeSchoolId) return null;
      const result = await fetchAllSchoolStudentsPaged({
        env: activeEnv,
        schoolId: activeSchoolId,
        pageSize: 500,
        onProgress: options.onProgress,
        shouldCancel: options.shouldCancel,
      });
      setActiveDataset((prev) => {
        if (!prev || prev.school.id !== activeSchoolId) return prev;
        const byId = new Map(prev.students.map((s) => [s.id, s]));
        for (const s of result.students) byId.set(s.id, s);
        const merged = Array.from(byId.values()).sort((a, b) =>
          (a.fullName ?? '').trim().localeCompare((b.fullName ?? '').trim(), undefined, {
            sensitivity: 'base',
          })
        );
        return { ...prev, students: merged };
      });
      if (!result.cancelled && !result.truncated) {
        setTotalStudentCount(result.students.length);
      }
      return {
        loaded: result.students.length,
        cancelled: result.cancelled,
        truncated: result.truncated,
      };
    },
    [activeEnv, activeSchoolId]
  );

  const handlePromoteStudents = useCallback(
    async (params: {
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
    }): Promise<BulkPromotionExecutionResult> => {
      if (!activeDataset || !firebaseUser || !currentActorMember) {
        throw new Error('Active authenticated school session is required for student promotions.');
      }
      const sourceCls = activeDataset.classes.find((c) => c.id === params.sourceClassId);
      const destCls = activeDataset.classes.find((c) => c.id === params.destinationClassId);
      const result = await executeBulkStudentPromotion({
        env: activeDataset.school.environment,
        schoolId: activeDataset.school.id,
        sourceClassId: params.sourceClassId,
        sourceClassName: sourceCls?.name ?? params.sourceClassId,
        destinationClassId: params.destinationClassId,
        destinationClassName: destCls?.name ?? params.destinationClassId,
        studentsToMove: params.studentsToMove,
        totalInSource: params.totalInSource,
        remainingInSource: params.remainingInSource,
        actorUid: firebaseUser.uid,
        actorName: currentActorMember.displayName,
        actorRole: resolveStaffDisplayRole(currentActorMember),
        reason: params.reason,
        operationId: params.operationId,
        onProgress: params.onProgress,
      });
      if (result.movedStudents.length > 0) {
        const movedById = new Map(result.movedStudents.map((s) => [s.id, s]));
        setActiveDataset((prev) => {
          if (!prev || prev.school.id !== activeDataset.school.id) return prev;
          return {
            ...prev,
            students: prev.students.map((s) => movedById.get(s.id) ?? s),
          };
        });
      }
      return result;
    },
    [activeDataset, firebaseUser, currentActorMember]
  );

  useEffect(() => {
    if (viewMode !== 'school' || !activeEnv || !activeSchoolId || !authUid) {
      return;
    }
    const ownerViewing = isVerifiedOwnerEmail;
    const classMasterClassIds = classMasterIdsKey ? classMasterIdsKey.split(',') : [];

    const unsub = subscribeToSchoolDataset(activeEnv, activeSchoolId, {
      activeTermId,
      canViewDraftTimetables,
      canViewInvitations,
      canViewUnpublishedReportCards,
      canViewAllCorrections,
      actorUid: authUid,
      classMasterClassIds,
      onDatasetUpdate: (updater) => {
        setActiveDataset((prev) => {
          if (!prev || prev.school.id !== activeSchoolId) return prev;
          return updater(prev);
        });
      },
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

        // Immediate account suspension / deletion enforcement (server-confirmed only)
        if (!meta.fromCache && !ownerViewing && patch.members && patch.members.length > 0) {
          const liveSelf = patch.members.find((m) => m.uid === authUid);
          if (!liveSelf || liveSelf.status === 'Suspended') {
            setAuthError(
              !liveSelf
                ? 'Your temporary onboarding account has been deleted following Approved Principal takeover.'
                : liveSelf.isCommonStaff || liveSelf.isInitialRegistrant
                ? 'Your temporary onboarding account has been suspended and logged out for Approved Principal takeover.'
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
        } else if (isTransientConnectionError(err)) {
          setWorkspaceNotice({
            message: 'Connection interrupted briefly. Reconnecting to live records automatically...',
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
    activeTermId,
    authUid,
    isVerifiedOwnerEmail,
    canViewUnpublishedReportCards,
    canViewAllCorrections,
    classMasterIdsKey,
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
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setAuthError('Your device appears to be offline. Please check your internet connection and try again.');
      return;
    }
    setAuthLoading(true);
    try {
      let authEmail = rawIdentifier.trim();
      if (!authEmail.includes('@')) {
        // Resolve Staff ID -> auth email via hashed get-only index (retries transient disconnects automatically)
        const idx = await lookupStaffAuthEmailByStaffId(authEmail);
        if (!idx?.authEmail) {
          setAuthError(
            'Staff ID not found. Confirm your Staff ID with your school Principal or activate your invitation first.'
          );
          return;
        }
        authEmail = idx.authEmail;
      }
      try {
        await signInWithEmailAndPassword(auth, authEmail, password);
      } catch (signInErr) {
        const errCode =
          typeof signInErr === 'object' && signInErr !== null && 'code' in signInErr
            ? String((signInErr as { code?: unknown }).code ?? '')
            : '';
        if (errCode === 'auth/network-request-failed') {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          await signInWithEmailAndPassword(auth, authEmail, password);
        } else {
          throw signInErr;
        }
      }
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
      try {
        const fresh = await fetchPlatformSettings({ forceRefresh: true });
        setPlatformSettings(fresh);
        if (!fresh.registrationOpen) {
          return 'School registration is currently closed by the System Owner.';
        }
      } catch {
        return 'School registration is currently closed by the System Owner.';
      }
    }
    try {
      const req: SchoolRegistrationRequest = {
        id: makeUniqueId('reg'),
        schoolName: payload.schoolName.trim(),
        schoolCode: payload.schoolCode.trim().toUpperCase(),
        address: payload.address.trim(),
        contactPhone: payload.contactPhone.trim(),
        ...(payload.contactEmail.trim() ? { contactEmail: payload.contactEmail.trim() } : {}),
        ...(payload.motto.trim() ? { motto: payload.motto.trim() } : {}),
        applicantName: payload.applicantName.trim(),
        ...(payload.applicantPhone.trim() ? { applicantPhone: payload.applicantPhone.trim() } : {}),
        ...(payload.applicantEmail.trim() ? { applicantEmail: payload.applicantEmail.trim() } : {}),
        ...(auth.currentUser?.uid ? { applicantUid: auth.currentUser.uid } : {}),
        principalName: payload.principalName.trim(),
        ...(payload.principalPhone.trim() ? { principalPhone: payload.principalPhone.trim() } : {}),
        ...(payload.principalEmail.trim() ? { principalEmail: payload.principalEmail.trim() } : {}),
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
    const hasProvidedEmail = Boolean(optionalEmail.trim());
    const authEmail = buildInviteAuthEmail({
      optionalEmail,
      schoolCode: record.schoolCode,
      staffId: record.staffId,
      tokenHash: record.tokenHash,
    });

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
        // the exact same identity + password before resuming any school linkage.
        try {
          const existingCred = await signInWithEmailAndPassword(
            auth,
            authEmail,
            password
          );
          user = existingCred.user;
        } catch (signInErr) {
          logSafeDiagnostic('invite_recovery_signin', signInErr);
          return hasProvidedEmail
            ? 'An account is already registered with this email address. Enter the same password you created earlier to complete activation, or contact your school Principal for help.'
            : 'Activation for this code was already started earlier. Enter the same password you created before to finish, or ask your school Principal for a fresh activation code.';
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
        skipLiveCollections: true,
      });
      if (ds) {
        setLinkedSchool(ds.school);
        setHistoricalLoadedSchoolId(null);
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
        skipLiveCollections: true,
      });
      if (ds) {
        setLinkedSchool(ds.school);
        setHistoricalLoadedSchoolId(null);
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
    authSeqRef.current += 1;
    lastAuthUidRef.current = null;
    setActiveDataset(null);
    setHistoricalLoadedSchoolId(null);
    setLinkedSchool(null);
    setLiveSchools([]);
    setRegistrationRequests([]);
    setPlatformAuditLogs([]);
    setOwnerMessages([]);
    setDataSummary(null);
    setAccessDeniedMessage('');
    setSchoolSection('overview');
    setOwnerSection('overview');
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
    const previous = platformSettings;
    const sanitized: PlatformSettings = { ...next };
    if (!sanitized.systemLogoDataUrl) {
      delete sanitized.systemLogoDataUrl;
      delete sanitized.systemLogoVersion;
      delete sanitized.systemLogoUpdatedAt;
      delete sanitized.systemLogoBgColor;
    }
    setPlatformSettings(sanitized);
    if (isVerifiedOwner) {
      try {
        await savePlatformSettings(sanitized);
      } catch (err) {
        setPlatformSettings(previous);
        throw err;
      }
    }
    await appendOwnerAudit(auditAction, 'platform_settings', targetId, reason);
  };

  const handleUpdateSystemLogo = async (
    dataUrl: string | undefined,
    bgColor?: IconBgColor
  ) => {
    const now = new Date().toISOString();
    const resolvedBg = normalizeIconBgColor(bgColor ?? platformSettings.systemLogoBgColor);
    const next: PlatformSettings = {
      ...platformSettings,
      updatedAt: now,
      updatedBy: firebaseUser?.displayName ?? 'System Owner',
    };
    if (dataUrl) {
      const version = await computeLogoVersionToken(dataUrl, resolvedBg);
      next.systemLogoDataUrl = dataUrl;
      next.systemLogoVersion = version;
      next.systemLogoUpdatedAt = now;
      next.systemLogoBgColor = resolvedBg;
    } else {
      delete next.systemLogoDataUrl;
      delete next.systemLogoVersion;
      delete next.systemLogoUpdatedAt;
      delete next.systemLogoBgColor;
    }
    await handleUpdateSettings(
      next,
      dataUrl ? 'Updated System Icon Logo' : 'Removed System Icon Logo',
      'systemLogoDataUrl',
      dataUrl
        ? `Owner updated official SmartReport PWA app icon (v${next.systemLogoVersion})`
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

  const handleDeleteLiveSchool = async (school: School) => {
    if (!isVerifiedOwner) {
      throw new Error('Only the verified System Owner can delete a school.');
    }
    await deleteSingleSchoolWithSubcollections('live', school.id);
    setLiveSchools((prev) => prev.filter((s) => s.id !== school.id));
    if (linkedSchool?.id === school.id) setLinkedSchool(null);
    if (activeDataset?.school.id === school.id) setActiveDataset(null);
    await appendOwnerAudit(
      'Deleted Live School',
      'school',
      school.id,
      `Permanently deleted ${school.name} (${school.code})`
    );
    await refreshOwnerSummary();
  };

  const handleOpenSchool = async (school: School) => {
    setOpeningSchoolId(school.id);
    setAuthError('');
    if (
      shouldResetSchoolWorkspace({
        previousSchoolId: activeDataset?.school.id ?? null,
        nextSchoolId: school.id,
      })
    ) {
      setActiveDataset(null);
      setHistoricalLoadedSchoolId(null);
    }
    try {
      const ds = await loadSchoolDataset('live', school.id, {
        isPlatformOwner: true,
        skipLiveCollections: true,
      });
      if (!ds) {
        setAuthError('Could not load the selected school workspace.');
        return;
      }
      setSchoolSection('overview');
      setAccessDeniedMessage('');
      setHistoricalLoadedSchoolId(null);
      setActiveDataset(ds);
      setViewMode('school');
      navigateAppPath(buildSchoolPath('live', school.id, 'overview'));
      await appendOwnerAudit(
        'Entered School Workspace',
        'school',
        school.id,
        `${school.name} (${school.code})`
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
    persistOps?: Array<{
      sub: string;
      doc: { id?: string; uid?: string };
      patch?: Record<string, unknown>;
    }>,
    schoolPatch?: Partial<School>,
    deleteOps?: Array<{ sub: string; id: string }>,
    options?: {
      commitBeforeOptimistic?: boolean;
      onError?: (message: string) => void;
      onProgress?: (done: number, total: number) => void;
    }
  ): Promise<boolean> => {
    const previousDataset = activeDataset;
    const previousLiveSchools = liveSchools;
    const previousStudentCount = totalStudentCount;

    const existingStuIds = new Set(previousDataset?.students.map((s) => s.id) ?? []);
    const addedStudentCount = (persistOps ?? []).filter(
      (op) => op.sub === 'students' && op.doc.id && !existingStuIds.has(op.doc.id)
    ).length;
    const removedStudentCount = (deleteOps ?? []).filter(
      (op) => op.sub === 'students' && existingStuIds.has(op.id)
    ).length;

    const applyState = () => {
      setActiveDataset(next);
      const netStudentDelta = addedStudentCount - removedStudentCount;
      if (netStudentDelta !== 0) {
        setTotalStudentCount((cur) =>
          cur !== null ? Math.max(0, cur + netStudentDelta) : next.students.length
        );
      }
      if (next.school.id) {
        setLiveSchools((prev) =>
          prev.map((s) => (s.id === next.school.id ? next.school : s))
        );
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
          const totalOps = memberOps.length + otherOps.length;
          if (memberOps.length > 0) {
            await persistSchoolDocsBatch(
              next.school.environment,
              next.school.id,
              memberOps,
              {
                onProgress: options?.onProgress
                  ? (done) => options.onProgress?.(done, totalOps)
                  : undefined,
              }
            );
          }
          if (otherOps.length > 0) {
            await persistSchoolDocsBatch(
              next.school.environment,
              next.school.id,
              otherOps,
              {
                onProgress: options?.onProgress
                  ? (done) => options.onProgress?.(memberOps.length + done, totalOps)
                  : undefined,
              }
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
          setTotalStudentCount(previousStudentCount);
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
      const [settings, ds, refreshedCount] = await Promise.all([
        fetchPlatformSettings(),
        loadSchoolDataset(
          activeDataset.school.environment,
          activeDataset.school.id,
          {
            actorUid: user.uid,
            isPlatformOwner: ownerViewing,
            skipLiveCollections: true,
          }
        ),
        fetchSchoolStudentCount(
          activeDataset.school.environment,
          activeDataset.school.id
        ),
      ]);
      setPlatformSettings(settings);
      if (refreshedCount !== null) setTotalStudentCount(refreshedCount);
      loadedClassIdsRef.current = new Set();
      countersLoadedSchoolRef.current = null;
      setStudentIdCounters([]);
      setLoadedClassIds([]);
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
      // Preserve live listener-managed arrays while refreshing static collections
      setActiveDataset((prev) =>
        prev && prev.school.id === ds.school.id
          ? {
              ...ds,
              notifications: prev.notifications,
              classWorkflows: prev.classWorkflows,
              assessments: prev.assessments,
              reportCards: prev.reportCards,
              corrections: prev.corrections,
            }
          : ds
      );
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

  // Public Report Card QR Verification Route (no login required, never leaks scores)
  if (verifyRef) {
    return (
      <ReportVerificationView
        verificationRef={verifyRef}
        systemLogoDataUrl={platformSettings.systemLogoDataUrl}
        onBackHome={() => {
          setVerifyRef('');
          navigateAppPath('/', true);
        }}
      />
    );
  }

  if (!authReady) {
    const hasUploadedLogo = isSafeDataImageUrl(platformSettings.systemLogoDataUrl);
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 text-sm text-slate-600">
        {hasUploadedLogo ? (
          <img
            src={platformSettings.systemLogoDataUrl}
            alt="SmartReport logo"
            className="w-16 h-16 object-contain"
          />
        ) : platformSettingsLoaded ? (
          <img
            src="/pwa-192x192.png"
            alt="SmartReport logo"
            className="w-16 h-16 object-contain"
          />
        ) : (
          <div
            className="w-12 h-12 rounded-full border-2 border-slate-200 border-t-[#0F2A44] animate-spin"
            aria-hidden="true"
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
        ownerProfile={ownerProfile}
        onSaveOwnerPublicProfile={handleSaveOwnerPublicProfile}
        ownerMessages={ownerMessages}
        onMarkMessageStatus={handleMarkOwnerMessageStatus}
        onDeleteMessage={handleDeleteOwnerMessage}
        onRefreshMessages={handleRefreshOwnerMessages}
        releases={releases}
        activeSection={ownerSection}
        onNavigateSection={(sec) => {
          setOwnerSection(sec);
          navigateAppPath(buildOwnerPath(sec));
        }}
        liveSchools={liveSchools}
        registrationRequests={registrationRequests}
        linkedSchool={linkedSchool}
        openingSchoolId={openingSchoolId}
        auditLogs={platformAuditLogs}
        dataSummary={dataSummary}
        dataSummaryLoading={dataSummaryLoading}
        onOpenSchool={handleOpenSchool}
        onToggleSchoolStatus={handleToggleSchoolStatus}
        onDeleteLiveSchool={handleDeleteLiveSchool}
        onApproveRegistration={handleApproveRegistration}
        onRejectRegistration={handleRejectRegistration}
        onRefreshSummary={refreshOwnerSummary}
        onBackupCompleted={async (res: BackupExportResult) => {
          const now = new Date().toISOString();
          await handleUpdateSettings(
            {
              ...platformSettings,
              lastBackupAt: now,
              lastBackupBy: firebaseUser?.displayName ?? 'System Owner',
              updatedAt: now,
              updatedBy: firebaseUser?.displayName ?? 'System Owner',
            },
            'Backup Created',
            res.filename,
            `SHA-256 ${res.checksumHex.slice(0, 16)}... · ${res.counts.liveSchools} live, ${res.counts.legacyTestingSchools} legacy test schools, ${res.counts.totalSubcollectionDocs} sub-docs`
          );
        }}
        onResetCompleted={async (res: SystemResetResult) => {
          const now = new Date().toISOString();
          await handleUpdateSettings(
            {
              ...platformSettings,
              lastResetAt: now,
              lastResetSummary: res.summaryText,
              testEnvironmentRemovedAt: platformSettings.testEnvironmentRemovedAt ?? now,
              updatedAt: now,
              updatedBy: firebaseUser?.displayName ?? 'System Owner',
            },
            res.success ? 'Complete System Reset Completed' : 'Complete System Reset Partial/Failed',
            'full_system_reset',
            res.summaryText
          );
          if (firebaseUser) {
            await loadOwnerConsoleData(firebaseUser);
          }
          if (res.success) {
            setLinkedSchool(null);
            setActiveDataset(null);
          }
        }}
        onTestDataCleared={async (
          res: ExplicitTestDataClearResult,
          affectedSchools: string[]
        ) => {
          await appendOwnerAudit(
            res.success ? 'Cleared Flagged Test Data' : 'Flagged Test Data Cleanup Partial/Failed',
            'live_schools',
            'flagged_test_data',
            `${res.deletedCount} deleted, ${res.failedCount} failed. Schools: ${affectedSchools.join(', ') || 'None'}`
          );
          if (firebaseUser) {
            await loadOwnerConsoleData(firebaseUser);
          }
        }}
        onActivitiesCleared={async (res) => {
          setPlatformAuditLogs([]);
          setDataSummary((prev) =>
            prev
              ? {
                  ...prev,
                  totalSchoolActivities: res.success ? 0 : prev.totalSchoolActivities,
                  totalPlatformActivities: res.success ? 0 : prev.totalPlatformActivities,
                }
              : prev
          );
          if (firebaseUser) {
            await loadOwnerConsoleData(firebaseUser);
          }
        }}
        onAuditEvent={async (action, targetType, targetId, reason) => {
          await appendOwnerAudit(action, targetType, targetId, reason);
        }}
        onToggleRegistration={async (open, reason) =>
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

    const currentMember: SchoolMember | undefined = isVerifiedOwner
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
            buildSchoolPath('live', activeDataset.school.id, sec)
          );
        }}
        canReturnToOwner={isVerifiedOwner}
        onMutateDataset={handleMutateDataset}
        onBackToOwner={async () => {
          setViewMode('owner');
          navigateAppPath(buildOwnerPath(ownerSection));
          if (isVerifiedOwner && firebaseUser) {
            await loadOwnerConsoleData(firebaseUser);
          }
        }}
        onRefresh={handleRefreshSchoolWorkspace}
        isRefreshing={isRefreshing}
        totalStudentCount={totalStudentCount}
        loadedClassIds={loadedClassIds}
        loadingClassId={loadingClassId}
        studentIdCounters={studentIdCounters}
        onLoadClassData={handleLoadClassData}
        onAllocateStudentIds={handleAllocateStudentIds}
        onReleaseStudentId={handleReleaseStudentId}
        onLoadFullStudentRegistry={handleLoadFullStudentRegistry}
        onPromoteStudents={handlePromoteStudents}
        historicalRecordsLoaded={historicalLoadedSchoolId === activeDataset.school.id}
        onLoadHistoricalRecords={async () => {
          const schId = activeDataset.school.id;
          const schEnv = activeDataset.school.environment;
          if (historicalLoadedSchoolId === schId) return;
          try {
            const hist = await loadHistoricalTermRecords(schEnv, schId, {
              canViewUnpublishedReportCards,
            });
            setActiveDataset((prev) => {
              if (!prev || prev.school.id !== schId) return prev;
              const assessById = new Map(hist.assessments.map((r) => [r.id, r]));
              for (const liveRec of prev.assessments) assessById.set(liveRec.id, liveRec);
              const cardsById = new Map(hist.reportCards.map((r) => [r.id, r]));
              for (const liveCard of prev.reportCards) cardsById.set(liveCard.id, liveCard);
              return {
                ...prev,
                assessments: Array.from(assessById.values()),
                reportCards: Array.from(cardsById.values()),
              };
            });
            setHistoricalLoadedSchoolId(schId);
          } catch (err) {
            logSafeDiagnostic('historical_records_load', err);
            setWorkspaceNotice({
              message: 'Unable to load past-term records right now. Showing currently loaded records.',
              kind: 'error',
            });
          }
        }}
        onSignOut={handleSignOut}
      />
      </>
    );
  }

  return (
    <AuthLandingView
      platformSettings={platformSettings}
      platformSettingsLoaded={platformSettingsLoaded}
      onRefreshPlatformSettings={async () => {
        const fresh = await fetchPlatformSettings({ forceRefresh: true });
        setPlatformSettings(fresh);
        setPlatformSettingsLoaded(true);
      }}
      ownerProfile={ownerProfile}
      inviteTokenFromUrl={inviteTokenFromUrl}
      authError={authError}
      authLoading={authLoading}
      signedInEmail={firebaseUser?.email ?? undefined}
      onSignOutUnlinked={firebaseUser ? handleSignOut : undefined}
      onGoogleSignIn={handleGoogleSignIn}
      onIdentifierSignIn={handleIdentifierSignIn}
      onSubmitRegistrationRequest={handleSubmitRegistrationRequest}
      onLookupInvitation={handleLookupInvitation}
      onActivateInvite={handleActivateInvite}
      onActivateInviteWithGoogle={handleActivateInviteWithGoogle}
      onSendDirectMessage={handleSendDirectMessage}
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
