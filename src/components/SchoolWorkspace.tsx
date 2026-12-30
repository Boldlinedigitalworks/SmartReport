import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRightLeft,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  FileEdit,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  History,
  Layers,
  LayoutDashboard,
  LogOut,
  School,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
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
  ClassResultSummaryRow,
  ClassWorkflowRecord,
  Department,
  ExamScheduleItem,
  GradeBand,
  NotificationTargetRole,
  PlatformSettings,
  RemarkBand,
  ReportCardSnapshot,
  ResultCorrectionRequest,
  School as SchoolType,
  SchoolClass,
  SchoolDataset,
  SchoolMember,
  SignatureVersion,
  Student,
  StudentIdCounter,
  Subject,
  SubjectTeacherAssignment,
  TeacherInvitation,
  TimetableConfig,
  TimetableRecord,
} from '../types/smartreport';
import {
  buildRoleOrderedMenu,
  hasClassMasterAttendanceAccess,
  hasPermission,
  ROLE_DASHBOARD_META,
  resolvePrimaryRoleTemplate,
  resolveStaffDisplayRole,
  type SchoolNavSectionId,
  validateExamOfficerAssignment,
} from '../utils/permissions';
import {
  buildClassResultSummaries,
  canPerformCorrectionStep,
  extractMaxSerialForSectionYear,
  formatClassFullLabel,
  parsePermanentStudentId,
  resolveGrade,
} from '../utils/academicEngine';
import {
  applyClassMasterReassignment,
  getEffectiveTeacherAssignments,
  makeSubjectAssignmentId,
  planBulkClassSubjectAssignments,
  planPermanentClassDeletion,
  syncClassMasterMembership,
} from '../utils/academicStructure';
import { revalidateTimetablesAfterAcademicChange } from '../utils/timetableEngine';
import { isSafeDataImageUrl, makeUniqueId } from '../utils/security';
import {
  AcademicConfigPanel,
  ClassesAndSubjectsPanel,
  SchoolProfileSignaturePanel,
  SessionsAndTermsPanel,
} from './school/AcademicSetupPanel';
import { AcademicStructurePanel } from './school/AcademicStructurePanel';
import { ClassMasterSubjectsPanel } from './school/ClassMasterSubjectsPanel';
import { StudentsPanel, TeachersAndInvitesPanel } from './school/PeopleManagementPanel';
import { MasterStudentsRegistry } from './school/MasterStudentsRegistry';
import { BulkStudentPromotionPanel } from './school/BulkStudentPromotionPanel';
import {
  ClassResultsApprovalPanel,
  CorrectionsPanel,
  MonitoringPanel,
  ReportCardsAndHistoryPanel,
  ScoreEntryPanel,
} from './school/AssessmentsAndResultsPanel';
import { MySubmissionsPanel } from './school/MySubmissionsPanel';
import { ClassResultsControlPanel } from './school/ClassResultsControlPanel';
import { SchoolExamControlPanel } from './school/SchoolExamControlPanel';
import {
  buildSchoolExamControlRows,
  findActiveClassMasterSignature,
  findActivePrincipalSignature,
  findClassWorkflow,
  makeClassWorkflowId,
  matchesAcademicPeriod,
  resolveClassMasterSignatureForClass,
  VERIFICATION_READY_CLASS_MESSAGE,
} from '../utils/examWorkflow';
import { SchoolAuditLogsPanel } from './school/TeacherActivityAndAuditPanel';
import {
  ExamSchedulePanel,
  MyProfilePanel,
  NotificationsPanel,
  ReportsAnalyticsPanel,
} from './school/OperationsAndProfilePanels';
import { StudentAcademicHistoryPanel } from './school/StudentAcademicHistoryPanel';
import { AttendancePanel } from './school/AttendancePanel';
import { TimetableManagementPanel, type TimetableAccessMode } from './school/TimetableManagementPanel';
import { PWAInstallButton } from './PWAInstallButton';
import { AppHeader } from './AppHeader';
import {
  buildTargetedNotification,
  countUnreadNotificationsForMember,
  isNotificationVisibleToMember,
  resolveNotificationRecipientsByRoles,
} from '../utils/notifications';
import { computeRoleDashboardMetrics } from '../utils/dashboardMetrics';
import {
  buildReportVerificationRecord,
  generateVerificationRef,
} from '../utils/reportVerification';
import { auth } from '../lib/firebase';
import {
  publishPublicInvitation,
  revokePublicInvitation,
  upsertReportVerification,
  upsertReportVerificationsBatch,
  type BulkPromotionExecutionResult,
} from '../lib/dataService';

const SECTION_ICONS: Record<SchoolNavSectionId, React.ReactNode> = {
  overview: <LayoutDashboard className="w-4 h-4" />,
  school_profile: <School className="w-4 h-4" />,
  sessions: <Calendar className="w-4 h-4" />,
  departments: <Layers className="w-4 h-4" />,
  subjects: <BookOpen className="w-4 h-4" />,
  classes: <BookOpen className="w-4 h-4" />,
  class_subjects: <ClipboardCheck className="w-4 h-4" />,
  teachers: <Users className="w-4 h-4" />,
  students: <GraduationCap className="w-4 h-4" />,
  promotions: <ArrowRightLeft className="w-4 h-4" />,
  attendance: <CalendarCheck className="w-4 h-4" />,
  academics: <SlidersHorizontal className="w-4 h-4" />,
  timetable: <CalendarClock className="w-4 h-4" />,
  exam_schedule: <CalendarClock className="w-4 h-4" />,
  monitoring: <Activity className="w-4 h-4" />,
  assessments: <FileSpreadsheet className="w-4 h-4" />,
  my_submissions: <FileSpreadsheet className="w-4 h-4" />,
  approvals: <ClipboardCheck className="w-4 h-4" />,
  verification: <CheckCircle2 className="w-4 h-4" />,
  report_cards: <FileText className="w-4 h-4" />,
  student_history: <GraduationCap className="w-4 h-4" />,
  corrections: <FileEdit className="w-4 h-4" />,
  reports_analytics: <BarChart3 className="w-4 h-4" />,
  signature: <School className="w-4 h-4" />,
  audit: <History className="w-4 h-4" />,
  notifications: <Bell className="w-4 h-4" />,
  profile: <UserCheck className="w-4 h-4" />,
};

