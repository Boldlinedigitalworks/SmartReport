import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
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
  Menu,
  School,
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
  AuditLogEntry,
  ClassResultSummaryRow,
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
  Subject,
  SubjectTeacherAssignment,
  TeacherInvitation,
} from '../types/smartreport';
import {
  buildRoleOrderedMenu,
  hasPermission,
  ROLE_DASHBOARD_META,
  resolvePrimaryRoleTemplate,
  resolveStaffDisplayRole,
  type SchoolNavSectionId,
} from '../utils/permissions';
import {
  buildClassResultSummaries,
  canPerformCorrectionStep,
  formatClassFullLabel,
  resolveGrade,
} from '../utils/academicEngine';
import {
  getEffectiveTeacherAssignments,
  makeSubjectAssignmentId,
  syncClassMasterMembership,
} from '../utils/academicStructure';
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
import {
  ClassResultsApprovalPanel,
  CorrectionsPanel,
  MonitoringPanel,
  ReportCardsAndHistoryPanel,
  ScoreEntryPanel,
} from './school/AssessmentsAndResultsPanel';
import { SchoolAuditLogsPanel } from './school/TeacherActivityAndAuditPanel';
import {
  ExamSchedulePanel,
  MyProfilePanel,
  NotificationsPanel,
  ReportsAnalyticsPanel,
} from './school/OperationsAndProfilePanels';
import { StudentAcademicHistoryPanel } from './school/StudentAcademicHistoryPanel';
import { PWAInstallButton } from './PWAInstallButton';
import { auth } from '../lib/firebase';
import { publishPublicInvitation, revokePublicInvitation } from '../lib/dataService';

