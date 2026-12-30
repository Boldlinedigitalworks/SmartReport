import type { SchoolDataset, SchoolMember } from '../types/smartreport';
import {
  hasClassMasterAttendanceAccess,
  type SchoolNavSectionId,
} from './permissions';
import { getEffectiveTeacherAssignments } from './academicStructure';

export interface DashboardMetricCard {
  id: string;
  label: string;
  value: number;
  tone: 'navy' | 'indigo' | 'emerald' | 'amber' | 'slate';
  targetSection?: SchoolNavSectionId;
}

export interface DashboardAttendanceSnapshot {
  totalRecords: number;
  todayDate: string;
  todayPresent: number;
  todayAbsent: number;
  todayExcused: number;
  todayTotal: number;
  completionRatePercent: number | null;
  registerStatus: 'Open' | 'Closed';
  scopeLabel: string;
}

export interface DashboardSchoolOverview {
  subjectsCount: number;
  classesWithClassMaster: number;
  classesWithSubjects: number;
  activeTeacherAssignments: number;
  timetableStatus: 'Published' | 'Draft' | 'Not Created';
  submittedCount: number;
  awaitingVerificationCount: number;
  verifiedCount: number;
  returnedCount: number;
  publishedCardsCount: number;
  attendance: DashboardAttendanceSnapshot;
}

export interface DashboardClassMasterSummary {
  classId: string;
  className: string;
  studentCount: number;
  subjectCount: number;
  assignedTeachersCount: number;
  submittedCount: number;
  returnedCount: number;
  attendanceMarkedToday: number;
  attendanceStatus: 'Marked' | 'Partial' | 'Not Marked' | 'Closed';
}

/**
 * Computes strictly role-scoped dashboard KPIs and structured role summaries.
 * - Principal: school-wide governance, students, staff, sections, classes, subjects,
 *   exam progress (read-only), school attendance monitoring (read-only — NO Class Master menu),
 *   allocation overview, timetable status.
 * - Exam Officer: authorized classes, subjects, submitted, awaiting verification, verified,
 *   returned, incomplete, ready for generation, published, pending corrections.
 * - Subject Teacher: assigned classes, assigned subjects, students in assigned classes,
 *   awaiting score entry, draft, saved/entered, submitted, returned, incomplete.
 * - Class Master: assigned class(es), students, attendance status/completion, academic progress,
 *   subjects & teacher assignments.
 * - Combined roles merge cleanly with zero duplicate KPIs or records.
 */
