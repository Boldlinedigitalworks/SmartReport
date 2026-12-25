import type {
  ExamScheduleItem,
  SchoolClass,
  SchoolDataset,
  SchoolMember,
  Subject,
  TimetableWeekday,
} from '../types/smartreport';
import { formatClassFullLabel } from './academicEngine';
import { resolveStaffDisplayRole } from './permissions';
import {
  getActiveTeachersForClassSubject,
  getPublishedTimetableForTerm,
  parseTimeToMinutes,
  rangesOverlap,
} from './timetableEngine';

export interface SharedSubjectGroup {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  classes: SchoolClass[];
  sectionLabels: string[];
  hasMultipleSections: boolean;
  hasMultipleClasses: boolean;
  assignedTeacherNames: string[];
}

export interface ExamScheduleConflict {
  id: string;
  severity: 'error' | 'warning';
  code:
    | 'INVALID_TIME'
    | 'DUPLICATE_CLASS_SUBJECT'
    | 'CLASS_TIME_CLASH'
    | 'INVIGILATOR_CLASH'
    | 'VENUE_CLASH'
    | 'TEACHER_TIMETABLE_CLASH'
    | 'TEACHER_EXAM_CLASH';
  message: string;
  classId?: string;
  subjectId?: string;
}

export interface ActiveInvigilatorOption {
  uid: string;
  displayName: string;
  staffId: string;
  roleLabel: string;
  label: string;
}

const DAY_INDEX_TO_WEEKDAY: TimetableWeekday[] = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export function getWeekdayFromIsoDate(isoDate: string): TimetableWeekday | null {
  const m = (isoDate ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(dt.getTime())) return null;
  return DAY_INDEX_TO_WEEKDAY[dt.getUTCDay()] ?? null;
}