const SECTION_ICONS: Record<SchoolNavSectionId, React.ReactNode> = {
  overview: <LayoutDashboard className="w-4 h-4" />,
  school_profile: <School className="w-4 h-4" />,
  sessions: <Calendar className="w-4 h-4" />,
  departments: <Layers className="w-4 h-4" />,
  classes: <BookOpen className="w-4 h-4" />,
  teachers: <Users className="w-4 h-4" />,
  students: <GraduationCap className="w-4 h-4" />,
  academics: <SlidersHorizontal className="w-4 h-4" />,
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
  activeTestRole,
  onSwitchTestRole,
  onMutateDataset,
  onBackToOwner,
  onSignOut,
}: {
  dataset: SchoolDataset;
  currentMember: SchoolMember;
  platformSettings: PlatformSettings;
  canReturnToOwner: boolean;
  activeTestRole?: 'platform_owner' | 'principal' | 'exam_officer' | 'class_master' | 'subject_teacher';
  onSwitchTestRole?: (role: 'platform_owner' | 'principal' | 'exam_officer' | 'class_master' | 'subject_teacher') => void;
  onMutateDataset: (
    next: SchoolDataset,
    persistOps?: Array<{ sub: string; doc: { id?: string; uid?: string } }>,
    schoolPatch?: Partial<SchoolType>,
    deleteOps?: Array<{ sub: string; id: string }>
  ) => void;
  onBackToOwner?: () => void;
  onSignOut: () => void;
}) {
  const [section, setSection] = useState<SchoolNavSectionId>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [historyStudentId, setHistoryStudentId] = useState<string>('all');

  const perms = currentMember.permissions;
  const canPrintDownload = hasPermission(perms, 'print_download_report_cards');
  const canGenerateCards = hasPermission(perms, 'generate_report_cards');
  const canPublishCards = hasPermission(perms, 'publish_report_cards');
  const canVerifyResults = hasPermission(perms, 'verify_results');
  const canApproveResults = hasPermission(perms, 'approve_results');
  const canReturnResults = hasPermission(perms, 'return_results');
  const canSubmitClass = hasPermission(perms, 'submit_class_for_approval');
  const canHandleCorrections = hasPermission(perms, 'handle_corrections');
  const canAuthorizeCorrections = hasPermission(perms, 'authorize_corrections');
  const primaryRole = resolvePrimaryRoleTemplate(currentMember.roleTemplates, perms);
  const staffDisplayRole = resolveStaffDisplayRole(currentMember);
  const dashboardMeta = ROLE_DASHBOARD_META[primaryRole];
  const activeSession = dataset.sessions.find((s) => s.id === dataset.school.activeSessionId);
  const activeTerm = dataset.terms.find((t) => t.id === dataset.school.activeTermId);

  const principalMember =
    dataset.members.find((m) => m.isApprovedPrincipal && m.status === 'Active') ??
    dataset.members.find((m) => m.roleTemplates.includes('principal') && !m.isCommonStaff) ??
    dataset.members.find((m) => m.roleTemplates.includes('principal'));
  const activeSignature = dataset.signatures.find((s) => s.isActive);
  const principalDisplayName =
    activeSignature?.principalName || principalMember?.displayName || 'School Principal';

  // Role-scoped notifications visible to current member
  const visibleNotifications = useMemo(() => {
    const memberRoles = new Set<string>(currentMember.roleTemplates);
    if (memberRoles.has('school_admin')) memberRoles.add('principal');
    return dataset.notifications.filter((n) => {
      if (canReturnToOwner) return true;
      if (n.targetUid && n.targetUid === currentMember.uid) return true;
      if (n.targetRoles.includes('all')) return true;
      return n.targetRoles.some((r) => memberRoles.has(r));
    });
  }, [dataset.notifications, currentMember, canReturnToOwner]);

  const unreadNotifications = useMemo(
    () => visibleNotifications.filter((n) => !n.readByUids.includes(currentMember.uid)).length,
    [visibleNotifications, currentMember.uid]
  );

  // Exact role-ordered navigation menu (supports multi-responsibility accounts)
  const navItems = useMemo(() => {
    return buildRoleOrderedMenu(currentMember.roleTemplates, perms, canReturnToOwner).map((item) => ({
      ...item,
      badgeCount: item.id === 'notifications' && unreadNotifications > 0 ? unreadNotifications : undefined,
    }));
  }, [currentMember.roleTemplates, perms, canReturnToOwner, unreadNotifications]);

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
    reason,
    timestamp: new Date().toISOString(),
  });

  const makeNotification = (
    title: string,
    message: string,
    category: AppNotification['category'],
    targetRoles: NotificationTargetRole[],
    targetSection?: SchoolNavSectionId,
    targetUid?: string
  ): AppNotification => ({
    id: makeUniqueId('ntf'),
    schoolId: dataset.school.id,
    title,
    message,
    category,
    targetRoles,
    targetUid,
    targetSection,
    readByUids: [],
    createdByUid: currentMember.uid,
    createdByName: currentMember.displayName,
    createdAt: new Date().toISOString(),
  });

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
    const updatedSigs = dataset.signatures.map((s) => ({ ...s, isActive: false }));
    const aud = makeAudit('Uploaded Principal Signature', 'signature', sig.id, `Version v${sig.version}`);
    onMutateDataset(
      {
        ...dataset,
        signatures: [...updatedSigs, sig],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...updatedSigs.map((s) => ({ sub: 'signatures', doc: s })),
        { sub: 'signatures', doc: sig },
        { sub: 'audit_logs', doc: aud },
      ]
    );
  };

  const handleSaveAssessments = (records: AssessmentRecord[], actionLabel: string) => {
    let nextAssessments = [...dataset.assessments];
    for (const r of records) {
      nextAssessments = upsertById(nextAssessments, r);
    }
    const aud = makeAudit(
      actionLabel,
      'assessments',
      records[0]?.subjectId ?? 'batch',
      `${records.length} student records`
    );
    const isSubmitted = records.some((r) => r.status === 'Submitted' || r.status === 'Resubmitted');
    const ops: Array<{ sub: string; doc: { id?: string; uid?: string } }> = [
      ...records.map((r) => ({ sub: 'assessments', doc: r })),
      { sub: 'audit_logs', doc: aud },
    ];
    let nextNotifications = dataset.notifications;
    if (isSubmitted) {
      const cls = dataset.classes.find((c) => c.id === records[0]?.classId);
      const sub = dataset.subjects.find((s) => s.id === records[0]?.subjectId);
      const ntf = makeNotification(
        'Subject Scores Submitted',
        `${currentMember.displayName} submitted ${sub ? `${sub.code} | ${sub.name}` : 'subject'} scores for ${cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : 'class'}.`,
        'result_submission',
        ['class_master', 'exam_officer'],
        'monitoring'
      );
      nextNotifications = [ntf, ...nextNotifications];
      ops.push({ sub: 'notifications', doc: ntf });
    }
    onMutateDataset(
      {
        ...dataset,
        assessments: nextAssessments,
        notifications: nextNotifications,
        auditLogs: [aud, ...dataset.auditLogs],
      },
      ops
    );
  };

  const handleSubmitClassForVerification = (classId: string) => {
    const now = new Date().toISOString();
    const cls = dataset.classes.find((c) => c.id === classId);
    const updated: AssessmentRecord[] = [];
    const nextAssessments = dataset.assessments.map((a) => {
      if (
        a.classId === classId &&
        a.sessionId === dataset.school.activeSessionId &&
        a.termId === dataset.school.activeTermId &&
        (a.status === 'Draft' || a.status === 'Returned for correction')
      ) {
        const nextStatus = a.status === 'Returned for correction' ? 'Resubmitted' : 'Submitted';
        const rec = { ...a, status: nextStatus as AssessmentRecord['status'], submittedAt: now, updatedAt: now };
        updated.push(rec);
        return rec;
      }
      return a;
    });
    const aud = makeAudit('Submitted Class for Verification', 'class', classId, `${updated.length} records`);
    const ntf = makeNotification(
      'Class Results Ready for Verification',
      `${cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : 'Class'} was submitted by ${currentMember.displayName} for Exam Officer verification.`,
      'result_submission',
      ['exam_officer', 'principal'],
      'verification'
    );
    onMutateDataset(
      {
        ...dataset,
        assessments: nextAssessments,
        notifications: [ntf, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...updated.map((r) => ({ sub: 'assessments', doc: r })),
        { sub: 'notifications', doc: ntf },
        { sub: 'audit_logs', doc: aud },
      ]
    );
  };

  const handleVerifyClass = (classId: string, rows: ClassResultSummaryRow[]) => {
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
    const aud = makeAudit(
      'Exam Officer Verified Class Results',
      'class',
      classId,
      `${rows.length} student results verified and forwarded to Principal`
    );
    const ntf = makeNotification(
      'Results Verified — Awaiting Principal Approval',
      `${currentMember.displayName} verified ${rows.length} student result(s) for ${cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : 'class'}. Ready for Principal final approval.`,
      'result_verification',
      ['principal'],
      'approvals'
    );
    onMutateDataset(
      {
        ...dataset,
        assessments: nextAssessments,
        notifications: [ntf, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...updated.map((r) => ({ sub: 'assessments', doc: r })),
        { sub: 'notifications', doc: ntf },
        { sub: 'audit_logs', doc: aud },
      ]
    );
  };

  const handleReturnClass = (classId: string, reason: string) => {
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
    const aud = makeAudit('Returned Class Results for Correction', 'class', classId, reason);
    const ntf = makeNotification(
      'Results Returned for Correction',
      `${currentMember.displayName} returned ${cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : 'class'} results: ${reason}`,
      'result_return',
      ['subject_teacher', 'class_master', 'exam_officer'],
      'assessments'
    );
    onMutateDataset(
      {
        ...dataset,
        assessments: nextAssessments,
        notifications: [ntf, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...updated.map((r) => ({ sub: 'assessments', doc: r })),
        { sub: 'notifications', doc: ntf },
        { sub: 'audit_logs', doc: aud },
      ]
    );
  };

  // Principal approves VERIFIED results ONLY.
  // Report Card snapshots are created strictly by the Exam Officer afterward!
  const handleApproveClass = (
    classId: string,
    rows: ClassResultSummaryRow[],
    overrides: Record<string, { teacherRemark?: string; principalRemark?: string; reason?: string }>
  ) => {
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
          approvedByName: principalDisplayName,
          approvedAt: now,
          updatedAt: now,
        };
        updated.push(rec);
        return rec;
      }
      return a;
    });
    const ovrCount = Object.keys(overrides).length;
    const aud = makeAudit(
      'Principal Approved Verified Results',
      'class',
      classId,
      `${rows.length} student results approved${ovrCount ? ` (${ovrCount} remark overrides)` : ''}`
    );
    const ntf = makeNotification(
      'Class Results Approved — Generate Report Cards',
      `Principal ${principalDisplayName} approved ${rows.length} verified result(s) for ${cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : 'class'}. Exam Officer may now generate and publish report cards.`,
      'result_approval',
      ['exam_officer', 'class_master'],
      'report_cards'
    );
    onMutateDataset(
      {
        ...dataset,
        assessments: nextAssessments,
        notifications: [ntf, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...updated.map((r) => ({ sub: 'assessments', doc: r })),
        { sub: 'notifications', doc: ntf },
        { sub: 'audit_logs', doc: aud },
      ]
    );
  };

  // Exam Officer ONLY: generates report-card snapshots AFTER Principal approval
  const handleGenerateReportCards = (classId: string) => {
    const now = new Date().toISOString();
    const cls = dataset.classes.find((c) => c.id === classId);
    if (!cls) return;
    const gradeBands = dataset.gradingConfigs[0]?.bands ?? [];
    const remarkBands = dataset.remarkConfigs[0]?.bands ?? [];
    const activeSig = dataset.signatures.find((s) => s.isActive);

    const summaries = buildClassResultSummaries({
      schoolClass: cls,
      students: dataset.students,
      subjects: dataset.subjects,
      assessments: dataset.assessments,
      sessionId: dataset.school.activeSessionId,
      termId: dataset.school.activeTermId,
      gradeBands,
      remarkBands,
    }).filter((r) => r.isComplete && r.overallStatus === 'Approved');

    if (summaries.length === 0) return;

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
        schoolLogoDataUrl: dataset.school.logoDataUrl,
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
        signatureDataUrl: activeSig?.dataUrl,
        signaturePrincipalName: principalDisplayName,
        status: 'Report Card Generated',
        verifiedByName: sampleRec?.verifiedByName,
        verifiedAt: sampleRec?.verifiedAt,
        approvedByUid: sampleRec?.approvedByUid ?? principalMember?.uid,
        approvedByName: sampleRec?.approvedByName ?? principalDisplayName,
        approvedAt: sampleRec?.approvedAt,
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
        a.status === 'Approved'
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
    const ntf = makeNotification(
      'Report Cards Generated',
      `${currentMember.displayName} generated ${newSnapshots.length} report card(s) for ${formatClassFullLabel(cls.name, cls.arm, cls.departmentCode)}. Ready for publication.`,
      'report_card',
      ['principal', 'class_master'],
      'report_cards'
    );

    onMutateDataset(
      {
        ...dataset,
        assessments: nextAssessments,
        reportCards: [...dataset.reportCards, ...newSnapshots],
        notifications: [ntf, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...updatedAssessments.map((a) => ({ sub: 'assessments', doc: a })),
        ...newSnapshots.map((s) => ({ sub: 'report_cards', doc: s })),
        { sub: 'notifications', doc: ntf },
        { sub: 'audit_logs', doc: aud },
      ]
    );
  };

  // Exam Officer ONLY: publishes generated report cards
  const handlePublishSnapshots = (classId: string) => {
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
        const pub: ReportCardSnapshot = {
          ...rc,
          status: 'Published',
          publishedByUid: currentMember.uid,
          publishedByName: currentMember.displayName,
          publishedAt: now,
        };
        updatedCards.push(pub);
        return pub;
      }
      return rc;
    });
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
    const aud = makeAudit('Published Report Cards', 'class', classId, `${updatedCards.length} report cards published`);
    const ntf = makeNotification(
      'Official Report Cards Published',
      `${updatedCards.length} report card(s) for ${cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : 'class'} have been published by ${currentMember.displayName}.`,
      'report_card',
      ['all'],
      'report_cards'
    );
    onMutateDataset(
      {
        ...dataset,
        reportCards: nextCards,
        assessments: nextAssessments,
        notifications: [ntf, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        ...updatedCards.map((c) => ({ sub: 'report_cards', doc: c })),
        ...updatedAssessments.map((a) => ({ sub: 'assessments', doc: a })),
        { sub: 'notifications', doc: ntf },
        { sub: 'audit_logs', doc: aud },
      ]
    );
  };

  const handleExamOfficerCorrect = (
    req: ResultCorrectionRequest,
    outcome: 'Awaiting Principal Approval' | 'Rejected',
    correctedValue: number,
    note: string
  ) => {
    if (!canPerformCorrectionStep(req.status, 'exam_officer_correct')) return;
    const now = new Date().toISOString();
    const updatedReq: ResultCorrectionRequest = {
      ...req,
      proposedValue: correctedValue,
      correctedByUid: currentMember.uid,
      correctedByName: currentMember.displayName,
      correctedAt: now,
      examOfficerNote: note,
      status: outcome,
    };
    const aud = makeAudit(
      outcome === 'Awaiting Principal Approval'
        ? 'Exam Officer Corrected & Forwarded Request'
        : 'Exam Officer Rejected Correction Request',
      'correction',
      req.id,
      `${req.studentName} ${req.subjectName} (${req.field}: ${req.originalValue} -> ${correctedValue}) — ${note}`
    );
    const ntf = makeNotification(
      outcome === 'Awaiting Principal Approval'
        ? 'Correction Request Awaiting Principal Acceptance'
        : 'Correction Request Rejected',
      `${currentMember.displayName} updated correction for ${req.studentName} (${req.subjectName}: ${req.originalValue} → ${correctedValue}).`,
      'correction',
      outcome === 'Awaiting Principal Approval' ? ['principal'] : ['subject_teacher'],
      'corrections',
      outcome === 'Rejected' ? req.requestedByUid : undefined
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
    decision: 'Approved' | 'Rejected',
    note: string
  ) => {
    if (!canPerformCorrectionStep(req.status, 'principal_accept')) return;
    const now = new Date().toISOString();
    const updatedReq: ResultCorrectionRequest = {
      ...req,
      status: decision,
      authorizedByUid: currentMember.uid,
      authorizedByName: currentMember.displayName,
      authorizedAt: now,
      decisionNote: note,
    };

    let nextAssessments = dataset.assessments;
    const ops: Array<{ sub: string; doc: { id?: string; uid?: string } }> = [
      { sub: 'corrections', doc: updatedReq },
    ];

    if (decision === 'Approved') {
      const gradeBands = dataset.gradingConfigs[0]?.bands ?? [];
      nextAssessments = dataset.assessments.map((a) => {
        if (
          a.studentId === req.studentId &&
          a.subjectId === req.subjectId &&
          a.sessionId === req.sessionId &&
          a.termId === req.termId
        ) {
          const updated = { ...a, [req.field]: req.proposedValue, updatedAt: now, status: 'Approved' as const };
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
    }

    const aud = makeAudit(
      `Correction ${decision}`,
      'correction',
      req.id,
      `${req.studentName} ${req.subjectName} (${req.field}: ${req.originalValue} -> ${req.proposedValue}) — ${note}`
    );
    const ntf = makeNotification(
      `Correction Request ${decision}`,
      `Principal ${currentMember.displayName} ${decision.toLowerCase()} the correction for ${req.studentName} (${req.subjectName}).${decision === 'Approved' ? ' Exam Officer may regenerate the updated report card.' : ''}`,
      'correction',
      ['exam_officer', 'subject_teacher'],
      'corrections'
    );
    ops.push({ sub: 'notifications', doc: ntf });
    ops.push({ sub: 'audit_logs', doc: aud });

    onMutateDataset(
      {
        ...dataset,
        assessments: nextAssessments,
        corrections: upsertById(dataset.corrections, updatedReq),
        notifications: [ntf, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      ops
    );
  };

  const handleSaveDepartment = (dept: Department, previous?: Department) => {
    const aud = makeAudit(
      previous ? 'Updated Department' : 'Created Department',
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
    const aud = makeAudit('Deleted Unused Department', 'department', dept.id, `${dept.code} — ${dept.name}`);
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

  const handleSaveClass = (cls: SchoolClass, previous?: SchoolClass) => {
    const prevRecord = previous ?? dataset.classes.find((c) => c.id === cls.id);
    const now = new Date().toISOString();
    const { nextMembers, changedMembers } = syncClassMasterMembership(
      dataset.members,
      cls.id,
      prevRecord?.classMasterUid,
      cls.classMasterUid,
      now
    );
    const prevMasterName = prevRecord?.classMasterUid
      ? dataset.members.find((m) => m.uid === prevRecord.classMasterUid)?.displayName ?? prevRecord.classMasterUid
      : 'Unassigned';
    const nextMasterName = cls.classMasterUid
      ? dataset.members.find((m) => m.uid === cls.classMasterUid)?.displayName ?? cls.classMasterUid
      : 'Unassigned';
    const aud = makeAudit(
      prevRecord ? 'Updated Class & Assignment' : 'Created Class',
      'class',
      cls.id,
      formatClassFullLabel(cls.name, cls.arm, cls.departmentCode),
      prevRecord ? `${formatClassFullLabel(prevRecord.name, prevRecord.arm, prevRecord.departmentCode)} · Class Master: ${prevMasterName} · ${prevRecord.isActive !== false ? 'Active' : 'Inactive'}` : undefined,
      `${formatClassFullLabel(cls.name, cls.arm, cls.departmentCode)} · Class Master: ${nextMasterName} · ${cls.isActive !== false ? 'Active' : 'Inactive'}`
    );
    const ops: Array<{ sub: string; doc: { id?: string; uid?: string } }> = [
      { sub: 'classes', doc: cls },
      ...changedMembers.map((m) => ({ sub: 'members', doc: m })),
      { sub: 'audit_logs', doc: aud },
    ];
    let nextNotifications = dataset.notifications;
    if (cls.classMasterUid && cls.classMasterUid !== prevRecord?.classMasterUid) {
      const ntf = makeNotification(
        'Assigned as Class Master',
        `You have been assigned as Class Master for ${formatClassFullLabel(cls.name, cls.arm, cls.departmentCode)}.`,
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
        classes: upsertById(dataset.classes, cls),
        members: nextMembers,
        notifications: nextNotifications,
        auditLogs: [aud, ...dataset.auditLogs],
      },
      ops
    );
  };

  const handleSaveClassSubjects = (cls: SchoolClass, previousSubjectIds: string[]) => {
    const aud = makeAudit(
      'Updated Class Subject Configuration',
      'class_subjects',
      cls.id,
      formatClassFullLabel(cls.name, cls.arm, cls.departmentCode),
      `${previousSubjectIds.length} subject(s)`,
      `${cls.subjectIds.length} subject(s)`
    );
    onMutateDataset(
      { ...dataset, classes: upsertById(dataset.classes, cls), auditLogs: [aud, ...dataset.auditLogs] },
      [{ sub: 'classes', doc: cls }, { sub: 'audit_logs', doc: aud }]
    );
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
      ['subject_teacher', 'principal'],
      'classes',
      teacher.uid
    );
    onMutateDataset(
      {
        ...dataset,
        subjectAssignments: upsertById(dataset.subjectAssignments, record),
        notifications: [ntf, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        { sub: 'subject_assignments', doc: record },
        { sub: 'notifications', doc: ntf },
        { sub: 'audit_logs', doc: aud },
      ]
    );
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
      ['subject_teacher', 'principal'],
      'classes',
      existing.teacherUid
    );
    onMutateDataset(
      {
        ...dataset,
        subjectAssignments: upsertById(dataset.subjectAssignments, updated),
        notifications: [ntf, ...dataset.notifications],
        auditLogs: [aud, ...dataset.auditLogs],
      },
      [
        { sub: 'subject_assignments', doc: updated },
        { sub: 'notifications', doc: ntf },
        { sub: 'audit_logs', doc: aud },
      ]
    );
  };

  // Real Overview KPIs
  const activeStudentsCount = dataset.students.filter((s) => s.status === 'Active').length;
  const activeStaffCount = dataset.members.filter((m) => m.status === 'Active').length;
  const termAssessments = dataset.assessments.filter(
    (a) => a.sessionId === dataset.school.activeSessionId && a.termId === dataset.school.activeTermId
  );
  const pendingVerificationCount = termAssessments.filter(
    (a) => a.status === 'Submitted' || a.status === 'Resubmitted'
  ).length;
  const pendingApprovalCount = termAssessments.filter((a) => a.status === 'Verified').length;
  const returnedCount = termAssessments.filter((a) => a.status === 'Returned for correction').length;
  const publishedCardCount = dataset.reportCards.filter(
    (rc) =>
      rc.sessionId === dataset.school.activeSessionId &&
      rc.termId === dataset.school.activeTermId &&
      rc.status === 'Published'
  ).length;
  const pendingCorrections = dataset.corrections.filter(
    (c) =>
      c.status === 'Pending' ||
      c.status === 'Pending Exam Officer' ||
      c.status === 'Awaiting Principal Approval'
  ).length;

  const isPrincipalOrOwnerRole =
    currentMember.roleTemplates.includes('principal') ||
    currentMember.roleTemplates.includes('school_admin') ||
    (canReturnToOwner && !activeTestRole) ||
    activeTestRole === 'platform_owner' ||
    activeTestRole === 'principal';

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
      labels.push('Principal — School Governance & Final Result Approval');
    }
    if (currentMember.roleTemplates.includes('exam_officer')) {
      labels.push('Exam Officer — Verification, Exam Schedule, Corrections & Report Card Release');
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
    currentMember.roleTemplates.includes('exam_officer') ||
    (canReturnToOwner && !activeTestRole) ||
    activeTestRole === 'platform_owner' ||
    activeTestRole === 'principal' ||
    activeTestRole === 'exam_officer'
      ? undefined
      : currentMember.classMasterClassIds;

  const studentScopedClassIds =
    currentMember.roleTemplates.includes('principal') ||
    currentMember.roleTemplates.includes('exam_officer') ||
    (canReturnToOwner && !activeTestRole) ||
    activeTestRole === 'platform_owner' ||
    activeTestRole === 'principal' ||
    activeTestRole === 'exam_officer'
      ? undefined
      : currentMember.roleTemplates.includes('class_master')
      ? currentMember.classMasterClassIds
      : Array.from(new Set(activeTeacherAssignments.map((a) => a.classId)));

  const studentManageableClassIds =
    (canReturnToOwner && !activeTestRole) ||
    activeTestRole === 'platform_owner' ||
    activeTestRole === 'principal'
      ? undefined
      : currentMember.roleTemplates.includes('class_master') ||
        hasPermission(perms, 'manage_students')
      ? Array.from(
          new Set([
            ...(currentMember.classMasterClassIds ?? []),
            ...dataset.classes
              .filter((c) => c.classMasterUid === currentMember.uid)
              .map((c) => c.id),
          ])
        )
      : [];

  return (
    <div className="print-shell min-h-screen bg-slate-50 flex">
      {/* Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 w-64 bg-[#0F2A44] text-slate-100 flex flex-col transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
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
        {/* Frozen Colored Staff Header */}
        <header className="no-print sticky top-0 z-20 bg-gradient-to-r from-[#0F2A44] to-[#1A3F63] text-white border-b border-blue-950/60 shadow-sm px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 text-white hover:bg-white/10 rounded"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-bold leading-tight truncate">
                {currentMember.displayName}
              </p>
              <p className="text-[11px] text-blue-200 truncate">
                {staffDisplayRole} · <span className="font-mono">{currentMember.staffId}</span>
                {currentMember.isCommonStaff ? ' · Temporary Onboarding' : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setSection('notifications')}
              aria-label="Open notifications"
              className="relative p-2 rounded-md hover:bg-white/10 text-white"
            >
              <Bell className="w-5 h-5" />
              {unreadNotifications > 0 && (
                <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-400" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setSection('profile')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-xs font-medium text-white"
            >
              <UserCheck className="w-3.5 h-3.5" />
              My Profile
            </button>
          </div>
        </header>

        <main className="print-main flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {/* Test Environment Role Switcher */}
          {dataset.school.environment === 'testing' && onSwitchTestRole && (
            <div className="no-print p-3.5 rounded-lg border border-amber-300 bg-amber-50 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-amber-950">
                <strong className="uppercase tracking-wide">Test Environment Role Switcher:</strong>{' '}
                Preview exact menus and permissions for all 5 official roles.
              </div>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Switch test environment role">
                {([
                  ['platform_owner', 'System Owner'],
                  ['principal', 'Principal'],
                  ['exam_officer', 'Exam Officer'],
                  ['class_master', 'Class Master'],
                  ['subject_teacher', 'Subject Teacher'],
                ] as const).map(([roleKey, roleLabel]) => {
                  const active = (activeTestRole ?? 'platform_owner') === roleKey;
                  return (
                    <button
                      key={roleKey}
                      type="button"
                      onClick={() => onSwitchTestRole(roleKey)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded border transition-colors ${
                        active
                          ? 'bg-[#0F2A44] border-[#0F2A44] text-white'
                          : 'bg-white border-amber-300 text-amber-950 hover:bg-amber-100'
                      }`}
                    >
                      {roleLabel}
                    </button>
                  );
                })}
                {onBackToOwner && (
                  <button
                    type="button"
                    onClick={onBackToOwner}
                    className="ml-1 px-2.5 py-1 text-xs font-semibold rounded border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 inline-flex items-center gap-1"
                  >
                    <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                    Owner Console
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Temporary Common Staff Onboarding Warning */}
          {currentMember.isCommonStaff && (
            <div className="p-4 rounded-lg border border-amber-300 bg-amber-50 text-amber-950 text-sm">
              <strong>Temporary Onboarding Mode:</strong> This Common Staff account is restricted to initial setup and inviting the approved Principal. It will automatically be suspended once the approved Principal activates their invitation.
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

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                  <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Active Students</p>
                  <p className="text-3xl font-bold font-mono tabular-nums text-[#0F2A44] mt-1">
                    {activeStudentsCount}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                  <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Departments</p>
                  <p className="text-3xl font-bold font-mono tabular-nums text-[#0F2A44] mt-1">
                    {dataset.departments.length}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                  <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Classes</p>
                  <p className="text-3xl font-bold font-mono tabular-nums text-[#0F2A44] mt-1">
                    {dataset.classes.length}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                  <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Total Staff</p>
                  <p className="text-3xl font-bold font-mono tabular-nums text-[#0F2A44] mt-1">
                    {activeStaffCount}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <button
                  type="button"
                  onClick={() => setSection(canVerifyResults ? 'verification' : 'monitoring')}
                  className="text-left bg-white border border-slate-200 hover:border-[#0F2A44] rounded-xl p-4 transition-colors"
                >
                  <p className="text-xs text-slate-500">Awaiting Verification</p>
                  <p className="text-2xl font-bold font-mono text-indigo-700 mt-1">{pendingVerificationCount}</p>
                </button>
                <button
                  type="button"
                  onClick={() => setSection(canApproveResults ? 'approvals' : 'report_cards')}
                  className="text-left bg-white border border-slate-200 hover:border-[#0F2A44] rounded-xl p-4 transition-colors"
                >
                  <p className="text-xs text-slate-500">Awaiting Principal Approval</p>
                  <p className="text-2xl font-bold font-mono text-[#0F2A44] mt-1">{pendingApprovalCount}</p>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('corrections')}
                  className="text-left bg-white border border-slate-200 hover:border-[#0F2A44] rounded-xl p-4 transition-colors"
                >
                  <p className="text-xs text-slate-500">Open Corrections</p>
                  <p className="text-2xl font-bold font-mono text-amber-800 mt-1">{pendingCorrections}</p>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('report_cards')}
                  className="text-left bg-white border border-slate-200 hover:border-[#0F2A44] rounded-xl p-4 transition-colors"
                >
                  <p className="text-xs text-slate-500">Published Report Cards</p>
                  <p className="text-2xl font-bold font-mono text-emerald-700 mt-1">{publishedCardCount}</p>
                </button>
              </div>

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

              {/* Recent Role Notifications */}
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

          {/* DEPARTMENTS & SUBJECTS (Principal) / SUBJECTS & SUBJECT TEACHERS (Class Master) */}
          {section === 'departments' && (
            hasPermission(perms, 'manage_departments') || hasPermission(perms, 'manage_classes_subjects') ? (
              <AcademicStructurePanel
                dataset={dataset}
                canManage={hasPermission(perms, 'manage_departments') || hasPermission(perms, 'manage_classes_subjects')}
                onSaveDepartment={handleSaveDepartment}
                onDeleteDepartment={handleDeleteDepartment}
                onSaveArm={handleSaveArm}
                onSaveSubject={(subj: Subject, previous?: Subject) => {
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
                }}
                onSaveSubjectsBulk={(updatedSubjects: Subject[]) => {
                  const updatedMap = new Map(updatedSubjects.map((s) => [s.id, s]));
                  const nextSubjects = dataset.subjects.map((s) => updatedMap.get(s.id) ?? s);
                  const aud = makeAudit(
                    'Bulk Categorized Subjects',
                    'subjects',
                    `${updatedSubjects.length} subjects`,
                    updatedSubjects.map((s) => s.code).join(', ')
                  );
                  onMutateDataset(
                    { ...dataset, subjects: nextSubjects, auditLogs: [aud, ...dataset.auditLogs] },
                    [
                      ...updatedSubjects.map((s) => ({ sub: 'subjects', doc: s })),
                      { sub: 'audit_logs', doc: aud },
                    ]
                  );
                }}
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

          {/* CLASSES & ASSIGNMENTS */}
          {section === 'classes' && (
            <ClassesAndSubjectsPanel
              dataset={dataset}
              actor={currentMember}
              canManage={hasPermission(perms, 'manage_classes_subjects')}
              isPrincipalOrOwner={isPrincipalOrOwnerRole}
              isClassMaster={isClassMasterRole}
              onSaveClass={handleSaveClass}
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
              onCreateInvite={(inv: TeacherInvitation) => {
                const aud = makeAudit('Created Staff Invitation', 'invitation', inv.id, `${inv.teacherName} (${inv.staffId})`);
                const ntf = makeNotification(
                  inv.isPrincipalTakeover ? 'Approved Principal Invitation Issued' : 'Staff Invitation Issued',
                  `${currentMember.displayName} issued an activation link & code for ${inv.teacherName} (${inv.staffId}, ${inv.roleLabel}).`,
                  'staff',
                  ['principal'],
                  'teachers'
                );
                onMutateDataset(
                  {
                    ...dataset,
                    invitations: [inv, ...dataset.invitations],
                    notifications: [ntf, ...dataset.notifications],
                    auditLogs: [aud, ...dataset.auditLogs],
                  },
                  [
                    { sub: 'invitations', doc: inv },
                    { sub: 'notifications', doc: ntf },
                    { sub: 'audit_logs', doc: aud },
                  ]
                );
                // Publish hashed lookup record for end-to-end QR / Activation Code redemption
                void publishPublicInvitation({
                  invitation: inv,
                  school: dataset.school,
                  roleTemplates: inv.roleTemplates ?? ['subject_teacher'],
                }).catch(() => {});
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
                  rev ? [{ sub: 'invitations', doc: rev }, { sub: 'audit_logs', doc: aud }] : [{ sub: 'audit_logs', doc: aud }]
                );
              }}
              onUpdateMember={(member) => {
                const prev = dataset.members.find((m) => m.uid === member.uid);
                let action = 'Updated Staff Permissions';
                let detail = `${member.roleLabel} (${member.permissions.length} permissions active)`;
                if (prev && prev.status !== member.status) {
                  action = member.status === 'Suspended' ? 'Deactivated Staff Member' : 'Activated Staff Member';
                  detail = `${member.displayName} (${member.staffId}) -> ${member.status === 'Suspended' ? 'Deactivated' : 'Active'}`;
                } else if (prev && prev.roleLabel !== member.roleLabel) {
                  action = 'Changed Staff Role';
                  detail = `${member.displayName}: ${prev.roleLabel} -> ${member.roleLabel}`;
                }
                const aud = makeAudit(
                  action,
                  'member',
                  member.staffId,
                  detail,
                  prev ? `${prev.roleLabel} (${prev.status})` : undefined,
                  `${member.roleLabel} (${member.status})`
                );
                const nextMembers = dataset.members.map((m) => (m.uid === member.uid ? member : m));
                const nextClassSet = new Set(member.classMasterClassIds ?? []);
                const changedClasses: SchoolClass[] = [];
                const nextClasses = dataset.classes.map((c) => {
                  const shouldBeMaster = nextClassSet.has(c.id);
                  const isCurrentlyMaster = c.classMasterUid === member.uid;
                  if (shouldBeMaster && !isCurrentlyMaster) {
                    const updatedCls: SchoolClass = { ...c, classMasterUid: member.uid, updatedAt: aud.timestamp };
                    changedClasses.push(updatedCls);
                    return updatedCls;
                  }
                  if (!shouldBeMaster && isCurrentlyMaster) {
                    const updatedCls: SchoolClass = { ...c, classMasterUid: undefined, updatedAt: aud.timestamp };
                    changedClasses.push(updatedCls);
                    return updatedCls;
                  }
                  return c;
                });
                onMutateDataset(
                  {
                    ...dataset,
                    members: nextMembers,
                    classes: nextClasses,
                    auditLogs: [aud, ...dataset.auditLogs],
                  },
                  [
                    { sub: 'members', doc: member },
                    ...changedClasses.map((c) => ({ sub: 'classes', doc: c })),
                    { sub: 'audit_logs', doc: aud },
                  ]
                );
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
          {section === 'students' && (
            <StudentsPanel
              dataset={dataset}
              canManage={hasPermission(perms, 'manage_students')}
              scopedClassIds={studentScopedClassIds}
              manageableClassIds={studentManageableClassIds}
              maintenance={platformSettings.maintenanceModules.student_management}
              onSaveStudent={(stu: Student) => {
                const aud = makeAudit('Saved Student Record', 'student', stu.studentNumber, stu.fullName);
                onMutateDataset(
                  { ...dataset, students: upsertById(dataset.students, stu), auditLogs: [aud, ...dataset.auditLogs] },
                  [{ sub: 'students', doc: stu }, { sub: 'audit_logs', doc: aud }]
                );
              }}
              onBulkSaveStudents={(newStudents: Student[]) => {
                const aud = makeAudit(
                  'Bulk Imported Students',
                  'students',
                  `${newStudents.length} records`,
                  `${newStudents[0]?.studentNumber ?? ''} – ${newStudents[newStudents.length - 1]?.studentNumber ?? ''}`
                );
                onMutateDataset(
                  {
                    ...dataset,
                    students: [...dataset.students, ...newStudents],
                    auditLogs: [aud, ...dataset.auditLogs],
                  },
                  [
                    ...newStudents.map((s) => ({ sub: 'students', doc: s })),
                    { sub: 'audit_logs', doc: aud },
                  ]
                );
              }}
              onViewStudentHistory={(studentId) => {
                setHistoryStudentId(studentId);
                setSection('student_history');
              }}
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

          {/* CA & EXAM MONITORING */}
          {section === 'monitoring' && (
            <MonitoringPanel dataset={dataset} scopedClassIds={classMasterScopedIds} />
          )}

          {/* CA & EXAM ENTRY / MY SUBMISSIONS */}
          {(section === 'assessments' || section === 'my_submissions') && (
            <ScoreEntryPanel
              dataset={dataset}
              actor={currentMember}
              canEnterCa={hasPermission(perms, 'enter_ca')}
              canEnterExam={hasPermission(perms, 'enter_exam')}
              canSubmit={hasPermission(perms, 'submit_assessments')}
              maintenance={platformSettings.maintenanceModules.assessment_entry}
              onSaveAssessments={handleSaveAssessments}
            />
          )}

          {/* RESULT VERIFICATION (Exam Officer) */}
          {section === 'verification' && (
            <ClassResultsApprovalPanel
              dataset={dataset}
              mode="verify"
              canSubmitForApproval={false}
              canVerify={canVerifyResults}
              canApprove={false}
              canReturn={canReturnResults}
              canPrintDownload={canPrintDownload}
              canOverrideRemarks={false}
              principalDisplayName={principalDisplayName}
              processingMaintenance={platformSettings.maintenanceModules.result_processing}
              publicationMaintenance={platformSettings.maintenanceModules.report_card_publication}
              onSubmitClassForApproval={handleSubmitClassForVerification}
              onVerifyClass={handleVerifyClass}
              onApproveClass={handleApproveClass}
              onReturnClass={handleReturnClass}
            />
          )}

          {/* RESULTS & APPROVALS (Principal / Class Master) */}
          {section === 'approvals' && (
            <ClassResultsApprovalPanel
              dataset={dataset}
              mode={canApproveResults ? 'approve' : 'review'}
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
                const aud = makeAudit('Requested Post-Approval Correction', 'correction', req.id, `${req.studentName} ${req.subjectName}`);
                const ntf = makeNotification(
                  'New Correction Request Submitted',
                  `${currentMember.displayName} requested a correction for ${req.studentName} (${req.subjectName} — ${req.field.toUpperCase()}).`,
                  'correction',
                  ['exam_officer', 'principal'],
                  'corrections'
                );
                onMutateDataset(
                  {
                    ...dataset,
                    corrections: [req, ...dataset.corrections],
                    notifications: [ntf, ...dataset.notifications],
                    auditLogs: [aud, ...dataset.auditLogs],
                  },
                  [
                    { sub: 'corrections', doc: req },
                    { sub: 'notifications', doc: ntf },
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
              isPrincipalOrExamOfficer={canApproveResults || canVerifyResults}
              onNavigate={(sec) => setSection(sec as SchoolNavSectionId)}
              onMarkRead={async (id) => {
                const target = dataset.notifications.find((n) => n.id === id);
                if (!target || target.readByUids.includes(currentMember.uid)) return;
                const updated: AppNotification = {
                  ...target,
                  readByUids: [...target.readByUids, currentMember.uid],
                };
                onMutateDataset(
                  { ...dataset, notifications: upsertById(dataset.notifications, updated) },
                  [{ sub: 'notifications', doc: updated }]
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
                  updatedList.map((u) => ({ sub: 'notifications', doc: u }))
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
                  [{ sub: 'members', doc: updated }]
                );
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
