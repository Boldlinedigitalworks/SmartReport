import type { SchoolDataset, SchoolMember } from '../types/smartreport';
import type { SchoolNavSectionId } from './permissions';
import { getEffectiveTeacherAssignments } from './academicStructure';

export interface DashboardMetricCard {
  id: string;
  label: string;
  value: number;
  tone: 'navy' | 'indigo' | 'emerald' | 'amber' | 'slate';
  targetSection?: SchoolNavSectionId;
}

/**
 * Computes strictly role-scoped dashboard KPIs.
 * - Principal / Exam Officer see school-wide metrics relevant to governance / exam processing.
 * - Class Master sees assigned-class student, submission, and completeness metrics.
 * - Subject Teacher sees ONLY assigned classes, assigned subjects, students in assigned classes,
 *   scores entered, pending score entry, and submitted results — NEVER school-wide counts!
 * - Combined roles merge relevant metrics cleanly with zero duplicates.
 */
export function computeRoleDashboardMetrics(
  dataset: SchoolDataset,
  member: SchoolMember
): {
  primaryCards: DashboardMetricCard[];
  secondaryCards: DashboardMetricCard[];
  isSchoolWide: boolean;
  returnedCount: number;
} {
  const roles = new Set(member.roleTemplates ?? []);
  if (roles.has('school_admin')) roles.add('principal');
  const perms = member.permissions ?? [];

  const isPrincipal =
    roles.has('principal') || perms.includes('manage_school_profile');
  const isExamOfficer =
    roles.has('exam_officer') || perms.includes('verify_results') || perms.includes('publish_report_cards');
  const isClassMaster =
    roles.has('class_master') || perms.includes('submit_class_for_approval') || perms.includes('assign_subject_teachers');
  const isSubjectTeacher =
    roles.has('subject_teacher') || perms.includes('enter_ca') || perms.includes('enter_exam');

  const isSchoolWide = isPrincipal || isExamOfficer;

  const sessionId = dataset.school.activeSessionId;
  const termId = dataset.school.activeTermId;
  const termAssessments = dataset.assessments.filter(
    (a) => a.sessionId === sessionId && a.termId === termId
  );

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

  if (isPrincipal) {
    pushPrimary({
      id: 'active_students',
      label: 'Active Students',
      value: dataset.students.filter((s) => s.status === 'Active').length,
      tone: 'navy',
      targetSection: 'students',
    });
    pushPrimary({
      id: 'sections_count',
      label: 'Sections',
      value: dataset.departments.length,
      tone: 'navy',
      targetSection: 'classes',
    });
    pushPrimary({
      id: 'classes_count',
      label: 'Classes',
      value: dataset.classes.length,
      tone: 'navy',
      targetSection: 'classes',
    });
    pushPrimary({
      id: 'total_staff',
      label: 'Total Staff',
      value: dataset.members.filter((m) => m.status === 'Active').length,
      tone: 'navy',
      targetSection: 'teachers',
    });
  }

  if (isExamOfficer || isPrincipal) {
    pushSecondary({
      id: 'awaiting_verification',
      label: 'Awaiting Verification',
      value: termAssessments.filter((a) => a.status === 'Submitted' || a.status === 'Resubmitted').length,
      tone: 'indigo',
      targetSection: isExamOfficer ? 'verification' : 'monitoring',
    });
    pushSecondary({
      id: 'verified_ready',
      label: 'Verified (Ready for Cards)',
      value: termAssessments.filter((a) => a.status === 'Verified' || a.status === 'Approved').length,
      tone: 'navy',
      targetSection: isExamOfficer ? 'report_cards' : 'monitoring',
    });
    pushSecondary({
      id: 'open_corrections',
      label: 'Open Corrections',
      value: dataset.corrections.filter((c) =>
        [
          'Correction Requested',
          'Under Review',
          'Pending',
          'Pending Exam Officer',
          'Awaiting Principal Approval',
        ].includes(c.status)
      ).length,
      tone: 'amber',
      targetSection: isExamOfficer ? 'corrections' : 'monitoring',
    });
    pushSecondary({
      id: 'published_cards',
      label: 'Published Report Cards',
      value: dataset.reportCards.filter(
        (rc) =>
          rc.sessionId === sessionId &&
          rc.termId === termId &&
          rc.status === 'Published' &&
          rc.isLatest !== false
      ).length,
      tone: 'emerald',
      targetSection: 'report_cards',
    });
  }

  const assignedClassMasterIds = Array.from(
    new Set([
      ...(member.classMasterClassIds ?? []),
      ...dataset.classes.filter((c) => c.classMasterUid === member.uid).map((c) => c.id),
    ])
  );

  if (isClassMaster && !isSchoolWide) {
    const cmClassSet = new Set(assignedClassMasterIds);
    const cmStudents = dataset.students.filter(
      (s) => s.status === 'Active' && cmClassSet.has(s.classId)
    );
    const cmAssessments = termAssessments.filter((a) => cmClassSet.has(a.classId));
    const cmSubjectsCount = dataset.classes
      .filter((c) => cmClassSet.has(c.id))
      .reduce((sum, c) => sum + c.subjectIds.length, 0);

    pushPrimary({
      id: 'cm_classes',
      label: 'My Assigned Classes',
      value: assignedClassMasterIds.length,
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
        ['Submitted', 'Resubmitted', 'Verified', 'Approved', 'Report Card Generated', 'Published'].includes(a.status)
      ).length,
      tone: 'emerald',
      targetSection: 'approvals',
    });
  }

  if (isSubjectTeacher) {
    const assignments = getEffectiveTeacherAssignments(dataset, member);
    const assignedClassIds = new Set(assignments.map((a) => a.classId));
    const assignedStudents = dataset.students.filter(
      (s) => s.status === 'Active' && assignedClassIds.has(s.classId)
    );
    const assignmentKeys = new Set(assignments.map((a) => `${a.classId}__${a.subjectId}`));
    const myAssessments = termAssessments.filter((a) =>
      assignmentKeys.has(`${a.classId}__${a.subjectId}`)
    );
    let expectedEntries = 0;
    let enteredEntries = 0;
    for (const asg of assignments) {
      const stuInCls = dataset.students.filter(
        (s) => s.status === 'Active' && s.classId === asg.classId
      );
      expectedEntries += stuInCls.length;
      const stuSet = new Set(stuInCls.map((s) => s.id));
      enteredEntries += myAssessments.filter(
        (a) =>
          a.classId === asg.classId &&
          a.subjectId === asg.subjectId &&
          stuSet.has(a.studentId) &&
          a.ca1 !== null &&
          a.ca2 !== null &&
          a.exam !== null
      ).length;
    }
    const pendingEntries = Math.max(0, expectedEntries - enteredEntries);
    const submittedCount = myAssessments.filter((a) =>
      ['Submitted', 'Resubmitted', 'Verified', 'Approved', 'Report Card Generated', 'Published'].includes(a.status)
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
        id: 'st_submitted',
        label: 'Submitted Results',
        value: submittedCount,
        tone: 'indigo',
        targetSection: 'my_submissions',
      });
    } else if (isClassMaster && !isSchoolWide) {
      pushSecondary({
        id: 'st_subjects',
        label: 'Assigned Subjects',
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
    }
  }

  let returnedCount = 0;
  if (isSchoolWide) {
    returnedCount = termAssessments.filter((a) => a.status === 'Returned for correction').length;
  } else {
    const allowedClassIds = new Set(assignedClassMasterIds);
    const assignments = getEffectiveTeacherAssignments(dataset, member);
    const assignmentKeys = new Set(assignments.map((a) => `${a.classId}__${a.subjectId}`));
    returnedCount = termAssessments.filter(
      (a) =>
        a.status === 'Returned for correction' &&
        (allowedClassIds.has(a.classId) || assignmentKeys.has(`${a.classId}__${a.subjectId}`))
    ).length;
  }

  return {
    primaryCards,
    secondaryCards,
    isSchoolWide,
    returnedCount,
  };
}
