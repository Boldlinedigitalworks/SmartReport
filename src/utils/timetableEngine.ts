import type {
  SchoolClass,
  SchoolDataset,
  SchoolMember,
  Subject,
  TimetableBreakRule,
  TimetableConfig,
  TimetableConflict,
  TimetableDaySchedule,
  TimetableEntry,
  TimetablePeriodSlot,
  TimetableRecord,
  TimetableStatus,
  TimetableWeekday,
} from '../types/smartreport';
import { formatClassFullLabel } from './academicEngine';

export const ALL_WEEKDAYS: TimetableWeekday[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTimeString(value: string): boolean {
  return TIME_RE.test((value ?? '').trim());
}

export function parseTimeToMinutes(value: string): number {
  const m = (value ?? '').trim().match(TIME_RE);
  if (!m) return NaN;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function rangesOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function buildDayScheduleSlots(params: {
  day: TimetableWeekday;
  openingTime: string;
  teachingPeriods: number;
  periodDurationMinutes: number;
  breakRules: TimetableBreakRule[];
}): TimetableDaySchedule {
  const { day, openingTime, teachingPeriods, periodDurationMinutes, breakRules } = params;
  const startMin = parseTimeToMinutes(openingTime);
  const safeStart = Number.isFinite(startMin) ? startMin : 8 * 60;
  const safeDuration = Math.max(15, Math.min(180, Math.round(periodDurationMinutes || 40)));
  const safeCount = Math.max(1, Math.min(16, Math.round(teachingPeriods || 1)));

  const sortedBreaks = [...breakRules].sort((a, b) => a.afterPeriod - b.afterPeriod);
  const slots: TimetablePeriodSlot[] = [];
  let cursor = safeStart;

  for (let p = 1; p <= safeCount; p += 1) {
    const pStart = cursor;
    const pEnd = pStart + safeDuration;
    slots.push({
      id: `${day.toLowerCase()}_p${p}`,
      periodNumber: p,
      label: String(p),
      startTime: minutesToTime(pStart),
      endTime: minutesToTime(pEnd),
      durationMinutes: safeDuration,
      isBreak: false,
    });
    cursor = pEnd;

    const breaksAfter = sortedBreaks.filter((b) => b.afterPeriod === p);
    for (const br of breaksAfter) {
      const brDur = Math.max(
        5,
        Math.min(
          180,
          Number.isFinite(br.durationMinutes) && br.durationMinutes > 0
            ? Math.round(br.durationMinutes)
            : Number.isFinite(parseTimeToMinutes(br.endTime) - parseTimeToMinutes(br.startTime)) &&
              parseTimeToMinutes(br.endTime) > parseTimeToMinutes(br.startTime)
            ? parseTimeToMinutes(br.endTime) - parseTimeToMinutes(br.startTime)
            : 25
        )
      );
      const bStart = cursor;
      const bEnd = bStart + brDur;
      slots.push({
        id: `${day.toLowerCase()}_brk_${br.id}`,
        periodNumber: 0,
        label: br.name || 'Break',
        startTime: minutesToTime(bStart),
        endTime: minutesToTime(bEnd),
        durationMinutes: brDur,
        isBreak: true,
        breakName: br.name || 'Break',
      });
      cursor = bEnd;
    }
  }

  return {
    day,
    teachingPeriods: safeCount,
    openingTime: minutesToTime(safeStart),
    closingTime: minutesToTime(cursor),
    slots,
    useCustom: false,
  };
}

export function buildDefaultTimetableConfig(params: {
  id: string;
  schoolId: string;
  sessionId: string;
  termId: string;
  actorUid: string;
  actorName: string;
  nowIso?: string;
}): TimetableConfig {
  const now = params.nowIso ?? new Date().toISOString();
  const workingDays: TimetableWeekday[] = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
  ];
  const breakRules: TimetableBreakRule[] = [
    {
      id: 'brk_main',
      name: 'BREAK',
      afterPeriod: 4,
      startTime: '10:40',
      endTime: '11:00',
      durationMinutes: 20,
    },
  ];
  const dailySchedules = workingDays.map((day) =>
    buildDayScheduleSlots({
      day,
      openingTime: '08:00',
      teachingPeriods: day === 'Friday' ? 6 : 8,
      periodDurationMinutes: 40,
      breakRules,
    })
  );
  const maxClosing = dailySchedules.reduce(
    (max, d) => (d.closingTime > max ? d.closingTime : max),
    '13:40'
  );

  return {
    id: params.id,
    schoolId: params.schoolId,
    sessionId: params.sessionId,
    termId: params.termId,
    name: 'General School Timetable',
    educationAuthorityHeading: '',
    schoolOpeningTime: '08:00',
    schoolClosingTime: maxClosing,
    periodDurationMinutes: 40,
    teachingPeriodsPerDay: 8,
    workingDays,
    breakRules,
    dailySchedules,
    applicableDepartmentIds: [],
    applicableClassIds: [],
    maxPeriodsPerSubjectPerWeek: 4,
    createdAt: now,
    updatedAt: now,
    updatedByUid: params.actorUid,
    updatedByName: params.actorName,
  };
}

export function getDaySchedule(
  config: TimetableConfig,
  day: TimetableWeekday
): TimetableDaySchedule | undefined {
  return config.dailySchedules.find((d) => d.day === day);
}

export function getTeachingSlotsForDay(
  config: TimetableConfig,
  day: TimetableWeekday
): TimetablePeriodSlot[] {
  const sched = getDaySchedule(config, day);
  if (!sched) return [];
  return sched.slots
    .filter((s) => !s.isBreak)
    .sort((a, b) => a.periodNumber - b.periodNumber);
}

export function getEntryDurationPeriods(entry: Pick<TimetableEntry, 'periodNumber' | 'durationPeriods' | 'endPeriodNumber'>): 1 | 2 {
  if (entry.durationPeriods === 2) return 2;
  if (typeof entry.endPeriodNumber === 'number' && entry.endPeriodNumber === entry.periodNumber + 1) {
    return 2;
  }
  return 1;
}

export function getEntryOccupiedPeriods(entry: Pick<TimetableEntry, 'periodNumber' | 'durationPeriods' | 'endPeriodNumber'>): number[] {
  return getEntryDurationPeriods(entry) === 2
    ? [entry.periodNumber, entry.periodNumber + 1]
    : [entry.periodNumber];
}

export function formatPeriodSpanLabel(entry: Pick<TimetableEntry, 'periodNumber' | 'durationPeriods' | 'endPeriodNumber'>): string {
  return getEntryDurationPeriods(entry) === 2
    ? `P${entry.periodNumber}–${entry.periodNumber + 1}`
    : `P${entry.periodNumber}`;
}

export function validateDoublePeriodPlacement(params: {
  config: TimetableConfig;
  day: TimetableWeekday;
  startPeriod: number;
}): {
  ok: boolean;
  startSlot?: TimetablePeriodSlot;
  endSlot?: TimetablePeriodSlot;
  reason?: string;
} {
  const { config, day, startPeriod } = params;
  const daySched = getDaySchedule(config, day);
  if (!daySched) {
    return { ok: false, reason: `${day} is not configured in the school timetable.` };
  }
  const startIdx = daySched.slots.findIndex((s) => !s.isBreak && s.periodNumber === startPeriod);
  if (startIdx < 0) {
    return { ok: false, reason: `Period ${startPeriod} does not exist on ${day}.` };
  }
  const endIdx = daySched.slots.findIndex((s) => !s.isBreak && s.periodNumber === startPeriod + 1);
  if (endIdx < 0) {
    return {
      ok: false,
      startSlot: daySched.slots[startIdx],
      reason: `Cannot schedule a double period starting at Period ${startPeriod} on ${day} because Period ${startPeriod + 1} does not exist.`,
    };
  }
  const hasBreakBetween = daySched.slots.slice(startIdx + 1, endIdx).some((s) => s.isBreak);
  if (hasBreakBetween) {
    const brk = daySched.slots.slice(startIdx + 1, endIdx).find((s) => s.isBreak);
    return {
      ok: false,
      startSlot: daySched.slots[startIdx],
      reason: `Cannot span a double period across break "${brk?.breakName || 'Break'}" between Period ${startPeriod} and Period ${startPeriod + 1} on ${day}.`,
    };
  }
  return {
    ok: true,
    startSlot: daySched.slots[startIdx],
    endSlot: daySched.slots[endIdx],
  };
}

export function getApplicableClassesForConfig(
  classes: SchoolClass[],
  config: TimetableConfig
): SchoolClass[] {
  return classes.filter((cls) => {
    if (cls.isActive === false) return false;
    if (config.applicableClassIds.length > 0 && !config.applicableClassIds.includes(cls.id)) {
      return false;
    }
    if (
      config.applicableDepartmentIds.length > 0 &&
      (!cls.departmentId || !config.applicableDepartmentIds.includes(cls.departmentId))
    ) {
      return false;
    }
    return true;
  });
}

export interface AuthoritativeAllocation {
  classId: string;
  subjectId: string;
  classLabel: string;
  subjectLabel: string;
  teacherUid: string;
  teacherName: string;
  hasActiveTeacher: boolean;
}

export function getActiveTeachersForClassSubject(
  dataset: Pick<SchoolDataset, 'members' | 'subjectAssignments'>,
  classId: string,
  subjectId: string
): SchoolMember[] {
  const activeMembersById = new Map(
    dataset.members.filter((m) => m.status === 'Active').map((m) => [m.uid, m])
  );
  const explicit = dataset.subjectAssignments.filter(
    (a) => a.classId === classId && a.subjectId === subjectId && a.isActive
  );
  if (explicit.length > 0) {
    return explicit
      .map((a) => activeMembersById.get(a.teacherUid))
      .filter((m): m is SchoolMember => Boolean(m));
  }
  // Respect explicit revocations: if an explicit revoked record exists for a teacher, exclude them.
  const revokedUids = new Set(
    dataset.subjectAssignments
      .filter((a) => a.classId === classId && a.subjectId === subjectId && !a.isActive)
      .map((a) => a.teacherUid)
  );
  return dataset.members.filter(
    (m) =>
      m.status === 'Active' &&
      !revokedUids.has(m.uid) &&
      m.assignedSubjectAssignments.some(
        (asg) => asg.classId === classId && asg.subjectId === subjectId
      )
  );
}

export function getAuthoritativeAllocations(
  dataset: Pick<SchoolDataset, 'classes' | 'subjects' | 'members' | 'subjectAssignments'>,
  config: TimetableConfig
): AuthoritativeAllocation[] {
  const activeSubjectsById = new Map<string, Subject>(
    dataset.subjects.filter((s) => s.isActive !== false).map((s) => [s.id, s])
  );
  const applicableClasses = getApplicableClassesForConfig(dataset.classes, config);
  const allocations: AuthoritativeAllocation[] = [];

  for (const cls of applicableClasses) {
    const classLabel = formatClassFullLabel(cls.name, cls.arm, cls.departmentCode);
    for (const subjectId of cls.subjectIds ?? []) {
      const sub = activeSubjectsById.get(subjectId);
      if (!sub) continue;
      const teachers = getActiveTeachersForClassSubject(dataset, cls.id, subjectId);
      if (teachers.length === 0) {
        allocations.push({
          classId: cls.id,
          subjectId,
          classLabel,
          subjectLabel: `${sub.code} | ${sub.name}`,
          teacherUid: '',
          teacherName: 'Unassigned',
          hasActiveTeacher: false,
        });
      } else {
        // Use the primary active assigned teacher for scheduling
        const primary = teachers[0];
        allocations.push({
          classId: cls.id,
          subjectId,
          classLabel,
          subjectLabel: `${sub.code} | ${sub.name}`,
          teacherUid: primary.uid,
          teacherName: primary.displayName,
          hasActiveTeacher: true,
        });
      }
    }
  }
  return allocations;
}

export function validateTimetable(params: {
  dataset: Pick<SchoolDataset, 'classes' | 'subjects' | 'members' | 'subjectAssignments'>;
  config: TimetableConfig;
  entries: TimetableEntry[];
}): { conflicts: TimetableConflict[]; errorCount: number; warningCount: number } {
  const { dataset, config, entries } = params;
  const conflicts: TimetableConflict[] = [];
  const classMap = new Map(dataset.classes.map((c) => [c.id, c]));
  const subjectMap = new Map(dataset.subjects.map((s) => [s.id, s]));
  const memberMap = new Map(dataset.members.map((m) => [m.uid, m]));
  const workingDaySet = new Set(config.workingDays);

  const labelClass = (id: string) => {
    const c = classMap.get(id);
    return c ? formatClassFullLabel(c.name, c.arm, c.departmentCode) : id;
  };
  const labelSubject = (id: string) => {
    const s = subjectMap.get(id);
    return s ? `${s.code} | ${s.name}` : id;
  };
  const labelTeacher = (uid: string, fallback?: string) =>
    memberMap.get(uid)?.displayName ?? fallback ?? uid;

  // 1. Validate configured period times & overlaps per working day
  for (const day of config.workingDays) {
    const sched = getDaySchedule(config, day);
    if (!sched) continue;
    const sorted = [...sched.slots].sort(
      (a, b) => parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime)
    );
    for (let i = 0; i < sorted.length; i += 1) {
      const slot = sorted[i];
      const sMin = parseTimeToMinutes(slot.startTime);
      const eMin = parseTimeToMinutes(slot.endTime);
      if (!isValidTimeString(slot.startTime) || !isValidTimeString(slot.endTime) || eMin <= sMin) {
        conflicts.push({
          id: `cf_time_${day}_${slot.id}`,
          code: 'INVALID_PERIOD_TIME',
          severity: 'error',
          day,
          periodNumber: slot.periodNumber || undefined,
          message: `Invalid time range on ${day} (${slot.isBreak ? slot.breakName || 'Break' : `Period ${slot.periodNumber}`}): ${slot.startTime}–${slot.endTime}.`,
        });
        continue;
      }
      if (i > 0) {
        const prev = sorted[i - 1];
        const prevEnd = parseTimeToMinutes(prev.endTime);
        if (Number.isFinite(prevEnd) && sMin < prevEnd) {
          conflicts.push({
            id: `cf_overlap_${day}_${slot.id}`,
            code: 'INVALID_PERIOD_TIME',
            severity: 'error',
            day,
            periodNumber: slot.periodNumber || undefined,
            message: `Overlapping schedule slots on ${day}: ${prev.isBreak ? prev.breakName || 'Break' : `Period ${prev.periodNumber}`} (${prev.startTime}–${prev.endTime}) overlaps ${slot.isBreak ? slot.breakName || 'Break' : `Period ${slot.periodNumber}`} (${slot.startTime}–${slot.endTime}).`,
          });
        }
      }
    }
  }

  // 2. Validate every lesson entry
  const teacherSlotMap = new Map<string, TimetableEntry[]>();
  const classSlotMap = new Map<string, TimetableEntry[]>();
  const scheduledClassSubjectCounts = new Map<string, number>();

  for (const entry of entries) {
    const cLabel = labelClass(entry.classId);
    const sLabel = labelSubject(entry.subjectId);
    const tLabel = labelTeacher(entry.teacherUid, entry.teacherName);

    const sMin = parseTimeToMinutes(entry.startTime);
    const eMin = parseTimeToMinutes(entry.endTime);

    // Check working day
    if (!workingDaySet.has(entry.day)) {
      conflicts.push({
        id: `cf_day_${entry.id}`,
        code: 'OUTSIDE_WORKING_HOURS',
        severity: 'error',
        day: entry.day,
        periodNumber: entry.periodNumber,
        classId: entry.classId,
        subjectId: entry.subjectId,
        teacherUid: entry.teacherUid,
        message: `${cLabel} — ${sLabel} is scheduled on ${entry.day}, which is not a configured school working day.`,
      });
    }

    // Check valid time & configured day bounds / break overlap
    const daySched = getDaySchedule(config, entry.day);
    if (!Number.isFinite(sMin) || !Number.isFinite(eMin) || eMin <= sMin) {
      conflicts.push({
        id: `cf_etime_${entry.id}`,
        code: 'INVALID_PERIOD_TIME',
        severity: 'error',
        day: entry.day,
        periodNumber: entry.periodNumber,
        classId: entry.classId,
        subjectId: entry.subjectId,
        teacherUid: entry.teacherUid,
        message: `Invalid lesson time for ${cLabel} — ${sLabel} on ${entry.day} Period ${entry.periodNumber} (${entry.startTime}–${entry.endTime}).`,
      });
    } else if (daySched) {
      const openMin = parseTimeToMinutes(daySched.openingTime);
      const closeMin = parseTimeToMinutes(daySched.closingTime);
      if (sMin < openMin || eMin > closeMin) {
        conflicts.push({
          id: `cf_hours_${entry.id}`,
          code: 'OUTSIDE_WORKING_HOURS',
          severity: 'error',
          day: entry.day,
          periodNumber: entry.periodNumber,
          classId: entry.classId,
          subjectId: entry.subjectId,
          teacherUid: entry.teacherUid,
          message: `${cLabel} — ${sLabel} on ${entry.day} Period ${entry.periodNumber} (${entry.startTime}–${entry.endTime}) falls outside configured school hours (${daySched.openingTime}–${daySched.closingTime}).`,
        });
      }
      const hitBreak = daySched.slots.find(
        (sl) =>
          sl.isBreak &&
          rangesOverlap(sMin, eMin, parseTimeToMinutes(sl.startTime), parseTimeToMinutes(sl.endTime))
      );
      if (hitBreak) {
        conflicts.push({
          id: `cf_brk_${entry.id}`,
          code: 'LESSON_IN_BREAK',
          severity: 'error',
          day: entry.day,
          periodNumber: entry.periodNumber,
          classId: entry.classId,
          subjectId: entry.subjectId,
          teacherUid: entry.teacherUid,
          message: `${cLabel} — ${sLabel} on ${entry.day} Period ${entry.periodNumber} overlaps configured break "${hitBreak.breakName || 'Break'}" (${hitBreak.startTime}–${hitBreak.endTime}).`,
        });
      }
    }

    // Check class-subject approval in Class Subject Setup
    const cls = classMap.get(entry.classId);
    const sub = subjectMap.get(entry.subjectId);
    if (!cls || cls.isActive === false || !sub || sub.isActive === false || !cls.subjectIds.includes(entry.subjectId)) {
      conflicts.push({
        id: `cf_sub_${entry.id}`,
        code: 'UNAPPROVED_SUBJECT',
        severity: 'error',
        day: entry.day,
        periodNumber: entry.periodNumber,
        classId: entry.classId,
        subjectId: entry.subjectId,
        teacherUid: entry.teacherUid,
        message: `${sLabel} is not approved for ${cLabel} in Class Subject Setup (${entry.day}, Period ${entry.periodNumber}).`,
      });
    }

    // Check teacher authorization & active status
    const authorizedTeachers = getActiveTeachersForClassSubject(
      dataset,
      entry.classId,
      entry.subjectId
    );
    const isAuthorized = authorizedTeachers.some((t) => t.uid === entry.teacherUid);
    if (!entry.teacherUid || !isAuthorized) {
      conflicts.push({
        id: `cf_auth_${entry.id}`,
        code: 'UNAUTHORIZED_TEACHER',
        severity: 'error',
        day: entry.day,
        periodNumber: entry.periodNumber,
        classId: entry.classId,
        subjectId: entry.subjectId,
        teacherUid: entry.teacherUid,
        message: `${tLabel} is not currently authorized as an active Subject Teacher for ${sLabel} in ${cLabel} (${entry.day}, Period ${entry.periodNumber}).`,
      });
    }

    // Check double-period structural validity (must have consecutive period with no break between)
    const entryDuration = getEntryDurationPeriods(entry);
    if (entryDuration === 2) {
      const dblCheck = validateDoublePeriodPlacement({
        config,
        day: entry.day,
        startPeriod: entry.periodNumber,
      });
      if (!dblCheck.ok) {
        conflicts.push({
          id: `cf_dblslot_${entry.id}`,
          code: dblCheck.reason?.includes('break') ? 'LESSON_IN_BREAK' : 'INVALID_PERIOD_TIME',
          severity: 'error',
          day: entry.day,
          periodNumber: entry.periodNumber,
          classId: entry.classId,
          subjectId: entry.subjectId,
          teacherUid: entry.teacherUid,
          message: `${cLabel} — ${sLabel} (${formatPeriodSpanLabel(entry)}): ${dblCheck.reason}`,
        });
      }
    }

    // Accumulate collision buckets across every occupied period (handles single and double periods)
    const occupiedPeriods = getEntryOccupiedPeriods(entry);
    for (const occPeriod of occupiedPeriods) {
      if (entry.teacherUid) {
        const tk = `${entry.teacherUid}__${entry.day}__${occPeriod}`;
        const bucket = teacherSlotMap.get(tk) ?? [];
        bucket.push(entry);
        teacherSlotMap.set(tk, bucket);
      }
      const ck = `${entry.classId}__${entry.day}__${occPeriod}`;
      const cBucket = classSlotMap.get(ck) ?? [];
      cBucket.push(entry);
      classSlotMap.set(ck, cBucket);
    }

    const pairKey = `${entry.classId}__${entry.subjectId}`;
    scheduledClassSubjectCounts.set(pairKey, (scheduledClassSubjectCounts.get(pairKey) ?? 0) + entryDuration);
  }

  // 3. Teacher double-booking
  for (const [key, bucket] of teacherSlotMap) {
    if (bucket.length > 1) {
      const first = bucket[0];
      const [, dayStr, periodStr] = key.split('__');
      const conflictPeriod = Number(periodStr) || first.periodNumber;
      const classesList = bucket.map((b) => labelClass(b.classId)).join(' and ');
      conflicts.push({
        id: `cf_tdbl_${first.teacherUid}_${dayStr}_${conflictPeriod}`,
        code: 'TEACHER_DOUBLE_BOOKED',
        severity: 'error',
        day: (dayStr as TimetableWeekday) || first.day,
        periodNumber: conflictPeriod,
        teacherUid: first.teacherUid,
        message: `${labelTeacher(first.teacherUid, first.teacherName)} is double-booked on ${dayStr} Period ${conflictPeriod} across ${classesList}.`,
      });
    }
  }

  // 4. Class double-booking
  for (const [key, bucket] of classSlotMap) {
    if (bucket.length > 1) {
      const first = bucket[0];
      const [, dayStr, periodStr] = key.split('__');
      const conflictPeriod = Number(periodStr) || first.periodNumber;
      const subjectsList = bucket.map((b) => labelSubject(b.subjectId)).join(' and ');
      conflicts.push({
        id: `cf_cdbl_${first.classId}_${dayStr}_${conflictPeriod}`,
        code: 'CLASS_DOUBLE_BOOKED',
        severity: 'error',
        day: (dayStr as TimetableWeekday) || first.day,
        periodNumber: conflictPeriod,
        classId: first.classId,
        message: `${labelClass(first.classId)} has overlapping subjects scheduled on ${dayStr} Period ${conflictPeriod}: ${subjectsList}.`,
      });
    }
  }

  // 5. Missing teacher allocations & unscheduled linked class subjects
  const allocations = getAuthoritativeAllocations(dataset, config);
  for (const alloc of allocations) {
    if (!alloc.hasActiveTeacher) {
      conflicts.push({
        id: `cf_miss_${alloc.classId}_${alloc.subjectId}`,
        code: 'MISSING_TEACHER_ALLOCATION',
        severity: 'warning',
        classId: alloc.classId,
        subjectId: alloc.subjectId,
        message: `No active Subject Teacher assigned to ${alloc.subjectLabel} for ${alloc.classLabel}.`,
      });
      continue;
    }
    const count = scheduledClassSubjectCounts.get(`${alloc.classId}__${alloc.subjectId}`) ?? 0;
    if (count === 0) {
      conflicts.push({
        id: `cf_unsch_${alloc.classId}_${alloc.subjectId}`,
        code: 'UNSCHEDULED_SUBJECT',
        severity: 'warning',
        classId: alloc.classId,
        subjectId: alloc.subjectId,
        teacherUid: alloc.teacherUid,
        message: `${alloc.subjectLabel} in ${alloc.classLabel} (${alloc.teacherName}) is linked in Class Subject Setup but has no scheduled periods yet.`,
      });
    }
  }

  const errorCount = conflicts.filter((c) => c.severity === 'error').length;
  const warningCount = conflicts.filter((c) => c.severity === 'warning').length;
  return { conflicts, errorCount, warningCount };
}

