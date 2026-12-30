export type PlatformEnvironment = 'testing' | 'live';

export type SchoolPermission =
  | 'manage_school_profile'
  | 'manage_sessions_terms'
  | 'manage_departments'
  | 'manage_classes_subjects'
  | 'assign_subject_teachers'
  | 'manage_students'
  | 'manage_teachers'
  | 'manage_permissions'
  | 'configure_academics'
  | 'upload_signature'
  | 'enter_ca'
  | 'enter_exam'
  | 'submit_assessments'
  | 'review_class_results'
  | 'submit_class_for_approval'
  | 'verify_results'
  | 'approve_results'
  | 'return_results'
  | 'generate_report_cards'
  | 'publish_report_cards'
  | 'print_download_report_cards'
  | 'handle_corrections'
  | 'authorize_corrections'
  | 'manage_exam_schedule'
  | 'manage_timetable'
  | 'view_reports_analytics'
  | 'override_remarks'
  | 'view_teacher_activity'
  | 'view_audit_logs';

export type RoleTemplate =
  | 'platform_owner'
  | 'school_admin'
  | 'principal'
  | 'exam_officer'
  | 'class_master'
  | 'subject_teacher';

export type AssessmentStatus =
  | 'Draft'
  | 'Submitted'
  | 'Returned for correction'
  | 'Resubmitted'
  | 'Verified'
  | 'Approved'
  | 'Report Card Generated'
  | 'Published';

export type SubjectWorkflowStatus =
  | 'Draft'
  | 'Submitted to Class Master'
  | 'Returned to Teacher'
  | 'Ready for Class Submission'
  | 'Submitted to Exam Officer'
  | 'Outstanding Subject'
  | 'Correction Requested'
  | 'Supplementary Submission'
  | 'Under Verification'
  | 'Verified'
  | 'Approved'
  | 'Published';

export type ClassWorkflowStatus =
  | 'Draft'
  | 'Awaiting Submission'
  | 'Partially Submitted'
  | 'Submitted to Exam Officer'
  | 'Ready for Verification'
  | 'Under Verification'
  | 'Correction Requested'
  | 'Supplementary Submissions'
  | 'Verified'
  | 'Approved'
  | 'Ready for Publication'
  | 'Published';

export interface SupplementarySubmissionEntry {
  subjectId: string;
  subjectCode?: string;
  subjectName?: string;
  submittedByUid: string;
  submittedByName: string;
  submittedAt: string;
  classMasterUid?: string;
  classMasterName?: string;
  forwardedAt?: string;
}

export interface ClassWorkflowRecord {
  id: string;
  schoolId: string;
  sessionId: string;
  termId: string;
  classId: string;
  status: ClassWorkflowStatus;
  isPartial: boolean;
  submittedByUid?: string;
  submittedByName?: string;
  submittedAt?: string;
  submissionNote?: string;
  submittedSubjectIds: string[];
  outstandingSubjectIds: string[];
  supplementarySubmissions?: SupplementarySubmissionEntry[];
  verifiedByUid?: string;
  verifiedByName?: string;
  verifiedAt?: string;
  approvedByUid?: string;
  approvedByName?: string;
  approvedAt?: string;
  publishedByUid?: string;
  publishedByName?: string;
  publishedAt?: string;
  updatedAt: string;
}

export type MaintenanceModuleKey =
  | 'school_login'
  | 'school_registration'
  | 'staff_activation'
  | 'teacher_activities'
  | 'student_management'
  | 'assessment_entry'
  | 'result_processing'
  | 'result_verification'
  | 'report_card_generation'
  | 'report_card_publication';

export interface MaintenanceModuleState {
  key: MaintenanceModuleKey;
  label: string;
  description: string;
  underMaintenance: boolean;
  reason: string;
  updatedBy: string;
  updatedAt: string;
}

