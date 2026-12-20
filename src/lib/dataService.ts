import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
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
import { makeUniqueId, sha256Hex } from '../utils/security';

const SCHOOL_PAGE_LIMIT = 150;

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
    await setDoc(doc(db, 'platform', 'settings'), settings);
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
    await setDoc(doc(db, 'platform_releases', release.id), release);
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
    await setDoc(doc(db, 'platform_audit_logs', entry.id), entry);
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

    await setDoc(doc(db, `${root}/notifications`, makeUniqueId('ntf')), {
      id: makeUniqueId('ntf'),
      schoolId: record.schoolId,
      title: record.isPrincipalTakeover ? 'Approved Principal Activated' : 'New Staff Account Activated',
      message: `${member.displayName} (${member.staffId}) activated their ${member.roleLabel} account.`,
      category: 'staff',
      targetRoles: ['principal'],
      targetSection: 'teachers',
      readByUids: [],
      createdByUid: uid,
      createdByName: member.displayName,
      createdAt: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, root);
  }

  return member;
}

export async function loadSchoolDataset(
  env: PlatformEnvironment,
  schoolId: string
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

export function buildDemoTestingSchoolDataset(ownerUid: string, ownerName: string, ownerEmail: string): SchoolDataset {
  const now = new Date().toISOString();
  const schoolId = 'test_sch_kano_demo';
  const sessionId = 'ses_test_2025';
  const termId = 'trm_test_first';
  const depGenId = 'dep_test_gen';
  const depSciId = 'dep_test_sci';
  const depArtId = 'dep_test_art';
  const clsSs2Sci = 'cls_test_ss2_sci';
  const subMth = 'sub_test_mth';
  const subEng = 'sub_test_eng';
  const subPhy = 'sub_test_phy';
  const subChm = 'sub_test_chm';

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
      assignedClassIds: [clsSs2Sci],
      assignedSubjectAssignments: [],
      classMasterClassIds: [clsSs2Sci],
      status: 'Active',
      activationMethod: 'qr_invite',
      createdAt: now,
      updatedAt: now,
    },
    {
      uid: 'demo_subject_teacher',
      schoolId,
      displayName: 'Isyaku Ibrahim Tofa',
      staffId: 'KMGC-TCH-001',
      phone: '0813 555 0104',
      roleLabel: 'Subject Teacher',
      roleTemplates: ['subject_teacher'],
      permissions: ROLE_TEMPLATE_PERMISSIONS.subject_teacher,
      assignedClassIds: [clsSs2Sci],
      assignedSubjectAssignments: [
        { classId: clsSs2Sci, subjectId: subMth },
        { classId: clsSs2Sci, subjectId: subPhy },
      ],
      classMasterClassIds: [],
      status: 'Active',
      activationMethod: 'qr_invite',
      createdAt: now,
      updatedAt: now,
    },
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
    { id: subMth, schoolId, code: 'MTH', name: 'Mathematics', isShared: true, isActive: true, createdAt: now },
    { id: subEng, schoolId, code: 'ENG', name: 'English Language', isShared: true, isActive: true, createdAt: now },
    { id: subPhy, schoolId, code: 'PHY', name: 'Physics', departmentId: depSciId, departmentIds: [depSciId], isShared: false, isActive: true, createdAt: now },
    { id: subChm, schoolId, code: 'CHM', name: 'Chemistry', departmentId: depSciId, departmentIds: [depSciId], isShared: false, isActive: true, createdAt: now },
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
      classMasterUid: 'demo_class_master',
      subjectIds: [subMth, subEng, subPhy, subChm],
      isActive: true,
      createdAt: now,
    },
  ];

  const subjectAssignments: SubjectTeacherAssignment[] = [
    {
      id: `${clsSs2Sci}__${subMth}__demo_subject_teacher`,
      schoolId,
      classId: clsSs2Sci,
      subjectId: subMth,
      teacherUid: 'demo_subject_teacher',
      teacherName: 'Isyaku Ibrahim Tofa',
      assignedByUid: 'demo_class_master',
      assignedByName: 'Hajiya Amina Yusuf Bello',
      isActive: true,
      assignedAt: now,
      updatedAt: now,
    },
    {
      id: `${clsSs2Sci}__${subPhy}__demo_subject_teacher`,
      schoolId,
      classId: clsSs2Sci,
      subjectId: subPhy,
      teacherUid: 'demo_subject_teacher',
      teacherName: 'Isyaku Ibrahim Tofa',
      assignedByUid: 'demo_class_master',
      assignedByName: 'Hajiya Amina Yusuf Bello',
      isActive: true,
      assignedAt: now,
      updatedAt: now,
    },
  ];

  const students: Student[] = [
    { id: 'stu_t1', schoolId, studentNumber: 'KMGC-2026-001', fullName: 'Abubakar Ibrahim Danladi', gender: 'Male', classId: clsSs2Sci, status: 'Active', createdAt: now, updatedAt: now },
    { id: 'stu_t2', schoolId, studentNumber: 'KMGC-2026-002', fullName: 'Hauwa Sani Mohammed', gender: 'Female', classId: clsSs2Sci, status: 'Active', createdAt: now, updatedAt: now },
    { id: 'stu_t3', schoolId, studentNumber: 'KMGC-2026-003', fullName: 'Zainab Usman Abdullahi', gender: 'Female', classId: clsSs2Sci, status: 'Active', createdAt: now, updatedAt: now },
    { id: 'stu_t4', schoolId, studentNumber: 'KMGC-2026-004', fullName: 'Mustapha Bello Yakubu', gender: 'Male', classId: clsSs2Sci, status: 'Active', createdAt: now, updatedAt: now },
  ];

  const scores: Record<string, [number, number, number][]> = {
    stu_t1: [[18, 17, 50], [16, 15, 44], [19, 18, 52], [15, 16, 42]],
    stu_t2: [[19, 19, 55], [18, 17, 48], [17, 16, 47], [18, 18, 50]],
    stu_t3: [[14, 15, 38], [16, 14, 41], [13, 14, 35], [15, 13, 39]],
    stu_t4: [[12, 13, 34], [14, 12, 36], [11, 12, 30], [13, 11, 32]],
  };

  const assessments: AssessmentRecord[] = [];
  const subList = [subMth, subEng, subPhy, subChm];
  for (const stu of students) {
    const stuScores = scores[stu.id];
    subList.forEach((subjectId, idx) => {
      const [ca1, ca2, exam] = stuScores[idx];
      const combinedCa = ca1 + ca2;
      const totalScore = combinedCa + exam;
      assessments.push({
        id: `as_${stu.id}_${subjectId}`,
        schoolId,
        sessionId,
        termId,
        classId: clsSs2Sci,
        subjectId,
        studentId: stu.id,
        teacherUid: 'demo_subject_teacher',
        ca1,
        ca2,
        exam,
        maxCa1: 20,
        maxCa2: 20,
        maxExam: 60,
        combinedCa,
        totalScore,
        grade: totalScore >= 70 ? 'A' : totalScore >= 60 ? 'B' : totalScore >= 50 ? 'C' : totalScore >= 45 ? 'D' : totalScore >= 40 ? 'E' : 'F',
        gradeDescription: totalScore >= 70 ? 'Distinction' : totalScore >= 60 ? 'Very Good' : totalScore >= 50 ? 'Credit' : 'Pass',
        status: 'Submitted',
        updatedBy: 'Isyaku Ibrahim Tofa',
        updatedAt: now,
        submittedAt: now,
      });
    });
  }

  const sessions: AcademicSession[] = [
    { id: sessionId, schoolId, name: '2025/2026 Academic Session', startDate: '2025-09-08', endDate: '', isActive: true, isClosed: false, createdAt: now },
  ];
  const terms: AcademicTerm[] = [
    { id: termId, schoolId, sessionId, name: 'First Term', startDate: '2025-09-08', endDate: '2025-12-12', nextTermResumptionDate: '2026-01-12', isActive: true, isClosed: false, createdAt: now },
  ];

  const examSchedules: ExamScheduleItem[] = [
    { id: 'exs_test_1', schoolId, sessionId, termId, classId: clsSs2Sci, subjectId: subMth, examDate: '2025-12-01', startTime: '09:00', endTime: '11:00', venue: 'Main Exam Hall', invigilatorName: 'Isyaku Ibrahim Tofa', createdBy: 'Malam Sadiq Musa Garba', createdAt: now },
    { id: 'exs_test_2', schoolId, sessionId, termId, classId: clsSs2Sci, subjectId: subPhy, examDate: '2025-12-02', startTime: '09:00', endTime: '11:00', venue: 'Physics Lab', invigilatorName: 'Hajiya Amina Yusuf Bello', createdBy: 'Malam Sadiq Musa Garba', createdAt: now },
  ];

  const notifications: AppNotification[] = [
    {
      id: 'ntf_test_1',
      schoolId,
      title: 'Test Class Results Submitted for Verification',
      message: 'Model Science — SS 2 [SCI] has submitted results awaiting Exam Officer verification.',
      category: 'result_submission',
      targetRoles: ['exam_officer', 'principal'],
      targetSection: 'verification',
      readByUids: [],
      createdByUid: 'demo_class_master',
      createdByName: 'Hajiya Amina Yusuf Bello',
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
    await setDoc(doc(db, `${schoolRootPath(env, schoolId)}/${subCollection}`, docId), data);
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
    await updateDoc(doc(db, path), { ...patch, updatedAt: new Date().toISOString() });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function persistTestingDataset(dataset: SchoolDataset): Promise<void> {
  const root = schoolRootPath('testing', dataset.school.id);
  try {
    await setDoc(doc(db, root), dataset.school);
    for (const member of dataset.members) {
      await setDoc(doc(db, `${root}/members`, member.uid), member);
    }
    const batch = writeBatch(db);
    dataset.sessions.forEach((x) => batch.set(doc(db, `${root}/sessions`, x.id), x));
    dataset.terms.forEach((x) => batch.set(doc(db, `${root}/terms`, x.id), x));
    dataset.departments.forEach((x) => batch.set(doc(db, `${root}/departments`, x.id), x));
    dataset.arms.forEach((x) => batch.set(doc(db, `${root}/arms`, x.id), x));
    dataset.classes.forEach((x) => batch.set(doc(db, `${root}/classes`, x.id), x));
    dataset.subjects.forEach((x) => batch.set(doc(db, `${root}/subjects`, x.id), x));
    dataset.subjectAssignments.forEach((x) => batch.set(doc(db, `${root}/subject_assignments`, x.id), x));
    dataset.students.forEach((x) => batch.set(doc(db, `${root}/students`, x.id), x));
    dataset.examSchedules.forEach((x) => batch.set(doc(db, `${root}/exam_schedules`, x.id), x));
    dataset.notifications.forEach((x) => batch.set(doc(db, `${root}/notifications`, x.id), x));
    dataset.assessmentConfigs.forEach((x) => batch.set(doc(db, `${root}/assessment_configs`, x.id), x));
    dataset.gradingConfigs.forEach((x) => batch.set(doc(db, `${root}/grading_configs`, x.id), x));
    dataset.remarkConfigs.forEach((x) => batch.set(doc(db, `${root}/remark_configs`, x.id), x));
    dataset.assessments.forEach((x) => batch.set(doc(db, `${root}/assessments`, x.id), x));
    dataset.auditLogs.forEach((x) => batch.set(doc(db, `${root}/audit_logs`, x.id), x));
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