export function generateTimetableEntries(params: {
  dataset: Pick<SchoolDataset, 'classes' | 'subjects' | 'members' | 'subjectAssignments'>;
  config: TimetableConfig;
  preservedEntries?: TimetableEntry[];
  makeId?: (prefix: string) => string;
}): TimetableEntry[] {
  const { dataset, config, preservedEntries = [] } = params;
  let seq = 0;
  const idGen =
    params.makeId ??
    ((prefix: string) => {
      seq += 1;
      return `${prefix}_${seq}_${Date.now().toString(36)}`;
    });

  const allocations = getAuthoritativeAllocations(dataset, config).filter(
    (a) => a.hasActiveTeacher
  );
  const allocByKey = new Map(
    allocations.map((a) => [`${a.classId}__${a.subjectId}`, a])
  );

  const classBusy = new Set<string>();
  const teacherBusy = new Set<string>();
  const subjectWeeklyCount = new Map<string, number>();
  const subjectDayCount = new Map<string, number>();
  const placed: TimetableEntry[] = [];

  // Preserve valid manual/existing allocations first without duplicating slots or exceeding authority
  for (const entry of preservedEntries) {
    const alloc = allocByKey.get(`${entry.classId}__${entry.subjectId}`);
    if (!alloc || alloc.teacherUid !== entry.teacherUid) continue;
    const dur = getEntryDurationPeriods(entry);
    if (dur === 2) {
      const dbl = validateDoublePeriodPlacement({
        config,
        day: entry.day,
        startPeriod: entry.periodNumber,
      });
      if (!dbl.ok || !dbl.startSlot || !dbl.endSlot) continue;
      const ck1 = `${entry.classId}__${entry.day}__${dbl.startSlot.periodNumber}`;
      const ck2 = `${entry.classId}__${entry.day}__${dbl.endSlot.periodNumber}`;
      const tk1 = `${entry.teacherUid}__${entry.day}__${dbl.startSlot.periodNumber}`;
      const tk2 = `${entry.teacherUid}__${entry.day}__${dbl.endSlot.periodNumber}`;
      if (classBusy.has(ck1) || classBusy.has(ck2) || teacherBusy.has(tk1) || teacherBusy.has(tk2)) continue;
      classBusy.add(ck1);
      classBusy.add(ck2);
      teacherBusy.add(tk1);
      teacherBusy.add(tk2);
      const pairKey = `${entry.classId}__${entry.subjectId}`;
      subjectWeeklyCount.set(pairKey, (subjectWeeklyCount.get(pairKey) ?? 0) + 2);
      const sdKey = `${pairKey}__${entry.day}`;
      subjectDayCount.set(sdKey, (subjectDayCount.get(sdKey) ?? 0) + 2);
      placed.push({
        ...entry,
        startTime: dbl.startSlot.startTime,
        endTime: dbl.endSlot.endTime,
        durationPeriods: 2,
        endPeriodNumber: dbl.endSlot.periodNumber,
      });
      continue;
    }
    const validSlots = getTeachingSlotsForDay(config, entry.day);
    const matchingSlot = validSlots.find((s) => s.periodNumber === entry.periodNumber);
    if (!matchingSlot) continue;
    const ck = `${entry.classId}__${entry.day}__${entry.periodNumber}`;
    const tk = `${entry.teacherUid}__${entry.day}__${entry.periodNumber}`;
    if (classBusy.has(ck) || teacherBusy.has(tk)) continue;
    classBusy.add(ck);
    teacherBusy.add(tk);
    const pairKey = `${entry.classId}__${entry.subjectId}`;
    subjectWeeklyCount.set(pairKey, (subjectWeeklyCount.get(pairKey) ?? 0) + 1);
    const sdKey = `${pairKey}__${entry.day}`;
    subjectDayCount.set(sdKey, (subjectDayCount.get(sdKey) ?? 0) + 1);
    placed.push({
      ...entry,
      startTime: matchingSlot.startTime,
      endTime: matchingSlot.endTime,
      durationPeriods: 1,
    });
  }

  // Group allocations by class
  const allocsByClass = new Map<string, AuthoritativeAllocation[]>();
  for (const alloc of allocations) {
    const list = allocsByClass.get(alloc.classId) ?? [];
    list.push(alloc);
    allocsByClass.set(alloc.classId, list);
  }

  const maxPerSubject = Math.max(1, config.maxPeriodsPerSubjectPerWeek ?? 4);

  // Fill slots class-by-class, day-by-day, balancing weekly counts and preferring subjects not yet on that day
  for (const [classId, classAllocs] of allocsByClass) {
    if (classAllocs.length === 0) continue;
    for (const day of config.workingDays) {
      const slots = getTeachingSlotsForDay(config, day);
      for (const slot of slots) {
        const ck = `${classId}__${day}__${slot.periodNumber}`;
        if (classBusy.has(ck)) continue;

        // Pick best eligible allocation: fewest weekly periods first, avoid duplicate same day if possible
        const candidates = classAllocs
          .filter((a) => !teacherBusy.has(`${a.teacherUid}__${day}__${slot.periodNumber}`))
          .filter((a) => (subjectWeeklyCount.get(`${a.classId}__${a.subjectId}`) ?? 0) < maxPerSubject)
          .sort((a, b) => {
            const pa = `${a.classId}__${a.subjectId}`;
            const pb = `${b.classId}__${b.subjectId}`;
            const da = subjectDayCount.get(`${pa}__${day}`) ?? 0;
            const db = subjectDayCount.get(`${pb}__${day}`) ?? 0;
            if (da !== db) return da - db;
            const wa = subjectWeeklyCount.get(pa) ?? 0;
            const wb = subjectWeeklyCount.get(pb) ?? 0;
            if (wa !== wb) return wa - wb;
            return a.subjectLabel.localeCompare(b.subjectLabel);
          });

        if (candidates.length === 0) continue;
        const chosen = candidates[0];
        const pairKey = `${chosen.classId}__${chosen.subjectId}`;
        const sdKey = `${pairKey}__${day}`;

        classBusy.add(ck);
        teacherBusy.add(`${chosen.teacherUid}__${day}__${slot.periodNumber}`);
        subjectWeeklyCount.set(pairKey, (subjectWeeklyCount.get(pairKey) ?? 0) + 1);
        subjectDayCount.set(sdKey, (subjectDayCount.get(sdKey) ?? 0) + 1);

        placed.push({
          id: idGen('tte'),
          classId: chosen.classId,
          subjectId: chosen.subjectId,
          teacherUid: chosen.teacherUid,
          teacherName: chosen.teacherName,
          day,
          periodNumber: slot.periodNumber,
          startTime: slot.startTime,
          endTime: slot.endTime,
          isManualAdjustment: false,
        });
      }
    }
  }

  // Second pass: ensure any still-unscheduled subject with an active teacher gets at least 1 slot if any free slot exists
  for (const alloc of allocations) {
    const pairKey = `${alloc.classId}__${alloc.subjectId}`;
    if ((subjectWeeklyCount.get(pairKey) ?? 0) > 0) continue;
    outer: for (const day of config.workingDays) {
      for (const slot of getTeachingSlotsForDay(config, day)) {
        const ck = `${alloc.classId}__${day}__${slot.periodNumber}`;
        const tk = `${alloc.teacherUid}__${day}__${slot.periodNumber}`;
        if (!classBusy.has(ck) && !teacherBusy.has(tk)) {
          classBusy.add(ck);
          teacherBusy.add(tk);
          subjectWeeklyCount.set(pairKey, 1);
          placed.push({
            id: idGen('tte'),
            classId: alloc.classId,
            subjectId: alloc.subjectId,
            teacherUid: alloc.teacherUid,
            teacherName: alloc.teacherName,
            day,
            periodNumber: slot.periodNumber,
            startTime: slot.startTime,
            endTime: slot.endTime,
            isManualAdjustment: false,
          });
          break outer;
        }
      }
    }
  }

  return placed;
}