export interface PlatformSettings {
  registrationOpen: boolean;
  maintenanceModules: Record<MaintenanceModuleKey, MaintenanceModuleState>;
  activeLiveReleaseId: string;
  previousStableReleaseId: string;
  quotaReadEstimate: number;
  quotaWriteEstimate: number;
  dailyReadLimit: number;
  dailyWriteLimit: number;
  systemLogoDataUrl?: string;
  systemLogoVersion?: string;
  systemLogoUpdatedAt?: string;
  systemLogoBgColor?: string;
  lastBackupAt?: string;
  lastBackupBy?: string;
  lastResetAt?: string;
  lastResetSummary?: string;
  testEnvironmentRemovedAt?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface SoftwareRelease {
  id: string;
  versionNumber: string;
  releaseName: string;
  description: string;
  changes: string[];
  testingResults: string;
  testingPassed: boolean;
  approvalStatus: 'Draft' | 'In Testing' | 'Approved' | 'Rejected';
  deploymentStatus: 'Prepared' | 'Testing' | 'Live' | 'Rolled Back' | 'Archived';
  deploymentDate?: string;
  previousStableVersion?: string;
  approvedBy?: string;
  createdAt: string;
  createdBy: string;
}

export interface School {
  id: string;
  name: string;
  code: string;
  address: string;
  contactEmail: string;
  contactPhone: string;
  motto?: string;
  logoDataUrl?: string;
  schoolGender?: 'Mixed' | 'Male' | 'Female';
  configuredArms?: string[];
  allowClassMasterSubjectAssignment?: boolean;
  environment: PlatformEnvironment;
  status: 'Active' | 'Suspended';
  activeSessionId: string;
  activeTermId: string;
  ownerUid: string;
  isTestData?: boolean;
  testBatchId?: string;
  testSessionId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SchoolMember {
  uid: string;
  schoolId: string;
  displayName: string;
  staffId: string;
  phone?: string;
  email?: string;
  emailVerified?: boolean;
  roleLabel: string;
  roleTemplates: RoleTemplate[];
  permissions: SchoolPermission[];
  assignedClassIds: string[];
  assignedSubjectAssignments: { classId: string; subjectId: string }[];
  classMasterClassIds: string[];
  status: 'Active' | 'Suspended' | 'Pending';
  activationMethod: 'google' | 'email_password' | 'qr_invite';
  isInitialRegistrant?: boolean;
  isApprovedPrincipal?: boolean;
  isCommonStaff?: boolean;
  passwordSetupRequired?: boolean;
  passwordSetupCompletedAt?: string;
  inviteTokenHash?: string;
  revokedAt?: string;
  revokedReason?: string;
  isTestData?: boolean;
  testBatchId?: string;
  testSessionId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TeacherInvitation {
  id: string;
  schoolId: string;
  tokenHash: string;
  activationCode?: string;
  activationCodeHash?: string;
  displayTokenPreview: string;
  teacherName: string;
  staffId: string;
  phone?: string;
  roleLabel: string;
  roleTemplates?: RoleTemplate[];
  permissions: SchoolPermission[];
  assignedSubjectAssignments: { classId: string; subjectId: string }[];
  classMasterClassIds: string[];
  isPrincipalTakeover?: boolean;
  status: 'Pending' | 'Used' | 'Expired' | 'Revoked';
  expiresAt: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  usedAt?: string;
  usedByUid?: string;
  isTestData?: boolean;
  testBatchId?: string;
  testSessionId?: string;
}

export interface StaffInvitationPublicRecord {
  tokenHash: string;
  activationCodeHash?: string;
  inviteId: string;
  schoolId: string;
  schoolName: string;
  schoolCode: string;
  environment: PlatformEnvironment;
  teacherName: string;
  staffId: string;
  roleLabel: string;
  roleTemplates: RoleTemplate[];
  permissions: SchoolPermission[];
  assignedSubjectAssignments: { classId: string; subjectId: string }[];
  classMasterClassIds: string[];
  isPrincipalTakeover?: boolean;
  status: 'Pending' | 'Used' | 'Expired' | 'Revoked';
  expiresAt: string;
  createdAt: string;
  usedAt?: string;
  usedByUid?: string;
}

export interface SchoolRegistrationRequest {
  id: string;
  schoolName: string;
  schoolCode: string;
  address: string;
  contactPhone: string;
  contactEmail?: string;
  motto?: string;
  applicantName: string;
  applicantPhone?: string;
  applicantEmail?: string;
  applicantUid?: string;
  principalName: string;
  principalPhone?: string;
  principalEmail?: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  reviewNote?: string;
  provisionedSchoolId?: string;
  provisionedCommonStaffId?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface AcademicSession {
  id: string;
  schoolId: string;
  name: string;
  startDate: string;
  endDate?: string;
  isActive: boolean;
  isClosed: boolean;
  createdAt: string;
}

export interface AcademicTerm {
  id: string;
  schoolId: string;
  sessionId: string;
  name: string;
  startDate: string;
  endDate: string;
  nextTermResumptionDate: string;
  isActive: boolean;
  isClosed: boolean;
  createdAt: string;
}

export interface SectionDepartment {
  id: string;
  code: string;
  name: string;
  isActive?: boolean;
}

export interface Department {
  id: string;
  schoolId: string;
  code: string;
  name: string;
  description?: string;
  /** Optional nested Departments/Tracks within this Section (e.g. SAS, Model Science, SIS). Uniqueness is scoped per Section so names/codes may repeat across different Sections. */
  tracks?: SectionDepartment[];
  /** Optional configurable ARM labels mapped to this Section (never hardcoded). */
  defaultArmLabels?: string[];
  isActive?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface AcademicArm {
  id: string;
  schoolId: string;
  name: string;
  code: string;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface SchoolClass {
  id: string;
  schoolId: string;
  name: string;
  code?: string;
  classLevel?: string; // Explicit Class Level name (e.g. "Model One", "SS 1", "SAS 1")
  streamArm?: string;  // Explicit Arm/Stream label (e.g. "A", "B", "C"; omitted when armless)
  arm?: string;
  armId?: string;
  section?: string;
  level: string;
  departmentId?: string;          // Section ID (departments collection doc id)
  departmentCode?: string;        // Section code (e.g. SCI, ARA, GEN)
  sectionDepartmentId?: string;   // Optional nested Department/Track ID inside the Section
  sectionDepartmentName?: string; // Snapshot label (e.g. "SAS", "Model Science", "SIS")
  sectionDepartmentCode?: string; // Optional abbreviation (e.g. "SAS", "MDL", "SIS")
  classMasterUid?: string;
  subjectIds: string[];
  isActive?: boolean;
  isArchived?: boolean;
  archivedAt?: string;
  archivedByUid?: string;
  archivedByName?: string;
  archiveReason?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Subject {
  id: string;
  schoolId: string;
  name: string;
  code: string;
  arm?: string;
  departmentId?: string;
  departmentIds?: string[];
  isShared?: boolean;
  isCore?: boolean;
  sortOrder?: number;
  isActive?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface SubjectTeacherAssignment {
  id: string;
  schoolId: string;
  classId: string;
  subjectId: string;
  teacherUid: string;
  teacherName: string;
  assignedByUid: string;
  assignedByName: string;
  isActive: boolean;
  assignedAt: string;
  updatedAt: string;
  revokedAt?: string;
  revokedByUid?: string;
  revokedByName?: string;
  revokedReason?: string;
}

export interface Student {
  id: string;
  schoolId: string;
  studentNumber: string;
  fullName: string;
  gender: 'Male' | 'Female' | 'Other' | 'Not specified';
  classId: string;
  dateOfBirth?: string;
  status: 'Active' | 'Transferred' | 'Graduated' | 'Inactive';
  // Permanent historical admission metadata captured at registration (immutable after creation).
  admissionDate?: string; // YYYY-MM-DD actual historical admission date
  admissionYear?: number; // Actual 4-digit admission year used to generate studentNumber
  admissionSessionId?: string; // School session ID if mapped to a SmartReport session
  admissionSessionName?: string; // Human-readable academic session (e.g. "2023/2024 Academic Session")
  admissionSectionCode?: string; // Department code captured permanently at admission (e.g. "SCI", "ART", "ARA")
  admissionSectionName?: string; // Department name captured permanently at admission
  admissionClassId?: string; // Class ID at original admission
  admissionClassName?: string; // Class label at original admission
  studentNumberSeq?: number; // Allocated atomic serial number within (admissionSectionCode, admissionYear)
  // Promotion / class transfer metadata (current class updates only; never alters admission metadata).
  lastPromotedAt?: string;
  lastPromotedByUid?: string;
  isTestData?: boolean;
  testBatchId?: string;
  testSessionId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudentIdCounter {
  id: string; // `${SECTION}_${YEAR}`, e.g. "SCI_2024"
  schoolId: string;
  sectionCode: string;
  admissionYear: number;
  lastSeq: number;
  releasedSerials?: number[]; // Ascending freed serials from deleted students without history
  updatedAt: string;
  updatedByUid?: string;
}

export interface ExamScheduleItem {
  id: string;
  schoolId: string;
  sessionId: string;
  termId: string;
  classId: string;
  subjectId: string;
  examDate: string;
  startTime: string;
  endTime: string;
  venue?: string;
  invigilatorUid?: string;
  invigilatorName?: string;
  examGroupId?: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

export type NotificationTargetRole =
  | 'all'
  | 'principal'
  | 'exam_officer'
  | 'class_master'
  | 'subject_teacher';

export interface AppNotification {
  id: string;
  schoolId: string;
  title: string;
  message: string;
  category:
    | 'result_submission'
    | 'result_return'
    | 'result_verification'
    | 'result_approval'
    | 'report_card'
    | 'correction'
    | 'staff'
    | 'announcement'
    | 'system';
  targetRoles: NotificationTargetRole[];
  targetUid?: string;
  targetUids?: string[];
  excludedUids?: string[];
  targetSection?: string;
  recordType?: string;
  recordId?: string;
  readByUids: string[];
  createdByUid: string;
  createdByName: string;
  isTestData?: boolean;
  testBatchId?: string;
  testSessionId?: string;
  createdAt: string;
}

export interface AssessmentConfig {
  id: string;
  schoolId: string;
  scope: 'school_default' | 'class_override' | 'subject_override';
  classId?: string;
  subjectId?: string;
  maxCa1: number;
  maxCa2: number;
  maxExam: number;
  label: string;
  updatedAt: string;
  updatedBy: string;
}

export interface GradeBand {
  label: string;
  minScore: number;
  maxScore: number;
  description: string;
  remark?: string;
}

export interface GradingConfig {
  id: string;
  schoolId: string;
  name: string;
  bands: GradeBand[];
  updatedAt: string;
  updatedBy: string;
}

export interface RemarkBand {
  minAverage: number;
  maxAverage: number;
  teacherRemark: string;
  principalRemark: string;
}

export interface RemarkConfig {
  id: string;
  schoolId: string;
  name: string;
  bands: RemarkBand[];
  updatedAt: string;
  updatedBy: string;
}

export interface AssessmentRecord {
  id: string;
  schoolId: string;
  sessionId: string;
  termId: string;
  classId: string;
  subjectId: string;
  studentId: string;
  teacherUid: string;
  ca1: number | null;
  ca2: number | null;
  exam: number | null;
  maxCa1: number;
  maxCa2: number;
  maxExam: number;
  combinedCa: number | null;
  totalScore: number | null;
  grade: string | null;
  gradeDescription: string | null;
  status: AssessmentStatus;
  returnReason?: string;
  submissionNote?: string;
  verifiedByUid?: string;
  verifiedByName?: string;
  verifiedAt?: string;
  approvedByUid?: string;
  approvedByName?: string;
  approvedAt?: string;
  updatedBy: string;
  updatedAt: string;
  submittedAt?: string;
  lockedByClassSubmissionAt?: string;
  isSupplementary?: boolean;
  supplementarySubmittedAt?: string;
  activeCorrectionId?: string;
  activeCorrectionField?: 'ca1' | 'ca2' | 'exam';
  isTestData?: boolean;
  testBatchId?: string;
  testSessionId?: string;
}

export interface SignatureVersion {
  id: string;
  schoolId: string;
  version: number;
  principalName: string;
  role?: 'principal' | 'class_master';
  ownerUid?: string;
  storageType: 'inline_data_url' | 'cloudflare_r2';
  dataUrl?: string;
  r2ObjectKey?: string;
  mimeType: string;
  byteSize: number;
  isActive: boolean;
  uploadedBy: string;
  uploadedByName: string;
  uploadedAt: string;
}

export interface ReportCardSubjectLine {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  maxCa1: number;
  maxCa2: number;
  maxExam: number;
  ca1: number;
  ca2: number;
  combinedCa: number;
  exam: number;
  totalScore: number;
  grade: string;
  gradeDescription: string;
  gradeRemark?: string;
}

export interface ReportCardSnapshot {
  id: string;
  schoolId: string;
  environment: PlatformEnvironment;
  sessionId: string;
  sessionName: string;
  termId: string;
  termName: string;
  classId: string;
  className: string;
  studentId: string;
  studentName: string;
  studentNumber: string;
  schoolName: string;
  schoolAddress: string;
  schoolContact: string;
  schoolLogoDataUrl?: string;
  subjects: ReportCardSubjectLine[];
  aggregate: number;
  average: number;
  position: number | null;
  positionDisplay: string;
  totalStudentsInClass: number;
  teacherRemark: string;
  principalRemark: string;
  teacherRemarkOverridden?: boolean;
  principalRemarkOverridden?: boolean;
  overrideReason?: string;
  nextTermResumptionDate: string;
  gradingConfigSnapshot: GradeBand[];
  remarkConfigSnapshot: RemarkBand[];
  signatureVersionId?: string;
  signatureDataUrl?: string;
  signaturePrincipalName?: string;
  classMasterSignatureVersionId?: string;
  classMasterSignatureDataUrl?: string;
  classMasterName?: string;
  status: AssessmentStatus;
  verifiedByName?: string;
  verifiedAt?: string;
  approvedByUid?: string;
  approvedByName?: string;
  approvedAt?: string;
  generatedByUid?: string;
  generatedByName?: string;
  generatedAt?: string;
  publishedByUid?: string;
  publishedByName?: string;
  publishedAt?: string;
  revisionNumber: number;
  verificationRef?: string;
  isLatest?: boolean;
  supersededById?: string;
  supersededAt?: string;
  revokedAt?: string;
  revocationReason?: string;
  isRepublished?: boolean;
  lastRegeneratedAt?: string;
  revisionHistory?: ReportCardRevisionEntry[];
  isTestData?: boolean;
  testBatchId?: string;
  testSessionId?: string;
  createdAt: string;
}

export interface ReportCardRevisionEntry {
  revisionNumber: number;
  correctionId: string;
  subjectName: string;
  field: 'ca1' | 'ca2' | 'exam';
  previousValue: number;
  newValue: number;
  reason: string;
  requestedByUid: string;
  requestedByName: string;
  approvedByUid: string;
  approvedByName: string;
  appliedByUid: string;
  appliedByName: string;
  appliedAt: string;
}

export interface ReportVerificationRecord {
  ref: string;
  schoolId: string;
  schoolName: string;
  schoolCode: string;
  studentName: string;
  maskedStudentId: string;
  className: string;
  sessionName: string;
  termName: string;
  revisionNumber: number;
  status: 'Valid' | 'Superseded' | 'Revoked';
  publishedAt: string;
  supersededAt?: string;
  revokedAt?: string;
  updatedAt: string;
}

export type CorrectionStatus =
  | 'Correction Requested'
  | 'Returned to Teacher'
  | 'Resubmitted to Class Master'
  | 'Forwarded to Exam Officer'
  | 'Under Review'
  | 'Correction Approved'
  | 'Correction Rejected'
  | 'Correction Applied'
  // Legacy values preserved for safe backward compatibility with historical records
  | 'Pending'
  | 'Pending Exam Officer'
  | 'Awaiting Principal Approval'
  | 'Approved'
  | 'Rejected';

export interface ResultCorrectionRequest {
  id: string;
  schoolId: string;
  sessionId: string;
  termId: string;
  classId: string;
  subjectId: string;
  studentId: string;
  studentName: string;
  studentNumber?: string;
  className?: string;
  subjectName: string;
  field: 'ca1' | 'ca2' | 'exam';
  originalValue: number;
  teacherRequestedValue?: number;
  proposedValue: number;
  reason: string;
  requestedByUid: string;
  requestedByName: string;
  requestedAt: string;
  status: CorrectionStatus;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  correctedByUid?: string;
  correctedByName?: string;
  correctedAt?: string;
  examOfficerNote?: string;
  appliedByUid?: string;
  appliedByName?: string;
  appliedAt?: string;
  republishedSnapshotId?: string;
  previousSnapshotId?: string;
  authorizedByUid?: string;
  authorizedByName?: string;
  authorizedAt?: string;
  decisionNote?: string;
  isExamOfficerInitiated?: boolean;
  assignedClassMasterUid?: string;
  assignedClassMasterName?: string;
  responsibleTeacherUid?: string;
  responsibleTeacherName?: string;
  forwardedByClassMasterAt?: string;
  classMasterNote?: string;
  reopenedComponent?: 'ca1' | 'ca2' | 'exam';
  isTestData?: boolean;
  testBatchId?: string;
  testSessionId?: string;
}

export interface AuditLogEntry {
  id: string;
  scope: 'platform' | 'school';
  environment: PlatformEnvironment | 'platform';
  schoolId?: string;
  actorUid: string;
  actorName: string;
  actorRole?: string;
  action: string;
  targetType: string;
  targetId: string;
  previousValue?: string;
  newValue?: string;
  reason?: string;
  isTestData?: boolean;
  testBatchId?: string;
  testSessionId?: string;
  timestamp: string;
}

export type TimetableWeekday =
  | 'Monday'
  | 'Tuesday'
  | 'Wednesday'
  | 'Thursday'
  | 'Friday'
  | 'Saturday'
  | 'Sunday';

export interface TimetablePeriodSlot {
  id: string;
  periodNumber: number; // 0 for break slots
  label: string;
  startTime: string; // HH:MM (24h)
  endTime: string;   // HH:MM (24h)
  durationMinutes: number;
  isBreak: boolean;
  breakName?: string;
}

export interface TimetableBreakRule {
  id: string;
  name: string;
  afterPeriod: number;
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

export interface TimetableDaySchedule {
  day: TimetableWeekday;
  teachingPeriods: number;
  openingTime: string;
  closingTime: string;
  slots: TimetablePeriodSlot[];
  useCustom?: boolean;
}

export interface TimetableConfig {
  id: string;
  schoolId: string;
  sessionId: string;
  termId: string;
  name: string;
  educationAuthorityHeading?: string;
  schoolOpeningTime: string;
  schoolClosingTime: string;
  periodDurationMinutes: number;
  teachingPeriodsPerDay: number;
  workingDays: TimetableWeekday[];
  breakRules: TimetableBreakRule[];
  dailySchedules: TimetableDaySchedule[];
  applicableDepartmentIds: string[];
  applicableClassIds: string[];
  maxPeriodsPerSubjectPerWeek?: number;
  createdAt: string;
  updatedAt: string;
  updatedByUid: string;
  updatedByName: string;
}

export interface TimetableEntry {
  id: string;
  classId: string;
  subjectId: string;
  teacherUid: string;
  teacherName: string;
  day: TimetableWeekday;
  periodNumber: number;
  startTime: string;
  endTime: string;
  durationPeriods?: 1 | 2;
  endPeriodNumber?: number;
  isManualAdjustment?: boolean;
}

export type TimetableStatus =
  | 'Draft'
  | 'Generated'
  | 'Conflict Review'
  | 'Principal Review'
  | 'Approved'
  | 'Published'
  | 'Superseded';

export type TimetableConflictCode =
  | 'TEACHER_DOUBLE_BOOKED'
  | 'CLASS_DOUBLE_BOOKED'
  | 'UNAUTHORIZED_TEACHER'
  | 'UNAPPROVED_SUBJECT'
  | 'LESSON_IN_BREAK'
  | 'OUTSIDE_WORKING_HOURS'
  | 'INVALID_PERIOD_TIME'
  | 'MISSING_TEACHER_ALLOCATION'
  | 'UNSCHEDULED_SUBJECT';

export interface TimetableConflict {
  id: string;
  code: TimetableConflictCode;
  severity: 'error' | 'warning';
  message: string;
  day?: TimetableWeekday;
  periodNumber?: number;
  classId?: string;
  subjectId?: string;
  teacherUid?: string;
}

export interface TimetableRecord {
  id: string;
  schoolId: string;
  sessionId: string;
  termId: string;
  configId: string;
  versionNumber: number;
  title: string;
  status: TimetableStatus;
  isActivePublished: boolean;
  replacesVersionId?: string;
  supersededByVersionId?: string;
  supersededAt?: string;
  configSnapshot: TimetableConfig;
  entries: TimetableEntry[];
  conflicts: TimetableConflict[];
  errorCount: number;
  warningCount: number;
  needsRevalidation?: boolean;
  revalidationSummary?: string;
  generatedByUid?: string;
  generatedByName?: string;
  generatedAt?: string;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  approvedByUid?: string;
  approvedByName?: string;
  approvedAt?: string;
  publishedByUid?: string;
  publishedByName?: string;
  publishedAt?: string;
  createdByUid: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  isTestData?: boolean;
  testBatchId?: string;
  testSessionId?: string;
}

export type AttendanceStatus = 'Present' | 'Absent' | 'Excused';

export interface AttendanceAuditEntry {
  previousStatus: AttendanceStatus | null;
  newStatus: AttendanceStatus;
  changedByUid: string;
  changedByName: string;
  changedAt: string;
  reason: string;
}

export interface AttendanceRegister {
  id: string; // sessionId
  schoolId: string;
  sessionId: string;
  sessionName: string;
  status: 'Open' | 'Closed';
  closedAt?: string;
  closedByUid?: string;
  closedByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: string; // `${sessionId}__${classId}__${date}__${studentId}`
  schoolId: string;
  sessionId: string;
  termId: string;
  classId: string;
  date: string; // YYYY-MM-DD
  studentId: string;
  studentName?: string;
  studentNumber?: string;
  status: AttendanceStatus;
  markedByUid: string;
  markedByName: string;
  markedAt: string;
  updatedByUid?: string;
  updatedByName?: string;
  updatedAt?: string;
  previousStatus?: AttendanceStatus;
  correctionReason?: string;
  auditHistory?: AttendanceAuditEntry[];
}

export interface SystemOwnerProfile {
  photoDataUrl?: string;
  photoSizePx?: number;
  fullName: string;
  title: string;
  bio: string;
  founderMessage: string;
  vision: string;
  mission: string;
  email?: string;
  phone?: string;
  location?: string;
  showSection: boolean;
  showPhoto: boolean;
  showBio: boolean;
  showFounderMessage: boolean;
  showVisionMission: boolean;
  showContact: boolean;
  updatedAt: string;
  updatedBy: string;
}

export type OwnerDirectMessageStatus = 'Unread' | 'Read';

export interface OwnerDirectMessage {
  id: string;
  senderName: string;
  senderContact?: string;
  message: string;
  status: OwnerDirectMessageStatus;
  createdAt: string;
  readAt?: string;
}

export interface SchoolDataset {
  school: School;
  members: SchoolMember[];
  invitations: TeacherInvitation[];
  sessions: AcademicSession[];
  terms: AcademicTerm[];
  departments: Department[];
  arms: AcademicArm[];
  classes: SchoolClass[];
  subjects: Subject[];
  subjectAssignments: SubjectTeacherAssignment[];
  students: Student[];
  examSchedules: ExamScheduleItem[];
  timetableConfigs: TimetableConfig[];
  timetables: TimetableRecord[];
  notifications: AppNotification[];
  assessmentConfigs: AssessmentConfig[];
  gradingConfigs: GradingConfig[];
  remarkConfigs: RemarkConfig[];
  assessments: AssessmentRecord[];
  reportCards: ReportCardSnapshot[];
  corrections: ResultCorrectionRequest[];
  signatures: SignatureVersion[];
  auditLogs: AuditLogEntry[];
  attendanceRegisters?: AttendanceRegister[];
  attendanceRecords?: AttendanceRecord[];
  classWorkflows?: ClassWorkflowRecord[];
}

export interface ClassResultSummaryRow {
  studentId: string;
  studentName: string;
  studentNumber: string;
  subjectCount: number;
  expectedSubjectCount: number;
  isComplete: boolean;
  aggregate: number;
  average: number;
  position: number | null;
  positionDisplay: string;
  teacherRemark: string;
  principalRemark: string;
  statuses: AssessmentStatus[];
  overallStatus: AssessmentStatus;
  lines: ReportCardSubjectLine[];
}
