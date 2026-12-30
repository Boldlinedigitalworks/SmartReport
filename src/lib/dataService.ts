import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  isTransientConnectionError,
  OperationType,
} from './firebase';
import {
  invalidatePublicCache,
  PUBLIC_CACHE_KEYS,
  PUBLIC_CACHE_TTL_MS,
  readPublicCache,
  readStalePublicCache,
  writePublicCache,
} from '../utils/safeCache';

async function retryTransientRead<T>(
  operation: () => Promise<T>,
  maxAttempts = 3
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (
        !isTransientConnectionError(error) ||
        (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        attempt === maxAttempts - 1
      ) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 900 * (attempt + 1)));
    }
  }
  throw lastError;
}
import type {
  AcademicArm,
  AcademicSession,
  AcademicTerm,
  AppNotification,
  AssessmentConfig,
  AssessmentRecord,
  AttendanceRecord,
  AttendanceRegister,
  AuditLogEntry,
  ClassWorkflowRecord,
  Department,
  ExamScheduleItem,
  GradingConfig,
  OwnerDirectMessage,
  OwnerDirectMessageStatus,
  PlatformEnvironment,
  PlatformSettings,
  RemarkConfig,
  ReportCardSnapshot,
  ReportVerificationRecord,
  ResultCorrectionRequest,
  RoleTemplate,
  School,
  SchoolClass,
  SchoolDataset,
  SchoolMember,
  SchoolRegistrationRequest,
  SignatureVersion,
  SoftwareRelease,
  StaffInvitationPublicRecord,
  Student,
  StudentIdCounter,
  Subject,
  SubjectTeacherAssignment,
  SystemOwnerProfile,
  TeacherInvitation,
  TimetableConfig,
  TimetableRecord,
} from '../types/smartreport';
import {
  buildDefaultPlatformSettings,
  buildDefaultReleases,
  DEFAULT_CLASS_ARMS,
  DEFAULT_DEPARTMENT_TEMPLATES,
  DEFAULT_GRADE_BANDS,
  DEFAULT_REMARK_BANDS,
  mergePlatformSettingsDefaults,
} from '../utils/defaults';
import { resolveSchoolArms } from '../utils/academicStructure';
import { ROLE_TEMPLATE_PERMISSIONS } from '../utils/permissions';
import { buildTargetedNotification } from '../utils/notifications';
import { resolveActivationRecoveryAction } from '../utils/activationRecovery';
import {
  mergeScopedCollectionPatch,
  resolveEffectiveClassMasterIds,
  resolveSchoolReadScopes,
  shouldApplySnapshotPatch,
  shouldTreatMissingDocAsDeleted,
} from '../utils/syncState';
import { makeUniqueId, sha256Hex } from '../utils/security';
import {
  buildStudentIdCounterId,
  enqueueReleasedStudentSerial,
  formatPermanentStudentId,
  normalizeSectionCodeForStudentId,
  planStudentIdAllocation,
} from '../utils/academicEngine';
import { partitionPromotionBatches } from '../utils/studentRegistry';

const SCHOOL_PAGE_LIMIT = 150;

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

export function schoolRootPath(env: PlatformEnvironment, schoolId: string): string {
  return `environments/${env}/schools/${schoolId}`;
}

let inFlightPlatformSettings: Promise<PlatformSettings> | null = null;
let inFlightOwnerProfile: Promise<SystemOwnerProfile | null> | null = null;

export async function fetchPlatformSettings(options?: {
  forceRefresh?: boolean;
}): Promise<PlatformSettings> {
  if (!options?.forceRefresh) {
    const cached = readPublicCache<PlatformSettings>(
      PUBLIC_CACHE_KEYS.platformSettings,
      Date.now(),
      undefined,
      { preserveExpired: true }
    );
    if (cached) {
      return mergePlatformSettingsDefaults(cached);
    }
    if (inFlightPlatformSettings) {
      return inFlightPlatformSettings;
    }
  }
  const run = async (): Promise<PlatformSettings> => {
    try {
      const snap = await getDoc(doc(db, 'platform', 'settings'));
      if (snap.exists()) {
        const merged = mergePlatformSettingsDefaults(snap.data() as Partial<PlatformSettings>);
        writePublicCache(
          PUBLIC_CACHE_KEYS.platformSettings,
          merged,
          PUBLIC_CACHE_TTL_MS.platformSettings
        );
        return merged;
      }
      const stale = readStalePublicCache<PlatformSettings>(PUBLIC_CACHE_KEYS.platformSettings);
      return stale ? mergePlatformSettingsDefaults(stale) : buildDefaultPlatformSettings('System Default');
    } catch (error) {
      console.warn('Unable to read platform/settings from server; falling back to cached or safe defaults.', error);
      const stale = readStalePublicCache<PlatformSettings>(PUBLIC_CACHE_KEYS.platformSettings);
      return stale ? mergePlatformSettingsDefaults(stale) : buildDefaultPlatformSettings('System Default');
    }
  };
  const promise = run().finally(() => {
    if (inFlightPlatformSettings === promise) {
      inFlightPlatformSettings = null;
    }
  });
  if (!options?.forceRefresh) {
    inFlightPlatformSettings = promise;
  }
  return promise;
}