export type TimetableViewerAccessMode =
  | 'manage'
  | 'exam_officer'
  | 'class_master'
  | 'subject_teacher'
  | 'oversight';

export function canViewAllTimetables(accessMode: TimetableViewerAccessMode): boolean {
  return accessMode === 'manage' || accessMode === 'oversight';
}

export function getAuthorizedClassMasterIds(
  member: Pick<SchoolMember, 'uid' | 'classMasterClassIds'>,
  classes: SchoolClass[]
): string[] {
  return Array.from(
    new Set([
      ...(member.classMasterClassIds ?? []),
      ...classes.filter((c) => c.classMasterUid === member.uid).map((c) => c.id),
    ])
  );
}

export function getAuthorizedClassesForTimetableViewer(params: {
  accessMode: TimetableViewerAccessMode;
  member: Pick<SchoolMember, 'uid' | 'classMasterClassIds'>;
  classes: SchoolClass[];
}): SchoolClass[] {
  const { accessMode, member, classes } = params;
  const active = classes.filter((c) => c.isActive !== false);
  if (canViewAllTimetables(accessMode)) {
    return active;
  }
  const assignedIds = new Set(getAuthorizedClassMasterIds(member, active));
  return active.filter((c) => assignedIds.has(c.id));
}

export function getAuthorizedTeachersForTimetableViewer(params: {
  accessMode: TimetableViewerAccessMode;
  member: SchoolMember;
  members: SchoolMember[];
}): SchoolMember[] {
  const { accessMode, member, members } = params;
  if (canViewAllTimetables(accessMode)) {
    return members.filter((m) => m.status === 'Active');
  }
  return [member];
}

