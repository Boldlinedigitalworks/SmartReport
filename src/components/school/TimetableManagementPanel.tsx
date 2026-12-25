import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Download,
  Edit3,
  History,
  Layers,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Settings2,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  SchoolClass,
  SchoolDataset,
  SchoolMember,
  TimetableBreakRule,
  TimetableConfig,
  TimetableEntry,
  TimetableRecord,
  TimetableStatus,
  TimetableWeekday,
} from '../../types/smartreport';
import { formatClassFullLabel } from '../../utils/academicEngine';
import {
  ALL_WEEKDAYS,
  buildDayScheduleSlots,
  buildDefaultTimetableConfig,
  canTransitionTimetableStatus,
  canViewAllTimetables,
  filterTimetableEntriesForViewer,
  formatPeriodSpanLabel,
  generateTimetableEntries,
  getActiveTeachersForClassSubject,
  getApplicableClassesForConfig,
  getAuthoritativeAllocations,
  getAuthorizedClassesForTimetableViewer,
  getAuthorizedClassMasterIds,
  getAuthorizedTeachersForTimetableViewer,
  getDaySchedule,
  getEntryDurationPeriods,
  getEntryOccupiedPeriods,
  getPublishedTimetableForTerm,
  validateDoublePeriodPlacement,
  validateTimetable,
  type TimetableViewerAccessMode,
} from '../../utils/timetableEngine';
import {
  downloadClassTimetablePdf,
  downloadMasterTimetablePdf,
  downloadPersonalTimetablePdf,
} from '../../utils/pdfTimetable';
import { makeUniqueId } from '../../utils/security';
import { ConfirmDiscardModal } from '../ConfirmDiscardModal';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { ActionNotice } from '../ActionNotice';
import { TimetablePrintSheet } from './TimetablePrintSheet';

export type TimetableAccessMode = TimetableViewerAccessMode;

type PanelTab =
  | 'config'
  | 'generate'
  | 'conflicts'
  | 'class_view'
  | 'teacher_view'
  | 'master_view'
  | 'history';

const WORKFLOW_STEPS: Array<{ status: TimetableStatus; label: string }> = [
  { status: 'Generated', label: '1. Generate & Edit' },
  { status: 'Published', label: '2. Publish Live' },
];

function statusBadgeClass(status: TimetableStatus): string {
  switch (status) {
    case 'Published':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Approved':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'Principal Review':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'Conflict Review':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Generated':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'Superseded':
      return 'bg-slate-100 text-slate-600 border-slate-300';
    default:
      return 'bg-slate-50 text-slate-700 border-slate-200';
  }
}