export function getActiveInvigilatorOptions(members: SchoolMember[]): ActiveInvigilatorOption[] {
  return members
    .filter((m) => m.status === 'Active')
    .map((m) => {
      const roleLabel = resolveStaffDisplayRole(m);
      return {
        uid: m.uid,
        displayName: m.displayName,
        staffId: m.staffId,
        roleLabel,
        label: `${m.displayName} (${m.staffId} · ${roleLabel})`,
      };
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

/**
 * Detects genuinely shared/general subjects offered across multiple active classes/sections
 * strictly using real linked subject IDs (class.subjectIds) — NEVER name similarity.
 */
export function detectSharedSubjectsAcrossClasses(
  dataset: Pick<SchoolDataset, 'classes' | 'subjects' | 'departments' | 'members' | 'subjectAssignments'>
): SharedSubjectGroup[] {
  const activeSubjectsById = new Map<string, Subject>(
    dataset.subjects.filter((s) => s.isActive !== false).map((s) => [s.id, s])
  );
  const deptNameById = new Map(dataset.departments.map((d) => [d.id, d.name || d.code]));
  const activeClasses = dataset.classes.filter((c) => c.isActive !== false);

  const classesBySubjectId = new Map<string, SchoolClass[]>();
  for (const cls of activeClasses) {
    const uniqueSubjectIds = new Set(cls.subjectIds ?? []);
    for (const sid of uniqueSubjectIds) {
      if (!activeSubjectsById.has(sid)) continue;
      const list = classesBySubjectId.get(sid) ?? [];
      list.push(cls);
      classesBySubjectId.set(sid, list);
    }
  }

  const groups: SharedSubjectGroup[] = [];
  for (const [subjectId, classes] of classesBySubjectId) {
    if (classes.length < 2) continue;
    const sub = activeSubjectsById.get(subjectId)!;
    const sectionSet = new Set<string>();
    const teacherNameSet = new Set<string>();

    for (const cls of classes) {
      const sec =
        (cls.departmentId && deptNameById.get(cls.departmentId)) ||
        cls.departmentCode ||
        'General';
      sectionSet.add(sec);
      const assigned = getActiveTeachersForClassSubject(dataset, cls.id, subjectId);
      for (const t of assigned) {
        teacherNameSet.add(t.displayName);
      }
    }

    const sectionLabels = Array.from(sectionSet).sort((a, b) => a.localeCompare(b));
    groups.push({
      subjectId,
      subjectCode: sub.code,
      subjectName: sub.name,
      classes: [...classes].sort((a, b) =>
        formatClassFullLabel(a.name, a.arm, a.departmentCode).localeCompare(
          formatClassFullLabel(b.name, b.arm, b.departmentCode)
        )
      ),
      sectionLabels,
      hasMultipleSections: sectionLabels.length >= 2,
      hasMultipleClasses: classes.length >= 2,
      assignedTeacherNames: Array.from(teacherNameSet).sort((a, b) => a.localeCompare(b)),
    });
  }

  return groups.sort((a, b) => {
    if (a.hasMultipleSections !== b.hasMultipleSections) {
      return a.hasMultipleSections ? -1 : 1;
    }
    if (a.classes.length !== b.classes.length) {
      return b.classes.length - a.classes.length;
    }
    return a.subjectName.localeCompare(b.subjectName);
  });
}

function normalizeVenue(v?: string): string {
  return (v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeName(v?: string): string {
  return (v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function isSameInvigilator(a: ExamScheduleItem, b: ExamScheduleItem): boolean {
  if (a.invigilatorUid && b.invigilatorUid) {
    return a.invigilatorUid === b.invigilatorUid;
  }
  const an = normalizeName(a.invigilatorName);
  const bn = normalizeName(b.invigilatorName);
  return Boolean(an && bn && an === bn);
}

/**
 * Checks proposed exam schedule rows against existing rows, active subject teachers,
 * venues/rooms, class/student groups, and the published class timetable.
 */
export function detectExamScheduleConflicts(params: {
  existing: ExamScheduleItem[];
  proposed: ExamScheduleItem[];
  dataset: Pick<
    SchoolDataset,
    'classes' | 'subjects' | 'members' | 'subjectAssignments' | 'timetables' | 'school'
  >;
}): ExamScheduleConflict[] {
  const { existing, proposed, dataset } = params;
  const conflicts: ExamScheduleConflict[] = [];
  const classMap = new Map(dataset.classes.map((c) => [c.id, c]));
  const subjectMap = new Map(dataset.subjects.map((s) => [s.id, s]));

  const classLabel = (id: string) => {
    const c = classMap.get(id);
    return c ? formatClassFullLabel(c.name, c.arm, c.departmentCode) : id;
  };
  const subjectLabel = (id: string) => {
    const s = subjectMap.get(id);
    return s ? `${s.code} — ${s.name}` : id;
  };

  const publishedTimetable = getPublishedTimetableForTerm(
    dataset.timetables,
    dataset.school.activeSessionId,
    dataset.school.activeTermId
  );

  // Exclude existing rows with identical IDs to proposed rows (in case of edit)
  const proposedIds = new Set(proposed.map((p) => p.id));
  const combined = [...existing.filter((e) => !proposedIds.has(e.id)), ...proposed];

  for (let i = 0; i < proposed.length; i += 1) {
    const item = proposed[i];
    const startMin = parseTimeToMinutes(item.startTime);
    const endMin = parseTimeToMinutes(item.endTime);

    if (!item.examDate || !Number.isFinite(startMin) || !Number.isFinite(endMin) || endMin <= startMin) {
      conflicts.push({
        id: `ec_time_${item.id}`,
        severity: 'error',
        code: 'INVALID_TIME',
        classId: item.classId,
        subjectId: item.subjectId,
        message: `${classLabel(item.classId)} (${subjectLabel(item.subjectId)}): Enter a valid exam date and ensure end time is after start time.`,
      });
      continue;
    }

    const activeTeachers = getActiveTeachersForClassSubject(dataset, item.classId, item.subjectId);
    const activeTeacherUids = new Set(activeTeachers.map((t) => t.uid));

    for (const other of combined) {
      if (other.id === item.id) continue;
      if (other.sessionId !== item.sessionId || other.termId !== item.termId) continue;

      // Duplicate class + subject in the same term
      if (other.classId === item.classId && other.subjectId === item.subjectId) {
        conflicts.push({
          id: `ec_dup_${item.id}_${other.id}`,
          severity: 'error',
          code: 'DUPLICATE_CLASS_SUBJECT',
          classId: item.classId,
          subjectId: item.subjectId,
          message: `${classLabel(item.classId)} already has ${subjectLabel(item.subjectId)} scheduled on ${other.examDate} (${other.startTime}–${other.endTime}).`,
        });
        continue;
      }

      if (other.examDate !== item.examDate) continue;
      const oStart = parseTimeToMinutes(other.startTime);
      const oEnd = parseTimeToMinutes(other.endTime);
      if (!Number.isFinite(oStart) || !Number.isFinite(oEnd) || !rangesOverlap(startMin, endMin, oStart, oEnd)) {
        continue;
      }

      // Same class sitting two exams simultaneously
      if (other.classId === item.classId) {
        conflicts.push({
          id: `ec_cls_${item.id}_${other.id}`,
          severity: 'error',
          code: 'CLASS_TIME_CLASH',
          classId: item.classId,
          subjectId: item.subjectId,
          message: `Class clash: ${classLabel(item.classId)} already has ${subjectLabel(other.subjectId)} on ${other.examDate} (${other.startTime}–${other.endTime}).`,
        });
      }

      // Same invigilator assigned to two simultaneous exams in different classes/venues
      if (isSameInvigilator(item, other)) {
        const sameGroupAndVenue =
          Boolean(item.examGroupId && other.examGroupId && item.examGroupId === other.examGroupId) &&
          Boolean(normalizeVenue(item.venue) && normalizeVenue(item.venue) === normalizeVenue(other.venue));
        if (!sameGroupAndVenue) {
          conflicts.push({
            id: `ec_inv_${item.id}_${other.id}`,
            severity: 'error',
            code: 'INVIGILATOR_CLASH',
            classId: item.classId,
            subjectId: item.subjectId,
            message: `Invigilator clash: ${item.invigilatorName} is already assigned to ${classLabel(other.classId)} (${subjectLabel(other.subjectId)}) on ${other.examDate} (${other.startTime}–${other.endTime}).`,
          });
        }
      }

      // Same venue booked for different subjects at the same time
      const iv = normalizeVenue(item.venue);
      const ov = normalizeVenue(other.venue);
      if (iv && ov && iv === ov) {
        const isSameSharedExam =
          Boolean(item.examGroupId && other.examGroupId && item.examGroupId === other.examGroupId) ||
          item.subjectId === other.subjectId;
        if (!isSameSharedExam) {
          conflicts.push({
            id: `ec_ven_${item.id}_${other.id}`,
            severity: 'error',
            code: 'VENUE_CLASH',
            classId: item.classId,
            subjectId: item.subjectId,
            message: `Venue clash: "${item.venue}" is already booked for ${classLabel(other.classId)} (${subjectLabel(other.subjectId)}) on ${other.examDate} (${other.startTime}–${other.endTime}).`,
          });
        }
      }

      // Active subject teacher double-booked supervising another exam
      if (other.invigilatorUid && activeTeacherUids.has(other.invigilatorUid) && other.subjectId !== item.subjectId) {
        conflicts.push({
          id: `ec_tchr_${item.id}_${other.id}`,
          severity: 'warning',
          code: 'TEACHER_EXAM_CLASH',
          classId: item.classId,
          subjectId: item.subjectId,
          message: `Subject teacher warning: ${other.invigilatorName} teaches ${subjectLabel(item.subjectId)} for ${classLabel(item.classId)} and is assigned to supervise ${classLabel(other.classId)} at the same time.`,
        });
      }
    }

    // Check overlap with published class timetable (warning only — exams often replace regular periods)
    if (publishedTimetable) {
      const weekday = getWeekdayFromIsoDate(item.examDate);
      if (weekday) {
        const overlapEntry = publishedTimetable.entries.find((e) => {
          if (e.day !== weekday) return false;
          if (e.classId !== item.classId && (!item.invigilatorUid || e.teacherUid !== item.invigilatorUid)) {
            return false;
          }
          const es = parseTimeToMinutes(e.startTime);
          const ee = parseTimeToMinutes(e.endTime);
          return Number.isFinite(es) && Number.isFinite(ee) && rangesOverlap(startMin, endMin, es, ee);
        });
        if (overlapEntry) {
          const isTeacherHit = Boolean(item.invigilatorUid && overlapEntry.teacherUid === item.invigilatorUid);
          conflicts.push({
            id: `ec_tt_${item.id}_${overlapEntry.id}`,
            severity: 'warning',
            code: 'TEACHER_TIMETABLE_CLASH',
            classId: item.classId,
            subjectId: item.subjectId,
            message: isTeacherHit
              ? `Timetable overlap: ${item.invigilatorName} has a regular ${weekday} lesson (${overlapEntry.startTime}–${overlapEntry.endTime}) on the published timetable.`
              : `Timetable overlap: ${classLabel(item.classId)} has a regular ${weekday} lesson (${overlapEntry.startTime}–${overlapEntry.endTime}) on the published timetable.`,
          });
        }
      }
    }
  }

  // Deduplicate symmetric pair messages (e.g., A clashes with B and B clashes with A)
  const seen = new Set<string>();
  return conflicts.filter((c) => {
    const key = `${c.code}::${c.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function buildSmartCoordinatedProposal(params: {
  dataset: SchoolDataset;
  subjectId: string;
  classIds: string[];
  examDate: string;
  startTime: string;
  endTime: string;
  sharedVenue: string;
  perClassOverrides: Record<string, { venue?: string; invigilatorUid?: string }>;
  examGroupId: string;
  actorName: string;
  makeId: (prefix: string) => string;
}): {
  items: ExamScheduleItem[];
  conflicts: ExamScheduleConflict[];
  errorCount: number;
  warningCount: number;
} {
  const {
    dataset,
    subjectId,
    classIds,
    examDate,
    startTime,
    endTime,
    sharedVenue,
    perClassOverrides,
    examGroupId,
    actorName,
    makeId,
  } = params;
  const memberByUid = new Map(dataset.members.filter((m) => m.status === 'Active').map((m) => [m.uid, m]));
  const now = new Date().toISOString();

  const items: ExamScheduleItem[] = classIds.map((classId) => {
    const ov = perClassOverrides[classId] ?? {};
    const invMember = ov.invigilatorUid ? memberByUid.get(ov.invigilatorUid) : undefined;
    return {
      id: makeId('exs'),
      schoolId: dataset.school.id,
      sessionId: dataset.school.activeSessionId,
      termId: dataset.school.activeTermId,
      classId,
      subjectId,
      examDate,
      startTime,
      endTime,
      venue: (ov.venue ?? sharedVenue).trim(),
      invigilatorUid: invMember?.uid,
      invigilatorName: invMember?.displayName ?? '',
      examGroupId,
      createdBy: actorName,
      createdAt: now,
    };
  });

  const conflicts = detectExamScheduleConflicts({
    existing: dataset.examSchedules,
    proposed: items,
    dataset,
  });

  return {
    items,
    conflicts,
    errorCount: conflicts.filter((c) => c.severity === 'error').length,
    warningCount: conflicts.filter((c) => c.severity === 'warning').length,
  };
}