export function filterTimetableEntriesForViewer(params: {
  entries: TimetableEntry[];
  accessMode: TimetableViewerAccessMode;
  member: Pick<SchoolMember, 'uid' | 'classMasterClassIds'>;
  classes: SchoolClass[];
  viewMode: 'class' | 'personal' | 'master';
  selectedClassId?: string;
  selectedTeacherUid?: string;
}): TimetableEntry[] {
  const { entries, accessMode, member, classes, viewMode, selectedClassId, selectedTeacherUid } =
    params;

  if (canViewAllTimetables(accessMode)) {
    if (viewMode === 'class') {
      return selectedClassId ? entries.filter((e) => e.classId === selectedClassId) : [];
    }
    if (viewMode === 'personal') {
      return selectedTeacherUid ? entries.filter((e) => e.teacherUid === selectedTeacherUid) : [];
    }
    return entries;
  }

  // Every non-Principal staff member (including Exam Officer + Subject Teacher) is strictly scoped:
  // - Personal timetable: ONLY their own periods (never another teacher's UID).
  // - Class (general) timetable: ONLY their assigned Class Master class(es).
  // - Master timetable: denied (returns empty).
  if (viewMode === 'personal') {
    return entries.filter((e) => e.teacherUid === member.uid);
  }
  if (viewMode === 'class') {
    if (!selectedClassId) return [];
    const allowedClassIds = new Set(getAuthorizedClassMasterIds(member, classes));
    if (!allowedClassIds.has(selectedClassId)) return [];
    return entries.filter((e) => e.classId === selectedClassId);
  }
  return [];
}

