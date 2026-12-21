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
import { generateNextStudentIds } from '../utils/academicEngine';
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
}): Promise<SchoolMember> {
  const { record, uid, authEmail, optionalDisplayEmail, phone, activationMethod } = params;
  const now = new Date().toISOString();
  const root = schoolRootPath(record.environment, record.schoolId);

  const member: SchoolMember = {
    uid,
    schoolId: record.schoolId,
    displayName: record.teacherName,
    staffId: record.staffId,
    phone: phone?.trim() || '',
    email: optionalDisplayEmail?.trim() || '',
    emailVerified: false,
    roleLabel: record.roleLabel,
    roleTemplates: record.roleTemplates.length ? record.roleTemplates : ['subject_teacher'],
    permissions: record.permissions,
    assignedClassIds: [...new Set(record.assignedSubjectAssignments.map((a) => a.classId))],
    assignedSubjectAssignments: record.assignedSubjectAssignments,
    classMasterClassIds: record.classMasterClassIds,
    status: 'Active',
    activationMethod,
    isApprovedPrincipal: Boolean(record.isPrincipalTakeover || record.roleTemplates.includes('principal')),
    isInitialRegistrant: false,
    isCommonStaff: false,
    createdAt: now,
    updatedAt: now,
  };

  try {
    // 1. Create active member record using verified invitation pointer
    await setDoc(doc(db, `${root}/members`, uid), member);

    // 2. Link authenticated user to school
    await setDoc(doc(db, 'user_school_links', uid), {
      uid,
      schoolId: record.schoolId,
      environment: record.environment,
      schoolName: record.schoolName,
      updatedAt: now,
    });

    // 3. Index Staff ID -> auth email for central Staff ID login
    await upsertStaffIdIndex({
      staffId: record.staffId,
      authEmail,
      schoolId: record.schoolId,
      environment: record.environment,
      uid,
    });

    // 4. Mark public & school invitations Used
    await updateDoc(doc(db, 'staff_invitations', record.tokenHash), {
      status: 'Used',
      usedAt: now,
      usedByUid: uid,
    });
    if (record.activationCodeHash) {
      await updateDoc(doc(db, 'activation_codes', record.activationCodeHash), {
        status: 'Used',
      });
    }
    await updateDoc(doc(db, `${root}/invitations`, record.inviteId), {
      status: 'Used',
      usedAt: now,
      usedByUid: uid,
    }).catch(() => {});

    // 5. Principal takeover: automatically revoke temporary Common Staff account(s)
    if (record.isPrincipalTakeover) {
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
          await setDoc(doc(db, `${root}/audit_logs`, makeUniqueId('aud')), {
            id: makeUniqueId('aud'),
            scope: 'school',
            environment: record.environment,
            schoolId: record.schoolId,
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
    await setDoc(doc(db, `${root}/audit_logs`, makeUniqueId('aud')), {
      id: makeUniqueId('aud'),
      scope: 'school',
      environment: record.environment,
      schoolId: record.schoolId,
      actorUid: uid,
      actorName: member.displayName,
      action: record.isPrincipalTakeover ? 'Approved Principal Activated' : 'Staff Account Activated',
      targetType: 'member',
      targetId: uid,
      newValue: `${member.staffId} (${member.roleLabel})`,
      timestamp: now,
    });

    const activationNtf = buildTargetedNotification({
      id: makeUniqueId('ntf'),
      schoolId: record.schoolId,
      title: record.isPrincipalTakeover ? 'Approved Principal Activated' : 'New Staff Account Activated',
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

const DEMO_UNASSIGNED_STAFF_PROFILES = [
  { uid: 'demo_staff_01', displayName: 'Isyaku Ibrahim Tofa', staffId: 'KMGC-STF-001', phone: '0813 555 0104' },
  { uid: 'demo_staff_02', displayName: 'Fatima Garba Lawal', staffId: 'KMGC-STF-002', phone: '0806 555 0105' },
  { uid: 'demo_staff_03', displayName: 'Chukwuemeka Okafor', staffId: 'KMGC-STF-003', phone: '0803 555 0106' },
  { uid: 'demo_staff_04', displayName: 'Aisha Abubakar Sani', staffId: 'KMGC-STF-004', phone: '0809 555 0107' },
  { uid: 'demo_staff_05', displayName: 'Umar Farouk Danjuma', staffId: 'KMGC-STF-005', phone: '0812 555 0108' },
  { uid: 'demo_staff_06', displayName: 'Ngozi Blessing Eze', staffId: 'KMGC-STF-006', phone: '0805 555 0109' },
  { uid: 'demo_staff_07', displayName: 'Bello Haliru Katsina', staffId: 'KMGC-STF-007', phone: '0807 555 0110' },
  { uid: 'demo_staff_08', displayName: 'Zainab Musa Dutse', staffId: 'KMGC-STF-008', phone: '0814 555 0111' },
  { uid: 'demo_staff_09', displayName: 'Tunde Adeyemi Balogun', staffId: 'KMGC-STF-009', phone: '0816 555 0112' },
  { uid: 'demo_staff_10', displayName: 'Hadiza Suleiman Gumel', staffId: 'KMGC-STF-010', phone: '0818 555 0113' },
] as const;

const DEMO_STUDENT_ROSTER_POOL: Array<{ fullName: string; gender: 'Male' | 'Female' }> = [
  { fullName: 'Abubakar Ibrahim Danladi', gender: 'Male' },
  { fullName: 'Hauwa Sani Mohammed', gender: 'Female' },
  { fullName: 'Zainab Usman Abdullahi', gender: 'Female' },
  { fullName: 'Mustapha Bello Yakubu', gender: 'Male' },
  { fullName: 'Sadiq Aliyu Kurfi', gender: 'Male' },
  { fullName: 'Khadija Musa Idris', gender: 'Female' },
  { fullName: 'Bashir Lawan Gambo', gender: 'Male' },
  { fullName: 'Maryam Kabir Shehu', gender: 'Female' },
  { fullName: 'Yusuf Tijjani Haruna', gender: 'Male' },
  { fullName: 'Rukayya Haliru Bala', gender: 'Female' },
  { fullName: 'Ibrahim Nura Sale', gender: 'Male' },
  { fullName: 'Halima Garba Datti', gender: 'Female' },
  { fullName: 'Usman Suleiman Adamu', gender: 'Male' },
  { fullName: 'Safiya Rabiu Tanko', gender: 'Female' },
  { fullName: 'Aminu Dauda Maikudi', gender: 'Male' },
];

export function buildDemoTestingSchoolDataset(ownerUid: string, ownerName: string, ownerEmail: string): SchoolDataset {
  const now = new Date().toISOString();
  const schoolId = 'test_sch_kano_demo';
  const sessionId = 'ses_test_2025';
  const termId = 'trm_test_first';
  const depGenId = 'dep_test_gen';
  const depSciId = 'dep_test_sci';
  const depArtId = 'dep_test_art';
  const clsSs2Sci = 'cls_test_ss2_sci';
  const clsSs2Art = 'cls_test_ss2_art';
  const subEng = 'sub_test_eng';
  const subMth = 'sub_test_mth';
  const subBio = 'sub_test_bio';
  const subChm = 'sub_test_chm';
  const subPhy = 'sub_test_phy';
  const subEco = 'sub_test_eco';
  const subGov = 'sub_test_gov';

  const school: School = {
    id: schoolId,
    name: 'Kano Model Grammar College (Test Sandbox)',
    code: 'KMGC',
    address: 'No. 14 Zaria Road, Tarauni, Kano State',
    contactEmail: ownerEmail,
    contactPhone: '0803 123 4567',
    motto: 'Knowledge, Discipline and Service',
    configuredArms: [...DEFAULT_CLASS_ARMS],
    environment: 'testing',
    status: 'Active',
    activeSessionId: sessionId,
    activeTermId: termId,
    ownerUid,
    createdAt: now,
    updatedAt: now,
  };

  const sciSubjects = [subEng, subMth, subBio, subChm, subPhy, subEco];
  const artSubjects = [subEng, subMth, subEco, subGov];

  // 10 staff members intentionally created with NO role and NO class/subject assignments
  const unassignedStaffMembers: SchoolMember[] = DEMO_UNASSIGNED_STAFF_PROFILES.map((s) => ({
    uid: s.uid,
    schoolId,
    displayName: s.displayName,
    staffId: s.staffId,
    phone: s.phone,
    roleLabel: 'Unassigned',
    roleTemplates: [],
    permissions: [],
    assignedClassIds: [],
    assignedSubjectAssignments: [],
    classMasterClassIds: [],
    status: 'Active',
    activationMethod: 'qr_invite',
    createdAt: now,
    updatedAt: now,
  }));

  const members: SchoolMember[] = [
    {
      uid: ownerUid,
      schoolId,
      displayName: ownerName,
      staffId: 'KMGC-PRN-001',
      email: ownerEmail,
      emailVerified: true,
      roleLabel: 'Principal',
      roleTemplates: ['principal'],
      permissions: ROLE_TEMPLATE_PERMISSIONS.principal,
      assignedClassIds: [],
      assignedSubjectAssignments: [],
      classMasterClassIds: [],
      status: 'Active',
      activationMethod: 'google',
      isApprovedPrincipal: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      uid: 'demo_exam_officer',
      schoolId,
      displayName: 'Malam Sadiq Musa Garba',
      staffId: 'KMGC-EXM-001',
      phone: '0802 555 0102',
      roleLabel: 'Exam Officer',
      roleTemplates: ['exam_officer'],
      permissions: ROLE_TEMPLATE_PERMISSIONS.exam_officer,
      assignedClassIds: [],
      assignedSubjectAssignments: [],
      classMasterClassIds: [],
      status: 'Active',
      activationMethod: 'qr_invite',
      createdAt: now,
      updatedAt: now,
    },
    {
      uid: 'demo_class_master',
      schoolId,
      displayName: 'Hajiya Amina Yusuf Bello',
      staffId: 'KMGC-CLS-001',
      phone: '0809 555 0103',
      roleLabel: 'Class Master',
      roleTemplates: ['class_master'],
      permissions: ROLE_TEMPLATE_PERMISSIONS.class_master,
      assignedClassIds: [],
      assignedSubjectAssignments: [],
      classMasterClassIds: [],
      status: 'Active',
      activationMethod: 'qr_invite',
      createdAt: now,
      updatedAt: now,
    },
    ...unassignedStaffMembers,
  ];

  const departments: Department[] = [
    { id: depGenId, schoolId, code: 'GEN', name: 'General Studies', isActive: true, createdAt: now },
    { id: depSciId, schoolId, code: 'SCI', name: 'Sciences', isActive: true, createdAt: now },
    { id: depArtId, schoolId, code: 'ART', name: 'Arts & Humanities', isActive: true, createdAt: now },
  ];

  const arms: AcademicArm[] = [
    { id: 'arm_test_ss1', schoolId, code: 'SS1', name: 'SS 1', isActive: true, createdAt: now },
    { id: 'arm_test_ss2', schoolId, code: 'SS2', name: 'SS 2', isActive: true, createdAt: now },
    { id: 'arm_test_ss3', schoolId, code: 'SS3', name: 'SS 3', isActive: true, createdAt: now },
  ];

  const subjects: Subject[] = [
    { id: subEng, schoolId, code: 'ENG', name: 'English Language', isShared: true, isCore: true, sortOrder: 1, isActive: true, createdAt: now },
    { id: subMth, schoolId, code: 'MTH', name: 'Mathematics', isShared: true, isCore: true, sortOrder: 2, isActive: true, createdAt: now },
    { id: subBio, schoolId, code: 'BIO', name: 'Biology', departmentId: depSciId, departmentIds: [depSciId], isShared: false, isCore: true, sortOrder: 3, isActive: true, createdAt: now },
    { id: subChm, schoolId, code: 'CHM', name: 'Chemistry', departmentId: depSciId, departmentIds: [depSciId], isShared: false, isCore: true, sortOrder: 4, isActive: true, createdAt: now },
    { id: subPhy, schoolId, code: 'PHY', name: 'Physics', departmentId: depSciId, departmentIds: [depSciId], isShared: false, isCore: true, sortOrder: 5, isActive: true, createdAt: now },
    { id: subEco, schoolId, code: 'ECO', name: 'Economics', isShared: true, isCore: true, sortOrder: 6, isActive: true, createdAt: now },
    { id: subGov, schoolId, code: 'GOV', name: 'Government', departmentId: depArtId, departmentIds: [depArtId], isShared: false, isCore: false, sortOrder: 7, isActive: true, createdAt: now },
  ];

  const classes: SchoolClass[] = [
    {
      id: clsSs2Sci,
      schoolId,
      name: 'Model Science',
      code: 'SCI-S2',
      armId: 'arm_test_ss2',
      arm: 'SS 2',
      level: 'SS 2',
      departmentId: depSciId,
      departmentCode: 'SCI',
      subjectIds: sciSubjects,
      isActive: true,
      createdAt: now,
    },
    {
      id: clsSs2Art,
      schoolId,
      name: 'Art Humanities',
      code: 'ART-S2',
      armId: 'arm_test_ss2',
      arm: 'SS 2',
      level: 'SS 2',
      departmentId: depArtId,
      departmentCode: 'ART',
      subjectIds: artSubjects,
      isActive: true,
      createdAt: now,
    },
  ];

  // No teachers are pre-assigned to any class or subject job in the test environment
  const subjectAssignments: SubjectTeacherAssignment[] = [];

  // 5 students in Model Science + 5 students in Art Humanities = 10 students total
  const students: Student[] = DEMO_STUDENT_ROSTER_POOL.slice(0, 10).map((entry, i) => {
    const num = String(i + 1).padStart(3, '0');
    const classId = i < 5 ? clsSs2Sci : clsSs2Art;
    return {
      id: `stu_t${i + 1}`,
      schoolId,
      studentNumber: `KMGC-2026-${num}`,
      fullName: entry.fullName,
      gender: entry.gender,
      classId,
      status: 'Active',
      createdAt: now,
      updatedAt: now,
    };
  });

  const assessments: AssessmentRecord[] = [];
  students.forEach((stu, sIdx) => {
    const classSubs = stu.classId === clsSs2Sci ? sciSubjects : artSubjects;
    classSubs.forEach((subjectId, subIdx) => {
      const ca1 = 12 + ((sIdx * 3 + subIdx * 2) % 8);
      const ca2 = 12 + ((sIdx * 2 + subIdx * 3) % 8);
      const exam = 32 + ((sIdx * 7 + subIdx * 5) % 26);
      const combinedCa = ca1 + ca2;
      const totalScore = combinedCa + exam;
      assessments.push({
        id: `as_${stu.id}_${subjectId}`,
        schoolId,
        sessionId,
        termId,
        classId: stu.classId,
        subjectId,
        studentId: stu.id,
        teacherUid: ownerUid,
        ca1,
        ca2,
        exam,
        maxCa1: 20,
        maxCa2: 20,
        maxExam: 60,
        combinedCa,
        totalScore,
        grade: totalScore >= 70 ? 'A' : totalScore >= 60 ? 'B' : totalScore >= 50 ? 'C' : totalScore >= 45 ? 'D' : totalScore >= 40 ? 'E' : 'F',
        gradeDescription: totalScore >= 70 ? 'Distinction' : totalScore >= 60 ? 'Very Good' : totalScore >= 50 ? 'Credit' : totalScore >= 45 ? 'Pass' : totalScore >= 40 ? 'Fair' : 'Fail',
        status: 'Submitted',
        updatedBy: ownerName,
        updatedAt: now,
        submittedAt: now,
      });
    });
  });

  const sessions: AcademicSession[] = [
    { id: sessionId, schoolId, name: '2025/2026 Academic Session', startDate: '2025-09-08', endDate: '', isActive: true, isClosed: false, createdAt: now },
  ];
  const terms: AcademicTerm[] = [
    { id: termId, schoolId, sessionId, name: 'First Term', startDate: '2025-09-08', endDate: '2025-12-12', nextTermResumptionDate: '2026-01-12', isActive: true, isClosed: false, createdAt: now },
  ];

  const examSchedules: ExamScheduleItem[] = [
    { id: 'exs_test_1', schoolId, sessionId, termId, classId: clsSs2Sci, subjectId: subMth, examDate: '2025-12-01', startTime: '09:00', endTime: '11:00', venue: 'Main Exam Hall', invigilatorName: 'Unassigned', createdBy: 'Malam Sadiq Musa Garba', createdAt: now },
    { id: 'exs_test_2', schoolId, sessionId, termId, classId: clsSs2Sci, subjectId: subPhy, examDate: '2025-12-02', startTime: '09:00', endTime: '11:00', venue: 'Physics Lab', invigilatorName: 'Unassigned', createdBy: 'Malam Sadiq Musa Garba', createdAt: now },
    { id: 'exs_test_3', schoolId, sessionId, termId, classId: clsSs2Art, subjectId: subEng, examDate: '2025-12-03', startTime: '09:00', endTime: '11:00', venue: 'Arts Block Hall', invigilatorName: 'Unassigned', createdBy: 'Malam Sadiq Musa Garba', createdAt: now },
  ];

  const notifications: AppNotification[] = [
    {
      id: 'ntf_test_1',
      schoolId,
      title: '10 Unassigned Staff Ready for Role Assignment',
      message: '10 staff members have been seeded with no roles or teaching jobs yet. Open Staffs to assign roles and classes manually.',
      category: 'staff',
      targetRoles: ['principal'],
      targetSection: 'teachers',
      readByUids: [],
      createdByUid: ownerUid,
      createdByName: ownerName,
      createdAt: now,
    },
  ];

  return {
    school,
    members,
    invitations: [],
    sessions,
    terms,
    departments,
    arms,
    classes,
    subjects,
    subjectAssignments,
    students,
    examSchedules,
    timetableConfigs: [],
    timetables: [],
    notifications,
    assessmentConfigs: [{ id: 'cfg_default', schoolId, scope: 'school_default', maxCa1: 20, maxCa2: 20, maxExam: 60, label: 'Standard 20 / 20 / 60', updatedAt: now, updatedBy: ownerName }],
    gradingConfigs: [{ id: 'grd_default', schoolId, name: 'Standard Academic Scale', bands: DEFAULT_GRADE_BANDS, updatedAt: now, updatedBy: ownerName }],
    remarkConfigs: [{ id: 'rmk_default', schoolId, name: 'Overall Average Remarks', bands: DEFAULT_REMARK_BANDS, updatedAt: now, updatedBy: ownerName }],
    assessments,
    reportCards: [],
    corrections: [],
    signatures: [],
    auditLogs: [{ id: 'aud_test_init', scope: 'school', environment: 'testing', schoolId, actorUid: ownerUid, actorName: ownerName, action: 'Testing Sandbox Initialized', targetType: 'school', targetId: schoolId, timestamp: now }],
  };
}

/**
 * Non-destructively ensures an existing Testing Environment school has at least
 * 10 unassigned staff members with NO role/job and at least 5 active students in
 * every registered class. Never assigns teachers to classes or subjects.
 * Writes strictly under `environments/testing/schools/{schoolId}`.
 */
export async function topUpTestingSchoolRoster(
  schoolId: string,
  actorUid: string,
  actorName: string
): Promise<{
  addedStaff: number;
  addedStudents: number;
  totalUnassignedStaff: number;
  classCount: number;
}> {
  const root = schoolRootPath('testing', schoolId);
  try {
    const [schoolSnap, membersSnap, classesSnap, studentsSnap] = await Promise.all([
      getDoc(doc(db, root)),
      getDocs(query(collection(db, `${root}/members`), limit(200))),
      getDocs(query(collection(db, `${root}/classes`), limit(100))),
      getDocs(query(collection(db, `${root}/students`), limit(300))),
    ]);

    if (!schoolSnap.exists()) {
      throw new Error('Testing school not found.');
    }
    const school = schoolSnap.data() as School;
    const schoolCode = (school.code || 'TST').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'TST';
    const existingMembers = membersSnap.docs.map((d) => d.data() as SchoolMember);
    const existingClasses = classesSnap.docs
      .map((d) => d.data() as SchoolClass)
      .filter((c) => c.isActive !== false);
    const existingStudents = studentsSnap.docs.map((d) => d.data() as Student);

    const now = new Date().toISOString();
    const existingMemberUids = new Set(existingMembers.map((m) => m.uid));
    const existingStaffIds = new Set(
      existingMembers.map((m) => (m.staffId || '').toUpperCase())
    );
    const existingUnassignedCount = existingMembers.filter(
      (m) =>
        m.status === 'Active' &&
        (m.roleTemplates?.length ?? 0) === 0 &&
        (m.permissions?.length ?? 0) === 0
    ).length;

    const needStaff = Math.max(0, 10 - existingUnassignedCount);
    const staffToAdd: SchoolMember[] = [];
    for (const profile of DEMO_UNASSIGNED_STAFF_PROFILES) {
      if (staffToAdd.length >= needStaff) break;
      const uid = existingMemberUids.has(profile.uid)
        ? `demo_stf_${makeUniqueId('s').slice(-8)}`
        : profile.uid;
      const staffIdBase = `${schoolCode}-STF-${String(
        existingMembers.length + staffToAdd.length + 1
      ).padStart(3, '0')}`;
      const staffId = existingStaffIds.has(profile.staffId.toUpperCase())
        ? staffIdBase
        : profile.staffId;
      existingMemberUids.add(uid);
      existingStaffIds.add(staffId.toUpperCase());
      staffToAdd.push({
        uid,
        schoolId,
        displayName: profile.displayName,
        staffId,
        phone: profile.phone,
        roleLabel: 'Unassigned',
        roleTemplates: [],
        permissions: [],
        assignedClassIds: [],
        assignedSubjectAssignments: [],
        classMasterClassIds: [],
        status: 'Active',
        activationMethod: 'qr_invite',
        createdAt: now,
        updatedAt: now,
      });
    }

    // Ensure every registered active class has at least 5 active students
    const existingNames = new Set(
      existingStudents.map((s) => s.fullName.trim().toLowerCase())
    );
    let totalNeededStudents = 0;
    const perClassNeed = existingClasses.map((cls) => {
      const activeCount = existingStudents.filter(
        (s) => s.classId === cls.id && s.status === 'Active'
      ).length;
      const need = Math.max(0, 5 - activeCount);
      totalNeededStudents += need;
      return { cls, need };
    });

    const newIds =
      totalNeededStudents > 0
        ? generateNextStudentIds(
            existingStudents.map((s) => s.studentNumber),
            schoolCode,
            totalNeededStudents,
            new Date().getFullYear()
          )
        : [];

    const studentsToAdd: Student[] = [];
    let poolCursor = 0;
    let idCursor = 0;
    for (const { cls, need } of perClassNeed) {
      for (let i = 0; i < need; i += 1) {
        let pick = DEMO_STUDENT_ROSTER_POOL[poolCursor % DEMO_STUDENT_ROSTER_POOL.length];
        poolCursor += 1;
        let fullName = pick.fullName;
        if (existingNames.has(fullName.trim().toLowerCase())) {
          const unused = DEMO_STUDENT_ROSTER_POOL.find(
            (p) => !existingNames.has(p.fullName.trim().toLowerCase())
          );
          if (unused) {
            pick = unused;
            fullName = unused.fullName;
          } else {
            fullName = `${pick.fullName} ${studentsToAdd.length + 1}`;
          }
        }
        existingNames.add(fullName.trim().toLowerCase());
        const studentNumber = newIds[idCursor++];
        studentsToAdd.push({
          id: makeUniqueId('stu'),
          schoolId,
          studentNumber,
          fullName,
          gender: pick.gender,
          classId: cls.id,
          status: 'Active',
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    if (staffToAdd.length > 0 || studentsToAdd.length > 0) {
      const batch = writeBatch(db);
      for (const m of staffToAdd) {
        batch.set(doc(db, `${root}/members`, m.uid), stripUndefined(m));
      }
      for (const s of studentsToAdd) {
        batch.set(doc(db, `${root}/students`, s.id), stripUndefined(s));
      }
      const auditId = makeUniqueId('aud');
      batch.set(
        doc(db, `${root}/audit_logs`, auditId),
        stripUndefined({
          id: auditId,
          scope: 'school',
          environment: 'testing',
          schoolId,
          actorUid,
          actorName,
          action: 'Populated Test Roster',
          targetType: 'school',
          targetId: schoolId,
          details: `Added ${staffToAdd.length} unassigned staff member(s) (no roles) and ${studentsToAdd.length} student(s) across ${existingClasses.length} registered class(es).`,
          timestamp: now,
        })
      );
      await batch.commit();
    }

    return {
      addedStaff: staffToAdd.length,
      addedStudents: studentsToAdd.length,
      totalUnassignedStaff: existingUnassignedCount + staffToAdd.length,
      classCount: existingClasses.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, root);
  }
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

export async function persistTestingDataset(dataset: SchoolDataset): Promise<void> {
  const root = schoolRootPath('testing', dataset.school.id);
  try {
    await setDoc(doc(db, root), stripUndefined(dataset.school));
    for (const member of dataset.members) {
      await setDoc(doc(db, `${root}/members`, member.uid), stripUndefined(member));
    }
    const batch = writeBatch(db);
    dataset.sessions.forEach((x) => batch.set(doc(db, `${root}/sessions`, x.id), stripUndefined(x)));
    dataset.terms.forEach((x) => batch.set(doc(db, `${root}/terms`, x.id), stripUndefined(x)));
    dataset.departments.forEach((x) => batch.set(doc(db, `${root}/departments`, x.id), stripUndefined(x)));
    dataset.arms.forEach((x) => batch.set(doc(db, `${root}/arms`, x.id), stripUndefined(x)));
    dataset.classes.forEach((x) => batch.set(doc(db, `${root}/classes`, x.id), stripUndefined(x)));
    dataset.subjects.forEach((x) => batch.set(doc(db, `${root}/subjects`, x.id), stripUndefined(x)));
    dataset.subjectAssignments.forEach((x) => batch.set(doc(db, `${root}/subject_assignments`, x.id), stripUndefined(x)));
    dataset.students.forEach((x) => batch.set(doc(db, `${root}/students`, x.id), stripUndefined(x)));
    dataset.examSchedules.forEach((x) => batch.set(doc(db, `${root}/exam_schedules`, x.id), stripUndefined(x)));
    dataset.timetableConfigs.forEach((x) => batch.set(doc(db, `${root}/timetable_configs`, x.id), stripUndefined(x)));
    dataset.timetables.forEach((x) => batch.set(doc(db, `${root}/timetables`, x.id), stripUndefined(x)));
    dataset.notifications.forEach((x) => batch.set(doc(db, `${root}/notifications`, x.id), stripUndefined(x)));
    dataset.assessmentConfigs.forEach((x) => batch.set(doc(db, `${root}/assessment_configs`, x.id), stripUndefined(x)));
    dataset.gradingConfigs.forEach((x) => batch.set(doc(db, `${root}/grading_configs`, x.id), stripUndefined(x)));
    dataset.remarkConfigs.forEach((x) => batch.set(doc(db, `${root}/remark_configs`, x.id), stripUndefined(x)));
    dataset.assessments.forEach((x) => batch.set(doc(db, `${root}/assessments`, x.id), stripUndefined(x)));
    dataset.auditLogs.forEach((x) => batch.set(doc(db, `${root}/audit_logs`, x.id), stripUndefined(x)));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, root);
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
      const snap = await getDocs(query(collection(db, `${root}/${sub}`), limit(250)));
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await deleteDoc(doc(db, root));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, root);
  }
}