export async function savePlatformSettings(settings: PlatformSettings): Promise<void> {
  const path = 'platform/settings';
  try {
    await setDoc(doc(db, 'platform', 'settings'), stripUndefined(settings));
    writePublicCache(
      PUBLIC_CACHE_KEYS.platformSettings,
      settings,
      PUBLIC_CACHE_TTL_MS.platformSettings
    );
  } catch (error) {
    invalidatePublicCache(PUBLIC_CACHE_KEYS.platformSettings);
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchSystemOwnerProfile(options?: {
  forceRefresh?: boolean;
}): Promise<SystemOwnerProfile | null> {
  if (!options?.forceRefresh) {
    const cached = readPublicCache<SystemOwnerProfile>(
      PUBLIC_CACHE_KEYS.ownerProfile,
      Date.now(),
      undefined,
      { preserveExpired: true }
    );
    if (cached) {
      return cached;
    }
    if (inFlightOwnerProfile) {
      return inFlightOwnerProfile;
    }
  }
  const run = async (): Promise<SystemOwnerProfile | null> => {
    try {
      const snap = await getDoc(doc(db, 'platform', 'owner_profile'));
      if (!snap.exists()) return null;
      const profile = snap.data() as SystemOwnerProfile;
      writePublicCache(PUBLIC_CACHE_KEYS.ownerProfile, profile, PUBLIC_CACHE_TTL_MS.ownerProfile);
      return profile;
    } catch (error) {
      console.warn('Unable to load platform/owner_profile; keeping last cached profile if available.', error);
      return readStalePublicCache<SystemOwnerProfile>(PUBLIC_CACHE_KEYS.ownerProfile);
    }
  };
  const promise = run().finally(() => {
    if (inFlightOwnerProfile === promise) {
      inFlightOwnerProfile = null;
    }
  });
  if (!options?.forceRefresh) {
    inFlightOwnerProfile = promise;
  }
  return promise;
}

export async function saveSystemOwnerProfile(profile: SystemOwnerProfile): Promise<void> {
  const path = 'platform/owner_profile';
  try {
    await setDoc(doc(db, 'platform', 'owner_profile'), stripUndefined(profile));
    writePublicCache(PUBLIC_CACHE_KEYS.ownerProfile, profile, PUBLIC_CACHE_TTL_MS.ownerProfile);
  } catch (error) {
    invalidatePublicCache(PUBLIC_CACHE_KEYS.ownerProfile);
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function submitOwnerDirectMessage(message: OwnerDirectMessage): Promise<void> {
  const path = `platform_messages/${message.id}`;
  try {
    const cleanPayload: OwnerDirectMessage = {
      id: message.id,
      senderName: message.senderName.trim(),
      message: message.message.trim(),
      status: 'Unread',
      createdAt: message.createdAt,
      ...(message.senderContact?.trim() ? { senderContact: message.senderContact.trim() } : {}),
    };
    await setDoc(doc(db, 'platform_messages', message.id), stripUndefined(cleanPayload));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchOwnerDirectMessages(): Promise<OwnerDirectMessage[]> {
  const path = 'platform_messages';
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(100))
    );
    return snap.docs.map((d) => d.data() as OwnerDirectMessage);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateOwnerDirectMessageStatus(
  id: string,
  status: OwnerDirectMessageStatus
): Promise<void> {
  const path = `platform_messages/${id}`;
  try {
    await updateDoc(doc(db, 'platform_messages', id), {
      status,
      readAt: status === 'Read' ? new Date().toISOString() : '',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOwnerDirectMessage(id: string): Promise<void> {
  const path = `platform_messages/${id}`;
  try {
    await deleteDoc(doc(db, 'platform_messages', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertReportVerification(record: ReportVerificationRecord): Promise<void> {
  const path = `report_verifications/${record.ref}`;
  try {
    await setDoc(doc(db, 'report_verifications', record.ref), stripUndefined(record));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertReportVerificationsBatch(
  records: ReportVerificationRecord[]
): Promise<void> {
  if (records.length === 0) return;
  const CHUNK_SIZE = 400;
  let activePath = 'report_verifications';
  try {
    for (let i = 0; i < records.length; i += CHUNK_SIZE) {
      const chunk = records.slice(i, i + CHUNK_SIZE);
      activePath =
        chunk.length === 1
          ? `report_verifications/${chunk[0].ref}`
          : `report_verifications[batch:${chunk.length}]`;
      const batch = writeBatch(db);
      for (const rec of chunk) {
        batch.set(doc(db, 'report_verifications', rec.ref), stripUndefined(rec));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, activePath);
  }
}

export async function fetchReportVerification(ref: string): Promise<ReportVerificationRecord | null> {
  const clean = ref.trim();
  if (!clean) return null;
  const path = `report_verifications/${clean}`;
  try {
    const snap = await getDoc(doc(db, 'report_verifications', clean));
    if (!snap.exists()) return null;
    return snap.data() as ReportVerificationRecord;
  } catch (error) {
    console.warn('Unable to fetch report verification record:', path, error);
    return null;
  }
}

export async function fetchPlatformReleases(): Promise<SoftwareRelease[]> {
  const path = 'platform_releases';
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    if (snap.empty) return buildDefaultReleases();
    return snap.docs.map((d) => d.data() as SoftwareRelease);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function savePlatformRelease(release: SoftwareRelease): Promise<void> {
  const path = `platform_releases/${release.id}`;
  try {
    await setDoc(doc(db, 'platform_releases', release.id), stripUndefined(release));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchPlatformAuditLogs(): Promise<AuditLogEntry[]> {
  const path = 'platform_audit_logs';
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('timestamp', 'desc'), limit(100))
    );
    return snap.docs.map((d) => d.data() as AuditLogEntry);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function appendPlatformAuditLog(entry: AuditLogEntry): Promise<void> {
  const path = `platform_audit_logs/${entry.id}`;
  try {
    await setDoc(doc(db, 'platform_audit_logs', entry.id), stripUndefined(entry));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listSchoolsInEnv(env: PlatformEnvironment): Promise<School[]> {
  const path = `environments/${env}/schools`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    return snap.docs.map((d) => d.data() as School);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getUserSchoolLink(
  uid: string
): Promise<{ uid: string; schoolId: string; environment: PlatformEnvironment; schoolName?: string } | null> {
  const path = `user_school_links/${uid}`;
  try {
    const snap = await retryTransientRead(() => getDoc(doc(db, 'user_school_links', uid)));
    if (!snap.exists()) return null;
    return snap.data() as {
      uid: string;
      schoolId: string;
      environment: PlatformEnvironment;
      schoolName?: string;
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function upsertStaffIdIndex(params: {
  staffId: string;
  authEmail: string;
  schoolId: string;
  environment: PlatformEnvironment;
  uid: string;
}): Promise<void> {
  const normalized = params.staffId.trim().toLowerCase();
  if (!normalized || !params.authEmail.trim()) return;
  const hash = await sha256Hex(normalized);
  const path = `staff_id_index/${hash}`;
  try {
    await setDoc(doc(db, 'staff_id_index', hash), {
      staffIdHash: hash,
      authEmail: params.authEmail.trim().toLowerCase(),
      schoolId: params.schoolId,
      environment: params.environment,
      uid: params.uid,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function lookupStaffAuthEmailByStaffId(
  staffId: string
): Promise<{ authEmail: string; schoolId: string; environment: PlatformEnvironment; uid: string } | null> {
  const normalized = staffId.trim().toLowerCase();
  if (!normalized) return null;
  const hash = await sha256Hex(normalized);
  const snap = await retryTransientRead(() => getDoc(doc(db, 'staff_id_index', hash)));
  if (!snap.exists()) return null;
  return snap.data() as {
    authEmail: string;
    schoolId: string;
    environment: PlatformEnvironment;
    uid: string;
  };
}

export async function submitSchoolRegistrationRequest(
  req: SchoolRegistrationRequest
): Promise<void> {
  const path = `school_registrations/${req.id}`;
  try {
    await setDoc(doc(db, 'school_registrations', req.id), stripUndefined(req));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listRegistrationRequests(): Promise<SchoolRegistrationRequest[]> {
  const path = 'school_registrations';
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(100))
    );
    return snap.docs.map((d) => d.data() as SchoolRegistrationRequest);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateRegistrationRequest(
  id: string,
  patch: Partial<SchoolRegistrationRequest>
): Promise<void> {
  const path = `school_registrations/${id}`;
  try {
    await updateDoc(doc(db, 'school_registrations', id), stripUndefined(patch));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function publishPublicInvitation(params: {
  invitation: TeacherInvitation;
  school: School;
  roleTemplates: RoleTemplate[];
}): Promise<void> {
  const { invitation, school, roleTemplates } = params;
  const record: StaffInvitationPublicRecord = {
    tokenHash: invitation.tokenHash,
    activationCodeHash: invitation.activationCodeHash,
    inviteId: invitation.id,
    schoolId: school.id,
    schoolName: school.name,
    schoolCode: school.code,
    environment: school.environment,
    teacherName: invitation.teacherName,
    staffId: invitation.staffId,
    roleLabel: invitation.roleLabel,
    roleTemplates,
    permissions: invitation.permissions,
    assignedSubjectAssignments: invitation.assignedSubjectAssignments,
    classMasterClassIds: invitation.classMasterClassIds,
    isPrincipalTakeover: Boolean(invitation.isPrincipalTakeover),
    status: invitation.status,
    expiresAt: invitation.expiresAt,
    createdAt: invitation.createdAt,
  };
  const path = `staff_invitations/${invitation.tokenHash}`;
  try {
    await setDoc(doc(db, 'staff_invitations', invitation.tokenHash), stripUndefined(record));
    if (invitation.activationCodeHash) {
      await setDoc(
        doc(db, 'activation_codes', invitation.activationCodeHash),
        stripUndefined({
          codeHash: invitation.activationCodeHash,
          tokenHash: invitation.tokenHash,
          schoolId: school.id,
          environment: school.environment,
          status: invitation.status,
          expiresAt: invitation.expiresAt,
          createdAt: invitation.createdAt,
        })
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function revokePublicInvitation(invitation: TeacherInvitation): Promise<void> {
  try {
    await updateDoc(doc(db, 'staff_invitations', invitation.tokenHash), {
      status: 'Revoked',
    });
    if (invitation.activationCodeHash) {
      await updateDoc(doc(db, 'activation_codes', invitation.activationCodeHash), {
        status: 'Revoked',
      });
    }
  } catch {
    // Legacy invitations created before public index may not exist in staff_invitations.
  }
}

export async function lookupInvitationByToken(
  rawToken: string
): Promise<StaffInvitationPublicRecord | null> {
  const token = rawToken.trim();
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const snap = await getDoc(doc(db, 'staff_invitations', tokenHash));
  if (!snap.exists()) return null;
  return snap.data() as StaffInvitationPublicRecord;
}

export async function lookupInvitationByCode(
  rawCode: string
): Promise<StaffInvitationPublicRecord | null> {
  const code = rawCode.trim().toUpperCase().replace(/\s+/g, '');
  if (!code) return null;
  const codeHash = await sha256Hex(code);
  const codeSnap = await getDoc(doc(db, 'activation_codes', codeHash));
  if (!codeSnap.exists()) return null;
  const data = codeSnap.data() as { tokenHash?: string };
  if (!data.tokenHash) return null;
  const invSnap = await getDoc(doc(db, 'staff_invitations', data.tokenHash));
  if (!invSnap.exists()) return null;
  return invSnap.data() as StaffInvitationPublicRecord;
}

export async function redeemStaffInvitation(params: {
  record: StaffInvitationPublicRecord;
  uid: string;
  authEmail: string;
  optionalDisplayEmail?: string;
  phone?: string;
  activationMethod: 'email_password' | 'google' | 'qr_invite';
  passwordSetupRequired?: boolean;
}): Promise<SchoolMember> {
  const {
    record,
    uid,
    authEmail,
    optionalDisplayEmail,
    phone,
    activationMethod,
    passwordSetupRequired = false,
  } = params;
  const now = new Date().toISOString();
  const root = schoolRootPath(record.environment, record.schoolId);

  // Re-verify live invitation & existing account state before writing anything.
  const [latestInvSnap, existingLinkSnap, existingMemberSnap] = await Promise.all([
    getDoc(doc(db, 'staff_invitations', record.tokenHash)),
    getDoc(doc(db, 'user_school_links', uid)).catch(() => null),
    getDoc(doc(db, `${root}/members`, uid)).catch(() => null),
  ]);

  if (!latestInvSnap.exists()) {
    throw new Error('INVITATION_NOT_FOUND');
  }
  const latestInv = latestInvSnap.data() as StaffInvitationPublicRecord;
  const existingUserLink =
    existingLinkSnap && existingLinkSnap.exists()
      ? (existingLinkSnap.data() as { schoolId: string; environment: PlatformEnvironment })
      : null;
  const existingMember =
    existingMemberSnap && existingMemberSnap.exists()
      ? (existingMemberSnap.data() as SchoolMember)
      : null;

  const action = resolveActivationRecoveryAction({
    uid,
    invitation: latestInv,
    existingUserLink,
    existingMember,
  });

  if (action === 'blocked_other_school') {
    throw new Error('ACCOUNT_LINKED_OTHER_SCHOOL');
  }
  if (action === 'blocked_used_by_other') {
    throw new Error('INVITATION_USED');
  }
  if (action === 'blocked_staff_id_mismatch') {
    throw new Error('STAFF_ID_MISMATCH');
  }

  // If this exact user already completed activation with this invitation, return their member cleanly.
  if (action === 'already_active' && existingMember) {
    return existingMember;
  }

  if (latestInv.status === 'Revoked') {
    throw new Error('INVITATION_REVOKED');
  }
  if (latestInv.status !== 'Pending' && !(latestInv.status === 'Used' && latestInv.usedByUid === uid)) {
    throw new Error(latestInv.status === 'Used' ? 'INVITATION_USED' : 'INVITATION_INVALID');
  }
  if (latestInv.status === 'Pending' && new Date(latestInv.expiresAt).getTime() < Date.now()) {
    throw new Error('INVITATION_EXPIRED');
  }

  const normalizedStaffId = latestInv.staffId.trim().toLowerCase();
  const normalizedAuthEmail = authEmail.trim().toLowerCase();
  const staffIdHash = normalizedStaffId ? await sha256Hex(normalizedStaffId) : '';

  const member: SchoolMember = existingMember ?? {
    uid,
    schoolId: latestInv.schoolId,
    displayName: latestInv.teacherName,
    staffId: latestInv.staffId,
    phone: phone?.trim() || '',
    email: optionalDisplayEmail?.trim() || '',
    emailVerified: false,
    roleLabel: latestInv.roleLabel,
    roleTemplates: latestInv.roleTemplates.length ? latestInv.roleTemplates : ['subject_teacher'],
    permissions: latestInv.permissions,
    assignedClassIds: [...new Set(latestInv.assignedSubjectAssignments.map((a) => a.classId))],
    assignedSubjectAssignments: latestInv.assignedSubjectAssignments,
    classMasterClassIds: latestInv.classMasterClassIds,
    status: 'Active',
    activationMethod,
    isApprovedPrincipal: Boolean(
      latestInv.isPrincipalTakeover || latestInv.roleTemplates.includes('principal')
    ),
    isInitialRegistrant: false,
    isCommonStaff: false,
    passwordSetupRequired,
    ...(passwordSetupRequired ? {} : { passwordSetupCompletedAt: now }),
    inviteTokenHash: latestInv.tokenHash,
    createdAt: now,
    updatedAt: now,
  };

  try {
    // Commit core identity & invitation consumption atomically so an interruption
    // can NEVER leave a half-activated member record without Staff ID login indexing.
    const batch = writeBatch(db);

    if (action === 'complete_fresh') {
      batch.set(doc(db, `${root}/members`, uid), stripUndefined(member));
    }

    batch.set(doc(db, 'user_school_links', uid), {
      uid,
      schoolId: latestInv.schoolId,
      environment: latestInv.environment,
      schoolName: latestInv.schoolName,
      updatedAt: now,
    });

    if (staffIdHash && normalizedAuthEmail) {
      batch.set(doc(db, 'staff_id_index', staffIdHash), {
        staffIdHash,
        authEmail: normalizedAuthEmail,
        schoolId: latestInv.schoolId,
        environment: latestInv.environment,
        uid,
        updatedAt: now,
      });
    }

    if (latestInv.status === 'Pending') {
      batch.update(doc(db, 'staff_invitations', latestInv.tokenHash), {
        status: 'Used',
        usedAt: now,
        usedByUid: uid,
      });
      if (latestInv.activationCodeHash) {
        batch.update(doc(db, 'activation_codes', latestInv.activationCodeHash), {
          status: 'Used',
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, root);
  }

  // Post-commit non-blocking follow-ups (member is already atomically activated & indexed).
  await updateDoc(doc(db, `${root}/invitations`, latestInv.inviteId), {
    status: 'Used',
    usedAt: now,
    usedByUid: uid,
  }).catch(() => undefined);

  if (latestInv.isPrincipalTakeover) {
    try {
      const membersSnap = await getDocs(query(collection(db, `${root}/members`), limit(100)));
      for (const mDoc of membersSnap.docs) {
        const m = mDoc.data() as SchoolMember;
        if (
          m.uid !== uid &&
          !m.isApprovedPrincipal &&
          (m.isCommonStaff || m.isInitialRegistrant)
        ) {
          await deleteDoc(doc(db, `${root}/members`, m.uid));
          // Clean up school link pointer when permitted (non-blocking)
          await deleteDoc(doc(db, 'user_school_links', m.uid)).catch(() => undefined);
          const takeoverAudId = makeUniqueId('aud');
          await setDoc(doc(db, `${root}/audit_logs`, takeoverAudId), {
            id: takeoverAudId,
            scope: 'school',
            environment: latestInv.environment,
            schoolId: latestInv.schoolId,
            actorUid: uid,
            actorName: member.displayName,
            action: 'Temporary Onboarding Account Deleted on Principal Takeover',
            targetType: 'member',
            targetId: m.uid,
            previousValue: `${m.displayName} (${m.staffId})`,
            newValue: 'Deleted completely (Total Staff reset to 1)',
            timestamp: now,
          }).catch(() => undefined);
        }
      }
    } catch {
      // Follow-up cleanup failure should not lock out the approved Principal.
    }
  }

  const activationAudId = makeUniqueId('aud');
  await setDoc(doc(db, `${root}/audit_logs`, activationAudId), {
    id: activationAudId,
    scope: 'school',
    environment: latestInv.environment,
    schoolId: latestInv.schoolId,
    actorUid: uid,
    actorName: member.displayName,
    action: latestInv.isPrincipalTakeover
      ? 'Approved Principal Activated'
      : action === 'resume_partial_member'
      ? 'Staff Account Activation Completed'
      : 'Staff Account Activated',
    targetType: 'member',
    targetId: uid,
    newValue: `${member.staffId} (${member.roleLabel})`,
    timestamp: now,
  }).catch(() => undefined);

  const activationNtf = buildTargetedNotification({
    id: makeUniqueId('ntf'),
    schoolId: latestInv.schoolId,
    title: latestInv.isPrincipalTakeover
      ? 'Approved Principal Activated'
      : 'New Staff Account Activated',
    message: `${member.displayName} (${member.staffId}) activated their ${member.roleLabel} account.`,
    category: 'staff',
    targetRoles: ['principal'],
    targetSection: 'teachers',
    recordType: 'member',
    recordId: uid,
    actorUid: uid,
    actorName: member.displayName,
    createdAt: now,
  });
  await setDoc(doc(db, `${root}/notifications`, activationNtf.id), activationNtf).catch(() => undefined);

  return member;
}

export async function loadSchoolDataset(
  env: PlatformEnvironment,
  schoolId: string,
  options?: {
    actorUid?: string;
    isPlatformOwner?: boolean;
    canViewDraftTimetables?: boolean;
    canViewUnpublishedReportCards?: boolean;
    canViewAllCorrections?: boolean;
    /**
     * When true, skips the 5 subcollections immediately streamed by
     * `subscribeToSchoolDataset` (`notifications`, `class_workflows`,
     * `assessments`, `report_cards`, `corrections`) so login and manual
     * refresh never double-read live collections.
     */
    skipLiveCollections?: boolean;
  }
): Promise<SchoolDataset | null> {
  const root = schoolRootPath(env, schoolId);
  try {
    const schoolSnap = await getDoc(doc(db, root));
    if (!schoolSnap.exists()) return null;
    const school = schoolSnap.data() as School;

    const loadSub = async <T>(sub: string, lim = SCHOOL_PAGE_LIMIT): Promise<T[]> => {
      const subPath = `${root}/${sub}`;
      const snap = await getDocs(query(collection(db, subPath), limit(lim)));
      return snap.docs.map((d) => d.data() as T);
    };

    const members = await loadSub<SchoolMember>('members', 100);
    const actorMember = options?.actorUid
      ? members.find((m) => m.uid === options.actorUid)
      : undefined;
    const readScopes = resolveSchoolReadScopes({
      isPlatformOwner: Boolean(options?.isPlatformOwner),
      member: actorMember,
    });
    const canViewAllTimetables =
      options?.canViewDraftTimetables ?? readScopes.canViewAllTimetables;
    const canViewUnpublishedReportCards =
      options?.canViewUnpublishedReportCards ?? readScopes.canViewUnpublishedReportCards;
    const canViewAllCorrections =
      options?.canViewAllCorrections ?? readScopes.canViewAllCorrections;
    const skipLive = Boolean(options?.skipLiveCollections);

    // Fetch classes first when needed for scoped Class Master / Subject Teacher queries
    const isSchoolWideStudentViewer =
      Boolean(options?.isPlatformOwner) ||
      Boolean(actorMember?.roleTemplates.includes('principal')) ||
      Boolean(actorMember?.roleTemplates.includes('exam_officer')) ||
      Boolean(actorMember?.roleTemplates.includes('school_admin')) ||
      Boolean(actorMember?.permissions.includes('manage_school_profile'));
    const classesPreloaded =
      (!skipLive && !canViewAllCorrections) || !isSchoolWideStudentViewer
        ? await loadSub<SchoolClass>('classes', 200)
        : null;
    const actorUid = options?.actorUid ?? '';
    const classMasterClassIds = !canViewAllCorrections && actorUid
      ? resolveEffectiveClassMasterIds({
          actorUid,
          member: actorMember,
          classes: classesPreloaded ?? [],
        })
      : [];
    const scopedStudentClassIds = !isSchoolWideStudentViewer
      ? Array.from(
          new Set([
            ...classMasterClassIds,
            ...(actorMember?.assignedClassIds ?? []),
            ...((actorMember?.assignedSubjectAssignments ?? []).map((a) => a.classId)),
          ])
        ).filter(Boolean)
      : [];

    const [
      invitations,
      sessions,
      terms,
      departments,
      armsRaw,
      classes,
      subjects,
      subjectAssignments,
      students,
      examSchedules,
      timetableConfigs,
      notifications,
      assessmentConfigs,
      gradingConfigs,
      remarkConfigs,
      assessments,
      reportCards,
      corrections,
      signatures,
      auditLogs,
      timetables,
      attendanceRegisters,
      attendanceRecords,
      classWorkflows,
    ] = await Promise.all([
      readScopes.canViewInvitations
        ? loadSub<TeacherInvitation>('invitations', 100).catch(() => [])
        : Promise.resolve([] as TeacherInvitation[]),
      loadSub<AcademicSession>('sessions', 30),
      loadSub<AcademicTerm>('terms', 60),
      loadSub<Department>('departments', 50).catch(() => []),
      loadSub<AcademicArm>('arms', 60).catch(() => []),
      classesPreloaded ? Promise.resolve(classesPreloaded) : loadSub<SchoolClass>('classes', 200),
      loadSub<Subject>('subjects', 150),
      loadSub<SubjectTeacherAssignment>('subject_assignments', 500).catch(() => []),
      !isSchoolWideStudentViewer && scopedStudentClassIds.length > 0
        ? fetchStudentsByClassIds(env, schoolId, scopedStudentClassIds, 2000).catch(() => [])
        : fetchAllSchoolStudentsPaged({ env, schoolId, pageSize: 500, maxDocs: 2000 })
            .then((r) => r.students)
            .catch(() => loadSub<Student>('students', 500)),
      loadSub<ExamScheduleItem>('exam_schedules', 150).catch(() => []),
      loadSub<TimetableConfig>('timetable_configs', 30).catch(() => []),
      skipLive
        ? Promise.resolve([] as AppNotification[])
        : loadSub<AppNotification>('notifications', 150).catch(() => []),
      loadSub<AssessmentConfig>('assessment_configs', 50),
      loadSub<GradingConfig>('grading_configs', 20),
      loadSub<RemarkConfig>('remark_configs', 20),
      skipLive
        ? Promise.resolve([] as AssessmentRecord[])
        : loadSub<AssessmentRecord>('assessments', 500),
      // Non-Exam-Officer roles may ONLY list Published report cards per Firestore rules.
      skipLive
        ? Promise.resolve([] as ReportCardSnapshot[])
        : (async (): Promise<ReportCardSnapshot[]> => {
            const subPath = `${root}/report_cards`;
            const q = canViewUnpublishedReportCards
              ? query(collection(db, subPath), limit(250))
              : query(collection(db, subPath), where('status', '==', 'Published'), limit(250));
            const snap = await getDocs(q);
            return snap.docs.map((d) => d.data() as ReportCardSnapshot);
          })().catch(() => [] as ReportCardSnapshot[]),
      // Scoped corrections queries mirror Firestore privacy rules (zero composite indexes).
      skipLive
        ? Promise.resolve([] as ResultCorrectionRequest[])
        : (async (): Promise<ResultCorrectionRequest[]> => {
            const subPath = `${root}/corrections`;
            if (canViewAllCorrections) {
              const snap = await getDocs(query(collection(db, subPath), limit(100)));
              return snap.docs.map((d) => d.data() as ResultCorrectionRequest);
            }
            if (!actorUid) return [];
            const queries = [
              getDocs(query(collection(db, subPath), where('requestedByUid', '==', actorUid), limit(100))).catch(() => null),
              getDocs(query(collection(db, subPath), where('responsibleTeacherUid', '==', actorUid), limit(100))).catch(() => null),
            ];
            if (classMasterClassIds.length > 0) {
              queries.push(
                getDocs(query(collection(db, subPath), where('classId', 'in', classMasterClassIds), limit(100))).catch(() => null)
              );
            }
            const snaps = await Promise.all(queries);
            const byId = new Map<string, ResultCorrectionRequest>();
            for (const s of snaps) {
              if (!s) continue;
              for (const d of s.docs) {
                const row = d.data() as ResultCorrectionRequest;
                byId.set(row.id, row);
              }
            }
            return Array.from(byId.values()).sort((a, b) =>
              (b.requestedAt ?? '').localeCompare(a.requestedAt ?? '')
            );
          })().catch(() => [] as ResultCorrectionRequest[]),
      loadSub<SignatureVersion>('signatures', 20),
      readScopes.canViewAuditLogs
        ? loadSub<AuditLogEntry>('audit_logs', 100).catch(() => [])
        : Promise.resolve([] as AuditLogEntry[]),
      // Non-Principal roles may ONLY list Published timetables per Firestore rules.
      (async (): Promise<TimetableRecord[]> => {
        const subPath = `${root}/timetables`;
        const q = canViewAllTimetables
          ? query(collection(db, subPath), limit(50))
          : query(collection(db, subPath), where('status', '==', 'Published'), limit(50));
        const snap = await getDocs(q);
        return snap.docs.map((d) => d.data() as TimetableRecord);
      })().catch(() => [] as TimetableRecord[]),
      loadSub<AttendanceRegister>('attendance_registers', 30).catch(() => []),
      loadSub<AttendanceRecord>('attendance_records', 500).catch(() => []),
      skipLive
        ? Promise.resolve([] as ClassWorkflowRecord[])
        : loadSub<ClassWorkflowRecord>('class_workflows', 150).catch(() => []),
    ]);

    timetables.sort((a, b) => b.versionNumber - a.versionNumber);
    auditLogs.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    notifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    members.sort((a, b) =>
      (a.displayName ?? '').trim().localeCompare((b.displayName ?? '').trim(), undefined, { sensitivity: 'base' })
    );
    students.sort((a, b) =>
      (a.fullName ?? '').trim().localeCompare((b.fullName ?? '').trim(), undefined, { sensitivity: 'base' })
    );

    const { arms, configuredArms } = resolveSchoolArms({
      armsRaw,
      configuredArms: school.configuredArms,
      schoolId: school.id,
      schoolCreatedAt: school.createdAt,
      defaultArms: DEFAULT_CLASS_ARMS,
    });

    return {
      school: {
        ...school,
        configuredArms,
      },
      members,
      invitations,
      sessions,
      terms,
      departments,
      arms,
      classes,
      subjects,
      subjectAssignments,
      students,
      examSchedules,
      timetableConfigs,
      timetables,
      notifications,
      assessmentConfigs,
      gradingConfigs,
      remarkConfigs,
      assessments,
      reportCards,
      corrections,
      signatures,
      auditLogs,
      attendanceRegisters,
      attendanceRecords,
      classWorkflows,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, root);
  }
}

/**
 * On-demand loader for multi-term historical `assessments` and `report_cards`.
 * Only invoked when a user explicitly opens Student Academic History, keeping
 * normal login and daily workflow reads strictly scoped to the active term.
 */
/**
 * Returns the exact total student count using Firestore aggregation (~1 read per 1,000 docs),
 * allowing 5,000+ student schools to show accurate enrollment & generate collision-free IDs
 * without downloading all student records on login.
 */
export async function fetchSchoolStudentCount(
  env: PlatformEnvironment,
  schoolId: string
): Promise<number | null> {
  const root = schoolRootPath(env, schoolId);
  try {
    const snap = await getCountFromServer(collection(db, `${root}/students`));
    return snap.data().count;
  } catch (error) {
    console.warn('Unable to read student count via aggregation:', error);
    return null;
  }
}

/**
 * Loads all students assigned to a single class (zero composite index required).
 */
export async function fetchStudentsByClass(
  env: PlatformEnvironment,
  schoolId: string,
  classId: string,
  maxDocs = 1000
): Promise<Student[]> {
  if (!classId.trim()) return [];
  const root = schoolRootPath(env, schoolId);
  try {
    const snap = await getDocs(
      query(collection(db, `${root}/students`), where('classId', '==', classId), limit(maxDocs))
    );
    const list = snap.docs.map((d) => d.data() as Student);
    list.sort((a, b) =>
      (a.fullName ?? '').trim().localeCompare((b.fullName ?? '').trim(), undefined, { sensitivity: 'base' })
    );
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${root}/students`);
  }
}

/**
 * Loads students across a list of assigned classes using single-field `in` chunks of 30.
 */
export async function fetchStudentsByClassIds(
  env: PlatformEnvironment,
  schoolId: string,
  classIds: string[],
  maxPerChunk = 1000
): Promise<Student[]> {
  const uniqueIds = Array.from(new Set(classIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return [];
  const root = schoolRootPath(env, schoolId);
  const byId = new Map<string, Student>();
  try {
    const CHUNK = 30;
    for (let i = 0; i < uniqueIds.length; i += CHUNK) {
      const chunk = uniqueIds.slice(i, i + CHUNK);
      const snap = await getDocs(
        query(collection(db, `${root}/students`), where('classId', 'in', chunk), limit(maxPerChunk))
      );
      for (const d of snap.docs) {
        const s = d.data() as Student;
        byId.set(s.id, s);
      }
    }
    return Array.from(byId.values()).sort((a, b) =>
      (a.fullName ?? '').trim().localeCompare((b.fullName ?? '').trim(), undefined, { sensitivity: 'base' })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${root}/students`);
  }
}

/**
 * Fetches existing Student ID counters for a school so registration previews can reflect
 * real atomic sequence positions without scanning the entire students collection.
 */
export async function fetchStudentIdCounters(
  env: PlatformEnvironment,
  schoolId: string
): Promise<StudentIdCounter[]> {
  const root = schoolRootPath(env, schoolId);
  try {
    const snap = await getDocs(
      query(collection(db, `${root}/student_id_counters`), limit(200))
    );
    return snap.docs.map((d) => d.data() as StudentIdCounter);
  } catch (error) {
    console.warn('Unable to load student_id_counters:', error);
    return [];
  }
}

/**
 * Atomically allocates a contiguous range of sequential serial numbers for a specific
 * `(sectionCode, admissionYear)` counter document using a Firestore transaction.
 * Guarantees uniqueness across simultaneous registrations and never reuses numbers.
 */
export async function allocateStudentIdRange(params: {
  env: PlatformEnvironment;
  schoolId: string;
  schoolCode: string;
  sectionCode: string;
  admissionYear: number;
  count: number;
  actorUid: string;
  seedFloor?: number;
}): Promise<{
  counterId: string;
  startSeq: number;
  endSeq: number;
  lastSeq: number;
  releasedSerials: number[];
  serials: number[];
  studentNumbers: string[];
}> {
  const count = Math.floor(params.count);
  if (!Number.isFinite(count) || count < 1 || count > 5000) {
    throw new Error('Student ID allocation count must be between 1 and 5,000.');
  }
  const normalizedSection = normalizeSectionCodeForStudentId(params.sectionCode);
  const year = Math.floor(params.admissionYear);
  const counterId = buildStudentIdCounterId(normalizedSection, year);
  const root = schoolRootPath(params.env, params.schoolId);
  const counterPath = `${root}/student_id_counters/${counterId}`;
  const counterRef = doc(db, `${root}/student_id_counters`, counterId);
  const seedFloor = Math.max(0, Math.floor(params.seedFloor ?? 0));

  try {
    const result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      const existingData = snap.exists() ? (snap.data() as Partial<StudentIdCounter>) : undefined;
      const currentLastSeq = Math.max(0, Math.floor(Number(existingData?.lastSeq ?? 0)));
      const plan = planStudentIdAllocation({
        currentLastSeq,
        seedFloor,
        releasedSerials: existingData?.releasedSerials,
        count,
      });
      const now = new Date().toISOString();

      if (snap.exists()) {
        const updatePayload: Record<string, unknown> = {
          lastSeq: plan.nextLastSeq,
          updatedAt: now,
          updatedByUid: params.actorUid,
        };
        if (plan.reusedCount > 0 || Array.isArray(existingData?.releasedSerials)) {
          updatePayload.releasedSerials = plan.remainingReleasedSerials;
        }
        tx.update(counterRef, stripUndefined(updatePayload));
      } else {
        const payload: StudentIdCounter = {
          id: counterId,
          schoolId: params.schoolId,
          sectionCode: normalizedSection,
          admissionYear: year,
          lastSeq: plan.nextLastSeq,
          releasedSerials: plan.remainingReleasedSerials,
          updatedAt: now,
          updatedByUid: params.actorUid,
        };
        tx.set(counterRef, stripUndefined(payload));
      }

      return {
        startSeq: plan.serials[0] ?? plan.effectiveBase + 1,
        endSeq: plan.serials[plan.serials.length - 1] ?? plan.nextLastSeq,
        lastSeq: plan.nextLastSeq,
        releasedSerials: plan.remainingReleasedSerials,
        serials: plan.serials,
      };
    });

    const studentNumbers = result.serials.map((seq) =>
      formatPermanentStudentId({
        schoolCode: params.schoolCode,
        sectionCode: normalizedSection,
        admissionYear: year,
        serial: seq,
      })
    );

    return {
      counterId,
      startSeq: result.startSeq,
      endSeq: result.endSeq,
      lastSeq: result.lastSeq,
      releasedSerials: result.releasedSerials,
      serials: result.serials,
      studentNumbers,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, counterPath);
  }
}

/**
 * Atomically returns a deleted student's serial number (when they have no historical
 * assessments or report cards) into the `(sectionCode, admissionYear)` counter's
 * ascending `releasedSerials` queue so the very next new student fills the gap.
 */
export async function releaseStudentIdSerial(params: {
  env: PlatformEnvironment;
  schoolId: string;
  sectionCode: string;
  admissionYear: number;
  serial: number;
  actorUid: string;
  seedFloor?: number;
}): Promise<StudentIdCounter | null> {
  const normalizedSection = normalizeSectionCodeForStudentId(params.sectionCode);
  const year = Math.floor(params.admissionYear);
  const serial = Math.floor(params.serial);
  if (!normalizedSection || !Number.isFinite(year) || year < 1950 || year > 2100) return null;
  if (!Number.isFinite(serial) || serial < 1) return null;

  const counterId = buildStudentIdCounterId(normalizedSection, year);
  const root = schoolRootPath(params.env, params.schoolId);
  const counterPath = `${root}/student_id_counters/${counterId}`;
  const counterRef = doc(db, `${root}/student_id_counters`, counterId);
  const seedFloor = Math.max(0, Math.floor(params.seedFloor ?? 0));

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      const now = new Date().toISOString();

      if (snap.exists()) {
        const existingData = snap.data() as StudentIdCounter;
        const currentLastSeq = Math.max(0, Math.floor(Number(existingData.lastSeq ?? 0)));
        if (serial > currentLastSeq) return existingData;
        const nextReleased = enqueueReleasedStudentSerial({
          existingReleased: existingData.releasedSerials,
          serial,
          currentLastSeq,
        });
        tx.update(
          counterRef,
          stripUndefined({
            releasedSerials: nextReleased,
            updatedAt: now,
            updatedByUid: params.actorUid,
          })
        );
        return {
          ...existingData,
          releasedSerials: nextReleased,
          updatedAt: now,
          updatedByUid: params.actorUid,
        };
      }

      if (seedFloor < serial) return null;
      const payload: StudentIdCounter = {
        id: counterId,
        schoolId: params.schoolId,
        sectionCode: normalizedSection,
        admissionYear: year,
        lastSeq: seedFloor,
        releasedSerials: [serial],
        updatedAt: now,
        updatedByUid: params.actorUid,
      };
      tx.set(counterRef, stripUndefined(payload));
      return payload;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, counterPath);
  }
}

/**
 * Explicitly loads the full school-wide students registry in deterministic cursor-paginated
 * chunks of 500 (ordered by documentId) for the Principal's Master Students Registry.
 * Supports live progress reporting and cooperative cancellation to protect Spark daily quota.
 */
export async function fetchAllSchoolStudentsPaged(params: {
  env: PlatformEnvironment;
  schoolId: string;
  pageSize?: number;
  maxDocs?: number;
  onProgress?: (loaded: number) => void;
  shouldCancel?: () => boolean;
}): Promise<{ students: Student[]; cancelled: boolean; truncated: boolean }> {
  const root = schoolRootPath(params.env, params.schoolId);
  const pageSize = Math.max(50, Math.min(500, Math.floor(params.pageSize ?? 500)));
  const maxDocs = Math.max(pageSize, Math.floor(params.maxDocs ?? 15000));
  const collected: Student[] = [];
  let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;
  let cancelled = false;
  let truncated = false;

  try {
    while (collected.length < maxDocs) {
      if (params.shouldCancel?.()) {
        cancelled = true;
        break;
      }
      const q: Query<DocumentData> = lastDoc
        ? query(
            collection(db, `${root}/students`),
            orderBy(documentId()),
            startAfter(lastDoc),
            limit(pageSize)
          )
        : query(
            collection(db, `${root}/students`),
            orderBy(documentId()),
            limit(pageSize)
          );
      const snap = await getDocs(q);
      if (snap.empty) break;
      for (const d of snap.docs) {
        collected.push(d.data() as Student);
      }
      lastDoc = snap.docs[snap.docs.length - 1];
      params.onProgress?.(collected.length);
      if (snap.docs.length < pageSize) break;
      if (collected.length >= maxDocs) {
        truncated = true;
        break;
      }
    }

    collected.sort((a, b) =>
      (a.fullName ?? '').trim().localeCompare((b.fullName ?? '').trim(), undefined, {
        sensitivity: 'base',
      })
    );
    return { students: collected, cancelled, truncated };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${root}/students`);
  }
}

export interface BulkPromotionExecutionResult {
  operationId: string;
  movedStudents: Student[];
  skippedAlreadyInDestinationIds: string[];
  failedStudents: Student[];
  batchesCompleted: number;
  batchesTotal: number;
  auditLogIds: string[];
  promotedAt: string;
  errorMessage?: string;
}

/**
 * Executes a recoverable, duplicate-safe bulk student promotion / class transfer in safe
 * 380-document Firestore writeBatches.
 * - Updates ONLY `classId`, `updatedAt`, `lastPromotedAt`, `lastPromotedByUid`.
 * - Never modifies permanent `studentNumber` or any historical admission metadata.
 * - Skips students already located in `destinationClassId` for safe retry.
 * - Writes immutable `audit_logs` records for completed operations and partial failures.
 */
export async function executeBulkStudentPromotion(params: {
  env: PlatformEnvironment;
  schoolId: string;
  sourceClassId: string;
  sourceClassName: string;
  destinationClassId: string;
  destinationClassName: string;
  studentsToMove: Student[];
  totalInSource: number;
  remainingInSource: number;
  actorUid: string;
  actorName: string;
  actorRole: string;
  reason?: string;
  operationId?: string;
  onProgress?: (progress: {
    batchesCompleted: number;
    batchesTotal: number;
    movedCount: number;
    totalToMove: number;
  }) => void;
}): Promise<BulkPromotionExecutionResult> {
  const root = schoolRootPath(params.env, params.schoolId);
  const operationId = params.operationId || makeUniqueId('promo');
  const promotedAt = new Date().toISOString();

  const deduped = new Map<string, Student>();
  for (const stu of params.studentsToMove) {
    if (stu?.id) deduped.set(stu.id, stu);
  }
  const uniqueStudents = Array.from(deduped.values());
  const skippedAlreadyInDestinationIds: string[] = [];
  const pendingStudents: Student[] = [];

  for (const stu of uniqueStudents) {
    if (stu.classId === params.destinationClassId) {
      skippedAlreadyInDestinationIds.push(stu.id);
    } else if (stu.classId === params.sourceClassId) {
      pendingStudents.push(stu);
    }
  }

  const chunks = partitionPromotionBatches(pendingStudents, 380);
  const movedStudents: Student[] = [];
  const failedStudents: Student[] = [];
  const auditLogIds: string[] = [];
  let batchesCompleted = 0;
  let errorMessage: string | undefined;

  const formatSampleNumbers = (list: Student[], cap = 12): string => {
    const slice = list.slice(0, cap).map((s) => s.studentNumber).join(', ');
    return list.length > cap ? `${slice} (+${list.length - cap} more)` : slice;
  };

  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    const batchAuditId = makeUniqueId('aud');
    const batch = writeBatch(db);

    for (const stu of chunk) {
      const ref = doc(db, `${root}/students`, stu.id);
      batch.update(
        ref,
        stripUndefined({
          classId: params.destinationClassId,
          updatedAt: promotedAt,
          lastPromotedAt: promotedAt,
          lastPromotedByUid: params.actorUid,
        })
      );
    }

    const batchAudit: AuditLogEntry = {
      id: batchAuditId,
      scope: 'school',
      environment: params.env,
      schoolId: params.schoolId,
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: params.actorRole,
      action:
        chunks.length > 1
          ? `Bulk Student Promotion (Batch ${i + 1}/${chunks.length})`
          : 'Bulk Student Promotion',
      targetType: 'student_promotion',
      targetId: operationId,
      previousValue: `${params.sourceClassName} (${params.totalInSource} total)`,
      newValue: `${params.destinationClassName} (${chunk.length} moved, ${params.remainingInSource} remaining in source)`,
      reason: `${params.reason?.trim() ? `${params.reason.trim()} — ` : ''}Students: ${formatSampleNumbers(chunk)}`,
      timestamp: promotedAt,
    };
    batch.set(doc(db, `${root}/audit_logs`, batchAuditId), stripUndefined(batchAudit));

    try {
      await batch.commit();
      batchesCompleted += 1;
      auditLogIds.push(batchAuditId);
      for (const stu of chunk) {
        movedStudents.push({
          ...stu,
          classId: params.destinationClassId,
          updatedAt: promotedAt,
          lastPromotedAt: promotedAt,
          lastPromotedByUid: params.actorUid,
        });
      }
      params.onProgress?.({
        batchesCompleted,
        batchesTotal: chunks.length,
        movedCount: movedStudents.length,
        totalToMove: pendingStudents.length,
      });
    } catch (error) {
      const rawMsg = error instanceof Error ? error.message : 'Batch commit failed.';
      errorMessage = rawMsg;
      for (let j = i; j < chunks.length; j += 1) {
        failedStudents.push(...chunks[j]);
      }
      // Best-effort immutable audit record documenting the partial failure for safe recovery.
      const failAuditId = makeUniqueId('aud');
      const failAudit: AuditLogEntry = {
        id: failAuditId,
        scope: 'school',
        environment: params.env,
        schoolId: params.schoolId,
        actorUid: params.actorUid,
        actorName: params.actorName,
        actorRole: params.actorRole,
        action: 'Bulk Student Promotion (Partial Failure)',
        targetType: 'student_promotion',
        targetId: operationId,
        previousValue: `${params.sourceClassName} -> ${params.destinationClassName}`,
        newValue: `${movedStudents.length} moved, ${failedStudents.length} pending retry (${batchesCompleted}/${chunks.length} batches)`,
        reason: `Error: ${rawMsg.slice(0, 220)}. Pending: ${formatSampleNumbers(failedStudents, 8)}`,
        timestamp: new Date().toISOString(),
      };
      try {
        await setDoc(doc(db, `${root}/audit_logs`, failAuditId), stripUndefined(failAudit));
        auditLogIds.push(failAuditId);
      } catch {
        // Ignore secondary audit failure if offline / permission denied
      }
      break;
    }
  }

  return {
    operationId,
    movedStudents,
    skippedAlreadyInDestinationIds,
    failedStudents,
    batchesCompleted,
    batchesTotal: chunks.length,
    auditLogIds,
    promotedAt,
    errorMessage,
  };
}

/**
 * On-demand class-scoped academic record loader (assessments, attendance records, and
 * role-appropriate report cards) so 5,000+ student schools stay well within Firestore quotas.
 * Uses strictly single-field `where('classId', '==', classId)` queries (no extra indexes).
 */
export async function fetchClassAcademicRecords(
  env: PlatformEnvironment,
  schoolId: string,
  options: {
    classId: string;
    termId?: string;
    canViewUnpublishedReportCards?: boolean;
  }
): Promise<{
  assessments: AssessmentRecord[];
  reportCards: ReportCardSnapshot[];
  attendanceRecords: AttendanceRecord[];
}> {
  const classId = options.classId.trim();
  if (!classId) {
    return { assessments: [], reportCards: [], attendanceRecords: [] };
  }
  const root = schoolRootPath(env, schoolId);
  const canViewAllReportCards = Boolean(options.canViewUnpublishedReportCards);
  try {
    const [assessSnap, attSnap, cardsSnap] = await Promise.all([
      getDocs(
        query(collection(db, `${root}/assessments`), where('classId', '==', classId), limit(2500))
      ).catch(() => null),
      getDocs(
        query(collection(db, `${root}/attendance_records`), where('classId', '==', classId), limit(2500))
      ).catch(() => null),
      canViewAllReportCards
        ? getDocs(
            query(collection(db, `${root}/report_cards`), where('classId', '==', classId), limit(1000))
          ).catch(() => null)
        : Promise.resolve(null),
    ]);
    const termFilter = options.termId?.trim();
    const assessments = assessSnap
      ? assessSnap.docs
          .map((d) => d.data() as AssessmentRecord)
          .filter((r) => !termFilter || r.termId === termFilter)
      : [];
    const reportCards = cardsSnap
      ? cardsSnap.docs
          .map((d) => d.data() as ReportCardSnapshot)
          .filter((r) => !termFilter || r.termId === termFilter)
      : [];
    const attendanceRecords = attSnap
      ? attSnap.docs.map((d) => d.data() as AttendanceRecord)
      : [];
    return { assessments, reportCards, attendanceRecords };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, root);
  }
}

export async function loadHistoricalTermRecords(
  env: PlatformEnvironment,
  schoolId: string,
  options?: {
    canViewUnpublishedReportCards?: boolean;
  }
): Promise<{
  assessments: AssessmentRecord[];
  reportCards: ReportCardSnapshot[];
}> {
  const root = schoolRootPath(env, schoolId);
  const canViewAllReportCards = Boolean(options?.canViewUnpublishedReportCards);
  try {
    const [assessSnap, cardsSnap] = await Promise.all([
      getDocs(query(collection(db, `${root}/assessments`), limit(1000))),
      getDocs(
        canViewAllReportCards
          ? query(collection(db, `${root}/report_cards`), limit(500))
          : query(collection(db, `${root}/report_cards`), where('status', '==', 'Published'), limit(500))
      ).catch(() => null),
    ]);
    return {
      assessments: assessSnap.docs.map((d) => d.data() as AssessmentRecord),
      reportCards: cardsSnap ? cardsSnap.docs.map((d) => d.data() as ReportCardSnapshot) : [],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, root);
  }
}

/**
 * Subscribes to targeted realtime Firestore updates for an active school workspace.
 * Keeps cross-user views (roles, suspensions, assignments, class subjects, results,
 * notifications, sessions/terms) synchronized in real time while bounding reads and
 * returning a single unsubscribe cleanup function for unmount/sign-out/school switch.
 */
export function subscribeToSchoolDataset(
  env: PlatformEnvironment,
  schoolId: string,
  callbacks: {
    onPatch: (patch: Partial<SchoolDataset>, meta: { fromCache: boolean }) => void;
    onDatasetUpdate?: (
      updater: (prev: SchoolDataset) => SchoolDataset,
      meta: { fromCache: boolean }
    ) => void;
    onSchoolDeleted?: () => void;
    onError?: (err: Error) => void;
    activeTermId?: string;
    canViewDraftTimetables?: boolean;
    canViewInvitations?: boolean;
    canViewUnpublishedReportCards?: boolean;
    canViewAllCorrections?: boolean;
    actorUid?: string;
    classMasterClassIds?: string[];
  }
): Unsubscribe {
  const root = schoolRootPath(env, schoolId);
  const unsubs: Unsubscribe[] = [];
  let active = true;

  const safeError = (err: unknown) => {
    if (!active) return;
    callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
  };

  // School root doc (suspension, active session/term, delegation toggle, profile)
  unsubs.push(
    onSnapshot(
      doc(db, root),
      (snap) => {
        if (!active) return;
        if (shouldTreatMissingDocAsDeleted({ fromCache: snap.metadata.fromCache, exists: snap.exists() })) {
          callbacks.onSchoolDeleted?.();
          return;
        }
        if (!snap.exists()) return;
        const school = snap.data() as School;
        callbacks.onPatch(
          {
            school: {
              ...school,
              configuredArms: Array.isArray(school.configuredArms)
                ? school.configuredArms
                : [...DEFAULT_CLASS_ARMS],
            },
          },
          { fromCache: snap.metadata.fromCache }
        );
      },
      safeError
    )
  );

  const watchSub = <T>(
    sub: string,
    lim: number,
    apply: (rows: T[]) => Partial<SchoolDataset>
  ) => {
    unsubs.push(
      onSnapshot(
        query(collection(db, `${root}/${sub}`), limit(lim)),
        (snap) => {
          if (!active) return;
          const rows = snap.docs.map((d) => d.data() as T);
          callbacks.onPatch(apply(rows), { fromCache: snap.metadata.fromCache });
        },
        safeError
      )
    );
  };

  // Critical real-time coordination listeners (7–9 targeted listeners per active tab):
  // 1) school root (suspension, active session/term, delegation toggle, branding)
  // 2) members (live role/permission/suspension enforcement)
  // 3) notifications (limit 100 — immediate alerts)
  // 4) class_workflows (limit 150 — verification/approval/publication state)
  // 5) role-scoped corrections (limit 100 per query)
  // 6) active-term assessments (single-field termId filter, limit 500; merges without wiping older terms)
  // 7) role/term-scoped report_cards (Exam Officer: activeTermId; others: Published only — limit 250)
  // Low-frequency/static collections (departments, arms, classes, subjects, sessions, terms,
  // configurations, students, attendance, schedules, timetables, invitations, audit_logs)
  // load on open, update optimistically on local saves, and sync via the Refresh button.
  watchSub<SchoolMember>('members', 100, (rows) => ({
    members: [...rows].sort((a, b) =>
      (a.displayName ?? '')
        .trim()
        .localeCompare((b.displayName ?? '').trim(), undefined, { sensitivity: 'base' })
    ),
  }));
  watchSub<AppNotification>('notifications', 100, (rows) => ({
    notifications: [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  }));
  watchSub<ClassWorkflowRecord>('class_workflows', 150, (classWorkflows) => ({
    classWorkflows,
  }));

  // Critical live academic workflow: active-term score entry, submission, return, verification & approval.
  const activeTermId = callbacks.activeTermId?.trim() || '';
  if (activeTermId && callbacks.onDatasetUpdate) {
    const assessmentsQuery = query(
      collection(db, `${root}/assessments`),
      where('termId', '==', activeTermId),
      limit(500)
    );
    unsubs.push(
      onSnapshot(
        assessmentsQuery,
        (snap) => {
          if (!active) return;
          const rows = snap.docs.map((d) => d.data() as AssessmentRecord);
          callbacks.onDatasetUpdate?.(
            (prev) => {
              const existingInTerm = prev.assessments.filter((r) => r.termId === activeTermId).length;
              if (
                !shouldApplySnapshotPatch({
                  fromCache: snap.metadata.fromCache,
                  incomingCount: rows.length,
                  existingCount: existingInTerm,
                })
              ) {
                return prev;
              }
              if (rows.length >= 500) {
                const byId = new Map(prev.assessments.map((r) => [r.id, r]));
                for (const incoming of rows) byId.set(incoming.id, incoming);
                return { ...prev, assessments: Array.from(byId.values()) };
              }
              return {
                ...prev,
                assessments: mergeScopedCollectionPatch({
                  existing: prev.assessments,
                  incoming: rows,
                  matchScope: (r) => r.termId === activeTermId,
                }),
              };
            },
            { fromCache: snap.metadata.fromCache }
          );
        },
        safeError
      )
    );
  } else {
    watchSub<AssessmentRecord>('assessments', 500, (assessments) => ({ assessments }));
  }

  // Critical live issuance workflow: role-scoped report cards (zero composite indexes).
  const canViewAllReportCards = Boolean(callbacks.canViewUnpublishedReportCards);
  if (canViewAllReportCards && activeTermId && callbacks.onDatasetUpdate) {
    const reportCardsQuery = query(
      collection(db, `${root}/report_cards`),
      where('termId', '==', activeTermId),
      limit(250)
    );
    unsubs.push(
      onSnapshot(
        reportCardsQuery,
        (snap) => {
          if (!active) return;
          const rows = snap.docs.map((d) => d.data() as ReportCardSnapshot);
          callbacks.onDatasetUpdate?.(
            (prev) => {
              const existingInTerm = prev.reportCards.filter((r) => r.termId === activeTermId).length;
              if (
                !shouldApplySnapshotPatch({
                  fromCache: snap.metadata.fromCache,
                  incomingCount: rows.length,
                  existingCount: existingInTerm,
                })
              ) {
                return prev;
              }
              if (rows.length >= 250) {
                const byId = new Map(prev.reportCards.map((r) => [r.id, r]));
                for (const incoming of rows) byId.set(incoming.id, incoming);
                return { ...prev, reportCards: Array.from(byId.values()) };
              }
              return {
                ...prev,
                reportCards: mergeScopedCollectionPatch({
                  existing: prev.reportCards,
                  incoming: rows,
                  matchScope: (r) => r.termId === activeTermId,
                }),
              };
            },
            { fromCache: snap.metadata.fromCache }
          );
        },
        safeError
      )
    );
  } else {
    const reportCardsQuery = canViewAllReportCards
      ? query(collection(db, `${root}/report_cards`), limit(250))
      : query(collection(db, `${root}/report_cards`), where('status', '==', 'Published'), limit(250));
    unsubs.push(
      onSnapshot(
        reportCardsQuery,
        (snap) => {
          if (!active) return;
          const reportCards = snap.docs.map((d) => d.data() as ReportCardSnapshot);
          if (reportCards.length >= 250 && callbacks.onDatasetUpdate) {
            callbacks.onDatasetUpdate(
              (prev) => {
                const byId = new Map(prev.reportCards.map((r) => [r.id, r]));
                for (const incoming of reportCards) byId.set(incoming.id, incoming);
                return { ...prev, reportCards: Array.from(byId.values()) };
              },
              { fromCache: snap.metadata.fromCache }
            );
            return;
          }
          callbacks.onPatch({ reportCards }, { fromCache: snap.metadata.fromCache });
        },
        safeError
      )
    );
  }
  // Scoped corrections listeners mirror Firestore privacy rules (single-field where clauses).
  if (callbacks.canViewAllCorrections) {
    watchSub<ResultCorrectionRequest>('corrections', 100, (corrections) => ({
      corrections: [...corrections].sort((a, b) =>
        (b.requestedAt ?? '').localeCompare(a.requestedAt ?? '')
      ),
    }));
  } else if (callbacks.actorUid) {
    const bucket = {
      requested: new Map<string, ResultCorrectionRequest>(),
      responsible: new Map<string, ResultCorrectionRequest>(),
      classes: new Map<string, ResultCorrectionRequest>(),
    };
    const emitMerged = (fromCache: boolean) => {
      const merged = new Map<string, ResultCorrectionRequest>();
      for (const m of [bucket.requested, bucket.responsible, bucket.classes]) {
        for (const [k, v] of m) merged.set(k, v);
      }
      const corrections = Array.from(merged.values()).sort((a, b) =>
        (b.requestedAt ?? '').localeCompare(a.requestedAt ?? '')
      );
      callbacks.onPatch({ corrections }, { fromCache });
    };
    const watchCorr = (
      q: ReturnType<typeof query>,
      target: Map<string, ResultCorrectionRequest>
    ) => {
      unsubs.push(
        onSnapshot(
          q,
          (snap) => {
            if (!active) return;
            target.clear();
            for (const d of snap.docs) {
              const row = d.data() as ResultCorrectionRequest;
              target.set(row.id, row);
            }
            emitMerged(snap.metadata.fromCache);
          },
          safeError
        )
      );
    };
    watchCorr(
      query(collection(db, `${root}/corrections`), where('requestedByUid', '==', callbacks.actorUid), limit(100)),
      bucket.requested
    );
    watchCorr(
      query(collection(db, `${root}/corrections`), where('responsibleTeacherUid', '==', callbacks.actorUid), limit(100)),
      bucket.responsible
    );
    const cmIds = (callbacks.classMasterClassIds ?? []).slice(0, 10);
    if (cmIds.length > 0) {
      watchCorr(
        query(collection(db, `${root}/corrections`), where('classId', 'in', cmIds), limit(100)),
        bucket.classes
      );
    }
  }

  return () => {
    active = false;
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // Ignore teardown errors
      }
    });
  };
}

export async function provisionNewSchool(params: {
  env: PlatformEnvironment;
  ownerUid: string;
  ownerName: string;
  ownerEmail: string;
  name: string;
  code: string;
  address: string;
  contactEmail: string;
  contactPhone: string;
  motto?: string;
  isCommonStaffOnboarding?: boolean;
}): Promise<SchoolDataset> {
  const now = new Date().toISOString();
  const schoolId = makeUniqueId('sch');
  const sessionId = makeUniqueId('ses');
  const termId = makeUniqueId('trm');
  const root = schoolRootPath('live', schoolId);

  const school: School = {
    id: schoolId,
    name: params.name.trim(),
    code: params.code.trim().toUpperCase(),
    address: params.address.trim(),
    contactEmail: params.contactEmail.trim(),
    contactPhone: params.contactPhone.trim(),
    motto: params.motto?.trim() || '',
    configuredArms: [...DEFAULT_CLASS_ARMS],
    environment: 'live',
    status: 'Active',
    activeSessionId: sessionId,
    activeTermId: termId,
    ownerUid: params.ownerUid,
    createdAt: now,
    updatedAt: now,
  };

  const isCommon = Boolean(params.isCommonStaffOnboarding);
  const member: SchoolMember = {
    uid: params.ownerUid,
    schoolId,
    displayName: params.ownerName.trim(),
    staffId: `${school.code.slice(0, 6)}-REG-001`,
    email: params.ownerEmail,
    emailVerified: true,
    roleLabel: isCommon ? 'Temporary Common Staff (Onboarding)' : 'Approved Principal',
    roleTemplates: ['principal'],
    permissions: isCommon
      ? [
          'manage_school_profile',
          'manage_teachers',
          'manage_departments',
          'manage_classes_subjects',
          'manage_sessions_terms',
          'view_audit_logs',
        ]
      : ROLE_TEMPLATE_PERMISSIONS.principal,
    assignedClassIds: [],
    assignedSubjectAssignments: [],
    classMasterClassIds: [],
    status: 'Active',
    activationMethod: 'google',
    isInitialRegistrant: true,
    isApprovedPrincipal: !isCommon,
    isCommonStaff: isCommon,
    createdAt: now,
    updatedAt: now,
  };

  const session: AcademicSession = {
    id: sessionId,
    schoolId,
    name: '2025/2026 Academic Session',
    startDate: '2025-09-08',
    endDate: '',
    isActive: true,
    isClosed: false,
    createdAt: now,
  };

  const term: AcademicTerm = {
    id: termId,
    schoolId,
    sessionId,
    name: 'First Term',
    startDate: '2025-09-08',
    endDate: '2025-12-12',
    nextTermResumptionDate: '2026-01-12',
    isActive: true,
    isClosed: false,
    createdAt: now,
  };

  const departments: Department[] = DEFAULT_DEPARTMENT_TEMPLATES.map((tpl) => ({
    id: makeUniqueId('dep'),
    schoolId,
    code: tpl.code,
    name: tpl.name,
    description: tpl.description,
    createdAt: now,
  }));

  const assessmentCfg: AssessmentConfig = {
    id: 'cfg_default',
    schoolId,
    scope: 'school_default',
    maxCa1: 20,
    maxCa2: 20,
    maxExam: 60,
    label: 'Standard 20 / 20 / 60',
    updatedAt: now,
    updatedBy: params.ownerName,
  };

  const gradingCfg: GradingConfig = {
    id: 'grd_default',
    schoolId,
    name: 'Standard Academic Scale',
    bands: DEFAULT_GRADE_BANDS,
    updatedAt: now,
    updatedBy: params.ownerName,
  };

  const remarkCfg: RemarkConfig = {
    id: 'rmk_default',
    schoolId,
    name: 'Overall Average Remarks',
    bands: DEFAULT_REMARK_BANDS,
    updatedAt: now,
    updatedBy: params.ownerName,
  };

  const auditEntry: AuditLogEntry = {
    id: makeUniqueId('aud'),
    scope: 'school',
    environment: params.env,
    schoolId,
    actorUid: params.ownerUid,
    actorName: params.ownerName,
    action: isCommon ? 'School Provisioned (Temporary Common Staff Onboarding)' : 'School Provisioned',
    targetType: 'school',
    targetId: schoolId,
    newValue: school.name,
    timestamp: now,
  };

  try {
    await setDoc(doc(db, root), stripUndefined(school));
    await setDoc(doc(db, `${root}/members`, member.uid), stripUndefined(member));
    const batch = writeBatch(db);
    batch.set(doc(db, `${root}/sessions`, session.id), stripUndefined(session));
    batch.set(doc(db, `${root}/terms`, term.id), stripUndefined(term));
    departments.forEach((d) => batch.set(doc(db, `${root}/departments`, d.id), stripUndefined(d)));
    batch.set(doc(db, `${root}/assessment_configs`, assessmentCfg.id), stripUndefined(assessmentCfg));
    batch.set(doc(db, `${root}/grading_configs`, gradingCfg.id), stripUndefined(gradingCfg));
    batch.set(doc(db, `${root}/remark_configs`, remarkCfg.id), stripUndefined(remarkCfg));
    batch.set(doc(db, `${root}/audit_logs`, auditEntry.id), stripUndefined(auditEntry));
    if (!isCommon) {
      batch.set(doc(db, 'user_school_links', params.ownerUid), {
        uid: params.ownerUid,
        schoolId,
        environment: 'live',
        schoolName: school.name,
        updatedAt: now,
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, root);
  }

  return {
    school,
    members: [member],
    invitations: [],
    sessions: [session],
    terms: [term],
    departments,
    arms: [],
    classes: [],
    subjects: [],
    subjectAssignments: [],
    students: [],
    examSchedules: [],
    timetableConfigs: [],
    timetables: [],
    notifications: [],
    assessmentConfigs: [assessmentCfg],
    gradingConfigs: [gradingCfg],
    remarkConfigs: [remarkCfg],
    assessments: [],
    reportCards: [],
    corrections: [],
    signatures: [],
    auditLogs: [auditEntry],
    attendanceRegisters: [],
    attendanceRecords: [],
    classWorkflows: [],
  };
}

export async function persistSchoolDoc<T extends { id?: string; uid?: string }>(
  env: PlatformEnvironment,
  schoolId: string,
  subCollection: string,
  data: T
): Promise<void> {
  const docId = data.id ?? data.uid;
  if (!docId) throw new Error('Document must have an id or uid.');
  const path = `${schoolRootPath(env, schoolId)}/${subCollection}/${docId}`;
  try {
    await setDoc(
      doc(db, `${schoolRootPath(env, schoolId)}/${subCollection}`, docId),
      stripUndefined(data)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function persistSchoolDocsBatch(
  env: PlatformEnvironment,
  schoolId: string,
  ops: Array<{
    sub: string;
    doc: { id?: string; uid?: string };
    patch?: Record<string, unknown>;
  }>,
  options?: {
    onProgress?: (done: number, total: number) => void;
  }
): Promise<void> {
  if (ops.length === 0) return;
  const root = schoolRootPath(env, schoolId);
  const CHUNK_SIZE = 400;
  let activePath = root;
  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      if (chunk.length === 1) {
        const only = chunk[0];
        const onlyId = only.doc.id ?? only.doc.uid ?? 'unknown';
        activePath = `${root}/${only.sub}/${onlyId}`;
      } else {
        const subs = Array.from(new Set(chunk.map((op) => op.sub))).join(',');
        activePath = `${root}/[${subs}]`;
      }
      const batch = writeBatch(db);
      for (const op of chunk) {
        const docId = op.doc.id ?? op.doc.uid;
        if (!docId) {
          throw new Error(`Document in ${op.sub} must have an id or uid.`);
        }
        const ref = doc(db, `${root}/${op.sub}`, docId);
        if (op.patch) {
          batch.update(ref, stripUndefined(op.patch));
        } else {
          batch.set(ref, stripUndefined(op.doc));
        }
      }
      await batch.commit();
      options?.onProgress?.(Math.min(ops.length, i + chunk.length), ops.length);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, activePath);
  }
}

export async function deleteSchoolDoc(
  env: PlatformEnvironment,
  schoolId: string,
  subCollection: string,
  docId: string
): Promise<void> {
  const path = `${schoolRootPath(env, schoolId)}/${subCollection}/${docId}`;
  try {
    await deleteDoc(doc(db, `${schoolRootPath(env, schoolId)}/${subCollection}`, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateSchoolRoot(
  env: PlatformEnvironment,
  schoolId: string,
  patch: Partial<School>
): Promise<void> {
  const path = schoolRootPath(env, schoolId);
  try {
    await updateDoc(
      doc(db, path),
      stripUndefined({ ...patch, updatedAt: new Date().toISOString() })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