export function canTransitionTimetableStatus(
  from: TimetableStatus,
  to: TimetableStatus,
  errorCount: number
): { allowed: boolean; reason?: string } {
  if (to === 'Approved' || to === 'Published') {
    if (errorCount > 0) {
      return {
        allowed: false,
        reason: `Cannot ${to === 'Approved' ? 'approve' : 'publish'} timetable with ${errorCount} unresolved conflict(s). Resolve all errors first.`,
      };
    }
  }

  // Shortened 1–2 step publishing workflow: Principal can publish directly from Draft/Generated
  // (or from any legacy intermediate status) once errorCount === 0.
  const allowedTransitions: Record<TimetableStatus, TimetableStatus[]> = {
    Draft: ['Generated', 'Conflict Review', 'Approved', 'Published'],
    Generated: ['Generated', 'Conflict Review', 'Principal Review', 'Approved', 'Published'],
    'Conflict Review': ['Generated', 'Conflict Review', 'Principal Review', 'Approved', 'Published'],
    'Principal Review': ['Conflict Review', 'Generated', 'Approved', 'Published'],
    Approved: ['Conflict Review', 'Published'],
    Published: ['Superseded'],
    Superseded: [],
  };

  if (!allowedTransitions[from]?.includes(to)) {
    return {
      allowed: false,
      reason: `Cannot move timetable from "${from}" to "${to}".`,
    };
  }
  return { allowed: true };
}