export function computeRoleDashboardMetrics(
  dataset: SchoolDataset,
  member: SchoolMember,
  totalSchoolStudents?: number | null
): {
  primaryCards: DashboardMetricCard[];
  secondaryCards: DashboardMetricCard[];
  isSchoolWide: boolean;
  returnedCount: number;
  schoolOverview?: DashboardSchoolOverview;
  classMasterSummaries?: DashboardClassMasterSummary[];
  classMasterAttendance?: DashboardAttendanceSnapshot;
  canAccessAttendanceModule: boolean;
} {
  const roles = new Set(member.roleTemplates ?? []);
  if (roles.has('school_admin')) roles.add('principal');
  const perms = member.permissions ?? [];

  const isPrincipal =
    roles.has('principal') || perms.includes('manage_school_profile');
  const isExamOfficer =
    roles.has('exam_officer') ||
    perms.includes('verify_results') ||
    perms.includes('publish_report_cards');
  const canAccessAttendanceModule = hasClassMasterAttendanceAccess(perms);
  const isClassMaster =
    roles.has('class_master') || canAccessAttendanceModule;
  const isSubjectTeacher =
    roles.has('subject_teacher') ||
    perms.includes('enter_ca') ||
    perms.includes('enter_exam');

  const isSchoolWide = isPrincipal || isExamOfficer;
  const schoolId = dataset.school.id;
  const sessionId = dataset.school.activeSessionId;
  const termId = dataset.school.activeTermId;

  // Strictly scope all counts to the active school (defense in depth)
  const schoolStudents = dataset.students.filter(
    (s) => s.schoolId === schoolId && s.status === 'Active'
  );
  const schoolClasses = dataset.classes.filter(
    (c) => c.schoolId === schoolId && !c.isArchived && c.isActive !== false
  );
  const schoolSubjects = dataset.subjects.filter((s) => s.schoolId === schoolId);
  const schoolMembers = dataset.members.filter(
    (m) => m.schoolId === schoolId && m.status === 'Active'
  );
  const termAssessments = dataset.assessments.filter(
    (a) => a.schoolId === schoolId && a.sessionId === sessionId && a.termId === termId
  );
  const termReportCards = dataset.reportCards.filter(
    (rc) => rc.schoolId === schoolId && rc.sessionId === sessionId && rc.termId === termId
  );
  const schoolAttendance = (dataset.attendanceRecords ?? []).filter(
    (r) => r.schoolId === schoolId && (!sessionId || r.sessionId === sessionId)
  );
  const sessionRegister = (dataset.attendanceRegisters ?? []).find(
    (r) => r.schoolId === schoolId && (r.sessionId === sessionId || r.id === sessionId)
  );
  const registerStatus: 'Open' | 'Closed' =
    sessionRegister?.status === 'Closed' ? 'Closed' : 'Open';
  const todayDate = new Date().toISOString().slice(0, 10);

  const primaryCards: DashboardMetricCard[] = [];
  const secondaryCards: DashboardMetricCard[] = [];
  const added = new Set<string>();
  const pushPrimary = (card: DashboardMetricCard) => {
    if (added.has(card.id)) return;
    added.add(card.id);
    primaryCards.push(card);
  };
  const pushSecondary = (card: DashboardMetricCard) => {
    if (added.has(card.id)) return;
    added.add(card.id);
    secondaryCards.push(card);
  };

  const submittedAssessmentsCount = termAssessments.filter((a) =>
    [
      'Submitted',
      'Resubmitted',
      'Verified',
      'Approved',
      'Report Card Generated',
      'Published',
    ].includes(a.status)
  ).length;
  const awaitingVerificationCount = termAssessments.filter(
    (a) => a.status === 'Submitted' || a.status === 'Resubmitted'
  ).length;
  const verifiedReadyCount = termAssessments.filter(
    (a) => a.status === 'Verified' || a.status === 'Approved'
  ).length;
  const returnedTotalCount = termAssessments.filter(
    (a) => a.status === 'Returned for correction'
  ).length;
  const incompleteTotalCount = termAssessments.filter(
    (a) => a.ca1 === null || a.ca2 === null || a.exam === null
  ).length;
  const publishedCardsCount = termReportCards.filter(
    (rc) => rc.status === 'Published' && rc.isLatest !== false
  ).length;
  const openCorrectionsCount = dataset.corrections.filter(
    (c) =>
      c.schoolId === schoolId &&
      [
        'Correction Requested',
        'Under Review',
        'Pending',
        'Pending Exam Officer',
        'Awaiting Principal Approval',
      ].includes(c.status)
  ).length;

  let schoolOverview: DashboardSchoolOverview | undefined;

  if (isPrincipal) {
    const displayedActiveStudents =
      typeof totalSchoolStudents === 'number' &&
      totalSchoolStudents > dataset.students.length
        ? totalSchoolStudents
        : schoolStudents.length;
    pushPrimary({
      id: 'active_students',
      label: 'Active Students',
      value: displayedActiveStudents,
      tone: 'navy',
      targetSection: 'students',
    });
    pushPrimary({
      id: 'sections_count',
      label: 'Sections',
      value: dataset.departments.filter((d) => d.schoolId === schoolId).length,
      tone: 'navy',
      targetSection: 'classes',
    });
    pushPrimary({
      id: 'classes_count',
      label: 'Classes',
      value: schoolClasses.length,
      tone: 'navy',
      targetSection: 'classes',
    });
    pushPrimary({
      id: 'total_staff',
      label: 'Total Staff',
      value: schoolMembers.length,
      tone: 'navy',
      targetSection: 'teachers',
    });
    pushPrimary({
      id: 'subjects_count',
      label: 'Total Subjects',
      value: schoolSubjects.length,
      tone: 'indigo',
      targetSection: 'subjects',
    });

    const todayRecs = schoolAttendance.filter((r) => r.date === todayDate);
    const todayPresent = todayRecs.filter((r) => r.status === 'Present').length;
    const todayAbsent = todayRecs.filter((r) => r.status === 'Absent').length;
    const todayExcused = todayRecs.filter((r) => r.status === 'Excused').length;
    const schoolTimetables = (dataset.timetables ?? []).filter(
      (t) => t.schoolId === schoolId
    );
    const timetableStatus: DashboardSchoolOverview['timetableStatus'] =
      schoolTimetables.some((t) => t.status === 'Published')
        ? 'Published'
        : schoolTimetables.length > 0
        ? 'Draft'
        : 'Not Created';

    schoolOverview = {
      subjectsCount: schoolSubjects.length,
      classesWithClassMaster: schoolClasses.filter((c) => Boolean(c.classMasterUid)).length,
      classesWithSubjects: schoolClasses.filter((c) => c.subjectIds.length > 0).length,
      activeTeacherAssignments: (dataset.subjectAssignments ?? []).filter(
        (a) => a.schoolId === schoolId && a.isActive
      ).length,
      timetableStatus,
      submittedCount: submittedAssessmentsCount,
      awaitingVerificationCount,
      verifiedCount: verifiedReadyCount,
      returnedCount: returnedTotalCount,
      publishedCardsCount,
      attendance: {
        totalRecords: schoolAttendance.length,
        todayDate,
        todayPresent,
        todayAbsent,
        todayExcused,
        todayTotal: todayRecs.length,
        completionRatePercent:
          schoolStudents.length > 0
            ? Math.min(100, Math.round((todayRecs.length / schoolStudents.length) * 100))
            : null,
        registerStatus,
        scopeLabel: 'School-Wide Attendance (Read-Only Monitoring)',
      },
    };
  }

  if (isExamOfficer && !isPrincipal) {
    const examSubjectsSet = new Set(schoolClasses.flatMap((c) => c.subjectIds));
    pushPrimary({
      id: 'eo_classes',
      label: 'Authorized Classes',
      value: schoolClasses.length,
      tone: 'navy',
      targetSection: 'classes',
    });
    pushPrimary({
      id: 'eo_subjects',
      label: 'Exam Subjects',
      value: examSubjectsSet.size || schoolSubjects.length,
      tone: 'navy',
      targetSection: 'monitoring',
    });
    pushPrimary({
      id: 'eo_submitted',
      label: 'Submitted Results',
      value: submittedAssessmentsCount,
      tone: 'indigo',
      targetSection: 'verification',
    });
    pushPrimary({
      id: 'eo_returned',
      label: 'Returned Results',
      value: returnedTotalCount,
      tone: 'amber',
      targetSection: 'monitoring',
    });
  }

  if (isExamOfficer || isPrincipal) {
    pushSecondary({
      id: 'awaiting_verification',
      label: 'Awaiting Verification',
      value: awaitingVerificationCount,
      tone: 'indigo',
      targetSection: isExamOfficer ? 'verification' : 'monitoring',
    });
    pushSecondary({
      id: 'verified_ready',
      label: 'Verified (Ready for Cards)',
      value: verifiedReadyCount,
      tone: 'navy',
      targetSection: isExamOfficer ? 'report_cards' : 'monitoring',
    });
    pushSecondary({
      id: 'incomplete_scores',
      label: 'Incomplete Score Entries',
      value: incompleteTotalCount,
      tone: 'amber',
      targetSection: 'monitoring',
    });
    pushSecondary({
      id: 'open_corrections',
      label: 'Open Corrections',
      value: openCorrectionsCount,
      tone: 'amber',
      targetSection: isExamOfficer ? 'corrections' : 'monitoring',
    });
    pushSecondary({
      id: 'published_cards',
      label: 'Published Report Cards',
      value: publishedCardsCount,
      tone: 'emerald',
      targetSection: 'report_cards',
    });
    if (isPrincipal) {
      pushSecondary({
        id: 'returned_results',
        label: 'Returned Results',
        value: returnedTotalCount,
        tone: 'amber',
        targetSection: 'monitoring',
      });
    }
  }

  const assignedClassMasterIds = Array.from(
    new Set([
      ...(member.classMasterClassIds ?? []),
      ...schoolClasses.filter((c) => c.classMasterUid === member.uid).map((c) => c.id),
    ])
  ).filter((cid) => schoolClasses.some((c) => c.id === cid));

  let classMasterSummaries: DashboardClassMasterSummary[] | undefined;
  let classMasterAttendance: DashboardAttendanceSnapshot | undefined;

  if (isClassMaster) {
    const cmClassSet = new Set(assignedClassMasterIds);
    const cmClasses = schoolClasses.filter((c) => cmClassSet.has(c.id));
    const cmStudents = schoolStudents.filter((s) => cmClassSet.has(s.classId));
    const cmAssessments = termAssessments.filter((a) => cmClassSet.has(a.classId));
    const cmAttendance = schoolAttendance.filter((r) => cmClassSet.has(r.classId));
    const cmToday = cmAttendance.filter((r) => r.date === todayDate);
    const cmSubjectsCount = cmClasses.reduce((sum, c) => sum + c.subjectIds.length, 0);

    classMasterAttendance = {
      totalRecords: cmAttendance.length,
      todayDate,
      todayPresent: cmToday.filter((r) => r.status === 'Present').length,
      todayAbsent: cmToday.filter((r) => r.status === 'Absent').length,
      todayExcused: cmToday.filter((r) => r.status === 'Excused').length,
      todayTotal: cmToday.length,
      completionRatePercent:
        cmStudents.length > 0
          ? Math.min(100, Math.round((cmToday.length / cmStudents.length) * 100))
          : null,
      registerStatus,
      scopeLabel: 'My Assigned Class(es) Attendance',
    };

    classMasterSummaries = cmClasses.map((cls) => {
      const stuCount = schoolStudents.filter((s) => s.classId === cls.id).length;
      const clsAssess = cmAssessments.filter((a) => a.classId === cls.id);
      const clsTodayCount = cmToday.filter((r) => r.classId === cls.id).length;
      const teacherUids = new Set(
        (dataset.subjectAssignments ?? [])
          .filter((a) => a.schoolId === schoolId && a.isActive && a.classId === cls.id)
          .map((a) => a.teacherUid)
      );
      let attendanceStatus: DashboardClassMasterSummary['attendanceStatus'] = 'Not Marked';
      if (registerStatus === 'Closed') {
        attendanceStatus = 'Closed';
      } else if (stuCount > 0 && clsTodayCount >= stuCount) {
        attendanceStatus = 'Marked';
      } else if (clsTodayCount > 0) {
        attendanceStatus = 'Partial';
      }
      return {
        classId: cls.id,
        className: cls.name,
        studentCount: stuCount,
        subjectCount: cls.subjectIds.length,
        assignedTeachersCount: teacherUids.size,
        submittedCount: clsAssess.filter((a) =>
          [
            'Submitted',
            'Resubmitted',
            'Verified',
            'Approved',
            'Report Card Generated',
            'Published',
          ].includes(a.status)
        ).length,
        returnedCount: clsAssess.filter((a) => a.status === 'Returned for correction').length,
        attendanceMarkedToday: clsTodayCount,
        attendanceStatus,
      };
    });

    if (!isSchoolWide) {
      pushPrimary({
        id: 'cm_classes',
        label: 'My Assigned Classes',
        value: cmClasses.length,
        tone: 'navy',
        targetSection: 'classes',
      });
      pushPrimary({
        id: 'cm_students',
        label: 'Students in My Class',
        value: cmStudents.length,
        tone: 'navy',
        targetSection: 'students',
      });
      pushPrimary({
        id: 'cm_subjects',
        label: 'Class Subjects',
        value: cmSubjectsCount,
        tone: 'indigo',
        targetSection: 'departments',
      });
      pushPrimary({
        id: 'cm_submitted',
        label: 'Submitted Results',
        value: cmAssessments.filter((a) =>
          [
            'Submitted',
            'Resubmitted',
            'Verified',
            'Approved',
            'Report Card Generated',
            'Published',
          ].includes(a.status)
        ).length,
        tone: 'emerald',
        targetSection: 'approvals',
      });
      if (canAccessAttendanceModule) {
        pushSecondary({
          id: 'cm_attendance_today',
          label: 'Attendance Marked Today',
          value: cmToday.length,
          tone: 'emerald',
          targetSection: 'attendance',
        });
      }
    } else if (canAccessAttendanceModule) {
      pushSecondary({
        id: 'cm_attendance_today',
        label: 'My Class Attendance Today',
        value: cmToday.length,
        tone: 'emerald',
        targetSection: 'attendance',
      });
    }
  }

  if (isSubjectTeacher) {
    const assignments = getEffectiveTeacherAssignments(dataset, member);
    const assignedClassIds = new Set(assignments.map((a) => a.classId));
    const assignedStudents = schoolStudents.filter((s) =>
      assignedClassIds.has(s.classId)
    );
    const assignmentKeys = new Set(
      assignments.map((a) => `${a.classId}__${a.subjectId}`)
    );
    const myAssessments = termAssessments.filter((a) =>
      assignmentKeys.has(`${a.classId}__${a.subjectId}`)
    );
    let expectedEntries = 0;
    let enteredEntries = 0;
    let incompleteEntries = 0;
    for (const asg of assignments) {
      const stuInCls = schoolStudents.filter((s) => s.classId === asg.classId);
      expectedEntries += stuInCls.length;
      const stuSet = new Set(stuInCls.map((s) => s.id));
      const matching = myAssessments.filter(
        (a) =>
          a.classId === asg.classId &&
          a.subjectId === asg.subjectId &&
          stuSet.has(a.studentId)
      );
      enteredEntries += matching.filter(
        (a) => a.ca1 !== null && a.ca2 !== null && a.exam !== null
      ).length;
      incompleteEntries += matching.filter(
        (a) => a.ca1 === null || a.ca2 === null || a.exam === null
      ).length;
    }
    const pendingEntries = Math.max(0, expectedEntries - enteredEntries);
    const draftCount = myAssessments.filter((a) => a.status === 'Draft').length;
    const myReturnedCount = myAssessments.filter(
      (a) => a.status === 'Returned for correction'
    ).length;
    const submittedCount = myAssessments.filter((a) =>
      [
        'Submitted',
        'Resubmitted',
        'Verified',
        'Approved',
        'Report Card Generated',
        'Published',
      ].includes(a.status)
    ).length;

    if (!isSchoolWide && !isClassMaster) {
      pushPrimary({
        id: 'st_students',
        label: 'Students in Assigned Classes',
        value: assignedStudents.length,
        tone: 'navy',
        targetSection: 'students',
      });
      pushPrimary({
        id: 'st_subjects',
        label: 'Assigned Subjects',
        value: new Set(assignments.map((a) => a.subjectId)).size,
        tone: 'navy',
        targetSection: 'classes',
      });
      pushPrimary({
        id: 'st_classes',
        label: 'Assigned Classes',
        value: assignedClassIds.size,
        tone: 'navy',
        targetSection: 'classes',
      });
      pushPrimary({
        id: 'st_entered',
        label: 'Scores Entered',
        value: enteredEntries,
        tone: 'emerald',
        targetSection: 'assessments',
      });
      pushSecondary({
        id: 'st_pending',
        label: 'Pending Score Entry',
        value: pendingEntries,
        tone: 'amber',
        targetSection: 'assessments',
      });
      pushSecondary({
        id: 'st_drafts',
        label: 'Draft Scores',
        value: draftCount,
        tone: 'slate',
        targetSection: 'assessments',
      });
      pushSecondary({
        id: 'st_incomplete',
        label: 'Incomplete Scores',
        value: incompleteEntries,
        tone: 'amber',
        targetSection: 'assessments',
      });
      pushSecondary({
        id: 'st_submitted',
        label: 'Submitted Results',
        value: submittedCount,
        tone: 'indigo',
        targetSection: 'my_submissions',
      });
      if (myReturnedCount > 0) {
        pushSecondary({
          id: 'st_returned',
          label: 'Returned for Correction',
          value: myReturnedCount,
          tone: 'amber',
          targetSection: 'assessments',
        });
      }
    } else {
      // Combined roles (EO+ST, EO+ST+CM, ST+CM): append distinct teaching metrics without duplicating IDs
      pushSecondary({
        id: 'st_subjects',
        label: 'My Assigned Subjects',
        value: new Set(assignments.map((a) => a.subjectId)).size,
        tone: 'navy',
        targetSection: 'classes',
      });
      pushSecondary({
        id: 'st_entered',
        label: 'My Scores Entered',
        value: enteredEntries,
        tone: 'emerald',
        targetSection: 'assessments',
      });
      pushSecondary({
        id: 'st_pending',
        label: 'Pending Score Entry',
        value: pendingEntries,
        tone: 'amber',
        targetSection: 'assessments',
      });
      if (draftCount > 0) {
        pushSecondary({
          id: 'st_drafts',
          label: 'My Draft Scores',
          value: draftCount,
          tone: 'slate',
          targetSection: 'assessments',
        });
      }
    }
  }

  let returnedCount = 0;
  if (isSchoolWide) {
    returnedCount = returnedTotalCount;
  } else {
    const allowedClassIds = new Set(assignedClassMasterIds);
    const assignments = getEffectiveTeacherAssignments(dataset, member);
    const assignmentKeys = new Set(
      assignments.map((a) => `${a.classId}__${a.subjectId}`)
    );
    returnedCount = termAssessments.filter(
      (a) =>
        a.status === 'Returned for correction' &&
        (allowedClassIds.has(a.classId) ||
          assignmentKeys.has(`${a.classId}__${a.subjectId}`))
    ).length;
  }

  return {
    primaryCards,
    secondaryCards,
    isSchoolWide,
    returnedCount,
    schoolOverview,
    classMasterSummaries,
    classMasterAttendance,
    canAccessAttendanceModule,
  };
}