export function TimetableManagementPanel({
  dataset,
  currentMember,
  accessMode,
  isDualSubjectTeacher,
  onSaveConfig,
  onSaveTimetable,
  onPublishTimetable,
}: {
  dataset: SchoolDataset;
  currentMember: SchoolMember;
  accessMode: TimetableAccessMode;
  isDualSubjectTeacher?: boolean;
  onSaveConfig: (config: TimetableConfig, isNew: boolean) => void;
  onSaveTimetable: (
    record: TimetableRecord,
    actionLabel: string,
    detail?: string,
    notifyRoles?: Array<'principal' | 'exam_officer' | 'class_master' | 'subject_teacher'>
  ) => void;
  onPublishTimetable: (record: TimetableRecord, supersededPrev?: TimetableRecord) => void;
}) {
  const canManage = accessMode === 'manage';
  const canViewAll = canViewAllTimetables(accessMode);

  const activeSessionId = dataset.school.activeSessionId || dataset.sessions[0]?.id || '';
  const activeTermId = dataset.school.activeTermId || dataset.terms[0]?.id || '';
  const [selectedSessionId, setSelectedSessionId] = useState(activeSessionId);
  const [selectedTermId, setSelectedTermId] = useState(activeTermId);

  const sessionObj = dataset.sessions.find((s) => s.id === selectedSessionId);
  const termObj = dataset.terms.find((t) => t.id === selectedTermId);
  const sessionName = sessionObj?.name ?? 'Active Session';
  const termName = termObj?.name ?? 'Active Term';

  const initialClassMasterIds = getAuthorizedClassMasterIds(currentMember, dataset.classes);
  const defaultTab: PanelTab = canManage
    ? 'generate'
    : accessMode === 'oversight'
    ? 'master_view'
    : initialClassMasterIds.length > 0 && (accessMode === 'class_master' || !isDualSubjectTeacher)
    ? 'class_view'
    : 'teacher_view';

  const [tab, setTab] = useState<PanelTab>(defaultTab);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Scoped timetables list
  const visibleTimetables = useMemo(() => {
    const filtered = dataset.timetables.filter(
      (t) =>
        (!selectedSessionId || t.sessionId === selectedSessionId) &&
        (!selectedTermId || t.termId === selectedTermId) &&
        (canManage || accessMode === 'oversight' || t.status === 'Published')
    );
    return filtered.sort((a, b) => b.versionNumber - a.versionNumber);
  }, [dataset.timetables, selectedSessionId, selectedTermId, canManage, accessMode]);

  const activePublished = useMemo(
    () => getPublishedTimetableForTerm(dataset.timetables, selectedSessionId, selectedTermId),
    [dataset.timetables, selectedSessionId, selectedTermId]
  );

  const [selectedRecordId, setSelectedRecordId] = useState<string>('');
  const selectedRecord = useMemo(() => {
    if (selectedRecordId) {
      const found = visibleTimetables.find((t) => t.id === selectedRecordId);
      if (found) return found;
    }
    return canManage ? visibleTimetables[0] ?? activePublished : activePublished ?? visibleTimetables[0];
  }, [selectedRecordId, visibleTimetables, activePublished, canManage]);

  // Config draft state (Principal)
  const storedConfig = useMemo(
    () =>
      dataset.timetableConfigs.find(
        (c) => c.sessionId === selectedSessionId && c.termId === selectedTermId
      ),
    [dataset.timetableConfigs, selectedSessionId, selectedTermId]
  );

  const [configDraft, setConfigDraft] = useState<TimetableConfig | null>(null);
  const [configDirty, setConfigDirty] = useState(false);
  const [separateFriday, setSeparateFriday] = useState(true);
  const [fridayPeriods, setFridayPeriods] = useState(6);
  const [fridayOpeningTime, setFridayOpeningTime] = useState('08:00');

  const effectiveConfig: TimetableConfig = useMemo(() => {
    if (configDraft) return configDraft;
    if (storedConfig) return storedConfig;
    return buildDefaultTimetableConfig({
      id: `ttcfg_${selectedSessionId || 'ses'}_${selectedTermId || 'trm'}`,
      schoolId: dataset.school.id,
      sessionId: selectedSessionId,
      termId: selectedTermId,
      actorUid: currentMember.uid,
      actorName: currentMember.displayName,
    });
  }, [configDraft, storedConfig, selectedSessionId, selectedTermId, dataset.school.id, currentMember]);

  const configGuard = useUnsavedGuard(configDirty);

  const guardTabSwitch = (nextTab: PanelTab) => {
    if (tab === 'config' && configDirty) {
      configGuard.requestClose(() => {
        setConfigDraft(null);
        setConfigDirty(false);
        setTab(nextTab);
      });
      return;
    }
    setTab(nextTab);
  };

  const updateConfigDraft = (patch: Partial<TimetableConfig>) => {
    const base = configDraft ?? { ...effectiveConfig };
    setConfigDraft({ ...base, ...patch });
    setConfigDirty(true);
  };

  const startEditingConfig = () => {
    const base = storedConfig
      ? structuredClone(storedConfig)
      : buildDefaultTimetableConfig({
          id: makeUniqueId('ttcfg'),
          schoolId: dataset.school.id,
          sessionId: selectedSessionId,
          termId: selectedTermId,
          actorUid: currentMember.uid,
          actorName: currentMember.displayName,
        });
    const fri = base.dailySchedules.find((d) => d.day === 'Friday');
    const mon = base.dailySchedules.find((d) => d.day !== 'Friday');
    if (fri && mon) {
      const differs = fri.teachingPeriods !== mon.teachingPeriods || fri.openingTime !== mon.openingTime;
      setSeparateFriday(differs);
      setFridayPeriods(fri.teachingPeriods);
      setFridayOpeningTime(fri.openingTime);
    }
    setConfigDraft(base);
    setConfigDirty(false);
  };

  const handleSaveConfigSubmit = () => {
    const draft = configDraft ?? effectiveConfig;
    if (draft.workingDays.length === 0) {
      setFeedback({ kind: 'err', text: 'Select at least one school working day.' });
      return;
    }
    const dailySchedules = draft.workingDays.map((day) => {
      const isFriCustom = day === 'Friday' && separateFriday;
      return buildDayScheduleSlots({
        day,
        openingTime: isFriCustom ? fridayOpeningTime : draft.schoolOpeningTime,
        teachingPeriods: isFriCustom ? fridayPeriods : draft.teachingPeriodsPerDay,
        periodDurationMinutes: draft.periodDurationMinutes,
        breakRules: draft.breakRules,
      });
    });
    const maxClosing = dailySchedules.reduce(
      (max, d) => (d.closingTime > max ? d.closingTime : max),
      draft.schoolOpeningTime
    );
    const finalized: TimetableConfig = {
      ...draft,
      sessionId: selectedSessionId,
      termId: selectedTermId,
      schoolClosingTime: maxClosing,
      dailySchedules,
      updatedAt: new Date().toISOString(),
      updatedByUid: currentMember.uid,
      updatedByName: currentMember.displayName,
    };
    onSaveConfig(finalized, !storedConfig);
    setConfigDraft(null);
    setConfigDirty(false);
    setFeedback({ kind: 'ok', text: 'Timetable configuration saved.' });
  };

  // Manual slot editing state
  const [editClassId, setEditClassId] = useState<string>('');
  const [editingSlot, setEditingSlot] = useState<{
    classId: string;
    day: TimetableWeekday;
    periodNumber: number;
    startTime: string;
    endTime: string;
    existingEntry?: TimetableEntry;
  } | null>(null);
  const [slotSubjectId, setSlotSubjectId] = useState('');
  const [slotTeacherUid, setSlotTeacherUid] = useState('');
  const [slotDurationPeriods, setSlotDurationPeriods] = useState<1 | 2>(1);

  // Print preview modal
  const [showPrintPreview, setShowPrintPreview] = useState(false);

  // View selectors (strictly scoped by role privacy rules)
  const classMasterIds = useMemo(
    () => getAuthorizedClassMasterIds(currentMember, dataset.classes),
    [currentMember, dataset.classes]
  );

  const selectableClasses = useMemo(
    () =>
      getAuthorizedClassesForTimetableViewer({
        accessMode,
        member: currentMember,
        classes: dataset.classes,
      }),
    [dataset.classes, accessMode, currentMember]
  );

  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const activeClassId =
    selectedClassId && selectableClasses.some((c) => c.id === selectedClassId)
      ? selectedClassId
      : selectableClasses[0]?.id ?? '';
  const activeClassObj = selectableClasses.find((c) => c.id === activeClassId);

  const [selectedTeacherUid, setSelectedTeacherUid] = useState<string>('');
  const activeTeachersList = useMemo(
    () =>
      getAuthorizedTeachersForTimetableViewer({
        accessMode,
        member: currentMember,
        members: dataset.members,
      }),
    [dataset.members, accessMode, currentMember]
  );
  const activeTeacherObj = canViewAll
    ? activeTeachersList.find((m) => m.uid === selectedTeacherUid) ?? activeTeachersList[0]
    : currentMember;

  // Master Timetable Filters
  const [fDept, setFDept] = useState('');
  const [fArm, setFArm] = useState('');
  const [fClass, setFClass] = useState('');
  const [fTeacher, setFTeacher] = useState('');
  const [fSubject, setFSubject] = useState('');
  const [fDay, setFDay] = useState('');

  const filteredMasterClasses = useMemo(
    () =>
      dataset.classes.filter((c) => {
        if (c.isActive === false) return false;
        if (fDept && c.departmentId !== fDept) return false;
        if (fArm && c.arm !== fArm && c.armId !== fArm) return false;
        if (fClass && c.id !== fClass) return false;
        return true;
      }),
    [dataset.classes, fDept, fArm, fClass]
  );

  const filteredMasterEntries = useMemo(() => {
    if (!selectedRecord) return [];
    const allowedClassIds = new Set(filteredMasterClasses.map((c) => c.id));
    return selectedRecord.entries.filter((e) => {
      if (!allowedClassIds.has(e.classId)) return false;
      if (fTeacher && e.teacherUid !== fTeacher) return false;
      if (fSubject && e.subjectId !== fSubject) return false;
      if (fDay && e.day !== fDay) return false;
      return true;
    });
  }, [selectedRecord, filteredMasterClasses, fTeacher, fSubject, fDay]);

  const masterFilterSummary = useMemo(() => {
    const parts: string[] = [];
    if (fDept) parts.push(dataset.departments.find((d) => d.id === fDept)?.code ?? fDept);
    if (fArm) parts.push(fArm);
    if (fClass) {
      const c = dataset.classes.find((x) => x.id === fClass);
      if (c) parts.push(c.code || c.name);
    }
    if (fTeacher) {
      const t = dataset.members.find((x) => x.uid === fTeacher);
      if (t) parts.push(t.displayName);
    }
    if (fSubject) {
      const s = dataset.subjects.find((x) => x.id === fSubject);
      if (s) parts.push(s.code);
    }
    if (fDay) parts.push(fDay);
    return parts.join(' · ') || 'All Active Classes';
  }, [fDept, fArm, fClass, fTeacher, fSubject, fDay, dataset]);

  const authoritativeSummary = useMemo(() => {
    const allocs = getAuthoritativeAllocations(dataset, effectiveConfig);
    return {
      totalClasses: getApplicableClassesForConfig(dataset.classes, effectiveConfig).length,
      totalAllocations: allocs.length,
      assigned: allocs.filter((a) => a.hasActiveTeacher).length,
      unassigned: allocs.filter((a) => !a.hasActiveTeacher).length,
    };
  }, [dataset, effectiveConfig]);

  const subjectMap = useMemo(() => new Map(dataset.subjects.map((s) => [s.id, s])), [dataset.subjects]);
  const classMap = useMemo(() => new Map(dataset.classes.map((c) => [c.id, c])), [dataset.classes]);
  const memberMap = useMemo(() => new Map(dataset.members.map((m) => [m.uid, m])), [dataset.members]);

  // --- Principal Actions ---
  const handleCreateDraftOrGenerate = (preserveExisting: boolean) => {
    if (!canManage) return;
    if (!selectedSessionId || !selectedTermId) {
      setFeedback({ kind: 'err', text: 'Select an active academic session and term first.' });
      return;
    }
    const cfg = storedConfig ?? effectiveConfig;
    const baseEntries =
      preserveExisting && selectedRecord && selectedRecord.status !== 'Published' && selectedRecord.status !== 'Superseded'
        ? selectedRecord.entries
        : [];
    const entries = generateTimetableEntries({
      dataset,
      config: cfg,
      preservedEntries: baseEntries,
      makeId: makeUniqueId,
    });
    const validation = validateTimetable({ dataset, config: cfg, entries });
    const now = new Date().toISOString();

    const canUpdateExisting =
      selectedRecord &&
      selectedRecord.status !== 'Published' &&
      selectedRecord.status !== 'Superseded' &&
      selectedRecord.status !== 'Approved';

    const nextVersion =
      dataset.timetables
        .filter((t) => t.sessionId === selectedSessionId && t.termId === selectedTermId)
        .reduce((max, t) => Math.max(max, t.versionNumber), 0) + 1;

    const record: TimetableRecord = canUpdateExisting
      ? {
          ...selectedRecord,
          configId: cfg.id,
          configSnapshot: structuredClone(cfg),
          entries,
          conflicts: validation.conflicts,
          errorCount: validation.errorCount,
          warningCount: validation.warningCount,
          status: 'Generated',
          needsRevalidation: false,
          revalidationSummary: undefined,
          generatedByUid: currentMember.uid,
          generatedByName: currentMember.displayName,
          generatedAt: now,
          updatedAt: now,
        }
      : {
          id: makeUniqueId('tt'),
          schoolId: dataset.school.id,
          sessionId: selectedSessionId,
          termId: selectedTermId,
          configId: cfg.id,
          versionNumber: nextVersion,
          title: `${termName} Timetable v${nextVersion}`,
          status: 'Generated',
          isActivePublished: false,
          replacesVersionId: activePublished?.id,
          configSnapshot: structuredClone(cfg),
          entries,
          conflicts: validation.conflicts,
          errorCount: validation.errorCount,
          warningCount: validation.warningCount,
          generatedByUid: currentMember.uid,
          generatedByName: currentMember.displayName,
          generatedAt: now,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName,
          createdAt: now,
          updatedAt: now,
        };

    if (!storedConfig) {
      onSaveConfig(cfg, true);
    }
    onSaveTimetable(
      record,
      preserveExisting ? 'Regenerated Missing Timetable Slots' : 'Generated Timetable',
      `${record.title} — ${entries.length} lesson(s), ${validation.errorCount} error(s), ${validation.warningCount} warning(s)`
    );
    setSelectedRecordId(record.id);
    setTab('generate');
    setFeedback({
      kind: validation.errorCount > 0 ? 'err' : 'ok',
      text: `${record.title} generated with ${entries.length} period(s) (${validation.errorCount} error(s), ${validation.warningCount} warning(s)).`,
    });
  };

  const handleCreateNewVersionFromPublished = () => {
    if (!canManage || !selectedRecord) return;
    const now = new Date().toISOString();
    const cfg = storedConfig ?? selectedRecord.configSnapshot;
    const nextVersion =
      dataset.timetables
        .filter((t) => t.sessionId === selectedSessionId && t.termId === selectedTermId)
        .reduce((max, t) => Math.max(max, t.versionNumber), 0) + 1;
    const validation = validateTimetable({
      dataset,
      config: cfg,
      entries: selectedRecord.entries,
    });
    const draft: TimetableRecord = {
      id: makeUniqueId('tt'),
      schoolId: dataset.school.id,
      sessionId: selectedSessionId,
      termId: selectedTermId,
      configId: cfg.id,
      versionNumber: nextVersion,
      title: `${termName} Timetable v${nextVersion}`,
      status: 'Draft',
      isActivePublished: false,
      replacesVersionId: selectedRecord.id,
      configSnapshot: structuredClone(cfg),
      entries: structuredClone(selectedRecord.entries),
      conflicts: validation.conflicts,
      errorCount: validation.errorCount,
      warningCount: validation.warningCount,
      createdByUid: currentMember.uid,
      createdByName: currentMember.displayName,
      createdAt: now,
      updatedAt: now,
    };
    onSaveTimetable(
      draft,
      'Created New Timetable Draft Version',
      `${draft.title} cloned from v${selectedRecord.versionNumber}`
    );
    setSelectedRecordId(draft.id);
    setTab('generate');
    setFeedback({
      kind: 'ok',
      text: `Created editable ${draft.title}. The published timetable stays active until you approve and publish this replacement.`,
    });
  };

  const handleTransitionStatus = (target: TimetableStatus) => {
    if (!canManage || !selectedRecord) return;
    const validation = validateTimetable({
      dataset,
      config: selectedRecord.configSnapshot,
      entries: selectedRecord.entries,
    });
    const check = canTransitionTimetableStatus(selectedRecord.status, target, validation.errorCount);
    if (!check.allowed) {
      setFeedback({ kind: 'err', text: check.reason || 'Transition not permitted.' });
      return;
    }

    const now = new Date().toISOString();
    if (target === 'Published') {
      const published: TimetableRecord = {
        ...selectedRecord,
        conflicts: validation.conflicts,
        errorCount: validation.errorCount,
        warningCount: validation.warningCount,
        status: 'Published',
        isActivePublished: true,
        needsRevalidation: false,
        revalidationSummary: undefined,
        publishedByUid: currentMember.uid,
        publishedByName: currentMember.displayName,
        publishedAt: now,
        updatedAt: now,
      };
      const prevPub = activePublished && activePublished.id !== published.id
        ? {
            ...activePublished,
            status: 'Superseded' as const,
            isActivePublished: false,
            supersededByVersionId: published.id,
            supersededAt: now,
            updatedAt: now,
          }
        : undefined;
      onPublishTimetable(published, prevPub);
      setFeedback({
        kind: 'ok',
        text: `${published.title} is now published${prevPub ? ` (replaced v${prevPub.versionNumber})` : ''}.`,
      });
      return;
    }

    const updated: TimetableRecord = {
      ...selectedRecord,
      conflicts: validation.conflicts,
      errorCount: validation.errorCount,
      warningCount: validation.warningCount,
      status: target,
      ...(target === 'Principal Review' || target === 'Conflict Review'
        ? {
            reviewedByUid: currentMember.uid,
            reviewedByName: currentMember.displayName,
            reviewedAt: now,
          }
        : {}),
      ...(target === 'Approved'
        ? {
            approvedByUid: currentMember.uid,
            approvedByName: currentMember.displayName,
            approvedAt: now,
          }
        : {}),
      updatedAt: now,
    };
    onSaveTimetable(
      updated,
      `Timetable Moved to ${target}`,
      `${updated.title} (${validation.errorCount} error(s), ${validation.warningCount} warning(s))`
    );
    setFeedback({ kind: 'ok', text: `${updated.title} moved to ${target}.` });
  };

  const handleSaveSlotEdit = (clearSlot = false) => {
    if (!canManage || !selectedRecord || !editingSlot) return;
    if (selectedRecord.status === 'Published' || selectedRecord.status === 'Superseded') {
      setFeedback({ kind: 'err', text: 'Published and Superseded versions are read-only. Create a new version to edit.' });
      return;
    }

    let endTime = editingSlot.endTime;
    let endPeriodNumber: number | undefined;
    let targetOccupied = [editingSlot.periodNumber];

    if (!clearSlot) {
      if (!slotSubjectId || !slotTeacherUid) {
        setFeedback({ kind: 'err', text: 'Select both an approved subject and an authorized active teacher.' });
        return;
      }
      if (slotDurationPeriods === 2) {
        const dblCheck = validateDoublePeriodPlacement({
          config: selectedRecord.configSnapshot,
          day: editingSlot.day,
          startPeriod: editingSlot.periodNumber,
        });
        if (!dblCheck.ok || !dblCheck.endSlot) {
          setFeedback({
            kind: 'err',
            text: dblCheck.reason ?? 'A double period cannot be placed in this slot.',
          });
          return;
        }
        endTime = dblCheck.endSlot.endTime;
        endPeriodNumber = dblCheck.endSlot.periodNumber;
        targetOccupied = [editingSlot.periodNumber, dblCheck.endSlot.periodNumber];
      }
    } else if (editingSlot.existingEntry) {
      targetOccupied = getEntryOccupiedPeriods(editingSlot.existingEntry);
    }

    const withoutSlot = selectedRecord.entries.filter((e) => {
      if (e.classId !== editingSlot.classId || e.day !== editingSlot.day) return true;
      if (editingSlot.existingEntry && e.id === editingSlot.existingEntry.id) return false;
      const eOcc = getEntryOccupiedPeriods(e);
      return !eOcc.some((p) => targetOccupied.includes(p));
    });

    let nextEntries = withoutSlot;
    if (!clearSlot) {
      const teacher = memberMap.get(slotTeacherUid);
      const newEntry: TimetableEntry = {
        id: editingSlot.existingEntry?.id ?? makeUniqueId('tte'),
        classId: editingSlot.classId,
        subjectId: slotSubjectId,
        teacherUid: slotTeacherUid,
        teacherName: teacher?.displayName ?? slotTeacherUid,
        day: editingSlot.day,
        periodNumber: editingSlot.periodNumber,
        startTime: editingSlot.startTime,
        endTime,
        durationPeriods: slotDurationPeriods,
        ...(slotDurationPeriods === 2 && endPeriodNumber ? { endPeriodNumber } : {}),
        isManualAdjustment: true,
      };
      nextEntries = [...withoutSlot, newEntry];
    }
    const validation = validateTimetable({
      dataset,
      config: selectedRecord.configSnapshot,
      entries: nextEntries,
    });
    const updated: TimetableRecord = {
      ...selectedRecord,
      entries: nextEntries,
      conflicts: validation.conflicts,
      errorCount: validation.errorCount,
      warningCount: validation.warningCount,
      status: selectedRecord.status === 'Approved' ? 'Conflict Review' : selectedRecord.status,
      updatedAt: new Date().toISOString(),
    };
    const cls = classMap.get(editingSlot.classId);
    const spanText =
      slotDurationPeriods === 2 && !clearSlot
        ? `Periods ${editingSlot.periodNumber}–${editingSlot.periodNumber + 1} (Double)`
        : `Period ${editingSlot.periodNumber}`;
    onSaveTimetable(
      updated,
      clearSlot ? 'Cleared Timetable Slot' : 'Manual Timetable Adjustment',
      `${cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : editingSlot.classId} — ${editingSlot.day} ${spanText}`
    );
    setEditingSlot(null);
    setFeedback({
      kind: validation.errorCount > 0 ? 'err' : 'ok',
      text: clearSlot
        ? 'Period cleared and timetable revalidated.'
        : `${spanText} updated (${validation.errorCount} error(s), ${validation.warningCount} warning(s)).`,
    });
  };

  const hasAssignedClass = classMasterIds.length > 0 && selectableClasses.length > 0;
  const tabs: Array<{ id: PanelTab; label: string; icon: React.ReactNode }> = canManage
    ? [
        { id: 'config', label: 'Configuration', icon: <Settings2 className="w-3.5 h-3.5" /> },
        { id: 'generate', label: 'Generate & Edit', icon: <Sparkles className="w-3.5 h-3.5" /> },
        {
          id: 'conflicts',
          label: `Conflicts (${selectedRecord?.errorCount ?? 0})`,
          icon: <AlertTriangle className="w-3.5 h-3.5" />,
        },
        { id: 'class_view', label: 'Class Timetable', icon: <Layers className="w-3.5 h-3.5" /> },
        { id: 'teacher_view', label: 'Teacher Timetable', icon: <Users className="w-3.5 h-3.5" /> },
        { id: 'master_view', label: 'Master Timetable', icon: <CalendarClock className="w-3.5 h-3.5" /> },
        { id: 'history', label: 'Versions & History', icon: <History className="w-3.5 h-3.5" /> },
      ]
    : accessMode === 'oversight'
    ? [
        { id: 'class_view', label: 'Class Timetable', icon: <Layers className="w-3.5 h-3.5" /> },
        { id: 'teacher_view', label: 'Teacher Timetable', icon: <Users className="w-3.5 h-3.5" /> },
        { id: 'master_view', label: 'Master Timetable', icon: <CalendarClock className="w-3.5 h-3.5" /> },
        { id: 'history', label: 'Versions & History', icon: <History className="w-3.5 h-3.5" /> },
      ]
    : [
        ...(hasAssignedClass
          ? [{ id: 'class_view' as PanelTab, label: 'My Class Timetable', icon: <Layers className="w-3.5 h-3.5" /> }]
          : []),
        ...(isDualSubjectTeacher || !hasAssignedClass
          ? [{ id: 'teacher_view' as PanelTab, label: 'My Timetable', icon: <UserCheck className="w-3.5 h-3.5" /> }]
          : []),
      ];

  const activeTab: PanelTab = tabs.some((t) => t.id === tab) ? tab : tabs[0]?.id ?? 'teacher_view';

  const scopedClassRecord = useMemo(() => {
    if (!selectedRecord || !activeClassObj) return undefined;
    return {
      ...selectedRecord,
      entries: filterTimetableEntriesForViewer({
        entries: selectedRecord.entries,
        accessMode,
        member: currentMember,
        classes: dataset.classes,
        viewMode: 'class',
        selectedClassId: activeClassObj.id,
      }),
    };
  }, [selectedRecord, activeClassObj, accessMode, currentMember, dataset.classes]);

  const scopedPersonalRecord = useMemo(() => {
    if (!selectedRecord || !activeTeacherObj) return undefined;
    return {
      ...selectedRecord,
      entries: filterTimetableEntriesForViewer({
        entries: selectedRecord.entries,
        accessMode,
        member: currentMember,
        classes: dataset.classes,
        viewMode: 'personal',
        selectedTeacherUid: activeTeacherObj.uid,
      }),
    };
  }, [selectedRecord, activeTeacherObj, accessMode, currentMember, dataset.classes]);

  const editableClassId = editClassId || selectableClasses[0]?.id || '';
  const editableClassObj = classMap.get(editableClassId);
  const canEditSelectedRecord =
    canManage &&
    Boolean(selectedRecord) &&
    selectedRecord?.status !== 'Published' &&
    selectedRecord?.status !== 'Superseded';
  const canPublishSelectedRecord =
    canManage &&
    Boolean(selectedRecord) &&
    selectedRecord?.status !== 'Published' &&
    selectedRecord?.status !== 'Superseded';

  const handlePrintNow = () => {
    setShowPrintPreview(true);
    setTimeout(() => window.print(), 180);
  };

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900">
              {canManage
                ? 'Timetable Management'
                : accessMode === 'oversight'
                ? 'Timetable Oversight (Read-Only)'
                : hasAssignedClass
                ? 'My Class & Teaching Timetable'
                : 'My Teaching Timetable'}
            </h2>
            {selectedRecord && (
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 border rounded ${statusBadgeClass(
                  selectedRecord.status
                )}`}
              >
                v{selectedRecord.versionNumber} · {selectedRecord.status}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 mt-1">
            {canManage
              ? 'Generate or adjust the timetable and publish it live in two short steps once there are zero conflicts.'
              : hasAssignedClass
              ? 'Showing only your personal timetable and the general timetable for your assigned class.'
              : 'Showing only your personal published teaching timetable.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedSessionId}
            onChange={(e) => {
              setSelectedSessionId(e.target.value);
              setSelectedRecordId('');
              setConfigDraft(null);
              setConfigDirty(false);
            }}
            className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-slate-800"
          >
            {dataset.sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            value={selectedTermId}
            onChange={(e) => {
              setSelectedTermId(e.target.value);
              setSelectedRecordId('');
              setConfigDraft(null);
              setConfigDirty(false);
            }}
            className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-slate-800"
          >
            {dataset.terms
              .filter((t) => !selectedSessionId || t.sessionId === selectedSessionId)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
          {canManage && visibleTimetables.length > 0 && (
            <select
              value={selectedRecord?.id ?? ''}
              onChange={(e) => setSelectedRecordId(e.target.value)}
              className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-slate-800"
            >
              {visibleTimetables.map((t) => (
                <option key={t.id} value={t.id}>
                  v{t.versionNumber} — {t.status}
                  {t.isActivePublished ? ' (Active)' : ''}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Revalidation Alert Banner (Principal) */}
      {canManage && selectedRecord?.needsRevalidation && (
        <div className="no-print bg-amber-50 border border-amber-200 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          <div className="flex-1">
            <p className="font-semibold">Timetable Requires Revalidation</p>
            <p className="mt-0.5">{selectedRecord.revalidationSummary}</p>
            {selectedRecord.status === 'Published' && (
              <p className="mt-1 text-[11px] text-amber-800">
                This published version remains active for staff until you create, approve, and publish a replacement version.
              </p>
            )}
          </div>
          {selectedRecord.status === 'Published' && (
            <button
              type="button"
              onClick={handleCreateNewVersionFromPublished}
              className="shrink-0 bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold px-3 py-1.5 rounded-lg"
            >
              Create Replacement
            </button>
          )}
        </div>
      )}

      {feedback && (
        <ActionNotice
          message={feedback.text}
          kind={feedback.kind === 'ok' ? 'success' : 'error'}
          duration={feedback.kind === 'ok' ? '4s' : '6s'}
          onDismiss={() => setFeedback(null)}
          className="text-xs rounded-xl"
        />
      )}

      {/* Tabs */}
      <div className="no-print flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => guardTabSwitch(t.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              activeTab === t.id
                ? 'bg-[#0F2A44] text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* ---------------- TAB: CONFIGURATION (Principal) ---------------- */}
      {activeTab === 'config' && canManage && (
        <div className="no-print bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">School Timetable Configuration</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure working days, period durations, breaks, Friday differences, and applicable sections/classes.
              </p>
            </div>
            {!configDraft ? (
              <button
                type="button"
                onClick={startEditingConfig}
                className="inline-flex items-center gap-1.5 bg-[#0F2A44] hover:bg-[#163a5e] text-white text-xs font-semibold px-3.5 py-2 rounded-lg"
              >
                <Edit3 className="w-3.5 h-3.5" />
                {storedConfig ? 'Edit Configuration' : 'Configure Schedule'}
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    configGuard.requestClose(() => {
                      setConfigDraft(null);
                      setConfigDirty(false);
                    });
                  }}
                  className="text-xs font-semibold px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveConfigSubmit}
                  className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold px-3.5 py-2 rounded-lg"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Configuration
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="text-xs font-medium text-slate-700 space-y-1">
              <span>Configuration Title</span>
              <input
                type="text"
                disabled={!configDraft}
                value={effectiveConfig.name}
                onChange={(e) => updateConfigDraft({ name: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs disabled:bg-slate-50"
              />
            </label>
            <label className="text-xs font-medium text-slate-700 space-y-1 md:col-span-2">
              <span>Education Authority Heading (Optional — printed above school name)</span>
              <input
                type="text"
                disabled={!configDraft}
                placeholder="e.g. Ministry of Education, State Government (leave blank if none)"
                value={effectiveConfig.educationAuthorityHeading ?? ''}
                onChange={(e) => updateConfigDraft({ educationAuthorityHeading: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs disabled:bg-slate-50"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <label className="text-xs font-medium text-slate-700 space-y-1">
              <span>Opening Time</span>
              <input
                type="time"
                disabled={!configDraft}
                value={effectiveConfig.schoolOpeningTime}
                onChange={(e) => updateConfigDraft({ schoolOpeningTime: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs disabled:bg-slate-50 tabular-nums"
              />
            </label>
            <label className="text-xs font-medium text-slate-700 space-y-1">
              <span>Periods / Day</span>
              <input
                type="number"
                min={1}
                max={16}
                disabled={!configDraft}
                value={effectiveConfig.teachingPeriodsPerDay}
                onChange={(e) => updateConfigDraft({ teachingPeriodsPerDay: Number(e.target.value) || 1 })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs disabled:bg-slate-50 tabular-nums"
              />
            </label>
            <label className="text-xs font-medium text-slate-700 space-y-1">
              <span>Period Duration (min)</span>
              <input
                type="number"
                min={15}
                max={180}
                disabled={!configDraft}
                value={effectiveConfig.periodDurationMinutes}
                onChange={(e) => updateConfigDraft({ periodDurationMinutes: Number(e.target.value) || 40 })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs disabled:bg-slate-50 tabular-nums"
              />
            </label>
            <label className="text-xs font-medium text-slate-700 space-y-1">
              <span>Max / Subject / Week</span>
              <input
                type="number"
                min={1}
                max={20}
                disabled={!configDraft}
                value={effectiveConfig.maxPeriodsPerSubjectPerWeek ?? 4}
                onChange={(e) => updateConfigDraft({ maxPeriodsPerSubjectPerWeek: Number(e.target.value) || 4 })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs disabled:bg-slate-50 tabular-nums"
              />
            </label>
          </div>

          {/* Working Days */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-800">Working Days</p>
            <div className="flex flex-wrap gap-2">
              {ALL_WEEKDAYS.map((day) => {
                const checked = effectiveConfig.workingDays.includes(day);
                return (
                  <label
                    key={day}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${
                      checked
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-300'
                    } ${!configDraft ? 'opacity-75 pointer-events-none' : ''}`}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={checked}
                      disabled={!configDraft}
                      onChange={() => {
                        const nextDays = checked
                          ? effectiveConfig.workingDays.filter((d) => d !== day)
                          : [...effectiveConfig.workingDays, day].sort(
                              (a, b) => ALL_WEEKDAYS.indexOf(a) - ALL_WEEKDAYS.indexOf(b)
                            );
                        updateConfigDraft({ workingDays: nextDays });
                      }}
                    />
                    {day}
                  </label>
                );
              })}
            </div>
          </div>

          {/* Separate Friday Arrangement */}
          {effectiveConfig.workingDays.includes('Friday') && (
            <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/60 space-y-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!configDraft}
                  checked={separateFriday}
                  onChange={(e) => {
                    setSeparateFriday(e.target.checked);
                    setConfigDirty(true);
                  }}
                />
                Use a different schedule arrangement for Friday
              </label>
              {separateFriday && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
                  <label className="text-xs font-medium text-slate-700 space-y-1">
                    <span>Friday Opening Time</span>
                    <input
                      type="time"
                      disabled={!configDraft}
                      value={fridayOpeningTime}
                      onChange={(e) => {
                        setFridayOpeningTime(e.target.value);
                        setConfigDirty(true);
                      }}
                      className="w-full border border-slate-300 rounded-lg px-3 py-1.5 text-xs bg-white disabled:bg-slate-100"
                    />
                  </label>
                  <label className="text-xs font-medium text-slate-700 space-y-1">
                    <span>Friday Teaching Periods</span>
                    <input
                      type="number"
                      min={1}
                      max={16}
                      disabled={!configDraft}
                      value={fridayPeriods}
                      onChange={(e) => {
                        setFridayPeriods(Number(e.target.value) || 1);
                        setConfigDirty(true);
                      }}
                      className="w-full border border-slate-300 rounded-lg px-3 py-1.5 text-xs bg-white disabled:bg-slate-100"
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          {/* Configurable Breaks */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-800">Break Periods</p>
              {configDraft && (
                <button
                  type="button"
                  onClick={() => {
                    const nextRule: TimetableBreakRule = {
                      id: makeUniqueId('brk'),
                      name: 'BREAK',
                      afterPeriod: Math.min(4, effectiveConfig.teachingPeriodsPerDay),
                      startTime: '10:40',
                      endTime: '11:00',
                      durationMinutes: 20,
                    };
                    updateConfigDraft({ breakRules: [...effectiveConfig.breakRules, nextRule] });
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F2A44] hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Break
                </button>
              )}
            </div>
            {effectiveConfig.breakRules.length === 0 ? (
              <p className="text-xs text-slate-500">No breaks configured.</p>
            ) : (
              <div className="space-y-2">
                {effectiveConfig.breakRules.map((br, idx) => (
                  <div key={br.id} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center border border-slate-200 rounded-lg p-2.5">
                    <input
                      type="text"
                      disabled={!configDraft}
                      value={br.name}
                      onChange={(e) => {
                        const copy = [...effectiveConfig.breakRules];
                        copy[idx] = { ...br, name: e.target.value };
                        updateConfigDraft({ breakRules: copy });
                      }}
                      placeholder="Break name (e.g. BREAK)"
                      className="border border-slate-300 rounded px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                    />
                    <label className="text-[11px] text-slate-600 flex items-center gap-1.5">
                      After Period
                      <input
                        type="number"
                        min={1}
                        max={effectiveConfig.teachingPeriodsPerDay}
                        disabled={!configDraft}
                        value={br.afterPeriod}
                        onChange={(e) => {
                          const copy = [...effectiveConfig.breakRules];
                          copy[idx] = { ...br, afterPeriod: Number(e.target.value) || 1 };
                          updateConfigDraft({ breakRules: copy });
                        }}
                        className="w-16 border border-slate-300 rounded px-2 py-1 text-xs disabled:bg-slate-50"
                      />
                    </label>
                    <label className="text-[11px] text-slate-600 flex items-center gap-1.5">
                      Duration (min)
                      <input
                        type="number"
                        min={5}
                        max={120}
                        disabled={!configDraft}
                        value={br.durationMinutes}
                        onChange={(e) => {
                          const copy = [...effectiveConfig.breakRules];
                          copy[idx] = { ...br, durationMinutes: Number(e.target.value) || 20 };
                          updateConfigDraft({ breakRules: copy });
                        }}
                        className="w-16 border border-slate-300 rounded px-2 py-1 text-xs disabled:bg-slate-50"
                      />
                    </label>
                    {configDraft && (
                      <button
                        type="button"
                        onClick={() =>
                          updateConfigDraft({
                            breakRules: effectiveConfig.breakRules.filter((r) => r.id !== br.id),
                          })
                        }
                        className="text-rose-600 hover:text-rose-800 inline-flex items-center justify-end gap-1 text-xs"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Applicable Sections & Classes */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-800">
                Applicable Sections (leave none selected for all)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {dataset.departments
                  .filter((d) => d.isActive !== false)
                  .map((dept) => {
                    const selected = effectiveConfig.applicableDepartmentIds.includes(dept.id);
                    return (
                      <button
                        key={dept.id}
                        type="button"
                        disabled={!configDraft}
                        onClick={() => {
                          const next = selected
                            ? effectiveConfig.applicableDepartmentIds.filter((id) => id !== dept.id)
                            : [...effectiveConfig.applicableDepartmentIds, dept.id];
                          updateConfigDraft({ applicableDepartmentIds: next });
                        }}
                        className={`text-[11px] px-2.5 py-1 rounded border ${
                          selected
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300'
                        } disabled:opacity-60`}
                      >
                        {dept.code} · {dept.name}
                      </button>
                    );
                  })}
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-800">
                Applicable Classes (leave none selected for all)
              </p>
              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                {dataset.classes
                  .filter((c) => c.isActive !== false)
                  .map((cls) => {
                    const selected = effectiveConfig.applicableClassIds.includes(cls.id);
                    return (
                      <button
                        key={cls.id}
                        type="button"
                        disabled={!configDraft}
                        onClick={() => {
                          const next = selected
                            ? effectiveConfig.applicableClassIds.filter((id) => id !== cls.id)
                            : [...effectiveConfig.applicableClassIds, cls.id];
                          updateConfigDraft({ applicableClassIds: next });
                        }}
                        className={`text-[11px] px-2.5 py-1 rounded border ${
                          selected
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300'
                        } disabled:opacity-60`}
                      >
                        {formatClassFullLabel(cls.name, cls.arm, cls.departmentCode)}
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- TAB: GENERATE & EDIT (Principal) ---------------- */}
      {activeTab === 'generate' && canManage && (
        <div className="no-print space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-[11px] text-slate-500">Applicable Classes</p>
              <p className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                {authoritativeSummary.totalClasses}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-[11px] text-slate-500">Linked Class Subjects</p>
              <p className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                {authoritativeSummary.totalAllocations}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-[11px] text-slate-500">With Active Teacher</p>
              <p className="text-xl font-bold text-emerald-700 tabular-nums mt-0.5">
                {authoritativeSummary.assigned}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-[11px] text-slate-500">Missing Teacher Allocation</p>
              <p className="text-xl font-bold text-amber-700 tabular-nums mt-0.5">
                {authoritativeSummary.unassigned}
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
            {/* Concise 2-Step Publishing Indicator */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                {WORKFLOW_STEPS.map((step, i) => {
                  const isPublished = selectedRecord?.status === 'Published';
                  const isDone =
                    (step.status === 'Generated' && Boolean(selectedRecord)) ||
                    (step.status === 'Published' && isPublished);
                  return (
                    <React.Fragment key={step.status}>
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-1 rounded border ${
                          isDone
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        {step.label}
                      </span>
                      {i < WORKFLOW_STEPS.length - 1 && (
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
              {selectedRecord && selectedRecord.errorCount > 0 && (
                <button
                  type="button"
                  onClick={() => setTab('conflicts')}
                  className="text-[11px] font-semibold text-rose-700 hover:underline inline-flex items-center gap-1"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Resolve {selectedRecord.errorCount} conflict(s) before publishing
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCreateDraftOrGenerate(false)}
                  className="inline-flex items-center gap-1.5 bg-[#0F2A44] hover:bg-[#163a5e] text-white text-xs font-semibold px-3.5 py-2 rounded-lg"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Generate Timetable
                </button>
                {selectedRecord && selectedRecord.status !== 'Published' && selectedRecord.status !== 'Superseded' && (
                  <button
                    type="button"
                    onClick={() => handleCreateDraftOrGenerate(true)}
                    className="inline-flex items-center gap-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold px-3.5 py-2 rounded-lg"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Fill Missing
                  </button>
                )}
                {canPublishSelectedRecord && selectedRecord && (
                  <button
                    type="button"
                    disabled={selectedRecord.errorCount > 0}
                    onClick={() => handleTransitionStatus('Published')}
                    title={
                      selectedRecord.errorCount > 0
                        ? `Resolve ${selectedRecord.errorCount} conflict(s) before publishing.`
                        : 'Publish this timetable live immediately'
                    }
                    className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Publish Timetable
                  </button>
                )}
                {selectedRecord?.status === 'Published' && (
                  <button
                    type="button"
                    onClick={handleCreateNewVersionFromPublished}
                    className="inline-flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold px-3.5 py-2 rounded-lg"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Create New Version
                  </button>
                )}
              </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-600">Class:</span>
              <select
                value={editableClassId}
                onChange={(e) => setEditClassId(e.target.value)}
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
              >
                {selectableClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatClassFullLabel(c.name, c.arm, c.departmentCode)}
                  </option>
                ))}
              </select>
            </div>
            </div>
          </div>

          {!selectedRecord ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center text-xs text-slate-500">
              No timetable generated yet for {termName}. Click <strong>Generate Timetable</strong> above to build one from your live Class Subject Setup and Subject Teacher assignments.
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3 overflow-x-auto">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800">
                  {editableClassObj
                    ? formatClassFullLabel(
                        editableClassObj.name,
                        editableClassObj.arm,
                        editableClassObj.departmentCode
                      )
                    : 'Select a class'}{' '}
                  — {canEditSelectedRecord ? 'Click any slot to adjust manually' : 'Read-only published/archived version'}
                </p>
                <span className="text-[11px] text-slate-500">
                  {selectedRecord.entries
                    .filter((e) => e.classId === editableClassId)
                    .reduce((sum, e) => sum + getEntryDurationPeriods(e), 0)}{' '}
                  scheduled period(s)
                </span>
              </div>

              {selectedRecord.configSnapshot.workingDays.map((day) => {
                const daySched = getDaySchedule(selectedRecord.configSnapshot, day);
                if (!daySched) return null;
                const coveredPeriods = new Set<number>();
                for (const ent of selectedRecord.entries) {
                  if (ent.classId !== editableClassId || ent.day !== day) continue;
                  if (getEntryDurationPeriods(ent) === 2) {
                    const dbl = validateDoublePeriodPlacement({
                      config: selectedRecord.configSnapshot,
                      day,
                      startPeriod: ent.periodNumber,
                    });
                    if (dbl.ok) coveredPeriods.add(ent.periodNumber + 1);
                  }
                }
                return (
                  <div key={day} className="space-y-1">
                    <p className="text-[11px] font-bold uppercase text-slate-700">{day}</p>
                    <div className="grid grid-flow-col auto-cols-[minmax(95px,1fr)] gap-1.5">
                      {daySched.slots.map((slot) => {
                        if (slot.isBreak) {
                          return (
                            <div
                              key={slot.id}
                              className="bg-slate-100 border border-slate-200 rounded-lg px-2 py-2 text-center flex flex-col justify-center"
                            >
                              <span className="text-[10px] font-bold uppercase text-slate-600">
                                {slot.breakName || 'Break'}
                              </span>
                              <span className="text-[9px] text-slate-500 tabular-nums">
                                {slot.startTime}–{slot.endTime}
                              </span>
                            </div>
                          );
                        }
                        if (coveredPeriods.has(slot.periodNumber)) {
                          return null;
                        }
                        const entry = selectedRecord.entries.find(
                          (e) =>
                            e.classId === editableClassId &&
                            e.day === day &&
                            e.periodNumber === slot.periodNumber
                        );
                        const isDouble = Boolean(
                          entry &&
                            getEntryDurationPeriods(entry) === 2 &&
                            validateDoublePeriodPlacement({
                              config: selectedRecord.configSnapshot,
                              day,
                              startPeriod: entry.periodNumber,
                            }).ok
                        );
                        const occPeriods = entry ? getEntryOccupiedPeriods(entry) : [slot.periodNumber];
                        const sub = entry ? subjectMap.get(entry.subjectId) : undefined;
                        const hasConflict =
                          entry &&
                          selectedRecord.conflicts.some(
                            (c) =>
                              c.severity === 'error' &&
                              c.day === day &&
                              c.periodNumber !== undefined &&
                              occPeriods.includes(c.periodNumber) &&
                              (c.classId === editableClassId || c.teacherUid === entry.teacherUid)
                          );
                        return (
                          <button
                            key={slot.id}
                            type="button"
                            disabled={!canEditSelectedRecord}
                            onClick={() => {
                              setEditingSlot({
                                classId: editableClassId,
                                day,
                                periodNumber: slot.periodNumber,
                                startTime: slot.startTime,
                                endTime: slot.endTime,
                                existingEntry: entry,
                              });
                              setSlotSubjectId(entry?.subjectId ?? '');
                              setSlotTeacherUid(entry?.teacherUid ?? '');
                              setSlotDurationPeriods(entry ? getEntryDurationPeriods(entry) : 1);
                            }}
                            className={`text-left border rounded-lg px-2 py-2 transition ${
                              isDouble ? 'col-span-2' : ''
                            } ${
                              hasConflict
                                ? 'bg-rose-50 border-rose-300'
                                : entry
                                ? isDouble
                                  ? 'bg-sky-50/60 border-[#0F2A44]/40 hover:border-slate-900'
                                  : 'bg-white border-slate-300 hover:border-slate-900'
                                : 'bg-slate-50/70 border-dashed border-slate-300 hover:border-slate-600'
                            } disabled:opacity-80 disabled:cursor-default`}
                          >
                            <div className="flex items-center justify-between text-[9px] text-slate-500 tabular-nums gap-1">
                              <span className="font-bold">
                                {isDouble && entry ? formatPeriodSpanLabel(entry) : `P${slot.periodNumber}`}
                                {isDouble ? ' · Double' : ''}
                              </span>
                              <span>
                                {isDouble && entry ? `${entry.startTime}–${entry.endTime}` : slot.startTime}
                              </span>
                            </div>
                            {entry ? (
                              <>
                                <p className="text-[11px] font-bold text-slate-900 truncate mt-0.5">
                                  {sub?.code || entry.subjectId}
                                </p>
                                <p className="text-[10px] text-slate-600 truncate">
                                  {entry.teacherName.split(' ').slice(0, 2).join(' ')}
                                </p>
                              </>
                            ) : (
                              <p className="text-[10px] text-slate-400 mt-1">Empty</p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ---------------- TAB: CONFLICTS & PUBLISH (Principal) ---------------- */}
      {activeTab === 'conflicts' && canManage && (
        <div className="no-print space-y-4">
          {!selectedRecord ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500">
              Generate a timetable first to inspect conflicts and publish it live.
            </div>
          ) : (
            <>
              {/* Shortened 2-Step Publishing Panel */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {WORKFLOW_STEPS.map((step, i) => {
                      const isPublished = selectedRecord.status === 'Published';
                      const isDone =
                        step.status === 'Generated'
                          ? selectedRecord.status !== 'Superseded'
                          : isPublished;
                      const isCurrent =
                        (step.status === 'Published' && isPublished) ||
                        (step.status === 'Generated' && !isPublished && selectedRecord.status !== 'Superseded');
                      return (
                        <React.Fragment key={step.status}>
                          <span
                            className={`text-[11px] font-semibold px-2.5 py-1 rounded border ${
                              isCurrent
                                ? 'bg-[#0F2A44] text-white border-[#0F2A44]'
                                : isDone
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-50 text-slate-500 border-slate-200'
                            }`}
                          >
                            {step.label}
                          </span>
                          {i < WORKFLOW_STEPS.length - 1 && (
                            <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {canPublishSelectedRecord && (
                      <button
                        type="button"
                        disabled={selectedRecord.errorCount > 0}
                        onClick={() => handleTransitionStatus('Published')}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Publish Timetable
                      </button>
                    )}
                    {selectedRecord.status === 'Published' && (
                      <button
                        type="button"
                        onClick={handleCreateNewVersionFromPublished}
                        className="text-xs font-semibold px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white"
                      >
                        Create Replacement Version
                      </button>
                    )}
                  </div>
                </div>
                {selectedRecord.errorCount > 0 && canPublishSelectedRecord && (
                  <p className="text-xs text-rose-700">
                    Resolve the {selectedRecord.errorCount} error(s) below before publishing. Warnings do not block publishing.
                  </p>
                )}
              </div>

              {/* Conflict Cards */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    Conflict Detection Report
                  </h3>
                  <span className="text-xs font-semibold tabular-nums">
                    <span className="text-rose-700">{selectedRecord.errorCount} error(s)</span>
                    {' · '}
                    <span className="text-amber-700">{selectedRecord.warningCount} warning(s)</span>
                  </span>
                </div>

                {selectedRecord.conflicts.length === 0 ? (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    Zero conflicts detected. This timetable is clean for review, approval, and publication.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {selectedRecord.conflicts.map((cf) => (
                      <div key={cf.id} className="py-2.5 flex items-start gap-2.5 text-xs">
                        <AlertTriangle
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            cf.severity === 'error' ? 'text-rose-600' : 'text-amber-600'
                          }`}
                        />
                        <div className="flex-1">
                          <span
                            className={`text-[10px] font-bold uppercase mr-2 px-1.5 py-0.5 rounded border ${
                              cf.severity === 'error'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {cf.severity}
                          </span>
                          <span className="text-slate-800">{cf.message}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ---------------- TAB: CLASS TIMETABLE VIEW ---------------- */}
      {activeTab === 'class_view' && (canViewAll || hasAssignedClass) && (
        <div className="space-y-4">
          <div className="no-print bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-700">Class:</span>
              {selectableClasses.length > 1 ? (
                <select
                  value={activeClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="text-xs border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
                >
                  {selectableClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {formatClassFullLabel(c.name, c.arm, c.departmentCode)}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-xs font-semibold text-slate-900">
                  {activeClassObj
                    ? formatClassFullLabel(
                        activeClassObj.name,
                        activeClassObj.arm,
                        activeClassObj.departmentCode
                      )
                    : 'No assigned class'}
                </span>
              )}
            </div>
            {scopedClassRecord && activeClassObj && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handlePrintNow}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50"
                >
                  <Printer className="w-3.5 h-3.5" /> Print (Landscape A4)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadClassTimetablePdf({
                      school: dataset.school,
                      sessionName,
                      termName,
                      record: scopedClassRecord,
                      schoolClass: activeClassObj,
                      subjects: dataset.subjects,
                      members: dataset.members,
                      departmentName: dataset.departments.find(
                        (d) => d.id === activeClassObj.departmentId
                      )?.name,
                    })
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-[#0F2A44] hover:bg-[#163a5e] text-white"
                >
                  <Download className="w-3.5 h-3.5" /> Download PDF
                </button>
              </div>
            )}
          </div>

          {!scopedClassRecord || !activeClassObj ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500">
              {canManage
                ? 'Generate or publish a timetable to preview class schedules.'
                : 'No published timetable is available for your assigned class in this term yet.'}
            </div>
          ) : (
            <TimetablePrintSheet
              mode="class"
              school={dataset.school}
              sessionName={sessionName}
              termName={termName}
              record={scopedClassRecord}
              schoolClass={activeClassObj}
              classes={selectableClasses}
              subjects={dataset.subjects}
              members={dataset.members}
              departmentName={dataset.departments.find((d) => d.id === activeClassObj.departmentId)?.name}
            />
          )}
        </div>
      )}

      {/* ---------------- TAB: TEACHER / PERSONAL TIMETABLE VIEW ---------------- */}
      {activeTab === 'teacher_view' && (
        <div className="space-y-4">
          <div className="no-print bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {canViewAll ? (
                <>
                  <span className="text-xs font-semibold text-slate-700">Teacher:</span>
                  <select
                    value={activeTeacherObj?.uid ?? ''}
                    onChange={(e) => setSelectedTeacherUid(e.target.value)}
                    className="text-xs border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
                  >
                    {activeTeachersList.map((m) => (
                      <option key={m.uid} value={m.uid}>
                        {m.displayName} ({m.staffId})
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                <span className="text-xs font-semibold text-slate-800">
                  {currentMember.displayName} ({currentMember.staffId})
                </span>
              )}
            </div>
            {scopedPersonalRecord && activeTeacherObj && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handlePrintNow}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50"
                >
                  <Printer className="w-3.5 h-3.5" /> Print (Landscape A4)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadPersonalTimetablePdf({
                      school: dataset.school,
                      sessionName,
                      termName,
                      record: scopedPersonalRecord,
                      teacher: activeTeacherObj,
                      classes: dataset.classes,
                      subjects: dataset.subjects,
                    })
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-[#0F2A44] hover:bg-[#163a5e] text-white"
                >
                  <Download className="w-3.5 h-3.5" /> Download PDF
                </button>
              </div>
            )}
          </div>

          {!scopedPersonalRecord || !activeTeacherObj ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500">
              {canManage
                ? 'Generate or publish a timetable to preview personal teacher timetables.'
                : 'No published personal timetable is available for this term yet.'}
            </div>
          ) : (
            <TimetablePrintSheet
              mode="personal"
              school={dataset.school}
              sessionName={sessionName}
              termName={termName}
              record={scopedPersonalRecord}
              teacher={activeTeacherObj}
              classes={dataset.classes}
              subjects={dataset.subjects}
              members={canViewAll ? dataset.members : [currentMember]}
            />
          )}
        </div>
      )}

      {/* ---------------- TAB: MASTER TIMETABLE VIEW (Principal / Oversight Only) ---------------- */}
      {activeTab === 'master_view' && canViewAll && (
        <div className="space-y-4">
          <div className="no-print bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              <select
                value={fDept}
                onChange={(e) => setFDept(e.target.value)}
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
              >
                <option value="">All Sections</option>
                {dataset.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
              <select
                value={fArm}
                onChange={(e) => setFArm(e.target.value)}
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
              >
                <option value="">All Arms</option>
                {dataset.arms.map((a) => (
                  <option key={a.id} value={a.name}>
                    {a.name}
                  </option>
                ))}
              </select>
              <select
                value={fClass}
                onChange={(e) => setFClass(e.target.value)}
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
              >
                <option value="">All Classes</option>
                {dataset.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatClassFullLabel(c.name, c.arm, c.departmentCode)}
                  </option>
                ))}
              </select>
              <select
                value={fTeacher}
                onChange={(e) => setFTeacher(e.target.value)}
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
              >
                <option value="">All Teachers</option>
                {activeTeachersList.map((m) => (
                  <option key={m.uid} value={m.uid}>
                    {m.displayName}
                  </option>
                ))}
              </select>
              <select
                value={fSubject}
                onChange={(e) => setFSubject(e.target.value)}
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
              >
                <option value="">All Subjects</option>
                {dataset.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
              <select
                value={fDay}
                onChange={(e) => setFDay(e.target.value)}
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
              >
                <option value="">All Days</option>
                {ALL_WEEKDAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            {selectedRecord && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <span className="text-[11px] text-slate-600">
                  {filteredMasterEntries.length} slot(s) across {filteredMasterClasses.length} class(es)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handlePrintNow}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print Master
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadMasterTimetablePdf({
                        school: dataset.school,
                        sessionName,
                        termName,
                        record: { ...selectedRecord, entries: filteredMasterEntries },
                        classes: filteredMasterClasses,
                        subjects: dataset.subjects,
                        members: dataset.members,
                        filterSummary: masterFilterSummary,
                      })
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-[#0F2A44] hover:bg-[#163a5e] text-white"
                  >
                    <Download className="w-3.5 h-3.5" /> Download Master PDF
                  </button>
                </div>
              </div>
            )}
          </div>

          {!selectedRecord ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500">
              No timetable available for {termName}.
            </div>
          ) : (
            <TimetablePrintSheet
              mode="master"
              school={dataset.school}
              sessionName={sessionName}
              termName={termName}
              record={selectedRecord}
              classes={filteredMasterClasses}
              subjects={dataset.subjects}
              members={dataset.members}
              masterEntries={filteredMasterEntries}
              masterFilterSummary={masterFilterSummary}
            />
          )}
        </div>
      )}

      {/* ---------------- TAB: VERSIONS & HISTORY ---------------- */}
      {activeTab === 'history' && canViewAll && (
        <div className="no-print bg-white border border-slate-200 rounded-xl shadow-sm overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-3 py-2.5">S/N</th>
                <th className="px-3 py-2.5">Version</th>
                <th className="px-3 py-2.5">Title</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Lessons</th>
                <th className="px-3 py-2.5">Conflicts</th>
                <th className="px-3 py-2.5">Published</th>
                <th className="px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleTimetables.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    No timetable versions recorded yet for this session and term.
                  </td>
                </tr>
              ) : (
                visibleTimetables.map((tt, idx) => (
                  <tr key={tt.id} className={tt.id === selectedRecord?.id ? 'bg-slate-50' : ''}>
                    <td className="px-3 py-2.5 tabular-nums text-slate-500">{idx + 1}</td>
                    <td className="px-3 py-2.5 font-semibold tabular-nums">v{tt.versionNumber}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-900">
                      {tt.title}
                      {tt.isActivePublished && (
                        <span className="ml-2 text-[10px] font-bold text-emerald-700">ACTIVE</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`text-[10px] font-semibold px-2 py-0.5 border rounded ${statusBadgeClass(tt.status)}`}>
                        {tt.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">{tt.entries.length}</td>
                    <td className="px-3 py-2.5 tabular-nums">
                      <span className={tt.errorCount > 0 ? 'text-rose-700 font-semibold' : 'text-slate-600'}>
                        {tt.errorCount}E
                      </span>
                      {' / '}
                      <span className={tt.warningCount > 0 ? 'text-amber-700' : 'text-slate-500'}>
                        {tt.warningCount}W
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 tabular-nums">
                      {tt.publishedAt ? tt.publishedAt.slice(0, 10) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRecordId(tt.id);
                          setTab(canManage ? 'generate' : 'class_view');
                        }}
                        className="text-[#0F2A44] font-semibold hover:underline"
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Manual Slot Edit Modal */}
      {editingSlot && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Adjust Period {editingSlot.periodNumber} — {editingSlot.day}
                </h4>
                <p className="text-xs text-slate-500 tabular-nums">
                  {editingSlot.startTime}–{editingSlot.endTime} ·{' '}
                  {classMap.get(editingSlot.classId)?.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSlot(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Approved Class Subject</span>
              <select
                value={slotSubjectId}
                onChange={(e) => {
                  const nextSub = e.target.value;
                  setSlotSubjectId(nextSub);
                  const teachers = getActiveTeachersForClassSubject(
                    dataset,
                    editingSlot.classId,
                    nextSub
                  );
                  setSlotTeacherUid(teachers[0]?.uid ?? '');
                }}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white"
              >
                <option value="">Select subject...</option>
                {(classMap.get(editingSlot.classId)?.subjectIds ?? []).map((sid) => {
                  const sub = subjectMap.get(sid);
                  if (!sub || sub.isActive === false) return null;
                  return (
                    <option key={sid} value={sid}>
                      {sub.code} — {sub.name}
                    </option>
                  );
                })}
              </select>
            </label>

            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Authorized Active Subject Teacher</span>
              <select
                value={slotTeacherUid}
                onChange={(e) => setSlotTeacherUid(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white"
              >
                <option value="">Select teacher...</option>
                {(slotSubjectId
                  ? getActiveTeachersForClassSubject(dataset, editingSlot.classId, slotSubjectId)
                  : []
                ).map((t) => (
                  <option key={t.uid} value={t.uid}>
                    {t.displayName} ({t.staffId})
                  </option>
                ))}
              </select>
              {slotSubjectId &&
                getActiveTeachersForClassSubject(dataset, editingSlot.classId, slotSubjectId).length ===
                  0 && (
                  <p className="text-[11px] text-amber-700">
                    No active teacher is assigned to this subject in Staff Assignment Centre.
                  </p>
                )}
            </label>

            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Period Duration</span>
              <select
                value={slotDurationPeriods}
                onChange={(e) => setSlotDurationPeriods(Number(e.target.value) === 2 ? 2 : 1)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white"
              >
                <option value={1}>Single Period (P{editingSlot.periodNumber})</option>
                <option value={2}>
                  Double Period (P{editingSlot.periodNumber}–{editingSlot.periodNumber + 1})
                </option>
              </select>
              {slotDurationPeriods === 2 &&
                selectedRecord &&
                (() => {
                  const dbl = validateDoublePeriodPlacement({
                    config: selectedRecord.configSnapshot,
                    day: editingSlot.day,
                    startPeriod: editingSlot.periodNumber,
                  });
                  return dbl.ok ? (
                    <p className="text-[11px] text-emerald-700">
                      Spans Period {editingSlot.periodNumber}–{editingSlot.periodNumber + 1} ({dbl.startSlot?.startTime}–{dbl.endSlot?.endTime}).
                    </p>
                  ) : (
                    <p className="text-[11px] text-rose-700 font-medium">{dbl.reason}</p>
                  );
                })()}
            </label>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              {editingSlot.existingEntry ? (
                <button
                  type="button"
                  onClick={() => handleSaveSlotEdit(true)}
                  className="text-xs font-semibold text-rose-700 hover:underline"
                >
                  Clear Slot
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingSlot(null)}
                  className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveSlotEdit(false)}
                  className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-[#0F2A44] text-white"
                >
                  Save Slot
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showPrintPreview && (
        <span className="hidden" aria-hidden="true" />
      )}

      <ConfirmDiscardModal
        open={configGuard.confirmOpen}
        title="Discard unsaved timetable configuration?"
        message="You have unsaved changes in your timetable configuration. Leaving now will discard them."
        onContinueEditing={configGuard.handleContinueEditing}
        onConfirmDiscard={configGuard.handleConfirmDiscard}
      />
    </div>
  );
}