export function getPublishedTimetableForTerm(
  timetables: TimetableRecord[],
  sessionId: string,
  termId: string
): TimetableRecord | undefined {
  return timetables
    .filter(
      (t) =>
        t.status === 'Published' &&
        t.isActivePublished &&
        t.sessionId === sessionId &&
        t.termId === termId
    )
    .sort((a, b) => b.versionNumber - a.versionNumber)[0];
}

export function revalidateTimetablesAfterAcademicChange(
  dataset: SchoolDataset,
  reason: string
): { changedTimetables: TimetableRecord[]; impactedCount: number; totalNewErrors: number } {
  const now = new Date().toISOString();
  const changedTimetables: TimetableRecord[] = [];
  let totalNewErrors = 0;

  for (const tt of dataset.timetables) {
    if (tt.status === 'Superseded') continue;
    const validation = validateTimetable({
      dataset,
      config: tt.configSnapshot,
      entries: tt.entries,
    });
    const hadChange =
      validation.errorCount !== tt.errorCount ||
      validation.warningCount !== tt.warningCount ||
      JSON.stringify(validation.conflicts.map((c) => c.message)) !==
        JSON.stringify(tt.conflicts.map((c) => c.message));

    if (hadChange) {
      if (validation.errorCount > 0) totalNewErrors += validation.errorCount;
      changedTimetables.push({
        ...tt,
        conflicts: validation.conflicts,
        errorCount: validation.errorCount,
        warningCount: validation.warningCount,
        needsRevalidation: validation.errorCount > 0 || validation.warningCount > 0,
        revalidationSummary: `${reason} — ${validation.errorCount} error(s), ${validation.warningCount} warning(s) detected.`,
        // Never silently overwrite Published status — keep previously published timetable live until replaced!
        updatedAt: now,
      });
    }
  }

  return {
    changedTimetables,
    impactedCount: changedTimetables.length,
    totalNewErrors,
  };
}

