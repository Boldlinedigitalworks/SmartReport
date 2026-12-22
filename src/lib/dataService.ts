import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import type {
  AcademicArm,
  AcademicSession,
  AcademicTerm,
  AppNotification,
  AssessmentConfig,
  AssessmentRecord,
  AuditLogEntry,
  Department,
  ExamScheduleItem,
  GradingConfig,
  PlatformEnvironment,
  PlatformSettings,
  RemarkConfig,
  ReportCardSnapshot,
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
  Subject,
  SubjectTeacherAssignment,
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
import { ROLE_TEMPLATE_PERMISSIONS } from '../utils/permissions';
import { buildTargetedNotification } from '../utils/notifications';
import { makeUniqueId, sha256Hex } from '../utils/security';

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

export async function fetchPlatformSettings(): Promise<PlatformSettings> {
  try {
    const snap = await getDoc(doc(db, 'platform', 'settings'));
    if (snap.exists()) {
      return mergePlatformSettingsDefaults(snap.data() as Partial<PlatformSettings>);
    }
    return buildDefaultPlatformSettings('System Default');
  } catch (error) {
    console.warn('Unable to read platform/settings from server; using safe closed defaults.', error);
    return buildDefaultPlatformSettings('System Default');
  }
}

export async function savePlatformSettings(settings: PlatformSettings): Promise<void> {
  const path = 'platform/settings';
  try {
    await setDoc(doc(db, 'platform', 'settings'), stripUndefined(settings));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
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
    const snap = await getDoc(doc(db, 'user_school_links', uid));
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
  const snap = await getDoc(doc(db, 'staff_id_index', hash));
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
    await setDoc(doc(db, 'school_registrations', req.id), req);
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
    await updateDoc(doc(db, 'school_registrations', id), patch);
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
    await setDoc(doc(db, 'staff_invitations', invitation.tokenHash), record);
    if (invitation.activationCodeHash) {
      await setDoc(doc(db, 'activation_codes', invitation.activationCodeHash), {
        codeHash: invitation.activationCodeHash,
        tokenHash: invitation.tokenHash,
        schoolId: school.id,
        environment: school.environment,
        status: invitation.status,
        expiresAt: invitation.expiresAt,
        createdAt: invitation.createdAt,
      });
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

  // Re-verify live invitation status immediately prior to redemption (strict single-use)
  const latestInvSnap = await getDoc(doc(db, 'staff_invitations', record.tokenHash));
  if (!latestInvSnap.exists()) {
    throw new Error('INVITATION_NOT_FOUND');
  }
  const latestInv = latestInvSnap.data() as StaffInvitationPublicRecord;
  if (latestInv.status === 'Used') {
    throw new Error('INVITATION_USED');
  }
  if (latestInv.status === 'Revoked') {
    throw new Error('INVITATION_REVOKED');
  }
  if (latestInv.status !== 'Pending') {
    throw new Error('INVITATION_INVALID');
  }
  if (new Date(latestInv.expiresAt).getTime() < Date.now()) {
    throw new Error('INVITATION_EXPIRED');
  }

  const member: SchoolMember = {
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
    isApprovedPrincipal: Boolean(latestInv.isPrincipalTakeover || latestInv.roleTemplates.includes('principal')),
    isInitialRegistrant: false,
    isCommonStaff: false,
    passwordSetupRequired,
    ...(passwordSetupRequired ? {} : { passwordSetupCompletedAt: now }),
    createdAt: now,
    updatedAt: now,
  };

  try {
    // 1. Create active member record using verified invitation pointer
    await setDoc(doc(db, `${root}/members`, uid), stripUndefined(member));

    // 2. Link authenticated user to school
    await setDoc(doc(db, 'user_school_links', uid), {
      uid,
      schoolId: latestInv.schoolId,
      environment: latestInv.environment,
      schoolName: latestInv.schoolName,
      updatedAt: now,
    });

    // 3. Index Staff ID -> auth email for central Staff ID login
    await upsertStaffIdIndex({
      staffId: latestInv.staffId,
      authEmail,
      schoolId: latestInv.schoolId,
      environment: latestInv.environment,
      uid,
    });

    // 4. Permanently mark public & school invitations Used
    await updateDoc(doc(db, 'staff_invitations', latestInv.tokenHash), {
      status: 'Used',
      usedAt: now,
      usedByUid: uid,
    });
    if (latestInv.activationCodeHash) {
      await updateDoc(doc(db, 'activation_codes', latestInv.activationCodeHash), {
        status: 'Used',
      });
    }
    await updateDoc(doc(db, `${root}/invitations`, latestInv.inviteId), {
      status: 'Used',
      usedAt: now,
      usedByUid: uid,
    }).catch(() => {});

    // 5. Principal takeover: automatically revoke temporary Common Staff account(s)
    if (latestInv.isPrincipalTakeover) {
      const membersSnap = await getDocs(query(collection(db, `${root}/members`), limit(100)));
      for (const mDoc of membersSnap.docs) {
        const m = mDoc.data() as SchoolMember;
        if (m.uid !== uid && (m.isCommonStaff || m.isInitialRegistrant)) {
          await updateDoc(doc(db, `${root}/members`, m.uid), {
            status: 'Suspended',
            permissions: [],
            revokedAt: now,
            revokedReason: `Automatically revoked upon approved Principal (${member.displayName} / ${member.staffId}) takeover.`,
            updatedAt: now,
          });
          const takeoverAudId = makeUniqueId('aud');
          await setDoc(doc(db, `${root}/audit_logs`, takeoverAudId), {
            id: takeoverAudId,
            scope: 'school',
            environment: latestInv.environment,
            schoolId: latestInv.schoolId,
            actorUid: uid,
            actorName: member.displayName,
            action: 'Common Staff Account Revoked on Principal Takeover',
            targetType: 'member',
            targetId: m.uid,
            previousValue: m.roleLabel,
            newValue: 'Suspended (permissions cleared)',
            timestamp: now,
          });
        }
      }
    }

    // 6. Audit log & Principal notification
    const activationAudId = makeUniqueId('aud');
    await setDoc(doc(db, `${root}/audit_logs`, activationAudId), {
      id: activationAudId,
      scope: 'school',
      environment: latestInv.environment,
      schoolId: latestInv.schoolId,
      actorUid: uid,
      actorName: member.displayName,
      action: latestInv.isPrincipalTakeover ? 'Approved Principal Activated' : 'Staff Account Activated',
      targetType: 'member',
      targetId: uid,
      newValue: `${member.staffId} (${member.roleLabel})`,
      timestamp: now,
    });

    const activationNtf = buildTargetedNotification({
      id: makeUniqueId('ntf'),
      schoolId: latestInv.schoolId,
      title: latestInv.isPrincipalTakeover ? 'Approved Principal Activated' : 'New Staff Account Activated',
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
    await setDoc(doc(db, `${root}/notifications`, activationNtf.id), activationNtf);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, root);
  }

  return member;
}

export async function loadSchoolDataset(
  env: PlatformEnvironment,
  schoolId: string,
  options?: {
    actorUid?: string;
    isPlatformOwner?: boolean;
    canViewDraftTimetables?: boolean;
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

    const [
      members,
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
    ] = await Promise.all([
      loadSub<SchoolMember>('members', 100),
      loadSub<TeacherInvitation>('invitations', 100).catch(() => []),
      loadSub<AcademicSession>('sessions', 30),
      loadSub<AcademicTerm>('terms', 60),
      loadSub<Department>('departments', 50).catch(() => []),
      loadSub<AcademicArm>('arms', 60).catch(() => []),
      loadSub<SchoolClass>('classes', 100),
      loadSub<Subject>('subjects', 100),
      loadSub<SubjectTeacherAssignment>('subject_assignments', 250).catch(() => []),
      loadSub<Student>('students', 250),
      loadSub<ExamScheduleItem>('exam_schedules', 150).catch(() => []),
      loadSub<TimetableConfig>('timetable_configs', 30).catch(() => []),
      loadSub<AppNotification>('notifications', 150).catch(() => []),
      loadSub<AssessmentConfig>('assessment_configs', 50),
      loadSub<GradingConfig>('grading_configs', 20),
      loadSub<RemarkConfig>('remark_configs', 20),
      loadSub<AssessmentRecord>('assessments', 500),
      loadSub<ReportCardSnapshot>('report_cards', 250),
      loadSub<ResultCorrectionRequest>('corrections', 100),
      loadSub<SignatureVersion>('signatures', 20),
      loadSub<AuditLogEntry>('audit_logs', 100).catch(() => []),
    ]);

    const actorMember = options?.actorUid
      ? members.find((m) => m.uid === options.actorUid)
      : undefined;
    const canViewAllTimetables =
      options?.canViewDraftTimetables ??
      Boolean(
        options?.isPlatformOwner ||
          (actorMember &&
            (actorMember.permissions?.includes('manage_timetable') ||
              actorMember.permissions?.includes('manage_school_profile')))
      );

    // Non-Principal roles may ONLY list Published timetables per Firestore rules.
    const timetables = await (async (): Promise<TimetableRecord[]> => {
      const subPath = `${root}/timetables`;
      const q = canViewAllTimetables
        ? query(collection(db, subPath), limit(50))
        : query(collection(db, subPath), where('status', '==', 'Published'), limit(50));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as TimetableRecord);
    })().catch(() => [] as TimetableRecord[]);

    timetables.sort((a, b) => b.versionNumber - a.versionNumber);
    auditLogs.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    notifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    members.sort((a, b) =>
      (a.displayName ?? '').trim().localeCompare((b.displayName ?? '').trim(), undefined, { sensitivity: 'base' })
    );
    students.sort((a, b) =>
      (a.fullName ?? '').trim().localeCompare((b.fullName ?? '').trim(), undefined, { sensitivity: 'base' })
    );

    const arms: AcademicArm[] =
      armsRaw.length > 0
        ? armsRaw
        : (school.configuredArms?.length ? school.configuredArms : DEFAULT_CLASS_ARMS).map((label) => ({
            id: `arm_${label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
            schoolId: school.id,
            name: label.trim(),
            code: label.trim().toUpperCase().replace(/\s+/g, ''),
            isActive: true,
            createdAt: school.createdAt,
          }));

    return {
      school: {
        ...school,
        configuredArms: school.configuredArms?.length ? school.configuredArms : [...DEFAULT_CLASS_ARMS],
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
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, root);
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
    onPatch: (patch: Partial<SchoolDataset>) => void;
    onSchoolDeleted?: () => void;
    onError?: (err: Error) => void;
    canViewDraftTimetables?: boolean;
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
        if (!snap.exists()) {
          callbacks.onSchoolDeleted?.();
          return;
        }
        const school = snap.data() as School;
        callbacks.onPatch({
          school: {
            ...school,
            configuredArms: school.configuredArms?.length
              ? school.configuredArms
              : [...DEFAULT_CLASS_ARMS],
          },
        });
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
          callbacks.onPatch(apply(rows));
        },
        safeError
      )
    );
  };

  watchSub<SchoolMember>('members', 100, (rows) => ({
    members: [...rows].sort((a, b) =>
      (a.displayName ?? '')
        .trim()
        .localeCompare((b.displayName ?? '').trim(), undefined, { sensitivity: 'base' })
    ),
  }));
  watchSub<Department>('departments', 50, (departments) => ({ departments }));
  watchSub<AcademicArm>('arms', 60, (arms) => (arms.length > 0 ? { arms } : {}));
  watchSub<SchoolClass>('classes', 100, (classes) => ({ classes }));
  watchSub<Subject>('subjects', 100, (subjects) => ({ subjects }));
  watchSub<SubjectTeacherAssignment>('subject_assignments', 250, (subjectAssignments) => ({
    subjectAssignments,
  }));
  watchSub<AcademicSession>('sessions', 30, (sessions) => ({ sessions }));
  watchSub<AcademicTerm>('terms', 60, (terms) => ({ terms }));
  watchSub<AppNotification>('notifications', 150, (rows) => ({
    notifications: [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  }));
  watchSub<AssessmentRecord>('assessments', 500, (assessments) => ({ assessments }));
  watchSub<ResultCorrectionRequest>('corrections', 100, (corrections) => ({ corrections }));
  watchSub<ReportCardSnapshot>('report_cards', 250, (reportCards) => ({ reportCards }));
  watchSub<Student>('students', 250, (rows) => ({
    students: [...rows].sort((a, b) =>
      (a.fullName ?? '')
        .trim()
        .localeCompare((b.fullName ?? '').trim(), undefined, { sensitivity: 'base' })
    ),
  }));
  watchSub<TeacherInvitation>('invitations', 100, (invitations) => ({ invitations }));
  watchSub<ExamScheduleItem>('exam_schedules', 150, (examSchedules) => ({ examSchedules }));
  watchSub<TimetableConfig>('timetable_configs', 30, (timetableConfigs) => ({ timetableConfigs }));

  // Scoped listener: non-Principal roles MUST filter Published timetables only.
  const canViewAllTimetables = Boolean(callbacks.canViewDraftTimetables);
  const timetablesQuery = canViewAllTimetables
    ? query(collection(db, `${root}/timetables`), limit(50))
    : query(collection(db, `${root}/timetables`), where('status', '==', 'Published'), limit(50));
  unsubs.push(
    onSnapshot(
      timetablesQuery,
      (snap) => {
        if (!active) return;
        const rows = snap.docs
          .map((d) => d.data() as TimetableRecord)
          .sort((a, b) => b.versionNumber - a.versionNumber);
        callbacks.onPatch({ timetables: rows });
      },
      safeError
    )
  );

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
  const schoolId = makeUniqueId(params.env === 'testing' ? 'test_sch' : 'sch');
  const sessionId = makeUniqueId('ses');
  const termId = makeUniqueId('trm');
  const root = schoolRootPath(params.env, schoolId);

  const school: School = {
    id: schoolId,
    name: params.name.trim(),
    code: params.code.trim().toUpperCase(),
    address: params.address.trim(),
    contactEmail: params.contactEmail.trim(),
    contactPhone: params.contactPhone.trim(),
    motto: params.motto?.trim() || '',
    configuredArms: [...DEFAULT_CLASS_ARMS],
    environment: params.env,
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
    await setDoc(doc(db, root), school);
    await setDoc(doc(db, `${root}/members`, member.uid), member);
    const batch = writeBatch(db);
    batch.set(doc(db, `${root}/sessions`, session.id), session);
    batch.set(doc(db, `${root}/terms`, term.id), term);
    departments.forEach((d) => batch.set(doc(db, `${root}/departments`, d.id), d));
    batch.set(doc(db, `${root}/assessment_configs`, assessmentCfg.id), assessmentCfg);
    batch.set(doc(db, `${root}/grading_configs`, gradingCfg.id), gradingCfg);
    batch.set(doc(db, `${root}/remark_configs`, remarkCfg.id), remarkCfg);
    batch.set(doc(db, `${root}/audit_logs`, auditEntry.id), auditEntry);
    if (params.env === 'live' && !isCommon) {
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

export async function resetTestingSchool(schoolId: string): Promise<void> {
  const root = schoolRootPath('testing', schoolId);
  const subs = [
    'members',
    'invitations',
    'sessions',
    'terms',
    'departments',
    'arms',
    'classes',
    'subjects',
    'subject_assignments',
    'students',
    'exam_schedules',
    'timetable_configs',
    'timetables',
    'notifications',
    'assessment_configs',
    'grading_configs',
    'remark_configs',
    'assessments',
    'report_cards',
    'corrections',
    'signatures',
    'audit_logs',
  ];
  try {
    for (const sub of subs) {
      let hasMore = true;
      while (hasMore) {
        const snap = await getDocs(query(collection(db, `${root}/${sub}`), limit(250)));
        if (snap.empty) {
          hasMore = false;
        } else {
          const batch = writeBatch(db);
          snap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          hasMore = snap.size === 250;
        }
      }
    }
    await deleteDoc(doc(db, root));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, root);
  }
}