export function SchoolWorkspace({
  dataset,
  currentMember,
  platformSettings,
  canReturnToOwner,
  activeSection,
  onNavigateSection,
  onMutateDataset,
  onBackToOwner,
  onRefresh,
  isRefreshing,
  totalStudentCount,
  loadedClassIds,
  loadingClassId,
  studentIdCounters,
  onLoadClassData,
  onAllocateStudentIds,
  onReleaseStudentId,
  onLoadFullStudentRegistry,
  onPromoteStudents,
  historicalRecordsLoaded,
  onLoadHistoricalRecords,
  onSignOut,
}: {
  dataset: SchoolDataset;
  currentMember: SchoolMember;
  platformSettings: PlatformSettings;
  canReturnToOwner: boolean;
  activeSection?: SchoolNavSectionId;
  onNavigateSection?: (sec: SchoolNavSectionId) => void;
  onMutateDataset: (
    next: SchoolDataset,
    persistOps?: Array<{
      sub: string;
      doc: { id?: string; uid?: string };
      patch?: Record<string, unknown>;
    }>,
    schoolPatch?: Partial<SchoolType>,
    deleteOps?: Array<{ sub: string; id: string }>,
    options?: {
      commitBeforeOptimistic?: boolean;
      onError?: (message: string) => void;
      onProgress?: (done: number, total: number) => void;
    }
  ) => Promise<boolean> | void;
  onBackToOwner?: () => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  totalStudentCount?: number | null;
  loadedClassIds?: string[];
  loadingClassId?: string | null;
  studentIdCounters?: StudentIdCounter[];
  onLoadClassData?: (classId: string, options?: { force?: boolean }) => Promise<void>;
  onAllocateStudentIds?: (params: {
    sectionCode: string;
    admissionYear: number;
    count: number;
    seedFloor?: number;
  }) => Promise<{
    counterId: string;
    startSeq: number;
    endSeq: number;
    lastSeq?: number;
    releasedSerials?: number[];
    serials: number[];
    studentNumbers: string[];
  }>;
  onReleaseStudentId?: (params: {
    sectionCode: string;
    admissionYear: number;
    serial: number;
    seedFloor?: number;
  }) => Promise<StudentIdCounter | null>;
  onLoadFullStudentRegistry?: (options: {
    onProgress: (loaded: number) => void;
    shouldCancel: () => boolean;
  }) => Promise<{ loaded: number; cancelled: boolean; truncated: boolean } | null>;
  onPromoteStudents?: (params: {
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
  }) => Promise<BulkPromotionExecutionResult>;
  historicalRecordsLoaded?: boolean;
  onLoadHistoricalRecords?: () => Promise<void>;
  onSignOut: () => void;
}) {
  const [localSection, setLocalSection] = useState<SchoolNavSectionId>('overview');
  const previousSectionRef = useRef<SchoolNavSectionId>('overview');
  const section = activeSection ?? localSection;
  const setSection = (next: SchoolNavSectionId) => {
    if (next === 'notifications' && section !== 'notifications') {
      previousSectionRef.current = section;
    }
    setLocalSection(next);
    onNavigateSection?.(next);
  };
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [historyStudentId, setHistoryStudentId] = useState<string>('all');
  const [studentViewMode, setStudentViewMode] = useState<'registry' | 'register'>('registry');
  const [entryTarget, setEntryTarget] = useState<{ classId?: string; subjectId?: string; seq: number }>({ seq: 0 });

  const perms = currentMember.permissions;
  const isExamOfficerTemplate = currentMember.roleTemplates.includes('exam_officer');
  const isPrincipalOnly =
    currentMember.roleTemplates.includes('principal') &&
    !isExamOfficerTemplate &&
    !hasPermission(perms, 'verify_results');
  const canPrintDownload = hasPermission(perms, 'print_download_report_cards');
  const canGenerateCards = hasPermission(perms, 'generate_report_cards');
  const canPublishCards = hasPermission(perms, 'publish_report_cards');
  // Strict Exam Officer verification access — Principal is NEVER allowed to verify or finalize results.
  const canVerifyResults =
    !isPrincipalOnly && (hasPermission(perms, 'verify_results') || isExamOfficerTemplate);
  const canApproveResults =
    !isPrincipalOnly && (hasPermission(perms, 'approve_results') || isExamOfficerTemplate);
  const canReturnResults =
    !isPrincipalOnly && (hasPermission(perms, 'return_results') || canVerifyResults);
  const canSubmitClass = hasPermission(perms, 'submit_class_for_approval');
  const canHandleCorrections = hasPermission(perms, 'handle_corrections');
  const canAuthorizeCorrections = hasPermission(perms, 'authorize_corrections');
  const canAccessAttendance = hasClassMasterAttendanceAccess(perms);
  const primaryRole = resolvePrimaryRoleTemplate(currentMember.roleTemplates, perms);
  const staffDisplayRole = resolveStaffDisplayRole(currentMember);
  const dashboardMeta = ROLE_DASHBOARD_META[primaryRole];
  const activeSession = dataset.sessions.find((s) => s.id === dataset.school.activeSessionId);
  const activeTerm = dataset.terms.find((t) => t.id === dataset.school.activeTermId);

  const principalMember =
    dataset.members.find((m) => m.isApprovedPrincipal && m.status === 'Active') ??
    dataset.members.find((m) => m.roleTemplates.includes('principal') && !m.isCommonStaff) ??
    dataset.members.find((m) => m.roleTemplates.includes('principal'));
  const activeSignature = findActivePrincipalSignature(dataset.signatures);
  const myActiveClassMasterSig = findActiveClassMasterSignature(
    dataset.signatures,
    currentMember.uid
  );
  const principalDisplayName =
    activeSignature?.principalName || principalMember?.displayName || 'School Principal';

  // Role-scoped & sender-excluded notifications visible to current member
  const visibleNotifications = useMemo(
    () =>
      dataset.notifications.filter((n) =>
        isNotificationVisibleToMember(n, currentMember, {
          allowOwnerAudit: canReturnToOwner,
        })
      ),
    [dataset.notifications, currentMember, canReturnToOwner]
  );

  const unreadNotifications = useMemo(
    () =>
      countUnreadNotificationsForMember(dataset.notifications, currentMember, {
        allowOwnerAudit: canReturnToOwner,
      }),
    [dataset.notifications, currentMember, canReturnToOwner]
  );

  // Exact role-ordered navigation menu (identical in Live and Test; never injects System Owner overrides)
  const navItems = useMemo(() => {
    return buildRoleOrderedMenu(currentMember.roleTemplates, perms, false).map((item) => ({
      ...item,
      badgeCount: item.id === 'notifications' && unreadNotifications > 0 ? unreadNotifications : undefined,
    }));
  }, [currentMember.roleTemplates, perms, unreadNotifications]);

  // Reset to Dashboard when switching test roles if active section is unavailable
  useEffect(() => {
    if (!navItems.some((item) => item.id === section)) {
      setSection('overview');
    }
  }, [navItems, section]);

  // Helper factories
  const makeAudit = (
    action: string,
    targetType: string,
    targetId: string,
    reason?: string,
    previousValue?: string,
    newValue?: string
  ): AuditLogEntry => ({
    id: makeUniqueId('aud'),
    scope: 'school',
    environment: dataset.school.environment,
    schoolId: dataset.school.id,
    actorUid: currentMember.uid,
    actorName: currentMember.displayName,
    actorRole: staffDisplayRole,
    action,
    targetType,
    targetId,
    ...(previousValue !== undefined ? { previousValue } : {}),
    ...(newValue !== undefined ? { newValue } : {}),
    ...(reason !== undefined ? { reason } : {}),
    timestamp: new Date().toISOString(),
  });

  const makeNotification = (
    title: string,
    message: string,
    category: AppNotification['category'],
    targetRoles: NotificationTargetRole[],
    targetSection?: SchoolNavSectionId,
    targetUid?: string,
    targetUids?: string[],
    recordType?: string,
    recordId?: string
  ): AppNotification =>
    buildTargetedNotification({
      id: makeUniqueId('ntf'),
      schoolId: dataset.school.id,
      title,
      message,
      category,
      targetRoles,
      targetUid,
      targetUids,
      targetSection,
      recordType,
      recordId,
      actorUid: currentMember.uid,
      actorName: currentMember.displayName,
    });

  // Strict class-scoped recipient resolvers so notifications only reach respected role receivers.
  const getClassMasterUidsForClass = (classId?: string): string[] => {
    if (!classId) return [];
    const cls = dataset.classes.find((c) => c.id === classId);
    const uids = new Set<string>();
    if (cls?.classMasterUid) uids.add(cls.classMasterUid);
    for (const m of dataset.members) {
      if (m.status !== 'Active' || m.schoolId !== dataset.school.id) continue;
      if (m.classMasterClassIds?.includes(classId)) uids.add(m.uid);
    }
    uids.delete(currentMember.uid);
    return Array.from(uids);
  };

  const getAssignedTeacherUidsForClass = (
    classId?: string,
    extraUids: string[] = []
  ): string[] => {
    const uids = new Set<string>(extraUids.filter(Boolean));
    if (classId) {
      for (const a of dataset.subjectAssignments) {
        if (a.schoolId === dataset.school.id && a.classId === classId && a.isActive) {
          uids.add(a.teacherUid);
        }
      }
      for (const m of dataset.members) {
        if (m.status !== 'Active' || m.schoolId !== dataset.school.id) continue;
        if (m.assignedSubjectAssignments?.some((sa) => sa.classId === classId)) {
          uids.add(m.uid);
        }
      }
    }
    uids.delete(currentMember.uid);
    return Array.from(uids);
  };

  const upsertById = <T extends { id: string }>(list: T[], item: T): T[] => {
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx === -1) return [...list, item];
    const copy = [...list];
    copy[idx] = item;
    return copy;
  };

  // --- Handlers ---
  const handleSaveSchoolProfile = (patch: Partial<SchoolType>) => {
    const aud = makeAudit('Updated School Profile', 'school', dataset.school.id);
    onMutateDataset(
      {
        ...dataset,
        school: { ...dataset.school, ...patch, updatedAt: aud.timestamp },
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [{ sub: 'audit_logs', doc: aud }],
      patch
    );
  };

  const handleUploadSignature = (sig: SignatureVersion) => {
    const principalSig: SignatureVersion = {
      ...sig,
      role: 'principal',
      ownerUid: sig.ownerUid || principalMember?.uid || currentMember.uid,
    };
    const updatedSigs = dataset.signatures
      .filter((s) => s.role !== 'class_master' && s.isActive)
      .map((s) => ({ ...s, isActive: false }));
    const unchangedSigs = dataset.signatures.filter(
      (s) => s.role === 'class_master' || !s.isActive
    );
    const aud = makeAudit('Uploaded Principal Signature', 'signature', principalSig.id, `Version v${principalSig.version}`);
    onMutateDataset(
      {
        ...dataset,
        signatures: [...unchangedSigs, ...updatedSigs, principalSig],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...updatedSigs.map((s) => ({ sub: 'signatures', doc: s })),
        { sub: 'signatures', doc: principalSig },
        { sub: 'audit_logs', doc: aud },
      ]
    );
  };

  const handleUploadClassMasterSignature = async (payload: {
    dataUrl: string;
    mimeType: string;
    byteSize: number;
  }): Promise<void> => {
    const ownSigs = dataset.signatures.filter(
      (s) => s.role === 'class_master' && s.ownerUid === currentMember.uid
    );
    const nextVersion = ownSigs.reduce((max, s) => Math.max(max, s.version), 0) + 1;
    const deactivatedOwn = ownSigs
      .filter((s) => s.isActive)
      .map((s) => ({ ...s, isActive: false }));
    const otherSigs = dataset.signatures.filter(
      (s) => !(s.role === 'class_master' && s.ownerUid === currentMember.uid)
    );
    const inactiveOwn = ownSigs.filter((s) => !s.isActive);
    const newSig: SignatureVersion = {
      id: makeUniqueId('sigcm'),
      schoolId: dataset.school.id,
      version: nextVersion,
      principalName: currentMember.displayName,
      role: 'class_master',
      ownerUid: currentMember.uid,
      storageType: 'inline_data_url',
      dataUrl: payload.dataUrl,
      mimeType: payload.mimeType,
      byteSize: payload.byteSize,
      isActive: true,
      uploadedBy: currentMember.uid,
      uploadedByName: currentMember.displayName,
      uploadedAt: new Date().toISOString(),
    };
    const aud = makeAudit(
      'Uploaded Class Master Signature',
      'signature',
      newSig.id,
      `${currentMember.displayName} · Version v${newSig.version}`
    );
    let errorMsg = '';
    const committed = await onMutateDataset(
      {
        ...dataset,
        signatures: [...otherSigs, ...inactiveOwn, ...deactivatedOwn, newSig],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...deactivatedOwn.map((s) => ({ sub: 'signatures', doc: s })),
        { sub: 'signatures', doc: newSig },
        { sub: 'audit_logs', doc: aud },
      ],
      undefined,
      undefined,
      {
        commitBeforeOptimistic: true,
        onError: (msg) => {
          errorMsg = msg;
        },
      }
    );
    if (committed === false) {
      throw new Error(errorMsg || 'Could not save your signature right now. Please try again.');
    }
  };

  const handleSaveAssessments = async (
    records: AssessmentRecord[],
    actionLabel: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (records.length === 0) {
      return { ok: false, error: 'No assessment records to save.' };
    }
    // Enforce hard lock against ordinary editing of Issued / Approved records
    const lockedAttempt = records.find((r) => {
      const existing = dataset.assessments.find((a) => a.id === r.id);
      if (
        existing &&
        (existing.status === 'Published' ||
          existing.status === 'Approved' ||
          existing.status === 'Report Card Generated')
      ) {
        return true;
      }
      const hasIssuedCard = dataset.reportCards.some(
        (rc) =>
          rc.studentId === r.studentId &&
          rc.sessionId === r.sessionId &&
          rc.termId === r.termId &&
          rc.classId === r.classId &&
          rc.status === 'Published' &&
          rc.isLatest !== false
      );
      return hasIssuedCard;
    });
    if (lockedAttempt) {
      return {
        ok: false,
        error: 'Results for this student/class are already Issued and locked. Submit changes through Corrections.',
      };
    }
    const targetCw = findClassWorkflow(
      dataset.classWorkflows,
      records[0]?.sessionId ?? '',
      records[0]?.termId ?? '',
      records[0]?.classId ?? ''
    );
    const isPreVerificationUpdate = Boolean(
      targetCw?.submittedAt &&
        ['Submitted to Exam Officer', 'Partially Submitted', 'Supplementary Submissions', 'Ready for Verification'].includes(
          targetCw.status
        )
    );
    let nextAssessments = [...dataset.assessments];
    for (const r of records) {
      nextAssessments = upsertById(nextAssessments, r);
    }
    const aud = makeAudit(
      isPreVerificationUpdate ? `${actionLabel} (Pre-Verification Edit)` : actionLabel,
      'assessments',
      records[0]?.subjectId ?? 'batch',
      `${records.length} student records${isPreVerificationUpdate ? ' — edited while class awaiting Exam Officer verification' : ''}`
    );
    const isSubmitted = records.some((r) => r.status === 'Submitted' || r.status === 'Resubmitted');
    const ops: Array<{ sub: string; doc: { id?: string; uid?: string } }> = [
      ...records.map((r) => ({ sub: 'assessments', doc: r })),
      { sub: 'audit_logs', doc: aud },
    ];
    let nextNotifications = dataset.notifications;
    if (isSubmitted) {
      const targetClassId = records[0]?.classId;
      const cls = dataset.classes.find((c) => c.id === targetClassId);
      const sub = dataset.subjects.find((s) => s.id === records[0]?.subjectId);
      const classLabel = cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : 'class';
      const subLabel = sub ? `${sub.code} | ${sub.name}` : 'subject';
      const isResubmission = records.some((r) => r.status === 'Resubmitted');
      const title = isResubmission ? 'Subject Scores Re-submitted' : 'Subject Scores Submitted';
      const message = `${currentMember.displayName} ${isResubmission ? 'updated and re-submitted' : 'submitted'} ${subLabel} scores for ${classLabel}.`;

      const examOfficerUids = resolveNotificationRecipientsByRoles({
        members: dataset.members,
        schoolId: dataset.school.id,
        targetRoles: ['exam_officer'],
        actorUid: currentMember.uid,
      });
      const classMasterUids = getClassMasterUidsForClass(targetClassId).filter(
        (uid) => !examOfficerUids.includes(uid)
      );
      if (examOfficerUids.length > 0) {
        const eoNtf = makeNotification(
          title,
          `${message} Ready for Exam Officer verification.`,
          'result_submission',
          ['exam_officer'],
          'verification',
          undefined,
          examOfficerUids,
          'class',
          targetClassId
        );
        nextNotifications = [eoNtf, ...nextNotifications];
        ops.push({ sub: 'notifications', doc: eoNtf });
      }
      if (classMasterUids.length > 0) {
        const cmNtf = makeNotification(
          title,
          message,
          'result_submission',
          ['class_master'],
          'approvals',
          undefined,
          classMasterUids,
          'class',
          targetClassId
        );
        nextNotifications = [cmNtf, ...nextNotifications];
        ops.push({ sub: 'notifications', doc: cmNtf });
      }
    }
    // Automatically advance matching Exam Officer single-field correction requests to Class Master review
    const now = new Date().toISOString();
    let nextCorrections = dataset.corrections;
    const updatedCorrections: ResultCorrectionRequest[] = [];
    for (const rec of records) {
      const matchingCorr = nextCorrections.find(
        (c) =>
          c.schoolId === dataset.school.id &&
          c.sessionId === rec.sessionId &&
          c.termId === rec.termId &&
          c.classId === rec.classId &&
          c.subjectId === rec.subjectId &&
          c.studentId === rec.studentId &&
          Boolean(c.isExamOfficerInitiated) &&
          (c.status === 'Correction Requested' || c.status === 'Returned to Teacher')
      );
      if (matchingCorr) {
        const newVal = Number(rec[matchingCorr.field] ?? matchingCorr.originalValue);
        const updCorr: ResultCorrectionRequest = {
          ...matchingCorr,
          proposedValue: newVal,
          teacherRequestedValue: newVal,
          correctedByUid: currentMember.uid,
          correctedByName: currentMember.displayName,
          correctedAt: now,
          status: 'Resubmitted to Class Master',
        };
        updatedCorrections.push(updCorr);
        nextCorrections = nextCorrections.map((c) => (c.id === updCorr.id ? updCorr : c));
        ops.push({ sub: 'corrections', doc: updCorr });
      }
    }
    let errorMsg = '';
    const result = await onMutateDataset(
      {
        ...dataset,
        assessments: nextAssessments,
        corrections: nextCorrections,
        notifications: nextNotifications,
        auditLogs: [aud, ...dataset.auditLogs],
      },
      ops,
      undefined,
      undefined,
      {
        commitBeforeOptimistic: true,
        onError: (msg) => {
          errorMsg = msg;
        },
      }
    );
    if (result === false) {
      return {
        ok: false,
        error:
          errorMsg ||
          'Scores could not be saved. Your entered values are still kept on screen — please try again.',
      };
    }
    return { ok: true };
  };

  const validateAssessmentIntegers = (records: AssessmentRecord[]): string | null => {
    for (const r of records) {
      if (!Number.isFinite(r.maxCa1) || r.maxCa1 <= 0 || !Number.isFinite(r.maxCa2) || r.maxCa2 < 0 || !Number.isFinite(r.maxExam) || r.maxExam <= 0) {
        return 'One or more assessment records have invalid CA/Exam maximum marks configured. Please contact the Principal to review CA & Exam Settings.';
      }
      if (r.ca1 !== null && (!Number.isInteger(r.ca1) || r.ca1 < 0 || r.ca1 > r.maxCa1)) {
        return `Invalid CA 1 score (${String(r.ca1)}) detected. Scores must be whole numbers between 0 and ${r.maxCa1}.`;
      }
      if (r.ca2 !== null && (!Number.isInteger(r.ca2) || r.ca2 < 0 || r.ca2 > r.maxCa2)) {
        return `Invalid CA 2 score (${String(r.ca2)}) detected. Scores must be whole numbers between 0 and ${r.maxCa2}.`;
      }
      if (r.exam !== null && (!Number.isInteger(r.exam) || r.exam < 0 || r.exam > r.maxExam)) {
        return `Invalid Exam score (${String(r.exam)}) detected. Scores must be whole numbers between 0 and ${r.maxExam}.`;
      }
    }
    return null;
  };

  const handleSubmitClassForVerification = async (
    classId: string,
    options?: {
      isPartial?: boolean;
      submittedSubjectIds?: string[];
      outstandingSubjectIds?: string[];
      readyToForwardIds?: string[];
      note?: string;
    }
  ): Promise<{ ok: boolean; error?: string }> => {
    const now = new Date().toISOString();
    const cls = dataset.classes.find((c) => c.id === classId);
    const sessionId = dataset.school.activeSessionId;
    const termId = dataset.school.activeTermId;
    const existingCw = findClassWorkflow(dataset.classWorkflows, sessionId, termId, classId);
    const targetForwardSet = new Set(options?.readyToForwardIds ?? []);
    const isScopedForward = targetForwardSet.size > 0;
    const isSupplementaryRun = Boolean(existingCw?.submittedAt && isScopedForward);

    const updated: AssessmentRecord[] = [];
    const nextAssessments = dataset.assessments.map((a) => {
      const inPeriod = a.classId === classId && a.sessionId === sessionId && a.termId === termId;
      if (!inPeriod) return a;
      const shouldLockThis = isScopedForward
        ? targetForwardSet.has(a.subjectId) &&
          ['Draft', 'Submitted', 'Resubmitted', 'Returned for correction'].includes(a.status)
        : a.status === 'Draft' || a.status === 'Returned for correction';
      if (shouldLockThis) {
        const nextStatus = a.status === 'Returned for correction' ? 'Resubmitted' : 'Submitted';
        const rec: AssessmentRecord = {
          ...a,
          status: nextStatus as AssessmentRecord['status'],
          submittedAt: a.submittedAt || now,
          lockedByClassSubmissionAt: now,
          ...(isSupplementaryRun
            ? { isSupplementary: true, supplementarySubmittedAt: now }
            : {}),
          updatedAt: now,
        };
        updated.push(rec);
        return rec;
      }
      return a;
    });
    if (updated.length === 0) {
      return { ok: false, error: 'No eligible assessment records were ready to forward for this class.' };
    }
    const validationErr = validateAssessmentIntegers(updated);
    if (validationErr) return { ok: false, error: validationErr };

    const submittedSubjectIds = Array.from(
      new Set([
        ...(existingCw?.submittedSubjectIds ?? []),
        ...(options?.submittedSubjectIds ?? updated.map((u) => u.subjectId)),
      ])
    );
    const outstandingSubjectIds = (options?.outstandingSubjectIds ?? []).filter(
      (id) => !submittedSubjectIds.includes(id)
    );
    const isPartial = Boolean(options?.isPartial && outstandingSubjectIds.length > 0);
    const nextSupplementary = [...(existingCw?.supplementarySubmissions ?? [])];
    if (isSupplementaryRun) {
      for (const sid of targetForwardSet) {
        const sub = dataset.subjects.find((s) => s.id === sid);
        const teacherRec = updated.find((u) => u.subjectId === sid);
        const teacherMember = dataset.members.find((m) => m.uid === teacherRec?.teacherUid);
        if (!nextSupplementary.some((entry) => entry.subjectId === sid)) {
          nextSupplementary.push({
            subjectId: sid,
            subjectCode: sub?.code,
            subjectName: sub?.name,
            submittedByUid: teacherMember?.uid || currentMember.uid,
            submittedByName: teacherMember?.displayName || currentMember.displayName,
            submittedAt: now,
            classMasterUid: currentMember.uid,
            classMasterName: currentMember.displayName,
            forwardedAt: now,
          });
        }
      }
    }

    const cwId = makeClassWorkflowId(sessionId, termId, classId);
    const nextWorkflow: ClassWorkflowRecord = {
      id: cwId,
      schoolId: dataset.school.id,
      sessionId,
      termId,
      classId,
      status: isPartial
        ? 'Partially Submitted'
        : isSupplementaryRun
        ? 'Supplementary Submissions'
        : 'Ready for Verification',
      isPartial,
      submittedByUid: existingCw?.submittedByUid || currentMember.uid,
      submittedByName: existingCw?.submittedByName || currentMember.displayName,
      submittedAt: existingCw?.submittedAt || now,
      submissionNote: options?.note ?? existingCw?.submissionNote,
      submittedSubjectIds,
      outstandingSubjectIds,
      supplementarySubmissions: nextSupplementary,
      verifiedByUid: existingCw?.verifiedByUid,
      verifiedByName: existingCw?.verifiedByName,
      verifiedAt: existingCw?.verifiedAt,
      updatedAt: now,
    };
    const nextWorkflows = [
      ...(dataset.classWorkflows ?? []).filter((w) => w.id !== cwId),
      nextWorkflow,
    ];

    const actionDesc = isPartial
      ? `Partial submission (${updated.length} records, ${outstandingSubjectIds.length} outstanding subject(s))`
      : isSupplementaryRun
      ? `Supplementary submission (${updated.length} records)`
      : `${updated.length} records submitted`;
    const aud = makeAudit('Submitted Class for Verification', 'class', classId, actionDesc);
    const classLabel = cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : 'Class';
    const examOfficerUids = resolveNotificationRecipientsByRoles({
      members: dataset.members,
      schoolId: dataset.school.id,
      targetRoles: ['exam_officer'],
      actorUid: currentMember.uid,
    });
    const principalOnlyUids = resolveNotificationRecipientsByRoles({
      members: dataset.members,
      schoolId: dataset.school.id,
      targetRoles: ['principal'],
      actorUid: currentMember.uid,
      excludedUids: examOfficerUids,
    });
    const newNotifications: AppNotification[] = [];
    if (examOfficerUids.length > 0) {
      const eoTitle = isPartial
        ? 'Partial Class Results Submitted'
        : isSupplementaryRun
        ? 'Supplementary Subject Results Submitted'
        : 'Class Results Ready for Verification';
      const eoBody = isPartial
        ? `${classLabel} was partially submitted by ${currentMember.displayName} (${outstandingSubjectIds.length} subject(s) still outstanding). Submitted subjects are locked; verification waits until all subjects arrive.`
        : isSupplementaryRun
        ? `Supplementary subject submission for ${classLabel} was forwarded by ${currentMember.displayName}.`
        : `${classLabel} was submitted by ${currentMember.displayName} for Exam Officer verification.`;
      newNotifications.push(
        makeNotification(
          eoTitle,
          eoBody,
          'result_submission',
          ['exam_officer'],
          'verification',
          undefined,
          examOfficerUids,
          'class',
          classId
        )
      );
    }
    if (principalOnlyUids.length > 0) {
      newNotifications.push(
        makeNotification(
          isPartial ? 'Partial Class Submission (Read-Only)' : 'Class Results Submitted (Read-Only)',
          `${classLabel} was submitted by ${currentMember.displayName} and routed to the Exam Officer for verification.`,
          'result_submission',
          ['principal'],
          'monitoring',
          undefined,
          principalOnlyUids,
          'class',
          classId
        )
      );
    }
    let errorMsg = '';
    const committed = await onMutateDataset(
      {
        ...dataset,
        assessments: nextAssessments,
        classWorkflows: nextWorkflows,
        notifications: [...newNotifications, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...updated.map((r) => ({ sub: 'assessments', doc: r })),
        { sub: 'class_workflows', doc: nextWorkflow },
        ...newNotifications.map((n) => ({ sub: 'notifications', doc: n })),
        { sub: 'audit_logs', doc: aud },
      ],
      undefined,
      undefined,
      {
        commitBeforeOptimistic: true,
        onError: (msg) => {
          errorMsg = msg;
        },
      }
    );
    if (committed === false) {
      return {
        ok: false,
        error: errorMsg || 'Could not submit class results. Existing records were preserved.',
      };
    }
    return { ok: true };
  };

  const handleVerifyClass = async (
    classId: string,
    rows: ClassResultSummaryRow[]
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!canVerifyResults) {
      return {
        ok: false,
        error: 'You do not hold Exam Officer verification permission for this school.',
      };
    }
    const now = new Date().toISOString();
    const cls = dataset.classes.find((c) => c.id === classId);
    const rowIds = new Set(rows.map((r) => r.studentId));
    if (rowIds.size === 0) {
      return { ok: false, error: 'No complete submitted student results were selected for verification.' };
    }
    const updated: AssessmentRecord[] = [];
    const nextAssessments = dataset.assessments.map((a) => {
      if (
        a.classId === classId &&
        a.sessionId === dataset.school.activeSessionId &&
        a.termId === dataset.school.activeTermId &&
        rowIds.has(a.studentId) &&
        ['Submitted', 'Resubmitted'].includes(a.status)
      ) {
        const rec: AssessmentRecord = {
          ...a,
          status: 'Verified',
          verifiedByUid: currentMember.uid,
          verifiedByName: currentMember.displayName,
          verifiedAt: now,
          updatedAt: now,
        };
        updated.push(rec);
        return rec;
      }
      return a;
    });
    if (updated.length === 0) {
      return {
        ok: false,
        error: 'No Submitted or Resubmitted records matched the selected students. Refresh and confirm results have not already been verified.',
      };
    }
    const validationErr = validateAssessmentIntegers(updated);
    if (validationErr) return { ok: false, error: validationErr };

    const aud = makeAudit(
      'Exam Officer Verified Class Results',
      'class',
      classId,
      `${rows.length} student results (${updated.length} records) verified and ready for report card generation`
    );
    const classLabel = cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : 'class';
    const examOfficerUids = resolveNotificationRecipientsByRoles({
      members: dataset.members,
      schoolId: dataset.school.id,
      targetRoles: ['exam_officer'],
      actorUid: currentMember.uid,
    });
    const principalOnlyUids = resolveNotificationRecipientsByRoles({
      members: dataset.members,
      schoolId: dataset.school.id,
      targetRoles: ['principal'],
      actorUid: currentMember.uid,
      excludedUids: examOfficerUids,
    });
    const newNotifications: AppNotification[] = [];
    if (examOfficerUids.length > 0) {
      newNotifications.push(
        makeNotification(
          'Results Verified — Ready for Report Cards',
          `${currentMember.displayName} verified ${rows.length} student result(s) for ${classLabel}. Ready to generate and publish report cards.`,
          'result_verification',
          ['exam_officer'],
          'report_cards',
          undefined,
          examOfficerUids,
          'class',
          classId
        )
      );
    }
    if (principalOnlyUids.length > 0) {
      newNotifications.push(
        makeNotification(
          'Class Results Verified (Read-Only)',
          `Exam Officer ${currentMember.displayName} verified ${rows.length} student result(s) for ${classLabel}.`,
          'result_verification',
          ['principal'],
          'monitoring',
          undefined,
          principalOnlyUids,
          'class',
          classId
        )
      );
    }
    const cwId = makeClassWorkflowId(dataset.school.activeSessionId, dataset.school.activeTermId, classId);
    const existingCw = findClassWorkflow(
      dataset.classWorkflows,
      dataset.school.activeSessionId,
      dataset.school.activeTermId,
      classId
    );
    const verifiedWorkflow: ClassWorkflowRecord = {
      id: cwId,
      schoolId: dataset.school.id,
      sessionId: dataset.school.activeSessionId,
      termId: dataset.school.activeTermId,
      classId,
      status: 'Verified',
      isPartial: false,
      submittedByUid: existingCw?.submittedByUid,
      submittedByName: existingCw?.submittedByName,
      submittedAt: existingCw?.submittedAt || now,
      submittedSubjectIds: existingCw?.submittedSubjectIds ?? Array.from(new Set(updated.map((u) => u.subjectId))),
      outstandingSubjectIds: [],
      supplementarySubmissions: existingCw?.supplementarySubmissions ?? [],
      verifiedByUid: currentMember.uid,
      verifiedByName: currentMember.displayName,
      verifiedAt: now,
      updatedAt: now,
    };
    const classMasterUids = getClassMasterUidsForClass(classId).filter(
      (uid) => uid !== currentMember.uid
    );
    if (classMasterUids.length > 0) {
      newNotifications.push(
        makeNotification(
          'Class Results Verified',
          VERIFICATION_READY_CLASS_MESSAGE,
          'result_verification',
          ['class_master'],
          'approvals',
          undefined,
          classMasterUids,
          'class',
          classId
        )
      );
    }
    let errorMsg = '';
    const nextDatasetWithResults: SchoolDataset = {
      ...dataset,
      assessments: nextAssessments,
      classWorkflows: [
        ...(dataset.classWorkflows ?? []).filter((w) => w.id !== cwId),
        verifiedWorkflow,
      ],
      notifications: [...newNotifications, ...dataset.notifications],
      auditLogs: [aud, ...dataset.auditLogs],
    };
    // Commit verified assessments + workflow + audit log atomically first so a notification write issue can never block verification.
    const committed = await onMutateDataset(
      {
        ...dataset,
        assessments: nextAssessments,
        classWorkflows: nextDatasetWithResults.classWorkflows,
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...updated.map((r) => ({
          sub: 'assessments',
          doc: r,
          patch: {
            status: 'Verified',
            verifiedByUid: currentMember.uid,
            verifiedByName: currentMember.displayName,
            verifiedAt: now,
            updatedAt: now,
          },
        })),
        { sub: 'class_workflows', doc: verifiedWorkflow },
        { sub: 'audit_logs', doc: aud },
      ],
      undefined,
      undefined,
      {
        commitBeforeOptimistic: true,
        onError: (msg) => {
          errorMsg = msg;
        },
      }
    );
    if (committed === false) {
      return {
        ok: false,
        error:
          errorMsg ||
          'Verification could not be saved. Existing records were preserved — please check your permissions and connection, then try again.',
      };
    }
    if (newNotifications.length > 0) {
      void onMutateDataset(
        nextDatasetWithResults,
        newNotifications.map((n) => ({ sub: 'notifications', doc: n })),
        undefined,
        undefined,
        {
          commitBeforeOptimistic: true,
          onError: () => undefined,
        }
      );
    }
    return { ok: true };
  };

  const handleReturnClass = async (
    classId: string,
    reason: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!canReturnResults && !canVerifyResults) {
      return { ok: false, error: 'You do not have permission to return results for correction.' };
    }
    const now = new Date().toISOString();
    const cls = dataset.classes.find((c) => c.id === classId);
    const updated: AssessmentRecord[] = [];
    const nextAssessments = dataset.assessments.map((a) => {
      if (
        a.classId === classId &&
        a.sessionId === dataset.school.activeSessionId &&
        a.termId === dataset.school.activeTermId &&
        ['Submitted', 'Resubmitted', 'Verified'].includes(a.status)
      ) {
        const rec: AssessmentRecord = {
          ...a,
          status: 'Returned for correction',
          returnReason: reason,
          updatedAt: now,
        };
        updated.push(rec);
        return rec;
      }
      return a;
    });
    if (updated.length === 0) {
      return { ok: false, error: 'No Submitted, Resubmitted, or Verified records are available to return in this class.' };
    }
    const validationErr = validateAssessmentIntegers(updated);
    if (validationErr) return { ok: false, error: validationErr };

    const aud = makeAudit('Returned Class Results for Correction', 'class', classId, reason.slice(0, 200));
    const classLabel = cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : 'class';
    const classTeachersAndMasterUids = Array.from(
      new Set([
        ...getAssignedTeacherUidsForClass(
          classId,
          updated.map((r) => r.teacherUid).filter((u): u is string => Boolean(u))
        ),
        ...getClassMasterUidsForClass(classId),
      ])
    ).filter((uid) => uid !== currentMember.uid);
    const principalOnlyUids = resolveNotificationRecipientsByRoles({
      members: dataset.members,
      schoolId: dataset.school.id,
      targetRoles: ['principal'],
      actorUid: currentMember.uid,
      excludedUids: classTeachersAndMasterUids,
    });
    const newNotifications: AppNotification[] = [];
    if (classTeachersAndMasterUids.length > 0) {
      newNotifications.push(
        makeNotification(
          'Results Returned for Correction',
          `${currentMember.displayName} returned ${classLabel} results: ${reason}`,
          'result_return',
          ['subject_teacher', 'class_master'],
          'assessments',
          undefined,
          classTeachersAndMasterUids,
          'class',
          classId
        )
      );
    }
    if (principalOnlyUids.length > 0) {
      newNotifications.push(
        makeNotification(
          'Class Results Returned (Read-Only)',
          `Exam Officer ${currentMember.displayName} returned ${classLabel} results for correction: ${reason}`,
          'result_return',
          ['principal'],
          'monitoring',
          undefined,
          principalOnlyUids,
          'class',
          classId
        )
      );
    }
    let errorMsg = '';
    const committed = await onMutateDataset(
      {
        ...dataset,
        assessments: nextAssessments,
        notifications: [...newNotifications, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...updated.map((r) => ({
          sub: 'assessments',
          doc: r,
          patch: {
            status: 'Returned for correction',
            returnReason: reason,
            updatedAt: now,
          },
        })),
        ...newNotifications.map((n) => ({ sub: 'notifications', doc: n })),
        { sub: 'audit_logs', doc: aud },
      ],
      undefined,
      undefined,
      {
        commitBeforeOptimistic: true,
        onError: (msg) => {
          errorMsg = msg;
        },
      }
    );
    if (committed === false) {
      return {
        ok: false,
        error: errorMsg || 'Could not return class results. Existing records were preserved.',
      };
    }
    return { ok: true };
  };

  // Exam Officer finalizes VERIFIED results (NO Principal approval gate required).
  const handleApproveClass = async (
    classId: string,
    rows: ClassResultSummaryRow[],
    overrides: Record<string, { teacherRemark?: string; principalRemark?: string; reason?: string }>
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!canApproveResults) {
      return {
        ok: false,
        error: 'Only the Exam Officer holds permission to finalize verified results.',
      };
    }
    const now = new Date().toISOString();
    const cls = dataset.classes.find((c) => c.id === classId);
    const rowIds = new Set(rows.map((r) => r.studentId));
    const updated: AssessmentRecord[] = [];
    const nextAssessments = dataset.assessments.map((a) => {
      if (
        a.classId === classId &&
        a.sessionId === dataset.school.activeSessionId &&
        a.termId === dataset.school.activeTermId &&
        rowIds.has(a.studentId) &&
        a.status === 'Verified'
      ) {
        const rec: AssessmentRecord = {
          ...a,
          status: 'Approved',
          approvedByUid: currentMember.uid,
          approvedByName: currentMember.displayName,
          approvedAt: now,
          updatedAt: now,
        };
        updated.push(rec);
        return rec;
      }
      return a;
    });
    if (updated.length === 0) {
      return {
        ok: false,
        error: 'No Verified assessment records were eligible to finalize. Verify submitted results first.',
      };
    }
    const validationErr = validateAssessmentIntegers(updated);
    if (validationErr) return { ok: false, error: validationErr };

    const ovrCount = Object.keys(overrides).length;
    const aud = makeAudit(
      'Exam Officer Finalized Verified Results',
      'class',
      classId,
      `${rows.length} student results finalized${ovrCount ? ` (${ovrCount} remark overrides)` : ''}`
    );
    const principalOnlyUids = resolveNotificationRecipientsByRoles({
      members: dataset.members,
      schoolId: dataset.school.id,
      targetRoles: ['principal'],
      actorUid: currentMember.uid,
    });
    const finalizeTargets = Array.from(
      new Set([...principalOnlyUids, ...(cls?.classMasterUid ? [cls.classMasterUid] : [])])
    ).filter((uid) => uid !== currentMember.uid);
    const newNotifications: AppNotification[] = [];
    if (finalizeTargets.length > 0) {
      newNotifications.push(
        makeNotification(
          'Class Results Finalized (Read-Only)',
          `Exam Officer ${currentMember.displayName} finalized ${rows.length} verified result(s) for ${cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : 'class'}.`,
          'result_approval',
          ['principal', 'class_master'],
          'monitoring',
          undefined,
          finalizeTargets,
          'class',
          classId
        )
      );
    }
    const cwId = makeClassWorkflowId(dataset.school.activeSessionId, dataset.school.activeTermId, classId);
    const existingCw = findClassWorkflow(
      dataset.classWorkflows,
      dataset.school.activeSessionId,
      dataset.school.activeTermId,
      classId
    );
    const approvedWorkflow: ClassWorkflowRecord = {
      id: cwId,
      schoolId: dataset.school.id,
      sessionId: dataset.school.activeSessionId,
      termId: dataset.school.activeTermId,
      classId,
      status: 'Approved',
      isPartial: false,
      submittedByUid: existingCw?.submittedByUid,
      submittedByName: existingCw?.submittedByName,
      submittedAt: existingCw?.submittedAt || now,
      submittedSubjectIds: existingCw?.submittedSubjectIds ?? Array.from(new Set(updated.map((u) => u.subjectId))),
      outstandingSubjectIds: [],
      supplementarySubmissions: existingCw?.supplementarySubmissions ?? [],
      verifiedByUid: existingCw?.verifiedByUid,
      verifiedByName: existingCw?.verifiedByName,
      verifiedAt: existingCw?.verifiedAt,
      approvedByUid: currentMember.uid,
      approvedByName: currentMember.displayName,
      approvedAt: now,
      updatedAt: now,
    };
    let errorMsg = '';
    const committed = await onMutateDataset(
      {
        ...dataset,
        assessments: nextAssessments,
        classWorkflows: [
          ...(dataset.classWorkflows ?? []).filter((w) => w.id !== cwId),
          approvedWorkflow,
        ],
        notifications: [...newNotifications, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...updated.map((r) => ({
          sub: 'assessments',
          doc: r,
          patch: {
            status: 'Approved',
            approvedByUid: currentMember.uid,
            approvedByName: currentMember.displayName,
            approvedAt: now,
            updatedAt: now,
          },
        })),
        { sub: 'class_workflows', doc: approvedWorkflow },
        ...newNotifications.map((n) => ({ sub: 'notifications', doc: n })),
        { sub: 'audit_logs', doc: aud },
      ],
      undefined,
      undefined,
      {
        commitBeforeOptimistic: true,
        onError: (msg) => {
          errorMsg = msg;
        },
      }
    );
    if (committed === false) {
      return {
        ok: false,
        error: errorMsg || 'Finalization could not be saved. Existing records were preserved.',
      };
    }
    return { ok: true };
  };

  // Exam Officer ONLY: generates report-card snapshots from Verified or Finalized results
  const handleGenerateReportCards = async (
    classId: string
  ): Promise<{ ok: boolean; error?: string; count?: number }> => {
    if (!canGenerateCards) {
      return { ok: false, error: 'Only the Exam Officer can generate report cards.' };
    }
    const now = new Date().toISOString();
    const cls = dataset.classes.find((c) => c.id === classId);
    if (!cls) return { ok: false, error: 'Selected class could not be found.' };
    const gradeBands = dataset.gradingConfigs[0]?.bands ?? [];
    const remarkBands = dataset.remarkConfigs[0]?.bands ?? [];
    const activeSig = findActivePrincipalSignature(dataset.signatures);
    const cmSigInfo = resolveClassMasterSignatureForClass(dataset, classId);

    const summaries = buildClassResultSummaries({
      schoolClass: cls,
      students: dataset.students,
      subjects: dataset.subjects,
      assessments: dataset.assessments,
      sessionId: dataset.school.activeSessionId,
      termId: dataset.school.activeTermId,
      gradeBands,
      remarkBands,
    }).filter(
      (r) =>
        r.isComplete &&
        (r.overallStatus === 'Verified' || r.overallStatus === 'Approved')
    );

    const hasIssuedCards = dataset.reportCards.some(
      (rc) =>
        rc.classId === classId &&
        rc.sessionId === dataset.school.activeSessionId &&
        rc.termId === dataset.school.activeTermId &&
        rc.status === 'Published' &&
        rc.isLatest !== false
    );
    if (hasIssuedCards) {
      return {
        ok: false,
        error: 'Report cards for this class have already been Issued. Duplicate generation is blocked — use Corrections to update an issued card in place.',
      };
    }

    if (summaries.length === 0) {
      return {
        ok: false,
        error: 'No complete Verified or Finalized student results are ready for report card generation in this class.',
      };
    }

    const newSnapshots: ReportCardSnapshot[] = summaries.map((row) => {
      const priorRevs = dataset.reportCards.filter(
        (rc) =>
          rc.studentId === row.studentId &&
          rc.sessionId === dataset.school.activeSessionId &&
          rc.termId === dataset.school.activeTermId
      );
      const nextRev = priorRevs.reduce((m, rc) => Math.max(m, rc.revisionNumber), 0) + 1;
      const sampleRec = dataset.assessments.find(
        (a) =>
          a.classId === classId &&
          a.studentId === row.studentId &&
          a.sessionId === dataset.school.activeSessionId &&
          a.termId === dataset.school.activeTermId
      );
      return {
        id: makeUniqueId('rc'),
        schoolId: dataset.school.id,
        environment: dataset.school.environment,
        sessionId: dataset.school.activeSessionId,
        sessionName: activeSession?.name ?? '',
        termId: dataset.school.activeTermId,
        termName: activeTerm?.name ?? '',
        classId,
        className: formatClassFullLabel(cls.name, cls.arm, cls.departmentCode),
        studentId: row.studentId,
        studentName: row.studentName,
        studentNumber: row.studentNumber,
        schoolName: dataset.school.name,
        schoolAddress: dataset.school.address,
        schoolContact: `${dataset.school.contactEmail} · ${dataset.school.contactPhone}`,
        subjects: row.lines,
        aggregate: row.aggregate,
        average: row.average,
        position: row.position,
        positionDisplay: row.positionDisplay,
        totalStudentsInClass: summaries.length,
        teacherRemark: row.teacherRemark,
        principalRemark: row.principalRemark,
        nextTermResumptionDate: activeTerm?.nextTermResumptionDate ?? '',
        gradingConfigSnapshot: gradeBands,
        remarkConfigSnapshot: remarkBands,
        signatureVersionId: activeSig?.id,
        signaturePrincipalName: principalDisplayName,
        classMasterSignatureVersionId: cmSigInfo.signatureVersionId,
        classMasterName: cmSigInfo.name,
        status: 'Approved',
        verifiedByName: sampleRec?.verifiedByName ?? findClassWorkflow(dataset.classWorkflows, dataset.school.activeSessionId, dataset.school.activeTermId, classId)?.verifiedByName,
        verifiedAt: sampleRec?.verifiedAt ?? findClassWorkflow(dataset.classWorkflows, dataset.school.activeSessionId, dataset.school.activeTermId, classId)?.verifiedAt,
        approvedByUid:
          sampleRec?.approvedByUid ??
          findClassWorkflow(dataset.classWorkflows, dataset.school.activeSessionId, dataset.school.activeTermId, classId)?.approvedByUid ??
          sampleRec?.verifiedByUid ??
          currentMember.uid,
        approvedByName:
          sampleRec?.approvedByName ??
          findClassWorkflow(dataset.classWorkflows, dataset.school.activeSessionId, dataset.school.activeTermId, classId)?.approvedByName ??
          sampleRec?.verifiedByName ??
          currentMember.displayName,
        approvedAt:
          sampleRec?.approvedAt ??
          findClassWorkflow(dataset.classWorkflows, dataset.school.activeSessionId, dataset.school.activeTermId, classId)?.approvedAt ??
          now,
        generatedByUid: currentMember.uid,
        generatedByName: currentMember.displayName,
        generatedAt: now,
        revisionNumber: nextRev,
        createdAt: now,
      };
    });

    const rowIds = new Set(summaries.map((s) => s.studentId));
    const updatedAssessments: AssessmentRecord[] = [];
    const nextAssessments = dataset.assessments.map((a) => {
      if (
        a.classId === classId &&
        a.sessionId === dataset.school.activeSessionId &&
        a.termId === dataset.school.activeTermId &&
        rowIds.has(a.studentId) &&
        (a.status === 'Verified' || a.status === 'Approved')
      ) {
        const rec = { ...a, status: 'Report Card Generated' as const, updatedAt: now };
        updatedAssessments.push(rec);
        return rec;
      }
      return a;
    });

    const aud = makeAudit(
      'Generated Report Cards',
      'class',
      classId,
      `Exam Officer generated ${newSnapshots.length} report card snapshots`
    );
    // Unpublished report cards are strictly private to Exam Officer — notify Principal read-only only.
    const principalOnlyUids = resolveNotificationRecipientsByRoles({
      members: dataset.members,
      schoolId: dataset.school.id,
      targetRoles: ['principal'],
      actorUid: currentMember.uid,
    });
    const newNotifications: AppNotification[] = [];
    if (principalOnlyUids.length > 0) {
      newNotifications.push(
        makeNotification(
          'Report Cards Generated (Read-Only)',
          `Exam Officer ${currentMember.displayName} generated ${newSnapshots.length} draft report card(s) for ${formatClassFullLabel(cls.name, cls.arm, cls.departmentCode)}. Pending publication.`,
          'report_card',
          ['principal'],
          'monitoring',
          undefined,
          principalOnlyUids,
          'class',
          classId
        )
      );
    }

    let errorMsg = '';
    const committed = await onMutateDataset(
      {
        ...dataset,
        assessments: nextAssessments,
        reportCards: [...dataset.reportCards, ...newSnapshots],
        notifications: [...newNotifications, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...updatedAssessments.map((a) => ({ sub: 'assessments', doc: a })),
        ...newSnapshots.map((s) => ({ sub: 'report_cards', doc: s })),
        ...newNotifications.map((n) => ({ sub: 'notifications', doc: n })),
        { sub: 'audit_logs', doc: aud },
      ],
      undefined,
      undefined,
      {
        commitBeforeOptimistic: true,
        onError: (msg) => {
          errorMsg = msg;
        },
      }
    );
    if (committed === false) {
      return {
        ok: false,
        error: errorMsg || 'Report cards could not be generated and saved. Existing records were preserved.',
      };
    }
    return { ok: true, count: newSnapshots.length };
  };

  // Exam Officer ONLY: publishes generated report cards & creates public QR verification records
  const handlePublishSnapshots = async (
    classId: string
  ): Promise<{ ok: boolean; error?: string; count?: number }> => {
    if (!canPublishCards) {
      return { ok: false, error: 'Only the Exam Officer can publish report cards.' };
    }
    const now = new Date().toISOString();
    const cls = dataset.classes.find((c) => c.id === classId);
    const updatedCards: ReportCardSnapshot[] = [];
    const nextCards = dataset.reportCards.map((rc) => {
      if (
        rc.classId === classId &&
        rc.sessionId === dataset.school.activeSessionId &&
        rc.termId === dataset.school.activeTermId &&
        (rc.status === 'Report Card Generated' || rc.status === 'Approved')
      ) {
        const verificationRef = rc.verificationRef || generateVerificationRef();
        const pub: ReportCardSnapshot = {
          ...rc,
          status: 'Published',
          verificationRef,
          isLatest: true,
          publishedByUid: currentMember.uid,
          publishedByName: currentMember.displayName,
          publishedAt: now,
        };
        updatedCards.push(pub);
        return pub;
      }
      return rc;
    });
    if (updatedCards.length === 0) {
      return { ok: false, error: 'No generated unpublished report cards were found for this class.' };
    }
    const updatedAssessments: AssessmentRecord[] = [];
    const nextAssessments = dataset.assessments.map((a) => {
      if (
        a.classId === classId &&
        a.sessionId === dataset.school.activeSessionId &&
        a.termId === dataset.school.activeTermId &&
        (a.status === 'Report Card Generated' || a.status === 'Approved')
      ) {
        const rec = { ...a, status: 'Published' as const, updatedAt: now };
        updatedAssessments.push(rec);
        return rec;
      }
      return a;
    });
    const aud = makeAudit('Issued Report Cards', 'class', classId, `${updatedCards.length} report cards issued`);
    const classLabel = cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : 'class';
    const principalUids = resolveNotificationRecipientsByRoles({
      members: dataset.members,
      schoolId: dataset.school.id,
      targetRoles: ['principal'],
      actorUid: currentMember.uid,
    });
    const classStakeholderUids = Array.from(
      new Set([
        ...principalUids,
        ...getClassMasterUidsForClass(classId),
        ...getAssignedTeacherUidsForClass(
          classId,
          updatedAssessments.map((a) => a.teacherUid).filter((u): u is string => Boolean(u))
        ),
      ])
    ).filter((uid) => uid !== currentMember.uid);
    const newNotifications: AppNotification[] = [];
    if (classStakeholderUids.length > 0) {
      newNotifications.push(
        makeNotification(
          'Official Report Cards Issued',
          `${updatedCards.length} report card(s) for ${classLabel} have been issued by ${currentMember.displayName}.`,
          'report_card',
          ['principal', 'class_master', 'subject_teacher'],
          'report_cards',
          undefined,
          classStakeholderUids,
          'class',
          classId
        )
      );
    }
    let errorMsg = '';
    const committed = await onMutateDataset(
      {
        ...dataset,
        reportCards: nextCards,
        assessments: nextAssessments,
        notifications: [...newNotifications, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...updatedCards.map((c) => ({ sub: 'report_cards', doc: c })),
        ...updatedAssessments.map((a) => ({ sub: 'assessments', doc: a })),
        ...(findClassWorkflow(dataset.classWorkflows, dataset.school.activeSessionId, dataset.school.activeTermId, classId)
          ? [{
              sub: 'class_workflows',
              doc: findClassWorkflow(dataset.classWorkflows, dataset.school.activeSessionId, dataset.school.activeTermId, classId)!,
              patch: {
                status: 'Published',
                publishedByUid: currentMember.uid,
                publishedByName: currentMember.displayName,
                publishedAt: now,
                updatedAt: now,
              },
            }]
          : []),
        ...newNotifications.map((n) => ({ sub: 'notifications', doc: n })),
        { sub: 'audit_logs', doc: aud },
      ],
      undefined,
      undefined,
      {
        commitBeforeOptimistic: true,
        onError: (msg) => {
          errorMsg = msg;
        },
      }
    );
    if (committed === false) {
      return {
        ok: false,
        error: errorMsg || 'Report cards could not be published. Existing records were preserved.',
      };
    }
    // Persist minimal public QR verification records (zero scores/grades/averages) in a single batch
    const verRecords = updatedCards
      .filter((pub) => Boolean(pub.verificationRef))
      .map((pub) =>
        buildReportVerificationRecord({
          snapshot: pub,
          schoolCode: dataset.school.code,
          verificationRef: pub.verificationRef as string,
          status: 'Valid',
          nowIso: now,
        })
      );
    let qrErrors = 0;
    if (verRecords.length > 0) {
      try {
        await upsertReportVerificationsBatch(verRecords);
      } catch (err) {
        qrErrors = verRecords.length;
        console.warn('Could not persist public verification records:', err);
      }
    }
    if (qrErrors > 0) {
      return {
        ok: true,
        count: updatedCards.length,
        error: `Issued ${updatedCards.length} report card(s), but ${qrErrors} public QR verification record(s) could not be saved. Check connection and try again.`,
      };
    }
    return { ok: true, count: updatedCards.length };
  };

  // Exam Officer ONLY: bulk-publishes multiple approved classes cleanly without stale closure state
  const handleBulkPublishClasses = async (classIds: string[]) => {
    const controlRows = buildSchoolExamControlRows({ dataset });
    const results: Array<{ classId: string; className: string; ok: boolean; error?: string; count?: number }> = [];
    if (!canPublishCards) {
      return {
        ok: false,
        okCount: 0,
        failCount: classIds.length,
        results: classIds.map((cid) => ({
          classId: cid,
          className: controlRows.find((r) => r.classId === cid)?.className || cid,
          ok: false,
          error: 'Only the Exam Officer can publish report cards.',
        })),
      };
    }

    let okCount = 0;
    let failCount = 0;
    let workingAssessments = [...dataset.assessments];
    let workingCards = [...dataset.reportCards];
    let workingWorkflows = [...(dataset.classWorkflows ?? [])];
    let workingNotifications = [...dataset.notifications];
    let workingAuditLogs = [...dataset.auditLogs];

    const gradeBands = dataset.gradingConfigs[0]?.bands ?? [];
    const remarkBands = dataset.remarkConfigs[0]?.bands ?? [];
    const activeSig = findActivePrincipalSignature(dataset.signatures);

    for (const cid of classIds) {
      const row = controlRows.find((r) => r.classId === cid);
      const cls = dataset.classes.find((c) => c.id === cid);
      const cName = row?.className || (cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : cid);
      if (!cls) {
        failCount += 1;
        results.push({ classId: cid, className: cName, ok: false, error: 'Selected class could not be found.' });
        continue;
      }

      try {
        const now = new Date().toISOString();
        const existingWorkflow = findClassWorkflow(
          workingWorkflows,
          dataset.school.activeSessionId,
          dataset.school.activeTermId,
          cid
        );

        const newlyGeneratedCards: ReportCardSnapshot[] = [];
        const preGeneratedAssessments: AssessmentRecord[] = [];
        let candidateCards = workingCards;
        let candidateAssessments = workingAssessments;

        const hasCards = candidateCards.some(
          (rc) =>
            rc.classId === cid &&
            rc.sessionId === dataset.school.activeSessionId &&
            rc.termId === dataset.school.activeTermId &&
            (rc.status === 'Approved' || rc.status === 'Report Card Generated')
        );

        if (!hasCards) {
          if (!canGenerateCards) {
            failCount += 1;
            results.push({
              classId: cid,
              className: cName,
              ok: false,
              error: 'Only the Exam Officer can generate report cards before publication.',
            });
            continue;
          }
          const summaries = buildClassResultSummaries({
            schoolClass: cls,
            students: dataset.students,
            subjects: dataset.subjects,
            assessments: candidateAssessments,
            sessionId: dataset.school.activeSessionId,
            termId: dataset.school.activeTermId,
            gradeBands,
            remarkBands,
          }).filter(
            (r) =>
              r.isComplete &&
              (r.overallStatus === 'Verified' || r.overallStatus === 'Approved')
          );

          if (summaries.length === 0) {
            failCount += 1;
            results.push({
              classId: cid,
              className: cName,
              ok: false,
              error: 'No complete Verified or Approved student results are ready for report card generation.',
            });
            continue;
          }

          for (const summary of summaries) {
            const priorRevs = candidateCards.filter(
              (rc) =>
                rc.studentId === summary.studentId &&
                rc.sessionId === dataset.school.activeSessionId &&
                rc.termId === dataset.school.activeTermId
            );
            const nextRev = priorRevs.reduce((m, rc) => Math.max(m, rc.revisionNumber), 0) + 1;
            const sampleRec = candidateAssessments.find(
              (a) =>
                a.classId === cid &&
                a.studentId === summary.studentId &&
                a.sessionId === dataset.school.activeSessionId &&
                a.termId === dataset.school.activeTermId
            );
            newlyGeneratedCards.push({
              id: makeUniqueId('rc'),
              schoolId: dataset.school.id,
              environment: dataset.school.environment,
              sessionId: dataset.school.activeSessionId,
              sessionName: activeSession?.name ?? '',
              termId: dataset.school.activeTermId,
              termName: activeTerm?.name ?? '',
              classId: cid,
              className: formatClassFullLabel(cls.name, cls.arm, cls.departmentCode),
              studentId: summary.studentId,
              studentName: summary.studentName,
              studentNumber: summary.studentNumber,
              schoolName: dataset.school.name,
              schoolAddress: dataset.school.address,
              schoolContact: `${dataset.school.contactEmail} · ${dataset.school.contactPhone}`,
              subjects: summary.lines,
              aggregate: summary.aggregate,
              average: summary.average,
              position: summary.position,
              positionDisplay: summary.positionDisplay,
              totalStudentsInClass: summaries.length,
              teacherRemark: summary.teacherRemark,
              principalRemark: summary.principalRemark,
              nextTermResumptionDate: activeTerm?.nextTermResumptionDate ?? '',
              gradingConfigSnapshot: gradeBands,
              remarkConfigSnapshot: remarkBands,
              signatureVersionId: activeSig?.id,
              signaturePrincipalName: principalDisplayName,
              ...(() => {
                const cmInfo = resolveClassMasterSignatureForClass(dataset, cid);
                return {
                  classMasterSignatureVersionId: cmInfo.signatureVersionId,
                  classMasterName: cmInfo.name,
                };
              })(),
              status: 'Approved',
              verifiedByName: sampleRec?.verifiedByName ?? existingWorkflow?.verifiedByName,
              verifiedAt: sampleRec?.verifiedAt ?? existingWorkflow?.verifiedAt,
              approvedByUid:
                sampleRec?.approvedByUid ??
                existingWorkflow?.approvedByUid ??
                sampleRec?.verifiedByUid ??
                currentMember.uid,
              approvedByName:
                sampleRec?.approvedByName ??
                existingWorkflow?.approvedByName ??
                sampleRec?.verifiedByName ??
                currentMember.displayName,
              approvedAt:
                sampleRec?.approvedAt ??
                existingWorkflow?.approvedAt ??
                now,
              generatedByUid: currentMember.uid,
              generatedByName: currentMember.displayName,
              generatedAt: now,
              revisionNumber: nextRev,
              createdAt: now,
            });
          }

          const rowIds = new Set(summaries.map((s) => s.studentId));
          candidateAssessments = candidateAssessments.map((a) => {
            if (
              a.classId === cid &&
              a.sessionId === dataset.school.activeSessionId &&
              a.termId === dataset.school.activeTermId &&
              rowIds.has(a.studentId) &&
              (a.status === 'Verified' || a.status === 'Approved')
            ) {
              const rec = { ...a, status: 'Report Card Generated' as const, updatedAt: now };
              preGeneratedAssessments.push(rec);
              return rec;
            }
            return a;
          });
          candidateCards = [...candidateCards, ...newlyGeneratedCards];
        }

        const publishedCards: ReportCardSnapshot[] = [];
        const nextCardsForClass = candidateCards.map((rc) => {
          if (
            rc.classId === cid &&
            rc.sessionId === dataset.school.activeSessionId &&
            rc.termId === dataset.school.activeTermId &&
            (rc.status === 'Report Card Generated' || rc.status === 'Approved')
          ) {
            const pub: ReportCardSnapshot = {
              ...rc,
              status: 'Published',
              verificationRef: rc.verificationRef || generateVerificationRef(),
              isLatest: true,
              publishedByUid: currentMember.uid,
              publishedByName: currentMember.displayName,
              publishedAt: now,
            };
            publishedCards.push(pub);
            return pub;
          }
          return rc;
        });

        if (publishedCards.length === 0) {
          failCount += 1;
          results.push({
            classId: cid,
            className: cName,
            ok: false,
            error: 'No generated unpublished report cards were found for this class.',
          });
          continue;
        }

        const publishedAssessments: AssessmentRecord[] = [];
        const nextAssessmentsForClass = candidateAssessments.map((a) => {
          if (
            a.classId === cid &&
            a.sessionId === dataset.school.activeSessionId &&
            a.termId === dataset.school.activeTermId &&
            (a.status === 'Report Card Generated' || a.status === 'Approved')
          ) {
            const rec = { ...a, status: 'Published' as const, updatedAt: now };
            publishedAssessments.push(rec);
            return rec;
          }
          return a;
        });

        const nextWorkflowsForClass = existingWorkflow
          ? workingWorkflows.map((wf) =>
              wf.id === existingWorkflow.id
                ? {
                    ...wf,
                    status: 'Published' as const,
                    publishedByUid: currentMember.uid,
                    publishedByName: currentMember.displayName,
                    publishedAt: now,
                    updatedAt: now,
                  }
                : wf
            )
          : workingWorkflows;

        const aud = makeAudit(
          'Issued Report Cards',
          'class',
          cid,
          `${publishedCards.length} report cards issued (bulk issuance)`
        );
        const principalUids = resolveNotificationRecipientsByRoles({
          members: dataset.members,
          schoolId: dataset.school.id,
          targetRoles: ['principal'],
          actorUid: currentMember.uid,
        });
        const classStakeholderUids = Array.from(
          new Set([
            ...principalUids,
            ...getClassMasterUidsForClass(cid),
            ...getAssignedTeacherUidsForClass(
              cid,
              publishedAssessments.map((a) => a.teacherUid).filter((u): u is string => Boolean(u))
            ),
          ])
        ).filter((uid) => uid !== currentMember.uid);
        const newNotifications: AppNotification[] = [];
        if (classStakeholderUids.length > 0) {
          newNotifications.push(
            makeNotification(
              'Official Report Cards Issued',
              `${publishedCards.length} report card(s) for ${cName} have been issued by ${currentMember.displayName}.`,
              'report_card',
              ['principal', 'class_master', 'subject_teacher'],
              'report_cards',
              undefined,
              classStakeholderUids,
              'class',
              cid
            )
          );
        }

        const nextNotificationsForClass = [...newNotifications, ...workingNotifications];
        const nextAuditLogsForClass = [aud, ...workingAuditLogs];

        let errorMsg = '';
        const committed = await onMutateDataset(
          {
            ...dataset,
            reportCards: nextCardsForClass,
            assessments: nextAssessmentsForClass,
            classWorkflows: nextWorkflowsForClass,
            notifications: nextNotificationsForClass,
            auditLogs: nextAuditLogsForClass,
          },
          [
            ...publishedCards.map((c) => ({ sub: 'report_cards', doc: c })),
            ...publishedAssessments.map((a) => ({ sub: 'assessments', doc: a })),
            ...(existingWorkflow
              ? [{
                  sub: 'class_workflows',
                  doc: existingWorkflow,
                  patch: {
                    status: 'Published',
                    publishedByUid: currentMember.uid,
                    publishedByName: currentMember.displayName,
                    publishedAt: now,
                    updatedAt: now,
                  },
                }]
              : []),
            ...newNotifications.map((n) => ({ sub: 'notifications', doc: n })),
            { sub: 'audit_logs', doc: aud },
          ],
          undefined,
          undefined,
          {
            commitBeforeOptimistic: true,
            onError: (msg) => {
              errorMsg = msg;
            },
          }
        );

        if (committed === false) {
          failCount += 1;
          results.push({
            classId: cid,
            className: cName,
            ok: false,
            error: errorMsg || 'Report cards could not be published.',
          });
          continue;
        }

        // Advance accumulated working state so subsequent classes do not overwrite earlier classes
        workingCards = nextCardsForClass;
        workingAssessments = nextAssessmentsForClass;
        workingWorkflows = nextWorkflowsForClass;
        workingNotifications = nextNotificationsForClass;
        workingAuditLogs = nextAuditLogsForClass;

        const verRecords = publishedCards
          .filter((pub) => Boolean(pub.verificationRef))
          .map((pub) =>
            buildReportVerificationRecord({
              snapshot: pub,
              schoolCode: dataset.school.code,
              verificationRef: pub.verificationRef as string,
              status: 'Valid',
              nowIso: now,
            })
          );
        let qrErrors = 0;
        if (verRecords.length > 0) {
          try {
            await upsertReportVerificationsBatch(verRecords);
          } catch (err) {
            qrErrors = verRecords.length;
            console.warn('Could not persist public verification records:', err);
          }
        }

        okCount += 1;
        results.push({
          classId: cid,
          className: cName,
          ok: true,
          count: publishedCards.length,
          ...(qrErrors > 0
            ? {
                error: `Issued ${publishedCards.length} report card(s), but ${qrErrors} public QR verification record(s) could not be saved.`,
              }
            : {}),
        });
      } catch (err) {
        failCount += 1;
        results.push({
          classId: cid,
          className: cName,
          ok: false,
          error: err instanceof Error ? err.message : 'Publication failed',
        });
      }
    }

    return { ok: failCount === 0, okCount, failCount, results };
  };

  const handleExamOfficerReview = (req: ResultCorrectionRequest, note: string) => {
    if (!canPerformCorrectionStep(req.status, 'exam_officer_review')) return;
    const now = new Date().toISOString();
    const updatedReq: ResultCorrectionRequest = {
      ...req,
      status: 'Under Review',
      reviewedByUid: currentMember.uid,
      reviewedByName: currentMember.displayName,
      reviewedAt: now,
      examOfficerNote: note || req.examOfficerNote,
    };
    const aud = makeAudit(
      'Correction Marked Under Review',
      'correction',
      req.id,
      `${req.studentName} ${req.subjectName} (${req.field.toUpperCase()})`
    );
    onMutateDataset(
      {
        ...dataset,
        corrections: upsertById(dataset.corrections, updatedReq),
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        { sub: 'corrections', doc: updatedReq },
        { sub: 'audit_logs', doc: aud },
      ]
    );
  };

  const handleExamOfficerCorrect = (
    req: ResultCorrectionRequest,
    outcome: 'Under Review' | 'Correction Rejected' | 'Awaiting Principal Approval' | 'Rejected',
    correctedValue: number,
    note: string
  ) => {
    if (!canPerformCorrectionStep(req.status, 'exam_officer_correct')) return;
    const now = new Date().toISOString();
    const normalizedOutcome =
      outcome === 'Awaiting Principal Approval' ? 'Under Review' : outcome === 'Rejected' ? 'Correction Rejected' : outcome;
    const updatedReq: ResultCorrectionRequest = {
      ...req,
      proposedValue: correctedValue,
      correctedByUid: currentMember.uid,
      correctedByName: currentMember.displayName,
      correctedAt: now,
      examOfficerNote: note,
      status: normalizedOutcome,
    };
    const aud = makeAudit(
      normalizedOutcome === 'Correction Rejected'
        ? 'Exam Officer Rejected Correction Request'
        : 'Exam Officer Reviewed Correction Request',
      'correction',
      req.id,
      `${req.studentName} ${req.subjectName} (${req.field}: ${req.originalValue} -> ${correctedValue}) — ${note}`
    );
    const ntf = makeNotification(
      normalizedOutcome === 'Correction Rejected'
        ? 'Correction Request Rejected'
        : 'Correction Request Under Review',
      `${currentMember.displayName} updated correction for ${req.studentName} (${req.subjectName}: ${req.originalValue} → ${correctedValue}).`,
      'correction',
      normalizedOutcome === 'Correction Rejected' ? ['subject_teacher', 'class_master'] : ['exam_officer'],
      'corrections',
      normalizedOutcome === 'Correction Rejected' ? req.requestedByUid : undefined
    );
    onMutateDataset(
      {
        ...dataset,
        corrections: upsertById(dataset.corrections, updatedReq),
        notifications: [ntf, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        { sub: 'corrections', doc: updatedReq },
        { sub: 'notifications', doc: ntf },
        { sub: 'audit_logs', doc: aud },
      ]
    );
  };

  const handleDecideCorrection = (
    req: ResultCorrectionRequest,
    decision: 'Approved' | 'Rejected' | 'Correction Applied' | 'Correction Rejected',
    note: string
  ) => {
    const isApply = decision === 'Approved' || decision === 'Correction Applied';
    if (
      !canPerformCorrectionStep(req.status, isApply ? 'exam_officer_correct' : 'exam_officer_reject')
    ) {
      return;
    }
    const now = new Date().toISOString();
    const finalStatus: ResultCorrectionRequest['status'] = isApply
      ? 'Correction Applied'
      : 'Correction Rejected';

    let nextAssessments = dataset.assessments;
    let nextReportCards = dataset.reportCards;
    let previousSnapshotId: string | undefined;
    let republishedSnapshotId: string | undefined;
    let supersededVerRec: ReturnType<typeof buildReportVerificationRecord> | null = null;
    let republishedVerRec: ReturnType<typeof buildReportVerificationRecord> | null = null;

    const ops: Array<{ sub: string; doc: { id?: string; uid?: string } }> = [];

    if (isApply) {
      const gradeBands = dataset.gradingConfigs[0]?.bands ?? [];
      const remarkBands = dataset.remarkConfigs[0]?.bands ?? [];
      const activeSig = findActivePrincipalSignature(dataset.signatures);

      nextAssessments = dataset.assessments.map((a) => {
        if (
          a.studentId === req.studentId &&
          a.subjectId === req.subjectId &&
          a.sessionId === req.sessionId &&
          a.termId === req.termId
        ) {
          const updated = {
            ...a,
            [req.field]: req.proposedValue,
            updatedAt: now,
            status: 'Published' as const,
          };
          const ca1 = updated.ca1 ?? 0;
          const ca2 = updated.ca2 ?? 0;
          const exam = updated.exam ?? 0;
          updated.combinedCa = ca1 + ca2;
          updated.totalScore = ca1 + ca2 + exam;
          const g = resolveGrade(updated.totalScore, updated.maxCa1 + updated.maxCa2 + updated.maxExam, gradeBands);
          updated.grade = g.grade;
          updated.gradeDescription = g.description;
          ops.push({ sub: 'assessments', doc: updated });
          return updated;
        }
        return a;
      });

      // Regenerate existing ISSUED report card IN PLACE (same permanent ID & verificationRef, NO duplicate card!)
      const existingIssued = dataset.reportCards
        .filter(
          (rc) =>
            rc.studentId === req.studentId &&
            rc.sessionId === req.sessionId &&
            rc.termId === req.termId &&
            rc.status === 'Published' &&
            rc.isLatest !== false
        )
        .sort((a, b) => b.revisionNumber - a.revisionNumber)[0];

      const cls = dataset.classes.find((c) => c.id === (existingIssued?.classId ?? req.classId));
      if (existingIssued && cls) {
        const summaries = buildClassResultSummaries({
          schoolClass: cls,
          students: dataset.students,
          subjects: dataset.subjects,
          assessments: nextAssessments,
          sessionId: req.sessionId,
          termId: req.termId,
          gradeBands,
          remarkBands,
        });
        const studentRow = summaries.find((r) => r.studentId === req.studentId);
        if (studentRow) {
          const permanentVerRef = existingIssued.verificationRef || generateVerificationRef();
          const nextRevisionNumber = (existingIssued.revisionNumber || 1) + 1;
          previousSnapshotId = existingIssued.id;
          republishedSnapshotId = existingIssued.id;

          const cmInfo = resolveClassMasterSignatureForClass(dataset, cls.id);
          const nextHistory = [
            ...(existingIssued.revisionHistory ?? []).slice(-24),
            {
              revisionNumber: nextRevisionNumber,
              correctionId: req.id,
              subjectName: req.subjectName,
              field: req.field,
              previousValue: req.originalValue,
              newValue: req.proposedValue,
              reason: req.reason,
              requestedByUid: req.requestedByUid,
              requestedByName: req.requestedByName,
              approvedByUid: currentMember.uid,
              approvedByName: currentMember.displayName,
              appliedByUid: currentMember.uid,
              appliedByName: currentMember.displayName,
              appliedAt: now,
            },
          ];

          const updatedSnap: ReportCardSnapshot = {
            ...existingIssued,
            // Preserve permanent identity & QR reference — never create a duplicate card!
            id: existingIssued.id,
            verificationRef: permanentVerRef,
            createdAt: existingIssued.createdAt,
            publishedAt: existingIssued.publishedAt ?? now,
            // Refresh academic content from approved corrected assessment
            subjects: studentRow.lines,
            aggregate: studentRow.aggregate,
            average: studentRow.average,
            position: studentRow.position,
            positionDisplay: studentRow.positionDisplay,
            totalStudentsInClass: summaries.length,
            teacherRemark: studentRow.teacherRemark,
            principalRemark: studentRow.principalRemark,
            signatureVersionId: activeSig?.id ?? existingIssued.signatureVersionId,
            signatureDataUrl:
              (activeSig?.id ?? existingIssued.signatureVersionId) ===
              existingIssued.signatureVersionId
                ? existingIssued.signatureDataUrl
                : undefined,
            signaturePrincipalName: principalDisplayName,
            classMasterSignatureVersionId:
              cmInfo.signatureVersionId ?? existingIssued.classMasterSignatureVersionId,
            classMasterSignatureDataUrl:
              (cmInfo.signatureVersionId ?? existingIssued.classMasterSignatureVersionId) ===
              existingIssued.classMasterSignatureVersionId
                ? existingIssued.classMasterSignatureDataUrl
                : undefined,
            classMasterName: cmInfo.name ?? existingIssued.classMasterName,
            status: 'Published',
            isLatest: true,
            isRepublished: true,
            revisionNumber: nextRevisionNumber,
            lastRegeneratedAt: now,
            revisionHistory: nextHistory,
          };

          nextReportCards = dataset.reportCards.map((rc) =>
            rc.id === existingIssued.id ? updatedSnap : rc
          );
          ops.push({ sub: 'report_cards', doc: updatedSnap });

          // Keep permanent QR verification URL valid and pointing to the updated existing card
          republishedVerRec = buildReportVerificationRecord({
            snapshot: updatedSnap,
            schoolCode: dataset.school.code,
            verificationRef: permanentVerRef,
            status: 'Valid',
            nowIso: now,
          });
        }
      }
    }

    const updatedReq: ResultCorrectionRequest = {
      ...req,
      status: finalStatus,
      authorizedByUid: currentMember.uid,
      authorizedByName: currentMember.displayName,
      authorizedAt: now,
      appliedByUid: isApply ? currentMember.uid : undefined,
      appliedByName: isApply ? currentMember.displayName : undefined,
      appliedAt: isApply ? now : undefined,
      previousSnapshotId,
      republishedSnapshotId,
      decisionNote: note,
    };
    ops.unshift({ sub: 'corrections', doc: updatedReq });

    const aud = makeAudit(
      `Correction ${finalStatus}`,
      'correction',
      req.id,
      `${req.studentName} ${req.subjectName} (${req.field}: ${req.originalValue} -> ${req.proposedValue})${republishedSnapshotId ? ' [Regenerated existing issued card in place]' : ''} — ${note}`
    );

    const teacherAndMasterUids = Array.from(
      new Set([
        ...getClassMasterUidsForClass(req.classId),
        ...(req.requestedByUid && req.requestedByUid !== currentMember.uid ? [req.requestedByUid] : []),
      ])
    ).filter((uid) => uid !== currentMember.uid);
    const principalOnlyUids = resolveNotificationRecipientsByRoles({
      members: dataset.members,
      schoolId: dataset.school.id,
      targetRoles: ['principal'],
      actorUid: currentMember.uid,
      excludedUids: teacherAndMasterUids,
    });
    const newNotifications: AppNotification[] = [];
    if (teacherAndMasterUids.length > 0) {
      newNotifications.push(
        makeNotification(
          `Correction ${finalStatus}`,
          `Exam Officer ${currentMember.displayName} ${isApply ? 'applied' : 'rejected'} the correction for ${req.studentName} (${req.subjectName}).${republishedSnapshotId ? ' The existing issued report card has been updated in place.' : ''}`,
          'correction',
          ['subject_teacher', 'class_master'],
          'corrections',
          undefined,
          teacherAndMasterUids,
          'correction',
          req.id
        )
      );
    }
    if (principalOnlyUids.length > 0) {
      newNotifications.push(
        makeNotification(
          `Correction ${finalStatus} (Read-Only)`,
          `Exam Officer ${currentMember.displayName} ${isApply ? 'applied' : 'rejected'} a correction for ${req.studentName} (${req.subjectName}).`,
          'correction',
          ['principal'],
          'monitoring',
          undefined,
          principalOnlyUids
        )
      );
    }
    newNotifications.forEach((n) => ops.push({ sub: 'notifications', doc: n }));
    ops.push({ sub: 'audit_logs', doc: aud });

    onMutateDataset(
      {
        ...dataset,
        assessments: nextAssessments,
        reportCards: nextReportCards,
        corrections: upsertById(dataset.corrections, updatedReq),
        notifications: [...newNotifications, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      ops
    );

    if (supersededVerRec) {
      void upsertReportVerification(supersededVerRec).catch((err) => {
        console.warn('Failed to mark superseded verification record:', err);
      });
    }
    if (republishedVerRec) {
      void upsertReportVerification(republishedVerRec).catch((err) => {
        console.warn('Failed to write republished verification record:', err);
      });
    }
  };

  const handleSaveAttendance = async (records: AttendanceRecord[], summaryMessage: string): Promise<boolean> => {
    const existing = dataset.attendanceRecords ?? [];
    const byId = new Map<string, AttendanceRecord>(existing.map((r) => [r.id, r]));
    records.forEach((r) => byId.set(r.id, r));
    const nextRecords = Array.from(byId.values());
    const aud = makeAudit('Recorded Daily Attendance', 'attendance', records[0]?.classId ?? 'attendance', summaryMessage);
    const result = await onMutateDataset(
      {
        ...dataset,
        attendanceRecords: nextRecords,
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...records.map((r) => ({ sub: 'attendance_records', doc: r })),
        { sub: 'audit_logs', doc: aud },
      ]
    );
    return result !== false;
  };

  const handleCloseAttendanceRegister = async (sessionId: string, sessionName: string): Promise<boolean> => {
    const now = new Date().toISOString();
    const existing = dataset.attendanceRegisters ?? [];
    const current = existing.find((r) => r.sessionId === sessionId);
    const reg: AttendanceRegister = {
      id: sessionId,
      schoolId: dataset.school.id,
      sessionId,
      sessionName,
      status: 'Closed',
      closedAt: now,
      closedByUid: currentMember.uid,
      closedByName: currentMember.displayName,
      updatedAt: now,
      createdAt: current?.createdAt ?? now,
    };
    const nextRegisters = [
      ...existing.filter((r) => r.sessionId !== sessionId),
      reg,
    ];
    const aud = makeAudit(
      'Permanently Closed Attendance Register',
      'attendance_register',
      sessionId,
      `Session ${sessionName} attendance register locked permanently by ${currentMember.displayName}`
    );
    const result = await onMutateDataset(
      {
        ...dataset,
        attendanceRegisters: nextRegisters,
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        { sub: 'attendance_registers', doc: reg },
        { sub: 'audit_logs', doc: aud },
      ],
      undefined,
      undefined,
      { commitBeforeOptimistic: true }
    );
    return result !== false;
  };

  const handleSaveDepartment = (dept: Department, previous?: Department) => {
    const aud = makeAudit(
      previous ? 'Updated Section' : 'Created Section',
      'department',
      dept.id,
      `${dept.code} — ${dept.name}`,
      previous ? `${previous.code} — ${previous.name} (${previous.isActive !== false ? 'Active' : 'Inactive'})` : undefined,
      `${dept.code} — ${dept.name} (${dept.isActive !== false ? 'Active' : 'Inactive'})`
    );
    onMutateDataset(
      { ...dataset, departments: upsertById(dataset.departments, dept), auditLogs: [aud, ...dataset.auditLogs] },
      [{ sub: 'departments', doc: dept }, { sub: 'audit_logs', doc: aud }]
    );
  };

  const handleDeleteDepartment = (dept: Department) => {
    const aud = makeAudit('Deleted Unused Section', 'department', dept.id, `${dept.code} — ${dept.name}`);
    onMutateDataset(
      {
        ...dataset,
        departments: dataset.departments.filter((d) => d.id !== dept.id),
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [{ sub: 'audit_logs', doc: aud }],
      undefined,
      [{ sub: 'departments', id: dept.id }]
    );
  };

  const handleSaveArm = (arm: AcademicArm, previous?: AcademicArm) => {
    const nextArms = upsertById(dataset.arms, arm);
    const activeArmNames = nextArms.filter((a) => a.isActive !== false).map((a) => a.name);
    const aud = makeAudit(
      previous ? 'Updated Arm / Level' : 'Created Arm / Level',
      'arm',
      arm.id,
      `${arm.code} — ${arm.name}`,
      previous ? `${previous.code} — ${previous.name} (${previous.isActive ? 'Active' : 'Inactive'})` : undefined,
      `${arm.code} — ${arm.name} (${arm.isActive ? 'Active' : 'Inactive'})`
    );
    onMutateDataset(
      {
        ...dataset,
        school: { ...dataset.school, configuredArms: activeArmNames, updatedAt: aud.timestamp },
        arms: nextArms,
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [{ sub: 'arms', doc: arm }, { sub: 'audit_logs', doc: aud }],
      { configuredArms: activeArmNames }
    );
  };

  const handleDeleteArm = async (arm: AcademicArm): Promise<boolean> => {
    const nextArms = dataset.arms.filter((a) => a.id !== arm.id);
    const activeArmNames = nextArms.filter((a) => a.isActive !== false).map((a) => a.name);
    const aud = makeAudit(
      'Deleted Unused Arm / Level',
      'arm',
      arm.id,
      `${arm.code} — ${arm.name}`,
      `${arm.code} — ${arm.name} (${arm.isActive !== false ? 'Active' : 'Inactive'})`,
      'Deleted'
    );
    const result = await onMutateDataset(
      {
        ...dataset,
        school: { ...dataset.school, configuredArms: activeArmNames, updatedAt: aud.timestamp },
        arms: nextArms,
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [{ sub: 'audit_logs', doc: aud }],
      { configuredArms: activeArmNames },
      [{ sub: 'arms', id: arm.id }],
      { commitBeforeOptimistic: true }
    );
    return result !== false;
  };

  const handleDeleteClass = async (classId: string, reason: string): Promise<boolean> => {
    const prevCls = dataset.classes.find((c) => c.id === classId);
    if (!prevCls) return false;
    const canManageClasses =
      isPrincipalOrOwnerRole || hasPermission(perms, 'manage_classes_subjects');
    const isAssignedClassMaster =
      isClassMasterRole &&
      ((currentMember.classMasterClassIds ?? []).includes(classId) ||
        prevCls.classMasterUid === currentMember.uid);
    if (!canManageClasses && !isAssignedClassMaster) {
      return false;
    }

    const plan = planPermanentClassDeletion(
      dataset,
      classId,
      { uid: currentMember.uid, displayName: currentMember.displayName },
      reason
    );
    if (!plan) return false;

    const label = formatClassFullLabel(prevCls.name, prevCls.arm, prevCls.departmentCode);
    const canManageMembers =
      isPrincipalOrOwnerRole || hasPermission(perms, 'manage_permissions');
    const canDeactivateAssignments =
      canManageClasses ||
      (isAssignedClassMaster && dataset.school.allowClassMasterSubjectAssignment !== false);

    const aud = makeAudit(
      'Deleted Class',
      'class',
      classId,
      label,
      `${label} · ${prevCls.isActive !== false ? 'Active' : 'Inactive'}`,
      `Permanently deleted · ${plan.auditSummary}`
    );

    const nextClasses = dataset.classes.filter((c) => c.id !== classId);
    let nextAssignments = [...dataset.subjectAssignments];
    if (canDeactivateAssignments) {
      for (const a of plan.updatedAssignments) {
        nextAssignments = upsertById(nextAssignments, a);
      }
    }
    let nextMembers = [...dataset.members];
    if (canManageMembers) {
      for (const m of plan.updatedMembers) {
        nextMembers = nextMembers.map((cur) => (cur.uid === m.uid ? m : cur));
      }
    }

    const ops: Array<{ sub: string; doc: { id?: string; uid?: string } }> = [
      ...(canDeactivateAssignments
        ? plan.updatedAssignments.map((a) => ({ sub: 'subject_assignments', doc: a }))
        : []),
      ...(canManageMembers
        ? plan.updatedMembers.map((m) => ({ sub: 'members', doc: m }))
        : []),
      { sub: 'audit_logs', doc: aud },
    ];
    const ok = await onMutateDataset(
      {
        ...dataset,
        classes: nextClasses,
        subjectAssignments: nextAssignments,
        members: nextMembers,
        auditLogs: [aud, ...dataset.auditLogs],
      },
      ops,
      undefined,
      [{ sub: 'classes', id: classId }],
      { commitBeforeOptimistic: true }
    );
    return ok !== false;
  };

  const handleSaveClass = (cls: SchoolClass, previous?: SchoolClass) => {
    const prevRecord = previous ?? dataset.classes.find((c) => c.id === cls.id);
    const now = new Date().toISOString();
    const {
      nextClasses,
      clearedClasses,
      nextMembers,
      changedMembers,
      movedFromClasses,
    } = applyClassMasterReassignment({
      classes: dataset.classes,
      members: dataset.members,
      targetClass: cls,
      previousMasterUid: prevRecord?.classMasterUid,
      nowIso: now,
    });
    const prevMasterName = prevRecord?.classMasterUid
      ? dataset.members.find((m) => m.uid === prevRecord.classMasterUid)?.displayName ?? prevRecord.classMasterUid
      : 'Unassigned';
    const nextMasterName = cls.classMasterUid
      ? dataset.members.find((m) => m.uid === cls.classMasterUid)?.displayName ?? cls.classMasterUid
      : 'Unassigned';
    const movedFromNote = movedFromClasses.length > 0
      ? ` (moved from ${movedFromClasses.map((c) => formatClassFullLabel(c.name, c.arm, c.departmentCode)).join(', ')})`
      : '';
    const aud = makeAudit(
      prevRecord ? 'Updated Class & Assignment' : 'Created Class',
      'class',
      cls.id,
      formatClassFullLabel(cls.name, cls.arm, cls.departmentCode),
      prevRecord ? `${formatClassFullLabel(prevRecord.name, prevRecord.arm, prevRecord.departmentCode)} · Class Master: ${prevMasterName} · ${prevRecord.isActive !== false ? 'Active' : 'Inactive'}` : undefined,
      `${formatClassFullLabel(cls.name, cls.arm, cls.departmentCode)} · Class Master: ${nextMasterName}${movedFromNote} · ${cls.isActive !== false ? 'Active' : 'Inactive'}`
    );
    const ops: Array<{ sub: string; doc: { id?: string; uid?: string } }> = [
      { sub: 'classes', doc: cls },
      ...clearedClasses.map((c) => ({ sub: 'classes', doc: c })),
      ...changedMembers.map((m) => ({ sub: 'members', doc: m })),
      { sub: 'audit_logs', doc: aud },
    ];
    let nextNotifications = dataset.notifications;
    if (cls.classMasterUid && cls.classMasterUid !== prevRecord?.classMasterUid) {
      const ntf = makeNotification(
        movedFromClasses.length > 0 ? 'Class Master Assignment Updated' : 'Assigned as Class Master',
        movedFromClasses.length > 0
          ? `Your Class Master assignment has been moved to ${formatClassFullLabel(cls.name, cls.arm, cls.departmentCode)}.`
          : `You have been assigned as Class Master for ${formatClassFullLabel(cls.name, cls.arm, cls.departmentCode)}.`,
        'staff',
        ['class_master'],
        'departments',
        cls.classMasterUid
      );
      nextNotifications = [ntf, ...nextNotifications];
      ops.push({ sub: 'notifications', doc: ntf });
    }
    onMutateDataset(
      {
        ...dataset,
        classes: nextClasses,
        members: nextMembers,
        notifications: nextNotifications,
        auditLogs: [aud, ...dataset.auditLogs],
      },
      ops
    );
  };

  const applyRevalidation = (
    nextDatasetBase: SchoolDataset,
    reason: string,
    extraOps: Array<{
      sub: string;
      doc: { id?: string; uid?: string };
      patch?: Record<string, unknown>;
    }>
  ) => {
    const canWriteTimetable =
      hasPermission(perms, 'manage_timetable') ||
      hasPermission(perms, 'manage_school_profile') ||
      currentMember.roleTemplates.includes('principal');
    if (!canWriteTimetable) {
      return { nextDataset: nextDatasetBase, ops: extraOps };
    }
    const { changedTimetables, impactedCount, totalNewErrors } =
      revalidateTimetablesAfterAcademicChange(nextDatasetBase, reason);
    let nextTimetables = nextDatasetBase.timetables;
    let nextNotifications = nextDatasetBase.notifications;
    const ops = [...extraOps];
    if (impactedCount > 0) {
      for (const tt of changedTimetables) {
        nextTimetables = upsertById(nextTimetables, tt);
        if (tt.status === 'Published') {
          ops.push({
            sub: 'timetables',
            doc: tt,
            patch: {
              conflicts: tt.conflicts,
              errorCount: tt.errorCount,
              warningCount: tt.warningCount,
              needsRevalidation: tt.needsRevalidation,
              revalidationSummary: tt.revalidationSummary,
              updatedAt: tt.updatedAt,
            },
          });
        } else {
          ops.push({ sub: 'timetables', doc: tt });
        }
      }
      if (totalNewErrors > 0) {
        const ntf = makeNotification(
          'Timetable Needs Revalidation',
          `${reason}. ${impactedCount} timetable(s) flagged with ${totalNewErrors} conflict(s). Published versions remain live until replaced.`,
          'system',
          ['principal'],
          'timetable'
        );
        nextNotifications = [ntf, ...nextNotifications];
        ops.push({ sub: 'notifications', doc: ntf });
      }
    }
    return {
      nextDataset: {
        ...nextDatasetBase,
        timetables: nextTimetables,
        notifications: nextNotifications,
      },
      ops,
    };
  };

  const handleSaveTimetableConfig = (config: TimetableConfig, isNew: boolean) => {
    const aud = makeAudit(
      isNew ? 'Created Timetable Configuration' : 'Updated Timetable Configuration',
      'timetable_config',
      config.id,
      `${config.name} (${config.workingDays.length} day(s), ${config.teachingPeriodsPerDay} periods/day)`
    );
    const nextDatasetBase: SchoolDataset = {
      ...dataset,
      timetableConfigs: upsertById(dataset.timetableConfigs, config),
      auditLogs: [aud, ...dataset.auditLogs],
    };
    const { nextDataset, ops } = applyRevalidation(
      nextDatasetBase,
      'Timetable configuration updated',
      [{ sub: 'timetable_configs', doc: config }, { sub: 'audit_logs', doc: aud }]
    );
    onMutateDataset(nextDataset, ops);
  };

  const handleSaveTimetableRecord = (
    record: TimetableRecord,
    actionLabel: string,
    detail?: string,
    notifyRoles?: NotificationTargetRole[]
  ) => {
    const aud = makeAudit(actionLabel, 'timetable', record.id, detail ?? record.title);
    const ops: Array<{ sub: string; doc: { id?: string; uid?: string } }> = [
      { sub: 'timetables', doc: record },
      { sub: 'audit_logs', doc: aud },
    ];
    let nextNotifications = dataset.notifications;
    if (notifyRoles && notifyRoles.length > 0) {
      const ntf = makeNotification(
        actionLabel,
        detail ?? record.title,
        'system',
        notifyRoles,
        'timetable',
        undefined,
        undefined,
        'timetable',
        record.id
      );
      nextNotifications = [ntf, ...nextNotifications];
      ops.push({ sub: 'notifications', doc: ntf });
    }
    onMutateDataset(
      {
        ...dataset,
        timetables: upsertById(dataset.timetables, record),
        notifications: nextNotifications,
        auditLogs: [aud, ...dataset.auditLogs],
      },
      ops
    );
  };

  const handlePublishTimetable = (
    published: TimetableRecord,
    supersededPrev?: TimetableRecord
  ) => {
    const aud = makeAudit(
      supersededPrev ? 'Replaced Published Timetable' : 'Published Timetable',
      'timetable',
      published.id,
      supersededPrev
        ? `${published.title} replaced v${supersededPrev.versionNumber}`
        : published.title,
      supersededPrev ? `v${supersededPrev.versionNumber} (Published)` : undefined,
      `v${published.versionNumber} (Published)`
    );
    const ntf = makeNotification(
      'New Timetable Published',
      `${published.title} is now live. Open Timetable to view your updated schedule.`,
      'announcement',
      ['exam_officer', 'class_master', 'subject_teacher'],
      'timetable',
      undefined,
      undefined,
      'timetable',
      published.id
    );
    let nextTimetables = upsertById(dataset.timetables, published);
    const ops: Array<{ sub: string; doc: { id?: string; uid?: string } }> = [
      { sub: 'timetables', doc: published },
      { sub: 'notifications', doc: ntf },
      { sub: 'audit_logs', doc: aud },
    ];
    if (supersededPrev) {
      nextTimetables = upsertById(nextTimetables, supersededPrev);
      ops.push({ sub: 'timetables', doc: supersededPrev });
    }
    onMutateDataset(
      {
        ...dataset,
        timetables: nextTimetables,
        notifications: [ntf, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      ops
    );
  };

  const handleSaveClassSubjects = (cls: SchoolClass, previousSubjectIds: string[]) => {
    const classLabel = formatClassFullLabel(cls.name, cls.arm, cls.departmentCode);
    const aud = makeAudit(
      'Updated Class Subject Configuration',
      'class_subjects',
      cls.id,
      classLabel,
      `${previousSubjectIds.length} subject(s)`,
      `${cls.subjectIds.length} subject(s)`
    );
    const nextDatasetBase: SchoolDataset = {
      ...dataset,
      classes: upsertById(dataset.classes, cls),
      auditLogs: [aud, ...dataset.auditLogs],
    };
    const { nextDataset, ops } = applyRevalidation(
      nextDatasetBase,
      `Class Subject Setup changed for ${classLabel}`,
      [{ sub: 'classes', doc: cls }, { sub: 'audit_logs', doc: aud }]
    );
    onMutateDataset(nextDataset, ops);
  };

  const handleAssignSubjectTeacher = ({
    classId,
    subjectId,
    teacher,
  }: {
    classId: string;
    subjectId: string;
    teacher: SchoolMember;
  }) => {
    const now = new Date().toISOString();
    const id = makeSubjectAssignmentId(classId, subjectId, teacher.uid);
    const existing = dataset.subjectAssignments.find((a) => a.id === id);
    const record: SubjectTeacherAssignment = {
      id,
      schoolId: dataset.school.id,
      classId,
      subjectId,
      teacherUid: teacher.uid,
      teacherName: teacher.displayName,
      assignedByUid: currentMember.uid,
      assignedByName: currentMember.displayName,
      isActive: true,
      assignedAt: now,
      updatedAt: now,
    };
    const cls = dataset.classes.find((c) => c.id === classId);
    const sub = dataset.subjects.find((s) => s.id === subjectId);
    const classLabel = cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : classId;
    const subLabel = sub ? `${sub.code} | ${sub.name}` : subjectId;
    const aud = makeAudit(
      existing ? 'Reactivated Subject Teacher Assignment' : 'Assigned Subject Teacher',
      'subject_assignment',
      id,
      `${teacher.displayName} assigned to ${subLabel} (${classLabel})`,
      existing ? (existing.isActive ? 'Active' : 'Revoked') : 'Unassigned',
      'Active'
    );
    const ntf = makeNotification(
      'New Subject Assignment',
      `${currentMember.displayName} assigned you to teach ${subLabel} for ${classLabel}.`,
      'staff',
      [],
      'assessments',
      teacher.uid,
      undefined,
      'subject_assignment',
      id
    );
    const nextDatasetBase: SchoolDataset = {
      ...dataset,
      subjectAssignments: upsertById(dataset.subjectAssignments, record),
      notifications: [ntf, ...dataset.notifications],
      auditLogs: [aud, ...dataset.auditLogs],
    };
    const { nextDataset, ops } = applyRevalidation(
      nextDatasetBase,
      `${teacher.displayName} assigned to ${subLabel} (${classLabel})`,
      [
        { sub: 'subject_assignments', doc: record },
        { sub: 'notifications', doc: ntf },
        { sub: 'audit_logs', doc: aud },
      ]
    );
    onMutateDataset(nextDataset, ops);
  };

  const handleRevokeSubjectAssignment = (assignmentId: string, reason: string) => {
    const existing = dataset.subjectAssignments.find((a) => a.id === assignmentId);
    if (!existing) return;
    const now = new Date().toISOString();
    const updated: SubjectTeacherAssignment = {
      ...existing,
      isActive: false,
      revokedAt: now,
      revokedByUid: currentMember.uid,
      revokedByName: currentMember.displayName,
      revokedReason: reason.trim() || 'Assignment revoked',
      updatedAt: now,
    };
    const cls = dataset.classes.find((c) => c.id === existing.classId);
    const sub = dataset.subjects.find((s) => s.id === existing.subjectId);
    const classLabel = cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : existing.classId;
    const subLabel = sub ? `${sub.code} | ${sub.name}` : existing.subjectId;
    const aud = makeAudit(
      'Revoked Subject Teacher Assignment',
      'subject_assignment',
      assignmentId,
      `${existing.teacherName} removed from ${subLabel} (${classLabel})${updated.revokedReason ? ` — ${updated.revokedReason}` : ''}`,
      'Active',
      'Revoked'
    );
    const ntf = makeNotification(
      'Subject Assignment Revoked',
      `${currentMember.displayName} removed your assignment for ${subLabel} (${classLabel}). Historical records remain preserved.`,
      'staff',
      [],
      'assessments',
      existing.teacherUid,
      undefined,
      'subject_assignment',
      assignmentId
    );
    const nextDatasetBase: SchoolDataset = {
      ...dataset,
      subjectAssignments: upsertById(dataset.subjectAssignments, updated),
      notifications: [ntf, ...dataset.notifications],
      auditLogs: [aud, ...dataset.auditLogs],
    };
    const { nextDataset, ops } = applyRevalidation(
      nextDatasetBase,
      `${existing.teacherName} revoked from ${subLabel} (${classLabel})`,
      [
        { sub: 'subject_assignments', doc: updated },
        { sub: 'notifications', doc: ntf },
        { sub: 'audit_logs', doc: aud },
      ]
    );
    onMutateDataset(nextDataset, ops);
  };

  const handleSaveSubject = (subj: Subject, previous?: Subject) => {
    const aud = makeAudit(
      previous ? 'Updated Subject' : 'Created Subject',
      'subject',
      subj.id,
      `${subj.code} | ${subj.name}`,
      previous ? `${previous.code} | ${previous.name} (${previous.isActive !== false ? 'Active' : 'Inactive'})` : undefined,
      `${subj.code} | ${subj.name} (${subj.isActive !== false ? 'Active' : 'Inactive'})`
    );
    onMutateDataset(
      { ...dataset, subjects: upsertById(dataset.subjects, subj), auditLogs: [aud, ...dataset.auditLogs] },
      [{ sub: 'subjects', doc: subj }, { sub: 'audit_logs', doc: aud }]
    );
  };

  const handleSaveSubjectsBulk = (incomingSubjects: Subject[]) => {
    let nextSubjects = [...dataset.subjects];
    let createdCount = 0;
    let updatedCount = 0;
    for (const subj of incomingSubjects) {
      if (nextSubjects.some((s) => s.id === subj.id)) {
        updatedCount += 1;
      } else {
        createdCount += 1;
      }
      nextSubjects = upsertById(nextSubjects, subj);
    }
    const aud = makeAudit(
      createdCount > 0 && updatedCount === 0
        ? 'Bulk Registered Subjects'
        : 'Bulk Saved Subjects',
      'subjects',
      `${incomingSubjects.length} subjects`,
      `${createdCount} added, ${updatedCount} updated: ${incomingSubjects.map((s) => s.code).join(', ')}`
    );
    onMutateDataset(
      { ...dataset, subjects: nextSubjects, auditLogs: [aud, ...dataset.auditLogs] },
      [
        ...incomingSubjects.map((s) => ({ sub: 'subjects', doc: s })),
        { sub: 'audit_logs', doc: aud },
      ]
    );
  };

  const handleSaveClassesBulk = (incomingClasses: SchoolClass[]) => {
    let nextClasses = [...dataset.classes];
    for (const cls of incomingClasses) {
      nextClasses = upsertById(nextClasses, cls);
    }
    const aud = makeAudit(
      'Bulk Registered Classes',
      'classes',
      `${incomingClasses.length} classes`,
      incomingClasses.map((c) => c.code || c.name).join(', ')
    );
    onMutateDataset(
      { ...dataset, classes: nextClasses, auditLogs: [aud, ...dataset.auditLogs] },
      [
        ...incomingClasses.map((c) => ({ sub: 'classes', doc: c })),
        { sub: 'audit_logs', doc: aud },
      ]
    );
  };

  const handleToggleClassMasterDelegation = (allowed: boolean) => {
    const aud = makeAudit(
      allowed
        ? 'Enabled Class Master Subject Assignment Delegation'
        : 'Restricted Subject Assignment to Principal Only',
      'school',
      dataset.school.id,
      allowed ? 'Class Masters may assign approved subjects' : 'Only Principal may assign Subject Teachers'
    );
    onMutateDataset(
      {
        ...dataset,
        school: {
          ...dataset.school,
          allowClassMasterSubjectAssignment: allowed,
          updatedAt: aud.timestamp,
        },
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [{ sub: 'audit_logs', doc: aud }],
      { allowClassMasterSubjectAssignment: allowed, updatedAt: aud.timestamp }
    );
  };

  // Role-scoped overview metrics (Subject Teachers never see school-wide counts)
  const roleDashboardMetrics = useMemo(
    () => computeRoleDashboardMetrics(dataset, currentMember, totalStudentCount),
    [dataset, currentMember, totalStudentCount]
  );
  const returnedCount = roleDashboardMetrics.returnedCount;

  const isPrincipalOrOwnerRole =
    currentMember.roleTemplates.includes('principal') ||
    currentMember.roleTemplates.includes('school_admin');

  const isClassMasterRole =
    currentMember.roleTemplates.includes('class_master') ||
    hasPermission(perms, 'assign_subject_teachers');

  const activeTeacherAssignments = useMemo(
    () => getEffectiveTeacherAssignments(dataset, currentMember),
    [dataset, currentMember]
  );

  const myResponsibilities = useMemo(() => {
    const labels: string[] = [];
    if (currentMember.roleTemplates.includes('principal') || currentMember.roleTemplates.includes('school_admin')) {
      labels.push('Principal — School Governance, Student Registration & Result Monitoring');
    }
    if (currentMember.roleTemplates.includes('exam_officer')) {
      labels.push('Exam Officer — Result Verification, Finalization, Corrections & Report Card Publication');
    }
    if (currentMember.roleTemplates.includes('class_master')) {
      labels.push(`Class Master — ${currentMember.classMasterClassIds.length || 0} assigned class(es)`);
    }
    if (currentMember.roleTemplates.includes('subject_teacher')) {
      labels.push(`Subject Teacher — ${activeTeacherAssignments.length} active subject assignment(s)`);
    }
    return labels.length ? labels : [staffDisplayRole];
  }, [currentMember, staffDisplayRole, activeTeacherAssignments.length]);

  const classMasterScopedIds = currentMember.roleTemplates.includes('principal') ||
    currentMember.roleTemplates.includes('exam_officer')
      ? undefined
      : currentMember.classMasterClassIds;

  const assignedClassMasterIds = Array.from(
    new Set([
      ...(currentMember.classMasterClassIds ?? []),
      ...dataset.classes
        .filter((c) => c.classMasterUid === currentMember.uid)
        .map((c) => c.id),
    ])
  );

  const studentScopedClassIds =
    currentMember.roleTemplates.includes('principal') ||
    currentMember.roleTemplates.includes('exam_officer')
      ? undefined
      : currentMember.roleTemplates.includes('class_master')
      ? assignedClassMasterIds
      : Array.from(new Set(activeTeacherAssignments.map((a) => a.classId)));

  // Principal (manage_school_profile) manages students school-wide (undefined = all classes).
  // Class Masters register and edit student names strictly within their assigned class(es).
  const studentManageableClassIds =
    hasPermission(perms, 'manage_school_profile') ||
    currentMember.roleTemplates.includes('principal') ||
    currentMember.roleTemplates.includes('school_admin')
      ? undefined
      : currentMember.roleTemplates.includes('class_master') ||
        hasPermission(perms, 'manage_students')
      ? assignedClassMasterIds
      : [];

  // Mirrors firestore.rules /students/{studentId} create/update requirement:
  // school-wide manage_school_profile OR (manage_students AND assign_subject_teachers for assigned class).
  const canManageStudents =
    hasPermission(perms, 'manage_students') &&
    (hasPermission(perms, 'manage_school_profile') ||
      hasPermission(perms, 'assign_subject_teachers'));

  return (
    <div className="print-shell min-h-[100dvh] w-full max-w-full bg-slate-50 flex">
      {/* Sidebar */}
      <aside
        className={`no-print safe-top safe-bottom fixed inset-y-0 left-0 z-40 w-64 bg-[#0F2A44] text-slate-100 flex flex-col transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            {isSafeDataImageUrl(dataset.school.logoDataUrl) && (
              <img
                src={dataset.school.logoDataUrl}
                alt={`${dataset.school.name} logo`}
                className="w-8 h-8 object-contain rounded bg-white p-0.5 shrink-0"
              />
            )}
            <span className="text-lg font-bold tracking-tight text-white truncate">
              {dataset.school.code}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close sidebar"
            className="lg:hidden text-slate-300 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-white/10 text-xs">
          <p className="font-semibold text-white truncate">{dataset.school.name}</p>
          <p className="text-blue-200/80 mt-0.5 truncate">
            {activeTerm?.name ?? 'No active term'} · {activeSession?.name ?? ''}
          </p>
        </div>

        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto" aria-label="School workspace navigation">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                section === item.id
                  ? 'bg-white text-[#0F2A44]'
                  : 'text-blue-100 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                {SECTION_ICONS[item.id]}
                <span className="truncate">{item.label}</span>
              </span>
              {item.badgeCount && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-400 text-slate-950">
                  {item.badgeCount}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-1.5">
          <PWAInstallButton variant="sidebar" />
          {canReturnToOwner && onBackToOwner && (
            <button
              type="button"
              onClick={onBackToOwner}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-amber-200 hover:bg-white/10 rounded-md"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to System Admin Console
            </button>
          )}
          <button
            type="button"
            onClick={onSignOut}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm font-medium text-blue-100 hover:bg-white/10 rounded-md"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {mobileNavOpen && (
        <div
          className="no-print fixed inset-0 z-30 bg-slate-900/50 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Main Content */}
      <div className="print-shell-content flex-1 min-w-0 flex flex-col">
        {/* Shared Application Header */}
        <AppHeader
          brandLogoUrl={dataset.school.logoDataUrl}
          brandTitle={dataset.school.name}
          brandSubtitle={`${activeTerm?.name ?? 'No active term'}${activeSession?.name ? ` · ${activeSession.name}` : ''}`}
          currentModuleTitle={navItems.find((i) => i.id === section)?.label ?? 'Dashboard'}
          displayName={currentMember.displayName}
          roleLabel={`${staffDisplayRole} · ${currentMember.staffId}${currentMember.isCommonStaff ? ' · Onboarding' : ''}`}
          unreadCount={unreadNotifications}
          onOpenMobileMenu={() => setMobileNavOpen(true)}
          onNotificationsClick={() => setSection('notifications')}
          onProfileClick={() => setSection('profile')}
          onRefresh={onRefresh}
          isRefreshing={isRefreshing}
          onSignOut={onSignOut}
        />

        <main className="print-main safe-bottom flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">

          {/* Temporary Common Staff Onboarding Warning */}
          {currentMember.isCommonStaff && (
            <div className="p-4 rounded-lg border border-amber-300 bg-amber-50 text-amber-950 text-sm">
              <strong>Temporary Onboarding Mode:</strong> This Common Staff account is restricted to initial setup and inviting the approved Principal. It will automatically be suspended once the approved Principal activates their invitation.
            </div>
          )}

          {/* On-Demand Class Loader for Large Schools (5,000+ students) */}
          {onLoadClassData &&
            typeof totalStudentCount === 'number' &&
            totalStudentCount > dataset.students.length &&
            ['attendance', 'scores', 'class_results', 'results', 'verification', 'report_cards', 'student_history'].includes(section) && (
              <div className="no-print p-3.5 bg-blue-50 border border-blue-200 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs text-blue-950">
                <p>
                  <strong>{totalStudentCount.toLocaleString()} total students</strong> in school ({dataset.students.length.toLocaleString()} loaded). Choose a class to load its full student roster, scores, attendance, and report cards:
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Load full class records"
                    defaultValue=""
                    disabled={Boolean(loadingClassId)}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val) void onLoadClassData(val, { force: true });
                      e.target.value = '';
                    }}
                    className="px-2.5 py-1.5 rounded border border-blue-300 bg-white text-xs text-slate-900 font-medium"
                  >
                    <option value="">
                      {loadingClassId ? 'Loading class records...' : 'Load class records...'}
                    </option>
                    {dataset.classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {formatClassFullLabel(c.name, c.arm, c.departmentCode)}
                        {loadedClassIds?.includes(c.id) ? ' (Loaded)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

          {/* OVERVIEW / DASHBOARD */}
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-[#0F2A44]">{dashboardMeta.title}</h1>
                  <p className="text-sm text-slate-600 mt-1">{dashboardMeta.subtitle}</p>
                </div>
                <span className="text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md px-3 py-1.5">
                  {activeSession?.name ?? 'No Session'} · {activeTerm?.name ?? 'No Term'}
                </span>
              </div>

              {roleDashboardMetrics.primaryCards.length > 0 && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {roleDashboardMetrics.primaryCards.map((card) => (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => card.targetSection && setSection(card.targetSection)}
                      className="text-left bg-white border border-slate-200 hover:border-[#0F2A44] rounded-xl p-5 shadow-sm transition-colors"
                    >
                      <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">{card.label}</p>
                      <p className="text-3xl font-bold font-mono tabular-nums text-[#0F2A44] mt-1">
                        {card.value}
                      </p>
                    </button>
                  ))}
                </div>
              )}

              {roleDashboardMetrics.secondaryCards.length > 0 && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {roleDashboardMetrics.secondaryCards.map((card) => (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => card.targetSection && setSection(card.targetSection)}
                      className="text-left bg-white border border-slate-200 hover:border-[#0F2A44] rounded-xl p-4 transition-colors"
                    >
                      <p className="text-xs text-slate-500">{card.label}</p>
                      <p className="text-2xl font-bold font-mono text-[#0F2A44] mt-1">{card.value}</p>
                    </button>
                  ))}
                </div>
              )}

              {returnedCount > 0 && (
                <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-red-900 text-sm flex flex-wrap items-center justify-between gap-3">
                  <span>
                    <strong>{returnedCount}</strong> assessment record(s) have been returned for correction this term.
                  </span>
                  <button
                    type="button"
                    onClick={() => setSection(primaryRole === 'subject_teacher' ? 'assessments' : 'monitoring')}
                    className="text-xs font-semibold underline"
                  >
                    Review now
                  </button>
                </div>
              )}

              {/* Principal Read-Only School Governance, Allocation, Timetable & Attendance Overview */}
              {roleDashboardMetrics.schoolOverview && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-[#0F2A44]">
                        Class, Subject &amp; Staff Allocation
                      </h2>
                      <button
                        type="button"
                        onClick={() => setSection('class_subjects')}
                        className="text-xs font-medium text-[#0F2A44] hover:underline"
                      >
                        Manage
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="border border-slate-100 rounded-lg p-3 bg-slate-50">
                        <p className="text-slate-500">Classes with Class Master</p>
                        <p className="text-lg font-bold font-mono text-[#0F2A44] mt-0.5">
                          {roleDashboardMetrics.schoolOverview.classesWithClassMaster}/{dataset.classes.filter((c) => !c.isArchived && c.isActive !== false).length}
                        </p>
                      </div>
                      <div className="border border-slate-100 rounded-lg p-3 bg-slate-50">
                        <p className="text-slate-500">Classes with Subjects</p>
                        <p className="text-lg font-bold font-mono text-[#0F2A44] mt-0.5">
                          {roleDashboardMetrics.schoolOverview.classesWithSubjects}/{dataset.classes.filter((c) => !c.isArchived && c.isActive !== false).length}
                        </p>
                      </div>
                      <div className="border border-slate-100 rounded-lg p-3 bg-slate-50">
                        <p className="text-slate-500">Active Teacher Assignments</p>
                        <p className="text-lg font-bold font-mono text-[#0F2A44] mt-0.5">
                          {roleDashboardMetrics.schoolOverview.activeTeacherAssignments}
                        </p>
                      </div>
                      <div className="border border-slate-100 rounded-lg p-3 bg-slate-50">
                        <p className="text-slate-500">Timetable Status</p>
                        <p className="text-sm font-bold text-[#0F2A44] mt-1">
                          {roleDashboardMetrics.schoolOverview.timetableStatus}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-[#0F2A44]">
                        {roleDashboardMetrics.schoolOverview.attendance.scopeLabel}
                      </h2>
                      <span className="text-[11px] font-semibold text-slate-600">
                        Register: {roleDashboardMetrics.schoolOverview.attendance.registerStatus}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="border border-slate-100 rounded-lg p-3 bg-emerald-50/60">
                        <p className="text-slate-600">Present Today</p>
                        <p className="text-lg font-bold font-mono text-emerald-800 mt-0.5">
                          {roleDashboardMetrics.schoolOverview.attendance.todayPresent}
                        </p>
                      </div>
                      <div className="border border-slate-100 rounded-lg p-3 bg-red-50/60">
                        <p className="text-slate-600">Absent Today</p>
                        <p className="text-lg font-bold font-mono text-red-800 mt-0.5">
                          {roleDashboardMetrics.schoolOverview.attendance.todayAbsent}
                        </p>
                      </div>
                      <div className="border border-slate-100 rounded-lg p-3 bg-amber-50/60">
                        <p className="text-slate-600">Excused Today</p>
                        <p className="text-lg font-bold font-mono text-amber-800 mt-0.5">
                          {roleDashboardMetrics.schoolOverview.attendance.todayExcused}
                        </p>
                      </div>
                      <div className="border border-slate-100 rounded-lg p-3 bg-slate-50">
                        <p className="text-slate-600">Total Records</p>
                        <p className="text-lg font-bold font-mono text-[#0F2A44] mt-0.5">
                          {roleDashboardMetrics.schoolOverview.attendance.totalRecords}
                        </p>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Attendance entry and register closure are restricted strictly to assigned Class Masters.
                    </p>
                  </div>
                </div>
              )}

              {/* Class Master Assigned Class(es) Overview */}
              {roleDashboardMetrics.classMasterSummaries && roleDashboardMetrics.classMasterSummaries.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[#0F2A44]">
                      My Assigned Class(es) Overview
                    </h2>
                    {canAccessAttendance && (
                      <button
                        type="button"
                        onClick={() => setSection('attendance')}
                        className="text-xs font-medium text-[#0F2A44] hover:underline"
                      >
                        Open Attendance
                      </button>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-left text-slate-600 uppercase border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3">Class</th>
                          <th className="py-2 px-3 text-right">Students</th>
                          <th className="py-2 px-3 text-right">Subjects</th>
                          <th className="py-2 px-3 text-right">Teachers</th>
                          <th className="py-2 px-3 text-right">Submitted</th>
                          <th className="py-2 px-3 text-right">Returned</th>
                          <th className="py-2 px-3">Attendance Today</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {roleDashboardMetrics.classMasterSummaries.map((row) => (
                          <tr key={row.classId}>
                            <td className="py-2 px-3 font-semibold text-slate-900">{row.className}</td>
                            <td className="py-2 px-3 text-right font-mono">{row.studentCount}</td>
                            <td className="py-2 px-3 text-right font-mono">{row.subjectCount}</td>
                            <td className="py-2 px-3 text-right font-mono">{row.assignedTeachersCount}</td>
                            <td className="py-2 px-3 text-right font-mono text-emerald-800">{row.submittedCount}</td>
                            <td className="py-2 px-3 text-right font-mono text-amber-800">{row.returnedCount}</td>
                            <td className="py-2 px-3">
                              <span className="font-medium text-slate-800">
                                {row.attendanceStatus} ({row.attendanceMarkedToday}/{row.studentCount})
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Recent Role Notifications & Activities */}
              <div className={`grid grid-cols-1 ${hasPermission(perms, 'view_audit_logs') ? 'lg:grid-cols-2' : ''} gap-4`}>
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-sm font-semibold text-[#0F2A44]">Recent Alerts for Your Role</h2>
                    <button
                      type="button"
                      onClick={() => setSection('notifications')}
                      className="text-xs font-medium text-[#0F2A44] hover:underline"
                    >
                      View all
                    </button>
                  </div>
                  {visibleNotifications.length === 0 ? (
                    <p className="text-xs text-slate-500 py-3">No recent alerts yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {visibleNotifications.slice(0, 4).map((n) => (
                        <div key={n.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                          <div>
                            <p className="font-semibold text-slate-800">{n.title}</p>
                            <p className="text-slate-600">{n.message}</p>
                          </div>
                          <span className="text-[11px] text-slate-400 shrink-0">
                            {new Date(n.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {hasPermission(perms, 'view_audit_logs') && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="text-sm font-semibold text-[#0F2A44]">Recent School Activities</h2>
                      <button
                        type="button"
                        onClick={() => setSection('audit')}
                        className="text-xs font-medium text-[#0F2A44] hover:underline"
                      >
                        View audit
                      </button>
                    </div>
                    {dataset.auditLogs.length === 0 ? (
                      <p className="text-xs text-slate-500 py-3">No school activity recorded yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {dataset.auditLogs.slice(0, 5).map((log) => (
                          <div key={log.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-800 truncate">{log.action}</p>
                              <p className="text-slate-600 truncate">
                                {log.actorName}
                                {log.reason ? ` · ${log.reason}` : ''}
                              </p>
                            </div>
                            <span className="text-[11px] text-slate-400 shrink-0">
                              {new Date(log.timestamp).toLocaleDateString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SCHOOL CONFIGURATION / SIGNATURE */}
          {(section === 'school_profile' || section === 'signature') && (
            <SchoolProfileSignaturePanel
              dataset={dataset}
              actor={currentMember}
              canEditProfile={hasPermission(perms, 'manage_school_profile')}
              canUploadSignature={hasPermission(perms, 'upload_signature')}
              onSaveProfile={handleSaveSchoolProfile}
              onUploadSignature={handleUploadSignature}
            />
          )}

          {/* ACADEMIC SESSIONS & TERMS */}
          {section === 'sessions' && (
            <SessionsAndTermsPanel
              dataset={dataset}
              canManage={hasPermission(perms, 'manage_sessions_terms')}
              onAddSession={(ses: AcademicSession) => {
                const aud = makeAudit('Created Academic Session', 'session', ses.id, ses.name);
                onMutateDataset(
                  { ...dataset, sessions: [...dataset.sessions, ses], auditLogs: [aud, ...dataset.auditLogs] },
                  [{ sub: 'sessions', doc: ses }, { sub: 'audit_logs', doc: aud }]
                );
              }}
              onUpdateSession={(ses: AcademicSession) => {
                const aud = makeAudit('Updated Academic Session Dates', 'session', ses.id, `${ses.startDate} — ${ses.endDate || 'Flexible'}`);
                onMutateDataset(
                  { ...dataset, sessions: upsertById(dataset.sessions, ses), auditLogs: [aud, ...dataset.auditLogs] },
                  [{ sub: 'sessions', doc: ses }, { sub: 'audit_logs', doc: aud }]
                );
              }}
              onSetActiveSession={(sessionId) => {
                const nextSessions = dataset.sessions.map((s) => ({ ...s, isActive: s.id === sessionId }));
                const aud = makeAudit('Changed Active Session', 'session', sessionId);
                onMutateDataset(
                  {
                    ...dataset,
                    school: { ...dataset.school, activeSessionId: sessionId },
                    sessions: nextSessions,
                    auditLogs: [aud, ...dataset.auditLogs],
                  },
                  [...nextSessions.map((s) => ({ sub: 'sessions', doc: s })), { sub: 'audit_logs', doc: aud }],
                  { activeSessionId: sessionId }
                );
              }}
              onAddTerm={(term: AcademicTerm) => {
                const aud = makeAudit('Created Academic Term', 'term', term.id, term.name);
                onMutateDataset(
                  { ...dataset, terms: [...dataset.terms, term], auditLogs: [aud, ...dataset.auditLogs] },
                  [{ sub: 'terms', doc: term }, { sub: 'audit_logs', doc: aud }]
                );
              }}
              onSetActiveTerm={(termId) => {
                const nextTerms = dataset.terms.map((t) => ({ ...t, isActive: t.id === termId }));
                const aud = makeAudit('Changed Active Term', 'term', termId);
                onMutateDataset(
                  {
                    ...dataset,
                    school: { ...dataset.school, activeTermId: termId },
                    terms: nextTerms,
                    auditLogs: [aud, ...dataset.auditLogs],
                  },
                  [...nextTerms.map((t) => ({ sub: 'terms', doc: t })), { sub: 'audit_logs', doc: aud }],
                  { activeTermId: termId }
                );
              }}
              onCloseTerm={(termId) => {
                const nextTerms = dataset.terms.map((t) =>
                  t.id === termId ? { ...t, isActive: false, isClosed: true } : t
                );
                const aud = makeAudit('Closed Academic Term', 'term', termId);
                onMutateDataset(
                  { ...dataset, terms: nextTerms, auditLogs: [aud, ...dataset.auditLogs] },
                  [...nextTerms.filter((t) => t.id === termId).map((t) => ({ sub: 'terms', doc: t })), { sub: 'audit_logs', doc: aud }]
                );
              }}
            />
          )}

          {/* ALL SUBJECT (Principal central register) */}
          {section === 'subjects' && (
            <AcademicStructurePanel
              mode="subjects"
              dataset={dataset}
              canManage={hasPermission(perms, 'manage_classes_subjects') || hasPermission(perms, 'manage_departments')}
              onSaveDepartment={handleSaveDepartment}
              onDeleteDepartment={handleDeleteDepartment}
              onSaveArm={handleSaveArm}
              onDeleteArm={handleDeleteArm}
              onSaveSubject={handleSaveSubject}
              onSaveSubjectsBulk={handleSaveSubjectsBulk}
              onSaveClassSubjects={handleSaveClassSubjects}
            />
          )}

          {/* CLASS SUBJECT SETUP (Principal class-to-subject configuration) */}
          {section === 'class_subjects' && (
            <AcademicStructurePanel
              mode="class_subjects"
              dataset={dataset}
              canManage={hasPermission(perms, 'manage_classes_subjects') || hasPermission(perms, 'manage_departments')}
              onSaveDepartment={handleSaveDepartment}
              onDeleteDepartment={handleDeleteDepartment}
              onSaveArm={handleSaveArm}
              onDeleteArm={handleDeleteArm}
              onSaveSubject={handleSaveSubject}
              onSaveSubjectsBulk={handleSaveSubjectsBulk}
              onSaveClassSubjects={handleSaveClassSubjects}
            />
          )}

          {/* DEPARTMENTS & SUBJECTS (Principal legacy/direct route) / SUBJECTS & SUBJECT TEACHERS (Class Master) */}
          {section === 'departments' && (
            hasPermission(perms, 'manage_departments') || hasPermission(perms, 'manage_classes_subjects') ? (
              <AcademicStructurePanel
                mode="all"
                dataset={dataset}
                canManage={hasPermission(perms, 'manage_departments') || hasPermission(perms, 'manage_classes_subjects')}
                onSaveDepartment={handleSaveDepartment}
                onDeleteDepartment={handleDeleteDepartment}
                onSaveArm={handleSaveArm}
                onDeleteArm={handleDeleteArm}
                onSaveSubject={handleSaveSubject}
                onSaveSubjectsBulk={handleSaveSubjectsBulk}
                onSaveClassSubjects={handleSaveClassSubjects}
              />
            ) : (
              <ClassMasterSubjectsPanel
                dataset={dataset}
                actor={currentMember}
                isPrincipalOrOwner={isPrincipalOrOwnerRole}
                onAssignTeacher={handleAssignSubjectTeacher}
                onRevokeAssignment={(assignment, reason) => handleRevokeSubjectAssignment(assignment.id, reason)}
              />
            )
          )}

          {/* ALL CLASSES (Principal) / MY ASSIGNED CLASS (Class Master) */}
          {section === 'classes' && (
            <ClassesAndSubjectsPanel
              dataset={dataset}
              actor={currentMember}
              canManage={hasPermission(perms, 'manage_classes_subjects')}
              isPrincipalOrOwner={isPrincipalOrOwnerRole}
              isClassMaster={isClassMasterRole}
              departmentsArmsNode={
                isPrincipalOrOwnerRole || hasPermission(perms, 'manage_departments') || hasPermission(perms, 'manage_classes_subjects') ? (
                  <AcademicStructurePanel
                    mode="departments_arms"
                    dataset={dataset}
                    canManage={hasPermission(perms, 'manage_departments') || hasPermission(perms, 'manage_classes_subjects')}
                    onSaveDepartment={handleSaveDepartment}
                    onDeleteDepartment={handleDeleteDepartment}
                    onSaveArm={handleSaveArm}
                    onDeleteArm={handleDeleteArm}
                    onSaveSubject={handleSaveSubject}
                    onSaveSubjectsBulk={handleSaveSubjectsBulk}
                    onSaveClassSubjects={handleSaveClassSubjects}
                  />
                ) : undefined
              }
              onSaveClass={handleSaveClass}
              onSaveClassesBulk={handleSaveClassesBulk}
              onDeleteClass={
                isPrincipalOrOwnerRole ||
                hasPermission(perms, 'manage_classes_subjects') ||
                isClassMasterRole
                  ? handleDeleteClass
                  : undefined
              }
              onRevokeAssignment={isPrincipalOrOwnerRole || hasPermission(perms, 'manage_classes_subjects') ? handleRevokeSubjectAssignment : undefined}
            />
          )}

          {/* STAFFS */}
          {section === 'teachers' && (
            <TeachersAndInvitesPanel
              dataset={dataset}
              actor={currentMember}
              canManageTeachers={hasPermission(perms, 'manage_teachers')}
              canManagePermissions={hasPermission(perms, 'manage_permissions')}
              maintenance={platformSettings.maintenanceModules.teacher_activities}
              onAssignSubjectTeacher={isPrincipalOrOwnerRole || hasPermission(perms, 'manage_classes_subjects') ? handleAssignSubjectTeacher : undefined}
              onRevokeSubjectAssignment={isPrincipalOrOwnerRole || hasPermission(perms, 'manage_classes_subjects') ? handleRevokeSubjectAssignment : undefined}
              onToggleClassMasterDelegation={isPrincipalOrOwnerRole || hasPermission(perms, 'manage_permissions') ? handleToggleClassMasterDelegation : undefined}
              onBulkAssignTeachersToClass={
                isPrincipalOrOwnerRole || hasPermission(perms, 'manage_permissions')
                  ? ({ classId, subjectIds, teacherUids }) => {
                      const plan = planBulkClassSubjectAssignments({
                        dataset,
                        classId,
                        subjectIds,
                        teacherUids,
                        actorUid: currentMember.uid,
                        actorName: currentMember.displayName,
                      });
                      if (!plan.valid || !plan.targetClass) {
                        return {
                          ok: false,
                          message: plan.error || 'Unable to apply bulk staff assignment.',
                        };
                      }
                      const clsLabel = formatClassFullLabel(
                        plan.targetClass.name,
                        plan.targetClass.arm,
                        plan.targetClass.departmentCode
                      );
                      const subLabels = plan.approvedSubjectIds
                        .map((sid) => dataset.subjects.find((s) => s.id === sid)?.code || sid)
                        .join(', ');
                      const aud = makeAudit(
                        'Bulk Assigned Staff to Class',
                        'class',
                        plan.targetClass.id,
                        `Assigned ${plan.affectedTeacherUids.length} staff member(s) to ${clsLabel} for ${subLabels} (${plan.newPairsCount} new assignment(s)).`
                      );
                      const targetUidsForNotify = plan.affectedTeacherUids.filter(
                        (uid) => uid !== currentMember.uid
                      );
                      const notifyDocs: AppNotification[] = [];
                      if (targetUidsForNotify.length > 0) {
                        notifyDocs.push(
                          makeNotification(
                            'New Class & Subject Assignment',
                            `You have been assigned to teach ${subLabels} in ${clsLabel}.`,
                            'staff',
                            ['subject_teacher'],
                            'assessments',
                            undefined,
                            targetUidsForNotify,
                            'class',
                            plan.targetClass.id
                          )
                        );
                      }
                      const baseNextDataset: SchoolDataset = {
                        ...dataset,
                        members: plan.nextMembers,
                        subjectAssignments: plan.nextAssignments,
                        notifications: [...notifyDocs, ...dataset.notifications],
                        auditLogs: [aud, ...dataset.auditLogs],
                      };
                      const baseOps: Array<{ sub: string; doc: { id?: string; uid?: string } }> = [
                        ...plan.updatedMembers.map((m) => ({ sub: 'members', doc: m })),
                        ...plan.createdOrReactivatedAssignments.map((a) => ({
                          sub: 'subject_assignments',
                          doc: a,
                        })),
                        ...notifyDocs.map((n) => ({ sub: 'notifications', doc: n })),
                        { sub: 'audit_logs', doc: aud },
                      ];
                      if (plan.newPairsCount > 0) {
                        const { nextDataset, ops } = applyRevalidation(
                          baseNextDataset,
                          `Bulk assigned staff to ${clsLabel} (${subLabels})`,
                          baseOps
                        );
                        onMutateDataset(nextDataset, ops);
                      } else {
                        onMutateDataset(baseNextDataset, baseOps);
                      }
                      return {
                        ok: true,
                        message:
                          plan.newPairsCount > 0
                            ? `Assigned ${plan.affectedTeacherUids.length} staff member(s) to ${clsLabel} for ${subLabels} (${plan.newPairsCount} new assignment(s)).`
                            : `All selected staff are already assigned to ${clsLabel} for ${subLabels}.`,
                      };
                    }
                  : undefined
              }
              onCreateInvite={async (inv: TeacherInvitation): Promise<boolean> => {
                const eoCheck = validateExamOfficerAssignment({
                  members: dataset.members,
                  invitations: dataset.invitations,
                  targetInviteId: inv.id,
                  nextRoleTemplates: inv.roleTemplates ?? [],
                });
                if (!eoCheck.allowed) {
                  console.warn('[SmartReport] Blocked duplicate Exam Officer invitation:', eoCheck.reason);
                  return false;
                }
                const nowIso = new Date().toISOString();
                const tempMembersToSuspend = inv.isPrincipalTakeover
                  ? dataset.members.filter(
                      (m) =>
                        !m.isApprovedPrincipal &&
                        (m.isCommonStaff || m.isInitialRegistrant) &&
                        m.status !== 'Suspended'
                    )
                  : [];
                const suspendedMembers = tempMembersToSuspend.map((m) => ({
                  ...m,
                  status: 'Suspended' as const,
                  permissions: [],
                  revokedAt: nowIso,
                  revokedReason: `Suspended immediately upon generating Approved Principal takeover ID (${inv.staffId}). Pending removal on activation.`,
                  updatedAt: nowIso,
                }));
                const nextMembers =
                  suspendedMembers.length > 0
                    ? dataset.members.map(
                        (m) => suspendedMembers.find((s) => s.uid === m.uid) ?? m
                      )
                    : dataset.members;
                const aud = makeAudit('Created Staff Invitation', 'invitation', inv.id, `${inv.teacherName} (${inv.staffId})`);
                const suspensionAudits = suspendedMembers.map((m) =>
                  makeAudit(
                    'Temporary Onboarding Account Suspended on Takeover ID Generation',
                    'member',
                    m.uid,
                    `${m.displayName} (${m.staffId}) suspended and pushed out for Approved Principal takeover (${inv.staffId})`
                  )
                );
                const ntf = makeNotification(
                  inv.isPrincipalTakeover ? 'Approved Principal Invitation Issued' : 'Staff Invitation Issued',
                  inv.isPrincipalTakeover
                    ? `${currentMember.displayName} issued Approved Principal takeover ID (${inv.staffId}) for ${inv.teacherName}. Existing temporary onboarding account(s) have been suspended immediately.`
                    : `${currentMember.displayName} issued an activation link & code for ${inv.teacherName} (${inv.staffId}, ${inv.roleLabel}).`,
                  'staff',
                  ['principal'],
                  'teachers'
                );
                const saved = await onMutateDataset(
                  {
                    ...dataset,
                    members: nextMembers,
                    invitations: [inv, ...dataset.invitations],
                    notifications: [ntf, ...dataset.notifications],
                    auditLogs: [...suspensionAudits, aud, ...dataset.auditLogs],
                  },
                  [
                    ...suspendedMembers.map((m) => ({ sub: 'members', doc: m })),
                    { sub: 'invitations', doc: inv },
                    { sub: 'notifications', doc: ntf },
                    { sub: 'audit_logs', doc: aud },
                    ...suspensionAudits.map((a) => ({ sub: 'audit_logs', doc: a })),
                  ]
                );
                if (saved === false) return false;
                try {
                  await publishPublicInvitation({
                    invitation: inv,
                    school: dataset.school,
                    roleTemplates: inv.roleTemplates ?? ['subject_teacher'],
                  });
                  return true;
                } catch {
                  return false;
                }
              }}
              onRevokeInvite={(inviteId) => {
                const updated = dataset.invitations.map((i) =>
                  i.id === inviteId ? { ...i, status: 'Revoked' as const } : i
                );
                const rev = updated.find((i) => i.id === inviteId);
                if (rev) void revokePublicInvitation(rev);
                const aud = makeAudit('Revoked Invitation', 'invitation', inviteId);
                onMutateDataset(
                  { ...dataset, invitations: updated, auditLogs: [aud, ...dataset.auditLogs] },
                  rev
                    ? [
                        { sub: 'invitations', doc: rev, patch: { status: 'Revoked' } },
                        { sub: 'audit_logs', doc: aud },
                      ]
                    : [{ sub: 'audit_logs', doc: aud }]
                );
              }}
              onUpdateMember={(member, subjectPairs) => {
                const prev = dataset.members.find((m) => m.uid === member.uid);
                const now = new Date().toISOString();
                if (member.status !== 'Suspended') {
                  const eoCheck = validateExamOfficerAssignment({
                    members: dataset.members,
                    invitations: dataset.invitations,
                    targetUid: member.uid,
                    nextRoleTemplates: member.roleTemplates ?? [],
                  });
                  if (!eoCheck.allowed) {
                    console.warn('[SmartReport] Blocked duplicate Exam Officer assignment:', eoCheck.reason);
                    return;
                  }
                }
                const uniqueClassMasterIds = Array.from(new Set(member.classMasterClassIds ?? []));
                if (uniqueClassMasterIds.length > 1) {
                  console.warn('[SmartReport] Blocked assigning multiple Class Master classes to one teacher.');
                  return;
                }
                const targetClassMasterId = uniqueClassMasterIds[0];

                // Reconcile subject_assignments atomically when subjectPairs is supplied (multi-subject allowed)
                // or when switching a member to Unassigned (no roles).
                let nextSubjectAssignments = dataset.subjectAssignments;
                const assignmentOps: Array<{ sub: string; doc: { id?: string; uid?: string } }> = [];
                let nextMember: SchoolMember = {
                  ...member,
                  classMasterClassIds: uniqueClassMasterIds,
                  updatedAt: now,
                };
                let assignmentsChanged = false;

                if (subjectPairs !== undefined || member.roleTemplates.length === 0) {
                  const desiredPairs =
                    member.roleTemplates.length === 0 ? [] : (subjectPairs ?? []);
                  const dedupedPairs: Array<{ classId: string; subjectId: string }> = [];
                  const desiredKeys = new Set<string>();
                  for (const pair of desiredPairs) {
                    const key = `${pair.classId}__${pair.subjectId}`;
                    if (desiredKeys.has(key)) continue;
                    desiredKeys.add(key);
                    dedupedPairs.push(pair);
                  }

                  const updatedById = new Map(dataset.subjectAssignments.map((a) => [a.id, a]));
                  // Revoke any active assignment for this teacher no longer desired
                  for (const asg of dataset.subjectAssignments) {
                    if (asg.teacherUid !== member.uid || !asg.isActive) continue;
                    const key = `${asg.classId}__${asg.subjectId}`;
                    if (!desiredKeys.has(key)) {
                      const revoked: SubjectTeacherAssignment = {
                        ...asg,
                        isActive: false,
                        revokedAt: now,
                        revokedByUid: currentMember.uid,
                        revokedByName: currentMember.displayName,
                        revokedReason:
                          member.roleTemplates.length === 0
                            ? 'Cleared when staff role was set to Unassigned'
                            : 'Updated via Staffs Assignments',
                        updatedAt: now,
                      };
                      updatedById.set(revoked.id, revoked);
                      assignmentOps.push({ sub: 'subject_assignments', doc: revoked });
                      assignmentsChanged = true;
                    }
                  }

                  // Create or reactivate desired assignments (one teacher can take multiple subjects)
                  // Only create/reactivate active assignments when the member is Active (matches Firestore rules)
                  if (member.status === 'Active') {
                    for (const pair of dedupedPairs) {
                      const id = makeSubjectAssignmentId(pair.classId, pair.subjectId, member.uid);
                      const existing = updatedById.get(id);
                      if (!existing || !existing.isActive) {
                        const record: SubjectTeacherAssignment = {
                          id,
                          schoolId: dataset.school.id,
                          classId: pair.classId,
                          subjectId: pair.subjectId,
                          teacherUid: member.uid,
                          teacherName: member.displayName,
                          assignedByUid: currentMember.uid,
                          assignedByName: currentMember.displayName,
                          isActive: true,
                          assignedAt: existing?.assignedAt ?? now,
                          updatedAt: now,
                        };
                        updatedById.set(id, record);
                        assignmentOps.push({ sub: 'subject_assignments', doc: record });
                        assignmentsChanged = true;
                      }
                    }
                  }

                  nextSubjectAssignments = [...updatedById.values()];
                  nextMember = {
                    ...nextMember,
                    assignedSubjectAssignments: dedupedPairs,
                    assignedClassIds: [...new Set(dedupedPairs.map((p) => p.classId))],
                  };
                }

                let action = 'Updated Staff Permissions';
                let detail = `${nextMember.roleLabel} (${nextMember.permissions.length} permissions active)`;
                if (prev && prev.status !== nextMember.status) {
                  action = nextMember.status === 'Suspended' ? 'Deactivated Staff Member' : 'Activated Staff Member';
                  detail = `${nextMember.displayName} (${nextMember.staffId}) -> ${nextMember.status === 'Suspended' ? 'Deactivated' : 'Active'}`;
                } else if (prev && prev.roleLabel !== nextMember.roleLabel) {
                  action = 'Changed Staff Role';
                  detail = `${nextMember.displayName}: ${prev.roleLabel} -> ${nextMember.roleLabel}`;
                } else if (assignmentsChanged) {
                  action = 'Updated Staff Assignments';
                  detail = `${nextMember.displayName}: ${nextMember.assignedSubjectAssignments.length} subject(s), ${uniqueClassMasterIds.length} Class Master class(es)`;
                }
                const aud = makeAudit(
                  action,
                  'member',
                  nextMember.staffId,
                  detail,
                  prev ? `${prev.roleLabel} (${prev.status})` : undefined,
                  `${nextMember.roleLabel} (${nextMember.status})`
                );
                const baseMembers = dataset.members.map((m) =>
                  m.uid === nextMember.uid ? nextMember : m
                );
                let nextMembers = baseMembers;
                const extraChangedMembers: SchoolMember[] = [];
                if (targetClassMasterId) {
                  const prevClassOwner = dataset.classes.find((c) => c.id === targetClassMasterId)?.classMasterUid;
                  const synced = syncClassMasterMembership(
                    baseMembers,
                    targetClassMasterId,
                    prevClassOwner && prevClassOwner !== nextMember.uid ? prevClassOwner : undefined,
                    nextMember.uid,
                    aud.timestamp
                  );
                  nextMembers = synced.nextMembers;
                  for (const m of synced.changedMembers) {
                    if (m.uid !== nextMember.uid) extraChangedMembers.push(m);
                  }
                }
                const nextClassSet = new Set(uniqueClassMasterIds);
                const changedClasses: SchoolClass[] = [];
                const nextClasses = dataset.classes.map((c) => {
                  const shouldBeMaster = nextClassSet.has(c.id);
                  const isCurrentlyMaster = c.classMasterUid === nextMember.uid;
                  if (shouldBeMaster && !isCurrentlyMaster) {
                    const updatedCls: SchoolClass = {
                      ...c,
                      classMasterUid: nextMember.uid,
                      updatedAt: aud.timestamp,
                    };
                    changedClasses.push(updatedCls);
                    return updatedCls;
                  }
                  if (!shouldBeMaster && isCurrentlyMaster) {
                    const updatedCls: SchoolClass = { ...c, updatedAt: aud.timestamp };
                    delete updatedCls.classMasterUid;
                    changedClasses.push(updatedCls);
                    return updatedCls;
                  }
                  return c;
                });
                const baseNextDataset: SchoolDataset = {
                  ...dataset,
                  members: nextMembers,
                  classes: nextClasses,
                  subjectAssignments: nextSubjectAssignments,
                  auditLogs: [aud, ...dataset.auditLogs],
                };
                const baseOps: Array<{ sub: string; doc: { id?: string; uid?: string } }> = [
                  { sub: 'members', doc: nextMember },
                  ...extraChangedMembers.map((m) => ({ sub: 'members', doc: m })),
                  ...changedClasses.map((c) => ({ sub: 'classes', doc: c })),
                  ...assignmentOps,
                  { sub: 'audit_logs', doc: aud },
                ];
                if ((prev && prev.status !== nextMember.status) || assignmentsChanged) {
                  const { nextDataset, ops } = applyRevalidation(
                    baseNextDataset,
                    assignmentsChanged
                      ? `${nextMember.displayName} teaching assignments updated`
                      : `${nextMember.displayName} status changed to ${nextMember.status}`,
                    baseOps
                  );
                  onMutateDataset(nextDataset, ops);
                } else {
                  onMutateDataset(baseNextDataset, baseOps);
                }
              }}
              onDeleteMember={(member) => {
                const aud = makeAudit('Removed Staff Member', 'member', member.staffId, member.displayName);
                const nextMembers = dataset.members.filter((m) => m.uid !== member.uid);
                onMutateDataset(
                  { ...dataset, members: nextMembers, auditLogs: [aud, ...dataset.auditLogs] },
                  [{ sub: 'audit_logs', doc: aud }],
                  undefined,
                  [{ sub: 'members', id: member.uid }]
                );
              }}
            />
          )}

          {/* STUDENTS */}
          {section === 'students' && (() => {
            const isSchoolWideStudentManager =
              canManageStudents && studentManageableClassIds === undefined;
            const handleSafeSaveStudent = async (stu: Student): Promise<boolean> => {
              if (!canManageStudents) return false;
              const existing = dataset.students.find((s) => s.id === stu.id);
              if (studentManageableClassIds !== undefined) {
                const allowed = new Set(studentManageableClassIds);
                if (!allowed.has(stu.classId)) return false;
                if (existing && !allowed.has(existing.classId)) return false;
              }
              // Never allow modifying permanent Student ID or immutable historical admission metadata on edits.
              const safeStudent: Student = existing
                ? {
                    ...existing,
                    fullName: stu.fullName,
                    gender: stu.gender,
                    dateOfBirth: stu.dateOfBirth,
                    status: stu.status,
                    classId: stu.classId,
                    updatedAt: stu.updatedAt,
                    studentNumber: existing.studentNumber,
                    admissionDate: existing.admissionDate,
                    admissionYear: existing.admissionYear,
                    admissionSessionId: existing.admissionSessionId,
                    admissionSessionName: existing.admissionSessionName,
                    admissionSectionCode: existing.admissionSectionCode,
                    admissionSectionName: existing.admissionSectionName,
                    admissionClassId: existing.admissionClassId,
                    admissionClassName: existing.admissionClassName,
                    studentNumberSeq: existing.studentNumberSeq,
                    createdAt: existing.createdAt,
                  }
                : stu;
              const renamed = Boolean(existing && existing.fullName !== safeStudent.fullName);
              const aud = renamed && existing
                ? makeAudit(
                    'Updated Student Name',
                    'student',
                    safeStudent.studentNumber,
                    `Renamed ${safeStudent.studentNumber} from "${existing.fullName}" to "${safeStudent.fullName}"`,
                    existing.fullName,
                    safeStudent.fullName
                  )
                : makeAudit(
                    existing ? 'Updated Student Record' : 'Registered Student',
                    'student',
                    safeStudent.studentNumber,
                    `${safeStudent.fullName}${safeStudent.admissionSectionCode ? ` [${safeStudent.admissionSectionCode}${safeStudent.admissionYear ? ` · ${safeStudent.admissionYear}` : ''}]` : ''}`
                  );
              const ok = await onMutateDataset(
                { ...dataset, students: upsertById(dataset.students, safeStudent), auditLogs: [aud, ...dataset.auditLogs] },
                [{ sub: 'students', doc: safeStudent }, { sub: 'audit_logs', doc: aud }]
              );
              return ok !== false;
            };

            const handleSafeBulkSave = async (
              newStudents: Student[],
              onProgress?: (done: number, total: number) => void
            ) => {
              if (!canManageStudents || newStudents.length === 0) return false;
              const scopedStudentsToSave =
                studentManageableClassIds !== undefined
                  ? newStudents.filter((s) =>
                      new Set(studentManageableClassIds).has(s.classId)
                    )
                  : newStudents;
              if (scopedStudentsToSave.length === 0) return false;
              const aud = makeAudit(
                'Bulk Imported Students',
                'students',
                `${scopedStudentsToSave.length} records`,
                `${scopedStudentsToSave[0]?.studentNumber ?? ''} – ${scopedStudentsToSave[scopedStudentsToSave.length - 1]?.studentNumber ?? ''}`
              );
              const byId = new Map(dataset.students.map((s) => [s.id, s]));
              for (const s of scopedStudentsToSave) byId.set(s.id, s);
              const res = await onMutateDataset(
                {
                  ...dataset,
                  students: Array.from(byId.values()),
                  auditLogs: [aud, ...dataset.auditLogs],
                },
                [
                  ...scopedStudentsToSave.map((s) => ({ sub: 'students', doc: s })),
                  { sub: 'audit_logs', doc: aud },
                ],
                undefined,
                undefined,
                {
                  commitBeforeOptimistic: scopedStudentsToSave.length > 100,
                  onProgress,
                }
              );
              return res !== false;
            };

            const showMasterToggle = isSchoolWideStudentManager;
            const activeView = showMasterToggle ? studentViewMode : 'register';

            return (
              <div className="space-y-4">
                {showMasterToggle && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                    <div>
                      <h2 className="text-xl font-bold text-slate-950">
                        {activeView === 'registry'
                          ? 'Master Students Registry'
                          : 'Student Registration & Bulk Import'}
                      </h2>
                      <p className="text-xs text-slate-600 mt-0.5">
                        School-wide student records with permanent IDs, historical admission metadata, filtering, and export.
                      </p>
                    </div>
                    <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setStudentViewMode('registry')}
                        className={`px-3 py-1.5 rounded ${
                          activeView === 'registry'
                            ? 'bg-blue-900 text-white'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        Master Registry
                      </button>
                      <button
                        type="button"
                        onClick={() => setStudentViewMode('register')}
                        className={`px-3 py-1.5 rounded ${
                          activeView === 'register'
                            ? 'bg-blue-900 text-white'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        Register / Import
                      </button>
                    </div>
                  </div>
                )}

                {activeView === 'registry' ? (
                  <MasterStudentsRegistry
                    dataset={dataset}
                    canManage={canManageStudents}
                    totalSchoolStudents={totalStudentCount}
                    loadedClassIds={loadedClassIds}
                    loadingClassId={loadingClassId}
                    onLoadClassData={onLoadClassData}
                    onLoadFullRegistry={onLoadFullStudentRegistry}
                    onSaveStudent={(stu) => {
                      void handleSafeSaveStudent(stu);
                    }}
                    onViewStudentHistory={(studentId) => {
                      setHistoryStudentId(studentId);
                      setSection('student_history');
                    }}
                    onOpenPromotion={
                      canManageStudents ? () => setSection('promotions') : undefined
                    }
                  />
                ) : (
                  <StudentsPanel
                    dataset={dataset}
                    canManage={canManageStudents}
                    scopedClassIds={studentScopedClassIds}
                    manageableClassIds={studentManageableClassIds}
                    totalSchoolStudents={totalStudentCount}
                    loadedClassIds={loadedClassIds}
                    loadingClassId={loadingClassId}
                    studentIdCounters={studentIdCounters}
                    onLoadClassData={onLoadClassData}
                    onAllocateStudentIds={onAllocateStudentIds}
                    maintenance={platformSettings.maintenanceModules.student_management}
                    onSaveStudent={handleSafeSaveStudent}
                    onBulkSaveStudents={handleSafeBulkSave}
                    onDeleteStudent={async (stu) => {
                      if (!canManageStudents) return false;
                      if (
                        studentManageableClassIds !== undefined &&
                        !new Set(studentManageableClassIds).has(stu.classId)
                      ) {
                        return false;
                      }
                      const hasHistory =
                        dataset.assessments.some((a) => a.studentId === stu.id) ||
                        dataset.reportCards.some((r) => r.studentId === stu.id);
                      const srcClass = dataset.classes.find((c) => c.id === stu.classId);
                      const aud = makeAudit(
                        'Removed Student from Class',
                        'student',
                        stu.studentNumber,
                        `Removed ${stu.fullName} (${stu.studentNumber}) from ${srcClass?.name ?? stu.classId}${hasHistory ? ' (ID retired to protect history)' : ' (ID released for reuse)'}`,
                        `${stu.fullName} (${srcClass?.name ?? stu.classId})`,
                        'Removed'
                      );
                      const ok = await onMutateDataset(
                        {
                          ...dataset,
                          students: dataset.students.filter((s) => s.id !== stu.id),
                          auditLogs: [aud, ...dataset.auditLogs],
                        },
                        [{ sub: 'audit_logs', doc: aud }],
                        undefined,
                        [{ sub: 'students', id: stu.id }],
                        { commitBeforeOptimistic: true }
                      );
                      if (ok !== false && !hasHistory && onReleaseStudentId) {
                        const parsed = parsePermanentStudentId(stu.studentNumber);
                        const sectionCode = parsed?.sectionCode ?? stu.admissionSectionCode ?? '';
                        const admissionYear = parsed?.admissionYear ?? stu.admissionYear ?? 0;
                        const serial = parsed?.serial ?? stu.studentNumberSeq ?? 0;
                        if (sectionCode && admissionYear >= 1950 && serial >= 1) {
                          const seedFloor = extractMaxSerialForSectionYear(
                            dataset.students.map((s) => s.studentNumber),
                            dataset.school.code,
                            sectionCode,
                            admissionYear
                          );
                          await onReleaseStudentId({
                            sectionCode,
                            admissionYear,
                            serial,
                            seedFloor,
                          }).catch(() => null);
                        }
                      }
                      return ok !== false;
                    }}
                    onMoveStudentToClass={
                      onPromoteStudents
                        ? async (stu, destinationClassId, reason) => {
                            if (!canManageStudents) return false;
                            if (
                              studentManageableClassIds !== undefined &&
                              !new Set(studentManageableClassIds).has(stu.classId)
                            ) {
                              return false;
                            }
                            const totalInSource = dataset.students.filter(
                              (s) => s.classId === stu.classId
                            ).length;
                            const res = await onPromoteStudents({
                              sourceClassId: stu.classId,
                              destinationClassId,
                              studentsToMove: [stu],
                              totalInSource,
                              remainingInSource: Math.max(0, totalInSource - 1),
                              reason,
                            });
                            if (res.failedStudents.length > 0) {
                              throw new Error(
                                res.errorMessage ?? 'Could not move student. Please try again.'
                              );
                            }
                            return true;
                          }
                        : undefined
                    }
                    onViewStudentHistory={(studentId) => {
                      setHistoryStudentId(studentId);
                      setSection('student_history');
                    }}
                    onOpenPromotion={
                      canManageStudents ? () => setSection('promotions') : undefined
                    }
                  />
                )}
              </div>
            );
          })()}

          {/* BULK STUDENT PROMOTION & TRANSFER */}
          {section === 'promotions' && canManageStudents && onPromoteStudents && (
            <BulkStudentPromotionPanel
              dataset={dataset}
              currentMember={currentMember}
              isSchoolWideManager={studentManageableClassIds === undefined}
              authorizedSourceClassIds={assignedClassMasterIds}
              loadedClassIds={loadedClassIds}
              loadingClassId={loadingClassId}
              onLoadClassData={onLoadClassData}
              maintenance={platformSettings.maintenanceModules.student_management}
              onExecutePromotion={onPromoteStudents}
            />
          )}

          {/* CA & EXAM SETTINGS */}
          {section === 'academics' && (
            <AcademicConfigPanel
              dataset={dataset}
              actor={currentMember}
              canConfigure={hasPermission(perms, 'configure_academics')}
              onSaveAssessmentConfig={(cfg: AssessmentConfig) => {
                const aud = makeAudit('Updated CA & Exam Settings', 'assessment_config', cfg.id, cfg.label);
                onMutateDataset(
                  {
                    ...dataset,
                    assessmentConfigs: upsertById(dataset.assessmentConfigs, cfg),
                    auditLogs: [aud, ...dataset.auditLogs],
                  },
                  [{ sub: 'assessment_configs', doc: cfg }, { sub: 'audit_logs', doc: aud }]
                );
              }}
              onSaveGrading={(bands: GradeBand[]) => {
                const cfg = {
                  id: 'grd_default',
                  schoolId: dataset.school.id,
                  name: 'Standard Academic Scale',
                  bands,
                  updatedAt: new Date().toISOString(),
                  updatedBy: currentMember.displayName,
                };
                const aud = makeAudit('Updated Grading Boundaries', 'grading_config', cfg.id);
                onMutateDataset(
                  { ...dataset, gradingConfigs: [cfg], auditLogs: [aud, ...dataset.auditLogs] },
                  [{ sub: 'grading_configs', doc: cfg }, { sub: 'audit_logs', doc: aud }]
                );
              }}
              onSaveRemarks={(bands: RemarkBand[]) => {
                const cfg = {
                  id: 'rmk_default',
                  schoolId: dataset.school.id,
                  name: 'Overall Average Remarks',
                  bands,
                  updatedAt: new Date().toISOString(),
                  updatedBy: currentMember.displayName,
                };
                const aud = makeAudit('Updated Remark Configuration', 'remark_config', cfg.id);
                onMutateDataset(
                  { ...dataset, remarkConfigs: [cfg], auditLogs: [aud, ...dataset.auditLogs] },
                  [{ sub: 'remark_configs', doc: cfg }, { sub: 'audit_logs', doc: aud }]
                );
              }}
            />
          )}

          {/* TIMETABLE MANAGEMENT (Principal manage, others strictly read-only) */}
          {section === 'timetable' && (() => {
            const isOwnerOversightOnly = false;
            const isPrincipalManager =
              !isOwnerOversightOnly &&
              (hasPermission(perms, 'manage_timetable') ||
                hasPermission(perms, 'manage_school_profile') ||
                currentMember.roleTemplates.includes('principal'));
            const accessMode: TimetableAccessMode = isPrincipalManager
              ? 'manage'
              : isOwnerOversightOnly
              ? 'oversight'
              : currentMember.roleTemplates.includes('exam_officer')
              ? 'exam_officer'
              : currentMember.roleTemplates.includes('class_master')
              ? 'class_master'
              : 'subject_teacher';
            const isDualSubjectTeacher =
              currentMember.roleTemplates.includes('subject_teacher') ||
              activeTeacherAssignments.length > 0;
            return (
              <TimetableManagementPanel
                dataset={dataset}
                currentMember={currentMember}
                accessMode={accessMode}
                isDualSubjectTeacher={isDualSubjectTeacher}
                onSaveConfig={handleSaveTimetableConfig}
                onSaveTimetable={handleSaveTimetableRecord}
                onPublishTimetable={handlePublishTimetable}
              />
            );
          })()}

          {/* EXAMINATION SCHEDULE */}
          {section === 'exam_schedule' && (
            <ExamSchedulePanel
              dataset={dataset}
              canManage={hasPermission(perms, 'manage_exam_schedule')}
              actorName={currentMember.displayName}
              onSaveSchedule={async (item: ExamScheduleItem) => {
                const aud = makeAudit('Added Examination Schedule Entry', 'exam_schedule', item.id);
                onMutateDataset(
                  { ...dataset, examSchedules: upsertById(dataset.examSchedules, item), auditLogs: [aud, ...dataset.auditLogs] },
                  [{ sub: 'exam_schedules', doc: item }, { sub: 'audit_logs', doc: aud }]
                );
              }}
              onDeleteSchedule={async (id: string) => {
                const aud = makeAudit('Removed Examination Schedule Entry', 'exam_schedule', id);
                onMutateDataset(
                  {
                    ...dataset,
                    examSchedules: dataset.examSchedules.filter((x) => x.id !== id),
                    auditLogs: [aud, ...dataset.auditLogs],
                  },
                  [{ sub: 'audit_logs', doc: aud }],
                  undefined,
                  [{ sub: 'exam_schedules', id }]
                );
              }}
            />
          )}

          {/* STUDENT ATTENDANCE — strictly restricted to effective Class Master permissions */}
          {section === 'attendance' && (
            canAccessAttendance ? (
              <AttendancePanel
                dataset={dataset}
                actor={currentMember}
                isPrincipal={false}
                scopedClassIds={Array.from(
                  new Set([
                    ...(currentMember.classMasterClassIds ?? []),
                    ...dataset.classes
                      .filter((c) => c.classMasterUid === currentMember.uid)
                      .map((c) => c.id),
                  ])
                )}
                onSaveAttendance={handleSaveAttendance}
                onCloseRegister={handleCloseAttendanceRegister}
              />
            ) : (
              <div
                role="alert"
                className="bg-white border border-red-200 rounded-lg p-6 text-sm text-red-900 space-y-2"
              >
                <p className="font-semibold">Access Restricted — Class Master Permission Required</p>
                <p className="text-xs text-slate-600">
                  Attendance management is restricted exclusively to assigned Class Masters. Principals and other roles may view attendance progress read-only on the Dashboard.
                </p>
              </div>
            )
          )}

          {/* CA & EXAM MONITORING */}
          {section === 'monitoring' && (
            <MonitoringPanel dataset={dataset} scopedClassIds={classMasterScopedIds} />
          )}

          {/* CA & EXAM ENTRY */}
          {section === 'assessments' && (
            <ScoreEntryPanel
              key={entryTarget.seq}
              dataset={dataset}
              actor={currentMember}
              canEnterCa={hasPermission(perms, 'enter_ca')}
              canEnterExam={hasPermission(perms, 'enter_exam')}
              canSubmit={hasPermission(perms, 'submit_assessments')}
              maintenance={platformSettings.maintenanceModules.assessment_entry}
              initialClassId={entryTarget.classId}
              initialSubjectId={entryTarget.subjectId}
              onSaveAssessments={handleSaveAssessments}
            />
          )}

          {/* MY RESULT SUBMISSIONS (Read-only submitted history records) */}
          {section === 'my_submissions' && (
            <MySubmissionsPanel
              dataset={dataset}
              actor={currentMember}
              onOpenInEntry={(classId, subjectId) => {
                setEntryTarget((prev) => ({ classId, subjectId, seq: prev.seq + 1 }));
                setSection('assessments');
              }}
            />
          )}

          {/* SCHOOL EXAMINATION CONTROL DASHBOARD (Exam Officer ONLY — Principal strictly excluded) */}
          {section === 'verification' && (
            canVerifyResults ? (
              <SchoolExamControlPanel
                dataset={dataset}
                actor={currentMember}
                canVerify={canVerifyResults}
                canApprove={canApproveResults}
                canPublish={canPublishCards}
                processingMaintenance={platformSettings.maintenanceModules.result_verification}
                publicationMaintenance={platformSettings.maintenanceModules.report_card_publication}
                onVerifyClass={handleVerifyClass}
                onApproveClass={handleApproveClass}
                onBulkPublishClasses={handleBulkPublishClasses}
                onCreateExamOfficerCorrection={async (payload) => {
                  const corr: ResultCorrectionRequest = { ...payload, id: makeUniqueId('cor') };
                  const now = new Date().toISOString();
                  const aud = makeAudit(
                    'Exam Officer Issued Correction Request',
                    'correction',
                    corr.id,
                    `${corr.studentName} · ${corr.subjectName} (${corr.field.toUpperCase()})`
                  );
                  const targets = Array.from(
                    new Set([
                      ...(corr.assignedClassMasterUid ? [corr.assignedClassMasterUid] : []),
                      ...(corr.responsibleTeacherUid ? [corr.responsibleTeacherUid] : []),
                    ])
                  ).filter((uid) => uid !== currentMember.uid);
                  const notifs: AppNotification[] = [];
                  if (targets.length > 0) {
                    notifs.push(
                      makeNotification(
                        'Specific Score Correction Requested',
                        `Exam Officer requested a correction for ${corr.studentName} — ${corr.subjectName} (${corr.field.toUpperCase()}). Reason: ${corr.reason}`,
                        'correction',
                        ['class_master', 'subject_teacher'],
                        'approvals',
                        undefined,
                        targets,
                        'correction',
                        corr.id
                      )
                    );
                  }
                  let errMsg = '';
                  const ok = await onMutateDataset(
                    {
                      ...dataset,
                      corrections: [corr, ...dataset.corrections],
                      notifications: [...notifs, ...dataset.notifications],
                      auditLogs: [aud, ...dataset.auditLogs],
                    },
                    [
                      { sub: 'corrections', doc: corr },
                      ...notifs.map((n) => ({ sub: 'notifications', doc: n })),
                      { sub: 'audit_logs', doc: aud },
                    ],
                    undefined,
                    undefined,
                    {
                      commitBeforeOptimistic: true,
                      onError: (m) => {
                        errMsg = m;
                      },
                    }
                  );
                  return ok === false ? { ok: false, error: errMsg || 'Could not save correction request.' } : { ok: true };
                }}
                onResolveCorrection={async (req, decision, note) => {
                  const now = new Date().toISOString();
                  const nextStatus: ResultCorrectionRequest['status'] =
                    decision === 'accept' ? 'Correction Applied' : 'Returned to Teacher';
                  const updatedCorr: ResultCorrectionRequest = {
                    ...req,
                    status: nextStatus,
                    reviewedByUid: currentMember.uid,
                    reviewedByName: currentMember.displayName,
                    reviewedAt: now,
                    examOfficerNote: note,
                    ...(decision === 'accept'
                      ? {
                          appliedByUid: currentMember.uid,
                          appliedByName: currentMember.displayName,
                          appliedAt: now,
                        }
                      : {}),
                  };
                  const aud = makeAudit(
                    decision === 'accept' ? 'Exam Officer Accepted Correction' : 'Exam Officer Returned Correction',
                    'correction',
                    req.id,
                    `${req.studentName} · ${req.subjectName}`
                  );
                  let errMsg = '';
                  const ok = await onMutateDataset(
                    {
                      ...dataset,
                      corrections: dataset.corrections.map((c) => (c.id === req.id ? updatedCorr : c)),
                      auditLogs: [aud, ...dataset.auditLogs],
                    },
                    [
                      { sub: 'corrections', doc: updatedCorr },
                      { sub: 'audit_logs', doc: aud },
                    ],
                    undefined,
                    undefined,
                    {
                      commitBeforeOptimistic: true,
                      onError: (m) => {
                        errMsg = m;
                      },
                    }
                  );
                  return ok === false ? { ok: false, error: errMsg || 'Could not update correction.' } : { ok: true };
                }}
              />
            ) : (
              <div className="bg-white border border-amber-300 rounded-xl p-8 max-w-xl mx-auto text-center space-y-3">
                <div className="w-12 h-12 mx-auto rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700">
                  <ShieldCheck className="w-6 h-6" aria-hidden="true" />
                </div>
                <h2 className="text-lg font-bold text-[#0F2A44]">Access Restricted — Exam Officer Only</h2>
                <p className="text-sm text-slate-600">
                  Result Verification and Finalization belong exclusively to the school Exam Officer. The Principal has read-only monitoring access under CA &amp; Exam Monitoring and published Report Cards.
                </p>
                <button
                  type="button"
                  onClick={() => setSection('monitoring')}
                  className="px-4 py-2 text-xs font-semibold bg-[#0F2A44] text-white rounded-md hover:bg-[#163A5F]"
                >
                  Open Read-Only Monitoring
                </button>
              </div>
            )
          )}

          {/* CLASS RESULTS CONTROL DASHBOARD (Class Master) */}
          {section === 'approvals' && (
            canApproveResults ? (
              <ClassResultsApprovalPanel
                dataset={dataset}
                mode="approve"
                canSubmitForApproval={canSubmitClass}
                canVerify={false}
                canApprove={canApproveResults}
                canReturn={canReturnResults}
                canPrintDownload={canPrintDownload}
                canOverrideRemarks={hasPermission(perms, 'override_remarks')}
                principalDisplayName={principalDisplayName}
                processingMaintenance={platformSettings.maintenanceModules.result_processing}
                publicationMaintenance={platformSettings.maintenanceModules.report_card_publication}
                onSubmitClassForApproval={handleSubmitClassForVerification}
                onApproveClass={handleApproveClass}
                onReturnClass={handleReturnClass}
              />
            ) : (
              <ClassResultsControlPanel
                dataset={dataset}
                actor={currentMember}
                scopedClassIds={classMasterScopedIds}
                canSubmitForApproval={canSubmitClass}
                processingMaintenance={platformSettings.maintenanceModules.result_processing}
                onSubmitClassForApproval={handleSubmitClassForVerification}
                onForwardCorrectionToExamOfficer={async (correctionId, note) => {
                  const req = dataset.corrections.find((c) => c.id === correctionId);
                  if (!req) return { ok: false, error: 'Correction request not found.' };
                  const now = new Date().toISOString();
                  const upd: ResultCorrectionRequest = {
                    ...req,
                    status: 'Forwarded to Exam Officer',
                    forwardedByClassMasterAt: now,
                    classMasterNote: note,
                  };
                  const eoUids = resolveNotificationRecipientsByRoles({
                    members: dataset.members,
                    schoolId: dataset.school.id,
                    targetRoles: ['exam_officer'],
                    actorUid: currentMember.uid,
                  });
                  const notifs: AppNotification[] = [];
                  if (eoUids.length > 0) {
                    notifs.push(
                      makeNotification(
                        'Corrected Score Forwarded for Review',
                        `${currentMember.displayName} forwarded corrected ${req.subjectName} (${req.field.toUpperCase()}) for ${req.studentName}.`,
                        'correction',
                        ['exam_officer'],
                        'verification',
                        undefined,
                        eoUids,
                        'correction',
                        req.id
                      )
                    );
                  }
                  let errMsg = '';
                  const ok = await onMutateDataset(
                    {
                      ...dataset,
                      corrections: dataset.corrections.map((c) => (c.id === req.id ? upd : c)),
                      notifications: [...notifs, ...dataset.notifications],
                    },
                    [
                      { sub: 'corrections', doc: upd },
                      ...notifs.map((n) => ({ sub: 'notifications', doc: n })),
                    ],
                    undefined,
                    undefined,
                    {
                      commitBeforeOptimistic: true,
                      onError: (m) => {
                        errMsg = m;
                      },
                    }
                  );
                  return ok === false ? { ok: false, error: errMsg || 'Could not forward correction.' } : { ok: true };
                }}
                onReturnSubject={async (cid, sid, reason) => {
                  const now = new Date().toISOString();
                  const updated: AssessmentRecord[] = [];
                  const nextAssessments = dataset.assessments.map((a) => {
                    if (
                      a.classId === cid &&
                      a.subjectId === sid &&
                      matchesAcademicPeriod(a, dataset.school.activeSessionId, dataset.school.activeTermId) &&
                      a.status === 'Submitted'
                    ) {
                      const rec: AssessmentRecord = {
                        ...a,
                        status: 'Returned for correction',
                        returnReason: reason,
                        updatedAt: now,
                      };
                      updated.push(rec);
                      return rec;
                    }
                    return a;
                  });
                  if (updated.length === 0) {
                    return { ok: false, error: 'No submitted scores found to return for this subject.' };
                  }
                  let errMsg = '';
                  const ok = await onMutateDataset(
                    { ...dataset, assessments: nextAssessments },
                    updated.map((r) => ({ sub: 'assessments', doc: r })),
                    undefined,
                    undefined,
                    {
                      commitBeforeOptimistic: true,
                      onError: (m) => {
                        errMsg = m;
                      },
                    }
                  );
                  return ok === false ? { ok: false, error: errMsg || 'Could not return subject scores.' } : { ok: true };
                }}
              />
            )
          )}

          {/* REPORT CARDS (current term generation/publication/printing) */}
          {section === 'report_cards' && (
            <ReportCardsAndHistoryPanel
              dataset={dataset}
              canPrintDownload={canPrintDownload}
              canGenerate={canGenerateCards}
              canPublish={canPublishCards}
              initialStudentFilter={historyStudentId}
              generationMaintenance={platformSettings.maintenanceModules.report_card_generation}
              publicationMaintenance={platformSettings.maintenanceModules.report_card_publication}
              onGenerateReportCards={handleGenerateReportCards}
              onPublishSnapshots={handlePublishSnapshots}
            />
          )}

          {/* STUDENT ACADEMIC HISTORY (longitudinal multi-term transcript & trends) */}
          {section === 'student_history' && (
            <StudentAcademicHistoryPanel
              dataset={dataset}
              scopedClassIds={studentScopedClassIds}
              initialStudentId={historyStudentId}
              historicalRecordsLoaded={historicalRecordsLoaded}
              onLoadHistoricalRecords={onLoadHistoricalRecords}
            />
          )}

          {/* CORRECTIONS */}
          {section === 'corrections' && (
            <CorrectionsPanel
              dataset={dataset}
              actor={currentMember}
              canHandleCorrections={canHandleCorrections}
              canAuthorize={canAuthorizeCorrections}
              onCreateCorrection={(req: ResultCorrectionRequest) => {
                const aud = makeAudit('Requested Result Correction', 'correction', req.id, `${req.studentName} ${req.subjectName}`);
                const examOfficerUids = resolveNotificationRecipientsByRoles({
                  members: dataset.members,
                  schoolId: dataset.school.id,
                  targetRoles: ['exam_officer'],
                  actorUid: currentMember.uid,
                });
                const principalOnlyUids = resolveNotificationRecipientsByRoles({
                  members: dataset.members,
                  schoolId: dataset.school.id,
                  targetRoles: ['principal'],
                  actorUid: currentMember.uid,
                  excludedUids: examOfficerUids,
                });
                const newNotifications: AppNotification[] = [];
                if (examOfficerUids.length > 0) {
                  newNotifications.push(
                    makeNotification(
                      'New Correction Request Submitted',
                      `${currentMember.displayName} requested a correction for ${req.studentName} (${req.subjectName} — ${req.field.toUpperCase()}).`,
                      'correction',
                      ['exam_officer'],
                      'corrections',
                      undefined,
                      examOfficerUids,
                      'correction',
                      req.id
                    )
                  );
                }
                if (principalOnlyUids.length > 0) {
                  newNotifications.push(
                    makeNotification(
                      'Correction Request Logged (Read-Only)',
                      `${currentMember.displayName} submitted a correction request for ${req.studentName} (${req.subjectName} — ${req.field.toUpperCase()}) to the Exam Officer.`,
                      'correction',
                      ['principal'],
                      'monitoring',
                      undefined,
                      principalOnlyUids,
                      'correction',
                      req.id
                    )
                  );
                }
                onMutateDataset(
                  {
                    ...dataset,
                    corrections: [req, ...dataset.corrections],
                    notifications: [...newNotifications, ...dataset.notifications],
                    auditLogs: [aud, ...dataset.auditLogs],
                  },
                  [
                    { sub: 'corrections', doc: req },
                    ...newNotifications.map((n) => ({ sub: 'notifications', doc: n })),
                    { sub: 'audit_logs', doc: aud },
                  ]
                );
              }}
              onExamOfficerReview={handleExamOfficerReview}
              onReturnToTeacher={(req, note) => {
                const now = new Date().toISOString();
                const updReq: ResultCorrectionRequest = {
                  ...req,
                  status: 'Returned to Teacher',
                  isExamOfficerInitiated: true,
                  reopenedComponent: req.field,
                  reviewedByUid: currentMember.uid,
                  reviewedByName: currentMember.displayName,
                  reviewedAt: now,
                  examOfficerNote: note,
                };
                const aud = makeAudit(
                  'Returned Correction to Subject Teacher',
                  'correction',
                  req.id,
                  `${req.studentName} · ${req.subjectName} (${req.field.toUpperCase()}) — ${note}`
                );
                const targets = Array.from(
                  new Set([
                    ...(req.responsibleTeacherUid ? [req.responsibleTeacherUid] : []),
                    ...(req.requestedByUid ? [req.requestedByUid] : []),
                    ...(req.assignedClassMasterUid ? [req.assignedClassMasterUid] : []),
                  ])
                ).filter((u) => u !== currentMember.uid);
                const newNotifs: AppNotification[] = [];
                if (targets.length > 0) {
                  newNotifs.push(
                    makeNotification(
                      'Correction Returned for Score Edit',
                      `Exam Officer returned ${req.studentName} (${req.subjectName} — ${req.field.toUpperCase()}) for editing.`,
                      'correction',
                      ['subject_teacher', 'class_master'],
                      'assessments',
                      undefined,
                      targets,
                      'correction',
                      req.id
                    )
                  );
                }
                onMutateDataset(
                  {
                    ...dataset,
                    corrections: upsertById(dataset.corrections, updReq),
                    notifications: [...newNotifs, ...dataset.notifications],
                    auditLogs: [aud, ...dataset.auditLogs],
                  },
                  [
                    { sub: 'corrections', doc: updReq },
                    ...newNotifs.map((n) => ({ sub: 'notifications', doc: n })),
                    { sub: 'audit_logs', doc: aud },
                  ]
                );
              }}
              onExamOfficerCorrect={handleExamOfficerCorrect}
              onDecideCorrection={handleDecideCorrection}
            />
          )}

          {/* REPORTS & ANALYTICS */}
          {section === 'reports_analytics' && <ReportsAnalyticsPanel dataset={dataset} />}

          {/* AUDIT & HISTORY */}
          {section === 'audit' && <SchoolAuditLogsPanel dataset={dataset} />}

          {/* NOTIFICATIONS */}
          {section === 'notifications' && (
            <NotificationsPanel
              notifications={visibleNotifications}
              currentMember={currentMember}
              isPrincipalOrExamOfficer={canVerifyResults || hasPermission(perms, 'manage_school_profile')}
              onNavigate={(sec) => setSection(sec as SchoolNavSectionId)}
              onClose={() =>
                setSection(
                  previousSectionRef.current !== 'notifications'
                    ? previousSectionRef.current
                    : 'overview'
                )
              }
              onMarkRead={async (id) => {
                const target = dataset.notifications.find((n) => n.id === id);
                if (!target || target.readByUids.includes(currentMember.uid)) return;
                const updated: AppNotification = {
                  ...target,
                  readByUids: [...target.readByUids, currentMember.uid],
                };
                onMutateDataset(
                  { ...dataset, notifications: upsertById(dataset.notifications, updated) },
                  [
                    {
                      sub: 'notifications',
                      doc: updated,
                      patch: { readByUids: updated.readByUids },
                    },
                  ]
                );
              }}
              onMarkAllRead={async () => {
                const updatedList: AppNotification[] = [];
                const next = dataset.notifications.map((n) => {
                  const isMine = visibleNotifications.some((v) => v.id === n.id);
                  if (isMine && !n.readByUids.includes(currentMember.uid)) {
                    const u = { ...n, readByUids: [...n.readByUids, currentMember.uid] };
                    updatedList.push(u);
                    return u;
                  }
                  return n;
                });
                if (!updatedList.length) return;
                onMutateDataset(
                  { ...dataset, notifications: next },
                  updatedList.map((u) => ({
                    sub: 'notifications',
                    doc: u,
                    patch: { readByUids: u.readByUids },
                  }))
                );
              }}
              onSendAnnouncement={async ({ title, message, targetRoles }) => {
                const ntf = makeNotification(title, message, 'announcement', targetRoles);
                onMutateDataset(
                  { ...dataset, notifications: [ntf, ...dataset.notifications] },
                  [{ sub: 'notifications', doc: ntf }]
                );
              }}
            />
          )}

          {/* MY PROFILE */}
          {section === 'profile' && (
            <MyProfilePanel
              displayName={currentMember.displayName}
              staffId={currentMember.staffId}
              roleLabel={staffDisplayRole}
              responsibilities={myResponsibilities}
              status={currentMember.status}
              phone={currentMember.phone}
              email={currentMember.email}
              authEmail={auth.currentUser?.email}
              schoolName={dataset.school.name}
              canUploadClassMasterSignature={hasClassMasterAttendanceAccess(perms)}
              activeClassMasterSignatureUrl={myActiveClassMasterSig?.dataUrl}
              classMasterSignatureVersion={myActiveClassMasterSig?.version}
              classMasterSignatureUpdatedAt={myActiveClassMasterSig?.uploadedAt}
              onUploadClassMasterSignature={handleUploadClassMasterSignature}
              onSaveProfile={async (patch) => {
                const updated: SchoolMember = {
                  ...currentMember,
                  displayName: patch.displayName,
                  phone: patch.phone,
                  email: patch.email,
                  updatedAt: new Date().toISOString(),
                };
                onMutateDataset(
                  {
                    ...dataset,
                    members: dataset.members.map((m) => (m.uid === currentMember.uid ? updated : m)),
                  },
                  [
                    {
                      sub: 'members',
                      doc: updated,
                      patch: {
                        displayName: updated.displayName,
                        phone: updated.phone,
                        email: updated.email,
                        updatedAt: updated.updatedAt,
                      },
                    },
                  ]
                );
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