/**
 * Returns the maximum column slots across the configured working days
 * (typically Monday–Thursday) so the printed/preview grid aligns cleanly,
 * plus whether Friday uses a distinct period count/timing schedule.
 */
export function splitStandardAndFridaySchedules(config: TimetableConfig): {
  standardDays: TimetableDaySchedule[];
  fridaySchedule?: TimetableDaySchedule;
} {
  const ordered = config.workingDays
    .map((d) => getDaySchedule(config, d))
    .filter((d): d is TimetableDaySchedule => Boolean(d));

  const friday = ordered.find((d) => d.day === 'Friday');
  const others = ordered.filter((d) => d.day !== 'Friday');

  if (!friday || others.length === 0) {
    return { standardDays: ordered };
  }

  const ref = others[0];
  const fridayDiffers =
    friday.teachingPeriods !== ref.teachingPeriods ||
    friday.openingTime !== ref.openingTime ||
    friday.slots.length !== ref.slots.length ||
    friday.slots.some(
      (s, i) =>
        s.startTime !== ref.slots[i]?.startTime ||
        s.endTime !== ref.slots[i]?.endTime ||
        s.isBreak !== ref.slots[i]?.isBreak
    );

  return fridayDiffers
    ? { standardDays: others, fridaySchedule: friday }
    : { standardDays: ordered };
}
