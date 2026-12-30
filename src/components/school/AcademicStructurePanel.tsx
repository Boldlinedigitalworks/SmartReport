import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckSquare,
  Edit3,
  Layers,
  Plus,
  Search,
  Sliders,
  Trash2,
} from 'lucide-react';
import type {
  AcademicArm,
  Department,
  SchoolClass,
  SchoolDataset,
  Subject,
} from '../../types/smartreport';
import {
  compareByName,
  formatClassFullLabel,
  formatSubjectDisplay,
  sortSubjectsByPriority,
} from '../../utils/academicEngine';
import {
  formatClassHierarchyLabel,
  getClassesUsingSubject,
  getHistoricalDependencies,
  isDuplicateArm,
  isDuplicateDepartment,
  isDuplicateSectionDepartment,
  isDuplicateSubject,
  isEntityActive,
  normalizeCode,
  parseArmLabels,
  resolveClassParts,
} from '../../utils/academicStructure';
import { makeUniqueId } from '../../utils/security';
import { formatCodeUppercase } from '../../utils/formatting';
import { ConfirmDiscardModal } from '../ConfirmDiscardModal';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { ActionNotice } from '../ActionNotice';

type StructureTab = 'departments' | 'arms' | 'subjects' | 'class_subjects';

function subjectBelongsToDept(sub: Subject, deptId: string): boolean {
  if (sub.isShared) return true;
  if (sub.departmentIds && sub.departmentIds.length > 0) {
    return sub.departmentIds.includes(deptId);
  }
  return sub.departmentId === deptId;
}

function resolveSubjectDeptIds(sub: Subject): string[] {
  if (sub.departmentIds && sub.departmentIds.length > 0) return sub.departmentIds;
  return sub.departmentId ? [sub.departmentId] : [];
}

export function AcademicStructurePanel(props: {
  dataset: SchoolDataset;
  canManage: boolean;
  mode?: 'all' | 'subjects' | 'class_subjects' | 'departments_arms';
  onSaveDepartment: (dept: Department, previous?: Department) => Promise<void> | void;
  onDeleteDepartment: (dept: Department) => Promise<void> | void;
  onSaveArm: (arm: AcademicArm, previous?: AcademicArm) => Promise<void> | void;
  onDeleteArm: (arm: AcademicArm) => Promise<boolean | void> | boolean | void;
  onSaveSubject: (subject: Subject, previous?: Subject) => Promise<void> | void;
  onSaveSubjectsBulk: (subjects: Subject[]) => Promise<void> | void;
  onSaveClassSubjects: (cls: SchoolClass, previousSubjectIds: string[]) => Promise<void> | void;
}) {
  const mode = props.mode ?? 'all';
  const [tab, setTab] = useState<StructureTab>(() => {
    if (mode === 'subjects') return 'subjects';
    if (mode === 'class_subjects') return 'class_subjects';
    return 'departments';
  });
  const activeTab: StructureTab =
    mode === 'subjects'
      ? 'subjects'
      : mode === 'class_subjects'
      ? 'class_subjects'
      : mode === 'departments_arms' && (tab === 'subjects' || tab === 'class_subjects')
      ? 'departments'
      : tab;
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [showBulkAddSubjects, setShowBulkAddSubjects] = useState(false);
  const [bulkSubjectsText, setBulkSubjectsText] = useState('');

  // A. Departments
  const [deptCode, setDeptCode] = useState('');
  const [deptName, setDeptName] = useState('');
  const [deptDesc, setDeptDesc] = useState('');
  const [editingDeptId, setEditingDeptId] = useState<string | null>(null);
  const [editDeptName, setEditDeptName] = useState('');
  const [editDeptCode, setEditDeptCode] = useState('');
  const [editDeptDesc, setEditDeptDesc] = useState('');
  const [editDeptArmLabels, setEditDeptArmLabels] = useState('');
  // Nested Departments (tracks) inside each Section
  const [trackDrafts, setTrackDrafts] = useState<Record<string, { code: string; name: string }>>({});

  // B. Arms / Levels (reusable school-wide!)
  const [armName, setArmName] = useState('');
  const [armCode, setArmCode] = useState('');
  const [editingArmId, setEditingArmId] = useState<string | null>(null);
  const [editArmName, setEditArmName] = useState('');
  const [editArmCode, setEditArmCode] = useState('');
  const [pendingDeleteArm, setPendingDeleteArm] = useState<AcademicArm | null>(null);
  const [deletingArm, setDeletingArm] = useState(false);

  // C. All Subjects — Central Subject Catalogue
  const [subCode, setSubCode] = useState('');
  const [subName, setSubName] = useState('');
  const [subIsShared, setSubIsShared] = useState(true);
  const [subIsCore, setSubIsCore] = useState(false);
  const [subSortOrder, setSubSortOrder] = useState('');
  const [subDeptIds, setSubDeptIds] = useState<string[]>([]);
  const [subSearch, setSubSearch] = useState('');
  const [subDeptFilter, setSubDeptFilter] = useState('all');
  const [subStatusFilter, setSubStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [editSubName, setEditSubName] = useState('');
  const [editSubCode, setEditSubCode] = useState('');
  const [editSubIsCore, setEditSubIsCore] = useState(false);
  const [editSubSortOrder, setEditSubSortOrder] = useState('');
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [bulkIsShared, setBulkIsShared] = useState(false);
  const [bulkDeptIds, setBulkDeptIds] = useState<string[]>([]);

  // D. Class Subject Configuration
  const [cfgDeptId, setCfgDeptId] = useState('all');
  const [cfgTrackId, setCfgTrackId] = useState('all');
  const [cfgArmId, setCfgArmId] = useState('all');
  const [cfgClassId, setCfgClassId] = useState(props.dataset.classes[0]?.id ?? '');
  const [cfgDraftSubjectIds, setCfgDraftSubjectIds] = useState<string[] | null>(null);
  const [cfgApplyScope, setCfgApplyScope] = useState<'single' | 'track' | 'section' | 'multi'>('single');
  const [cfgMultiClassIds, setCfgMultiClassIds] = useState<string[]>([]);
  const cfgGuard = useUnsavedGuard(cfgDraftSubjectIds !== null);

  const deptMap = useMemo(
    () => new Map(props.dataset.departments.map((d) => [d.id, d])),
    [props.dataset.departments]
  );

  const sortedDepartments = useMemo(
    () => [...props.dataset.departments].sort((a, b) => compareByName(a.name, b.name)),
    [props.dataset.departments]
  );

  const sortedArms = useMemo(
    () => [...props.dataset.arms].sort((a, b) => compareByName(a.name, b.name)),
    [props.dataset.arms]
  );

  const filteredSubjects = useMemo(() => {
    const filtered = props.dataset.subjects.filter((s) => {
      if (subStatusFilter === 'active' && !isEntityActive(s)) return false;
      if (subStatusFilter === 'inactive' && isEntityActive(s)) return false;
      if (subDeptFilter === 'shared') {
        const isShared =
          s.isShared || (!s.departmentId && (!s.departmentIds || s.departmentIds.length === 0));
        if (!isShared) return false;
      } else if (subDeptFilter !== 'all' && !subjectBelongsToDept(s, subDeptFilter)) {
        return false;
      }
      if (subSearch.trim()) {
        const q = subSearch.trim().toLowerCase();
        return s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q);
      }
      return true;
    });
    return sortSubjectsByPriority(filtered);
  }, [props.dataset.subjects, subDeptFilter, subStatusFilter, subSearch]);

  const visibleSubjectIds = useMemo(() => filteredSubjects.map((s) => s.id), [filteredSubjects]);
  const allVisibleSelected =
    visibleSubjectIds.length > 0 && visibleSubjectIds.every((id) => selectedSubjectIds.includes(id));

  const cfgTrackOptions = useMemo(() => {
    const out: Array<{ id: string; label: string }> = [];
    const sections =
      cfgDeptId === 'all'
        ? props.dataset.departments
        : props.dataset.departments.filter((d) => d.id === cfgDeptId);
    for (const sec of sections) {
      for (const tr of sec.tracks ?? []) {
        out.push({
          id: tr.id,
          label: cfgDeptId === 'all' ? `${sec.name} / ${tr.name} (${tr.code})` : `${tr.name} (${tr.code})`,
        });
      }
    }
    return out;
  }, [props.dataset.departments, cfgDeptId]);

  const filteredCfgClasses = useMemo(() => {
    return props.dataset.classes
      .filter((c) => {
        const parts = resolveClassParts(c, props.dataset.departments);
        if (cfgDeptId !== 'all' && parts.departmentId !== cfgDeptId) return false;
        if (cfgTrackId !== 'all' && parts.sectionDepartmentId !== cfgTrackId) return false;
        if (cfgArmId !== 'all' && c.armId !== cfgArmId && c.arm !== cfgArmId) return false;
        return true;
      })
      .sort((a, b) => compareByName(a.name, b.name));
  }, [props.dataset.classes, props.dataset.departments, cfgDeptId, cfgTrackId, cfgArmId]);

  const selectedCfgClass = filteredCfgClasses.find((c) => c.id === cfgClassId) ?? filteredCfgClasses[0];
  const currentCfgSubjectIds = cfgDraftSubjectIds ?? selectedCfgClass?.subjectIds ?? [];

  const activeCatalogueSubjects = useMemo(
    () => sortSubjectsByPriority(props.dataset.subjects.filter((s) => isEntityActive(s))),
    [props.dataset.subjects]
  );


  const flash = (msg: string) => {
    setError('');
    setFeedback(msg);
  };

  // --- Handlers: A. Departments ---
  const handleAddDept = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const code = normalizeCode(deptCode);
    const name = deptName.trim();
    const dup = isDuplicateDepartment(props.dataset.departments, name, code);
    if (dup.duplicate) {
      setError(dup.message ?? 'Duplicate section.');
      return;
    }
    const now = new Date().toISOString();
    await props.onSaveDepartment({
      id: makeUniqueId('dep'),
      schoolId: props.dataset.school.id,
      code,
      name,
      description: deptDesc.trim(),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    setDeptCode('');
    setDeptName('');
    setDeptDesc('');
    flash(`Created section "${code} — ${name}".`);
  };

  const handleSaveDeptEdit = async (dept: Department) => {
    setError('');
    const code = normalizeCode(editDeptCode);
    const name = editDeptName.trim();
    const dup = isDuplicateDepartment(props.dataset.departments, name, code, dept.id);
    if (dup.duplicate) {
      setError(dup.message ?? 'Duplicate section.');
      return;
    }
    const mappedArms = parseArmLabels(editDeptArmLabels);
    const nextDept: Department = {
      ...dept,
      code,
      name,
      description: editDeptDesc.trim(),
      updatedAt: new Date().toISOString(),
    };
    if (mappedArms.length > 0) nextDept.defaultArmLabels = mappedArms;
    else delete nextDept.defaultArmLabels;
    await props.onSaveDepartment(nextDept, dept);
    setEditingDeptId(null);
    flash(`Updated section "${code} — ${name}".`);
  };

  const handleAddSectionTrack = async (section: Department) => {
    setError('');
    const draft = trackDrafts[section.id] ?? { code: '', name: '' };
    const name = draft.name.trim().replace(/\s+/g, ' ');
    const code = normalizeCode(draft.code || name);
    if (!name) {
      setError('Enter a Department name before adding it to this Section.');
      return;
    }
    const existingTracks = section.tracks ?? [];
    const dup = isDuplicateSectionDepartment(existingTracks, name, code);
    if (dup.duplicate) {
      setError(dup.message ?? 'Duplicate Department in this Section.');
      return;
    }
    const nextTracks = [
      ...existingTracks,
      { id: makeUniqueId('trk'), code: code || name.slice(0, 6).toUpperCase(), name, isActive: true },
    ];
    await props.onSaveDepartment(
      { ...section, tracks: nextTracks, updatedAt: new Date().toISOString() },
      section
    );
    setTrackDrafts((prev) => ({ ...prev, [section.id]: { code: '', name: '' } }));
    flash(`Added department "${name}" (${code}) under ${section.name}.`);
  };

  const handleRemoveSectionTrack = async (section: Department, trackId: string) => {
    setError('');
    const linked = props.dataset.classes.filter((c) => c.sectionDepartmentId === trackId);
    if (linked.length > 0) {
      setError(
        `Cannot remove this Department while ${linked.length} class(es) are assigned to it. Reassign those classes first.`
      );
      return;
    }
    const nextTracks = (section.tracks ?? []).filter((t) => t.id !== trackId);
    const nextDept: Department = {
      ...section,
      updatedAt: new Date().toISOString(),
    };
    if (nextTracks.length > 0) nextDept.tracks = nextTracks;
    else delete nextDept.tracks;
    await props.onSaveDepartment(nextDept, section);
    flash(`Removed unused department from ${section.name}.`);
  };

  const handleToggleDeptActive = async (dept: Department) => {
    const nextActive = !isEntityActive(dept);
    await props.onSaveDepartment(
      { ...dept, isActive: nextActive, updatedAt: new Date().toISOString() },
      dept
    );
    flash(`${dept.name} marked ${nextActive ? 'Active' : 'Inactive'}.`);
  };

  const handleSafeDeleteDept = async (dept: Department) => {
    const deps = getHistoricalDependencies(props.dataset, 'department', dept.id);
    if (deps.hasDependencies) {
      setError(
        `Cannot delete "${dept.name}" because it has linked records (${deps.reasons.join(', ')}). Deactivate it instead to preserve history.`
      );
      return;
    }
    await props.onDeleteDepartment(dept);
    flash(`Deleted unused section "${dept.name}".`);
  };

  // --- Handlers: B. Arms / Levels ---
  const handleAddArm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const name = armName.trim();
    const code = normalizeCode(armCode || armName);
    const dup = isDuplicateArm(props.dataset.arms, name, code);
    if (dup.duplicate) {
      setError(dup.message ?? 'Duplicate arm.');
      return;
    }
    const now = new Date().toISOString();
    await props.onSaveArm({
      id: makeUniqueId('arm'),
      schoolId: props.dataset.school.id,
      name,
      code,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    setArmName('');
    setArmCode('');
    flash(`Created reusable arm/level "${name}" (${code}). You can now use it across all sections.`);
  };

  const handleSaveArmEdit = async (arm: AcademicArm) => {
    setError('');
    const name = editArmName.trim();
    const code = normalizeCode(editArmCode);
    const dup = isDuplicateArm(props.dataset.arms, name, code, arm.id);
    if (dup.duplicate) {
      setError(dup.message ?? 'Duplicate arm.');
      return;
    }
    await props.onSaveArm({ ...arm, name, code, updatedAt: new Date().toISOString() }, arm);
    setEditingArmId(null);
    flash(`Updated arm/level "${name}" (${code}).`);
  };

  const handleRequestDeleteArm = (arm: AcademicArm) => {
    setError('');
    const usingClasses = props.dataset.classes.filter(
      (c) => c.armId === arm.id || (!c.armId && c.arm === arm.name)
    );
    const deps = getHistoricalDependencies(props.dataset, 'arm', arm.id);
    if (usingClasses.length > 0 || deps.hasDependencies) {
      const reasons = deps.hasDependencies
        ? deps.reasons.join(', ')
        : `${usingClasses.length} class(es) using this arm`;
      setError(
        `Cannot delete "${arm.name}" (${arm.code}) because it is currently used by ${reasons}. Remove or reassign those classes first to preserve historical records.`
      );
      return;
    }
    setPendingDeleteArm(arm);
  };

  const handleConfirmDeleteArm = async () => {
    if (!pendingDeleteArm) return;
    setDeletingArm(true);
    setError('');
    try {
      const ok = await props.onDeleteArm(pendingDeleteArm);
      if (ok === false) {
        setPendingDeleteArm(null);
        return;
      }
      if (editingArmId === pendingDeleteArm.id) {
        setEditingArmId(null);
      }
      flash(`Deleted arm/level "${pendingDeleteArm.name}" (${pendingDeleteArm.code}).`);
      setPendingDeleteArm(null);
    } finally {
      setDeletingArm(false);
    }
  };

  // --- Handlers: C. Central Subject Catalogue ---
  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const code = normalizeCode(subCode);
    const name = subName.trim();
    const dup = isDuplicateSubject(props.dataset.subjects, name, code);
    if (dup.duplicate) {
      setError(dup.message ?? 'Duplicate subject.');
      return;
    }
    const now = new Date().toISOString();
    const targetDeptIds = subIsShared ? [] : subDeptIds;
    const firstDept = targetDeptIds[0] ? deptMap.get(targetDeptIds[0]) : undefined;
    const parsedOrder = subSortOrder.trim() !== '' ? Number(subSortOrder) : undefined;
    await props.onSaveSubject({
      id: makeUniqueId('sub'),
      schoolId: props.dataset.school.id,
      code,
      name,
      isShared: subIsShared || targetDeptIds.length === 0,
      isCore: subIsCore,
      ...(typeof parsedOrder === 'number' && Number.isFinite(parsedOrder) ? { sortOrder: parsedOrder } : {}),
      departmentIds: targetDeptIds,
      departmentId: targetDeptIds[0],
      arm: subIsShared || targetDeptIds.length === 0 ? 'ALL' : firstDept?.code ?? '',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    setSubCode('');
    setSubName('');
    setSubIsCore(false);
    setSubSortOrder('');
    setSubDeptIds([]);
    flash(`Added "${code} | ${name}" to the central subject catalogue.`);
  };

  const handleBulkAddSubjects = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const lines = bulkSubjectsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setError('Enter at least one subject line (e.g. "ENG, English Language").');
      return;
    }
    const existingList = [...props.dataset.subjects];
    const toCreate: Subject[] = [];
    const skipped: string[] = [];
    const now = new Date().toISOString();

    for (const line of lines) {
      const parts = line.split(/[|,;\t]/).map((p) => p.trim()).filter(Boolean);
      const rawCode = parts.length >= 2 ? parts[0] : '';
      const rawName = parts.length >= 2 ? parts.slice(1).join(' ') : parts[0];
      const name = rawName.trim();
      const autoCode = rawCode
        ? formatCodeUppercase(rawCode)
        : formatCodeUppercase(
            name
              .replace(/[^a-zA-Z0-9\s]/g, '')
              .split(/\s+/)
              .map((w) => w.slice(0, 3))
              .join('')
              .slice(0, 6)
          );
      if (!name || !autoCode) {
        skipped.push(line);
        continue;
      }
      const dup = isDuplicateSubject([...existingList, ...toCreate], name, autoCode);
      if (dup.duplicate) {
        skipped.push(`${autoCode} (${name})`);
        continue;
      }
      toCreate.push({
        id: makeUniqueId('sub'),
        schoolId: props.dataset.school.id,
        code: autoCode,
        name,
        isShared: true,
        departmentIds: [],
        arm: 'ALL',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (toCreate.length === 0) {
      setError(
        `No new subjects were added.${skipped.length ? ` Skipped duplicates/invalid: ${skipped.join(', ')}.` : ''}`
      );
      return;
    }
    await props.onSaveSubjectsBulk(toCreate);
    setBulkSubjectsText('');
    setShowBulkAddSubjects(false);
    flash(
      `Registered ${toCreate.length} subject(s) in All Subject.${
        skipped.length ? ` Skipped ${skipped.length} duplicate/invalid line(s).` : ''
      }`
    );
  };

  const handleSaveSubjectEdit = async (sub: Subject) => {
    setError('');
    const code = normalizeCode(editSubCode);
    const name = editSubName.trim();
    const dup = isDuplicateSubject(props.dataset.subjects, name, code, sub.id);
    if (dup.duplicate) {
      setError(dup.message ?? 'Duplicate subject.');
      return;
    }
    const parsedOrder = editSubSortOrder.trim() !== '' ? Number(editSubSortOrder) : undefined;
    await props.onSaveSubject(
      {
        ...sub,
        code,
        name,
        isCore: editSubIsCore,
        sortOrder:
          typeof parsedOrder === 'number' && Number.isFinite(parsedOrder) ? parsedOrder : undefined,
        updatedAt: new Date().toISOString(),
      },
      sub
    );
    setEditingSubId(null);
    flash(`Updated subject "${code} | ${name}". Historical results stay linked by stable ID.`);
  };

  const handleToggleSubjectActive = async (sub: Subject) => {
    const nextActive = !isEntityActive(sub);
    await props.onSaveSubject(
      { ...sub, isActive: nextActive, updatedAt: new Date().toISOString() },
      sub
    );
    flash(`${sub.name} marked ${nextActive ? 'Active' : 'Inactive'}.`);
  };

  const handleApplyBulkDepartments = async () => {
    setError('');
    if (selectedSubjectIds.length === 0) return;
    if (!bulkIsShared && bulkDeptIds.length === 0) {
      setError('Select at least one section or choose "Shared (All Sections)".');
      return;
    }
    const targetSubjects = props.dataset.subjects.filter((s) => selectedSubjectIds.includes(s.id));
    const firstDept = !bulkIsShared && bulkDeptIds[0] ? deptMap.get(bulkDeptIds[0]) : undefined;
    const now = new Date().toISOString();
    const updated: Subject[] = targetSubjects.map((s) =>
      bulkIsShared
        ? { ...s, isShared: true, departmentIds: [], departmentId: undefined, arm: 'ALL', updatedAt: now }
        : { ...s, isShared: false, departmentIds: bulkDeptIds, departmentId: bulkDeptIds[0], arm: firstDept?.code ?? '', updatedAt: now }
    );
    await props.onSaveSubjectsBulk(updated);
    setSelectedSubjectIds([]);
    setBulkDeptIds([]);
    setBulkIsShared(false);
    flash(`Updated section category for ${updated.length} subject(s).`);
  };

  // --- Handlers: D. Class Subject Configuration ---
  const toggleDraftSubject = (subjectId: string) => {
    if (!selectedCfgClass) return;
    const base = cfgDraftSubjectIds ?? selectedCfgClass.subjectIds;
    const next = base.includes(subjectId)
      ? base.filter((id) => id !== subjectId)
      : [...base, subjectId];
    setCfgDraftSubjectIds(next);
  };

  const handleSaveClassSubjects = async () => {
    if (!selectedCfgClass) return;
    setError('');
    const nextIds = cfgDraftSubjectIds ?? selectedCfgClass.subjectIds;
    const now = new Date().toISOString();
    const selectedParts = resolveClassParts(selectedCfgClass, props.dataset.departments);

    let targets: SchoolClass[] = [selectedCfgClass];
    if (cfgApplyScope === 'track') {
      if (!selectedParts.sectionDepartmentId) {
        setError('This class has no nested Department assigned. Select a single class, Section, or multiple classes instead.');
        return;
      }
      targets = props.dataset.classes.filter((c) => {
        if (c.isArchived || c.isActive === false) return false;
        const p = resolveClassParts(c, props.dataset.departments);
        return (
          p.departmentId === selectedParts.departmentId &&
          p.sectionDepartmentId === selectedParts.sectionDepartmentId
        );
      });
    } else if (cfgApplyScope === 'section') {
      if (!selectedParts.departmentId) {
        setError('This class has no Section assigned.');
        return;
      }
      targets = props.dataset.classes.filter((c) => {
        if (c.isArchived || c.isActive === false) return false;
        return resolveClassParts(c, props.dataset.departments).departmentId === selectedParts.departmentId;
      });
    } else if (cfgApplyScope === 'multi') {
      const selectedSet = new Set(cfgMultiClassIds);
      targets = props.dataset.classes.filter((c) => selectedSet.has(c.id));
      if (targets.length === 0) {
        setError('Select at least one target class to apply these subjects.');
        return;
      }
    }

    for (const target of targets) {
      await props.onSaveClassSubjects(
        { ...target, subjectIds: [...nextIds], updatedAt: now },
        target.subjectIds
      );
    }
    setCfgDraftSubjectIds(null);
    if (targets.length === 1) {
      flash(
        `Saved ${nextIds.length} approved subject(s) for ${formatClassHierarchyLabel(targets[0], props.dataset.departments)}. Historical scores remain intact.`
      );
    } else {
      flash(
        `Applied ${nextIds.length} approved subject(s) across ${targets.length} classes. Each class retains independent student records, teachers, and results.`
      );
    }
  };

  const allTabs: { id: StructureTab; label: string; icon: React.ReactNode }[] = [
    { id: 'departments', label: 'Sections', icon: <Layers className="w-4 h-4" /> },
    { id: 'arms', label: 'Arms / Levels', icon: <Sliders className="w-4 h-4" /> },
    { id: 'subjects', label: 'All Subject', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'class_subjects', label: 'Class Subject Setup', icon: <CheckSquare className="w-4 h-4" /> },
  ];
  const visibleTabs =
    mode === 'departments_arms'
      ? allTabs.filter((t) => t.id === 'departments' || t.id === 'arms')
      : mode === 'all'
      ? allTabs
      : [];

  const headingTitle =
    mode === 'subjects'
      ? 'All Subject'
      : mode === 'class_subjects'
      ? 'Class Subject Setup'
      : mode === 'departments_arms'
      ? 'Sections & Arms'
      : 'Sections & Subjects';

  const headingDesc =
    mode === 'subjects'
      ? 'Central school subject register. Register each subject once with a unique code and reuse it across classes.'
      : mode === 'class_subjects'
      ? 'Link approved active subjects from All Subject to each registered class in All Classes. Historical scores are always preserved.'
      : mode === 'departments_arms'
      ? 'Manage school sections and reusable arms/levels separately from individual classes.'
      : "Configure your school's sections, reusable arms/levels, single central subject catalogue, and per-class approved subjects without duplicating records.";

  return (
    <div className="space-y-6">
      {mode !== 'departments_arms' ? (
        <div>
          <h1 className="text-2xl font-bold text-[#0F2A44]">{headingTitle}</h1>
          <p className="text-sm text-slate-600 mt-1">{headingDesc}</p>
        </div>
      ) : (
        <div>
          <h2 className="text-lg font-bold text-[#0F2A44]">{headingTitle}</h2>
          <p className="text-xs text-slate-600 mt-0.5">{headingDesc}</p>
        </div>
      )}

      {/* Section Tabs (hidden on single-purpose standalone menus) */}
      {visibleTabs.length > 0 && (
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3" role="tablist">
          {visibleTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              onClick={() => {
                const switchTab = () => {
                  setTab(t.id);
                  setError('');
                  setFeedback('');
                };
                if (activeTab === 'class_subjects' && cfgDraftSubjectIds !== null) {
                  cfgGuard.requestClose(() => {
                    setCfgDraftSubjectIds(null);
                    switchTab();
                  });
                } else {
                  switchTab();
                }
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                activeTab === t.id
                  ? 'bg-[#0F2A44] text-white border-[#0F2A44]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
      )}

      <ActionNotice
        message={error}
        kind="error"
        duration="6s"
        onDismiss={() => setError('')}
      />
      <ActionNotice
        message={feedback}
        kind="success"
        duration="4s"
        onDismiss={() => setFeedback('')}
      />

      {/* SECTION A: SECTIONS */}
      {activeTab === 'departments' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-[#0F2A44]">A. Sections</h2>
            <p className="text-xs text-slate-500">
              Create academic sections with unique abbreviations (e.g. Science / SCI, Art / ART, Arabic / ARB). Deactivate instead of deleting when classes or historical results exist.
            </p>
          </div>

          {props.canManage && (
            <form onSubmit={handleAddDept} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                required
                value={deptCode}
                onChange={(e) => setDeptCode(formatCodeUppercase(e.target.value))}
                placeholder="Abbreviation (e.g. SCI)"
                maxLength={12}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase font-mono"
              />
              <input
                required
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder="Section Name (e.g. Science)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                value={deptDesc}
                onChange={(e) => setDeptDesc(e.target.value)}
                placeholder="Description (optional)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F2A44] text-white px-4 py-2 text-sm font-semibold hover:bg-[#163A5F]"
              >
                <Plus className="w-4 h-4" />
                Add Section
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {sortedDepartments.map((dept) => {
              const active = isEntityActive(dept);
              const linkedClasses = props.dataset.classes.filter(
                (c) => resolveClassParts(c, props.dataset.departments).departmentId === dept.id
              );
              const linkedClassIds = new Set(linkedClasses.map((c) => c.id));
              const linkedStudentsCount = props.dataset.students.filter((s) =>
                linkedClassIds.has(s.classId)
              ).length;
              const linkedSubjectsCount = props.dataset.subjects.filter((sub) =>
                subjectBelongsToDept(sub, dept.id)
              ).length;
              const isEditing = editingDeptId === dept.id;
              return (
                <div
                  key={dept.id}
                  className={`border rounded-xl p-4 space-y-3 ${
                    active ? 'border-slate-200 bg-slate-50/60' : 'border-amber-200 bg-amber-50/40'
                  }`}
                >
                  {isEditing ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          value={editDeptCode}
                          onChange={(e) => setEditDeptCode(e.target.value)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs uppercase font-mono"
                        />
                        <input
                          value={editDeptName}
                          onChange={(e) => setEditDeptName(e.target.value)}
                          className="col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <input
                        value={editDeptDesc}
                        onChange={(e) => setEditDeptDesc(e.target.value)}
                        placeholder="Description"
                        className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        value={editDeptArmLabels}
                        onChange={(e) => setEditDeptArmLabels(e.target.value)}
                        placeholder="Mapped Arms (optional, e.g. A or B, C)"
                        className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSaveDeptEdit(dept)}
                          className="rounded bg-[#0F2A44] text-white px-3 py-1 text-xs font-semibold"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDeptId(null)}
                          className="rounded border border-slate-300 bg-white px-3 py-1 text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#0F2A44] bg-white border border-slate-200 px-2 py-0.5 rounded">
                            {dept.code}
                          </span>
                          <h3 className="font-bold text-slate-900 text-sm">{dept.name}</h3>
                          <span className={`text-[11px] font-semibold ${active ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {active ? 'Active' : 'Inactive'}
                          </span>
                        </div>
                        {dept.description && <p className="text-xs text-slate-500 mt-1">{dept.description}</p>}
                        {Array.isArray(dept.defaultArmLabels) && dept.defaultArmLabels.length > 0 && (
                          <p className="text-[11px] text-slate-600 mt-1">
                            Mapped Arms: <strong className="font-mono text-slate-900">{dept.defaultArmLabels.join(', ')}</strong>
                          </p>
                        )}
                      </div>
                      {props.canManage && (
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDeptId(dept.id);
                              setEditDeptCode(dept.code);
                              setEditDeptName(dept.name);
                              setEditDeptDesc(dept.description ?? '');
                              setEditDeptArmLabels((dept.defaultArmLabels ?? []).join(', '));
                            }}
                            className="text-slate-600 hover:text-[#0F2A44]"
                            aria-label={`Edit ${dept.name}`}
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleDeptActive(dept)}
                            className="text-xs font-semibold text-[#0F2A44] hover:underline"
                          >
                            {active ? 'Deactivate' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSafeDeleteDept(dept)}
                            className="text-slate-400 hover:text-red-600"
                            aria-label={`Delete ${dept.name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="text-xs text-slate-600 pt-2 border-t border-slate-200 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-medium text-slate-700">
                      <span>
                        Classes: <strong className="font-mono text-slate-950">{linkedClasses.length}</strong>
                      </span>
                      <span>
                        Students: <strong className="font-mono text-slate-950">{linkedStudentsCount}</strong>
                      </span>
                      <span>
                        Subjects: <strong className="font-mono text-slate-950">{linkedSubjectsCount}</strong>
                      </span>
                    </div>
                    <div>
                      <span className="font-semibold">Registered Classes:</span>{' '}
                      {linkedClasses.length
                        ? linkedClasses
                            .map((c) => {
                              const p = resolveClassParts(c, props.dataset.departments);
                              const trackLabel = p.sectionDepartmentName ? `${p.sectionDepartmentName} / ` : '';
                              const armLabel = p.streamArm
                                ? /^arm\s+/i.test(p.streamArm)
                                  ? ` / ${p.streamArm}`
                                  : ` / Arm ${p.streamArm}`
                                : '';
                              return `${trackLabel}${p.classLevel}${armLabel}${p.code ? ` (${p.code})` : ''}`;
                            })
                            .join(', ')
                        : 'None assigned yet'}
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-200 space-y-2">
                    <p className="text-[11px] font-semibold text-slate-700">
                      Departments inside {dept.name} ({dept.tracks?.length ?? 0})
                    </p>
                    {(dept.tracks ?? []).length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {(dept.tracks ?? []).map((tr) => (
                          <span
                            key={tr.id}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] text-slate-800"
                          >
                            <span className="font-mono font-semibold text-[#0F2A44]">{tr.code}</span>
                            <span>{tr.name}</span>
                            {props.canManage && (
                              <button
                                type="button"
                                onClick={() => void handleRemoveSectionTrack(dept, tr.id)}
                                className="text-slate-400 hover:text-red-600 font-bold leading-none"
                                aria-label={`Remove department ${tr.name} from ${dept.name}`}
                              >
                                ×
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                    {props.canManage && (
                      <div className="flex flex-wrap gap-1.5">
                        <input
                          value={trackDrafts[dept.id]?.name ?? ''}
                          onChange={(e) =>
                            setTrackDrafts((prev) => ({
                              ...prev,
                              [dept.id]: { code: prev[dept.id]?.code ?? '', name: e.target.value },
                            }))
                          }
                          placeholder="Dept name (e.g. SAS, SIS)"
                          className="flex-1 min-w-[130px] rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                        />
                        <input
                          value={trackDrafts[dept.id]?.code ?? ''}
                          onChange={(e) =>
                            setTrackDrafts((prev) => ({
                              ...prev,
                              [dept.id]: {
                                name: prev[dept.id]?.name ?? '',
                                code: formatCodeUppercase(e.target.value),
                              },
                            }))
                          }
                          placeholder="Code"
                          maxLength={12}
                          className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-mono uppercase"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddSectionTrack(dept)}
                          className="rounded bg-white border border-slate-300 hover:border-[#0F2A44] text-[#0F2A44] px-2.5 py-1 text-[11px] font-semibold"
                        >
                          + Dept
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {sortedDepartments.length === 0 && (
              <p className="text-sm text-slate-500 col-span-full py-4">No sections created yet.</p>
            )}
          </div>
        </div>
      )}

      {/* SECTION B: ARMS / LEVELS */}
      {activeTab === 'arms' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-[#0F2A44]">B. Arms / Levels (Reusable School-Wide)</h2>
            <p className="text-xs text-slate-500">
              Create each arm or level ONCE (e.g. SS 1 / SS1, SS 2 / SS2). Reuse the same arm across Science, Art, Arabic, or any section — never duplicate SS1 per section.
            </p>
          </div>

          {props.canManage && (
            <form onSubmit={handleAddArm} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                value={armName}
                onChange={(e) => setArmName(e.target.value)}
                placeholder="Arm / Level Name (e.g. SS 1)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                required
                value={armCode}
                onChange={(e) => setArmCode(e.target.value)}
                placeholder="Abbreviation (e.g. SS1)"
                maxLength={16}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase font-mono"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F2A44] text-white px-4 py-2 text-sm font-semibold hover:bg-[#163A5F]"
              >
                <Plus className="w-4 h-4" />
                Add Arm / Level
              </button>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50 border-y border-slate-200 text-left text-xs uppercase tracking-wide text-slate-600">
                  <th className="py-2.5 px-3 w-12 text-center">S/N</th>
                  <th className="py-2.5 px-3">Abbreviation</th>
                  <th className="py-2.5 px-3">Arm / Level Name</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Classes Reusing This Arm</th>
                  {props.canManage && <th className="py-2.5 px-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedArms.map((arm, idx) => {
                  const active = isEntityActive(arm);
                  const usingClasses = props.dataset.classes.filter(
                    (c) => c.armId === arm.id || (!c.armId && c.arm === arm.name)
                  );
                  const isEditing = editingArmId === arm.id;
                  return (
                    <tr key={arm.id}>
                      <td className="py-2.5 px-3 text-center font-mono text-xs text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#0F2A44]">
                        {isEditing ? (
                          <input
                            value={editArmCode}
                            onChange={(e) => setEditArmCode(e.target.value)}
                            className="w-24 rounded border border-slate-300 px-2 py-1 text-xs uppercase"
                          />
                        ) : (
                          arm.code
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900">
                        {isEditing ? (
                          <input
                            value={editArmName}
                            onChange={(e) => setEditArmName(e.target.value)}
                            className="w-40 rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                        ) : (
                          arm.name
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-xs font-semibold">
                        <span className={active ? 'text-emerald-700' : 'text-amber-700'}>
                          {active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">
                        {usingClasses.length
                          ? usingClasses
                              .map((c) => formatClassHierarchyLabel(c, props.dataset.departments))
                              .join(', ')
                          : 'Not yet assigned'}
                      </td>
                      {props.canManage && (
                        <td className="py-2.5 px-3 text-right space-x-2 text-xs">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleSaveArmEdit(arm)}
                                className="font-semibold text-[#0F2A44] hover:underline"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingArmId(null)}
                                className="text-slate-500 hover:underline"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingArmId(arm.id);
                                  setEditArmName(arm.name);
                                  setEditArmCode(arm.code);
                                }}
                                className="font-semibold text-[#0F2A44] hover:underline"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRequestDeleteArm(arm)}
                                className="inline-flex items-center gap-1 font-semibold text-red-600 hover:text-red-700 hover:underline"
                                aria-label={`Delete ${arm.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Delete
                              </button>
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
                {sortedArms.length === 0 && (
                  <tr>
                    <td colSpan={props.canManage ? 6 : 5} className="py-8 text-center text-slate-500">
                      No arms/levels configured yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION C: ALL SUBJECTS — CENTRAL SUBJECT CATALOGUE */}
      {activeTab === 'subjects' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[#0F2A44]">Central Subject Register</h2>
              <p className="text-xs text-slate-500">
                Register each school subject ONCE with a stable unique ID (e.g. English Language / ENG). Reuse the same subject across Science, Art, and Arabic classes.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={subSearch}
                  onChange={(e) => setSubSearch(e.target.value)}
                  placeholder="Search subjects..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <select
                aria-label="Filter subjects by section"
                value={subDeptFilter}
                onChange={(e) => setSubDeptFilter(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
              >
                <option value="all">All Sections</option>
                <option value="shared">Shared (All)</option>
                {sortedDepartments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter subjects by status"
                value={subStatusFilter}
                onChange={(e) => setSubStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
              >
                <option value="all">All Statuses</option>
                <option value="active">Active Only</option>
                <option value="inactive">Inactive Only</option>
              </select>
            </div>
          </div>

          {props.canManage && (
            <form onSubmit={handleAddSubject} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  required
                  value={subCode}
                  onChange={(e) => setSubCode(e.target.value)}
                  placeholder="Code (e.g. ENG)"
                  maxLength={12}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm uppercase font-mono"
                />
                <input
                  required
                  value={subName}
                  onChange={(e) => setSubName(e.target.value)}
                  placeholder="Subject Name (e.g. English Language)"
                  className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F2A44] text-white px-4 py-2 text-sm font-semibold hover:bg-[#163A5F]"
                >
                  <Plus className="w-4 h-4" />
                  Add Subject
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  Register subjects one-by-one above or add multiple subjects at once.
                </span>
                <button
                  type="button"
                  onClick={() => setShowBulkAddSubjects((v) => !v)}
                  className="text-xs font-semibold text-[#0F2A44] hover:underline"
                >
                  {showBulkAddSubjects ? 'Hide Bulk Add' : '+ Register Multiple Subjects'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-1.5 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={subIsShared}
                    onChange={(e) => setSubIsShared(e.target.checked)}
                  />
                  Shared across ALL sections
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={subIsCore}
                    onChange={(e) => setSubIsCore(e.target.checked)}
                  />
                  Core Subject (Report Card top 4 after English &amp; Maths)
                </label>
                <label className="inline-flex items-center gap-1.5 text-slate-700">
                  <span>Order:</span>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={subSortOrder}
                    onChange={(e) => setSubSortOrder(e.target.value)}
                    placeholder="Auto"
                    className="w-16 rounded border border-slate-300 bg-white px-2 py-0.5 text-xs tabular-nums"
                  />
                </label>
                {!subIsShared &&
                  sortedDepartments.map((d) => {
                    const checked = subDeptIds.includes(d.id);
                    return (
                      <label
                        key={d.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border cursor-pointer ${
                          checked ? 'bg-[#0F2A44] text-white border-[#0F2A44]' : 'bg-white border-slate-300 text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={checked}
                          onChange={() =>
                            setSubDeptIds((prev) =>
                              prev.includes(d.id) ? prev.filter((id) => id !== d.id) : [...prev, d.id]
                            )
                          }
                        />
                        {d.code} — {d.name}
                      </label>
                    );
                  })}
              </div>
            </form>
          )}

          {props.canManage && showBulkAddSubjects && (
            <form
              onSubmit={handleBulkAddSubjects}
              className="p-4 rounded-xl bg-blue-50/60 border border-blue-200 space-y-3"
            >
              <div>
                <h3 className="text-sm font-semibold text-[#0F2A44]">Register Multiple Subjects</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Enter one subject per line as <code>CODE, Subject Name</code> (e.g. <code>ENG, English Language</code>). Duplicates are automatically skipped.
                </p>
              </div>
              <textarea
                rows={4}
                value={bulkSubjectsText}
                onChange={(e) => setBulkSubjectsText(e.target.value)}
                placeholder={'ENG, English Language\nMTH, Mathematics\nBIO, Biology\nCHE, Chemistry'}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="rounded-lg bg-[#0F2A44] text-white px-4 py-1.5 text-xs font-semibold hover:bg-[#163A5F]"
                >
                  Save All Subjects
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBulkSubjectsText('');
                    setShowBulkAddSubjects(false);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* Bulk multi-select section categorization */}
          {props.canManage && selectedSubjectIds.length > 0 && (
            <div className="p-3.5 rounded-lg border border-[#0F2A44]/25 bg-[#0F2A44]/5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#0F2A44]">
                  {selectedSubjectIds.length} subject(s) selected — assign section category in bulk
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSubjectIds([]);
                    setBulkDeptIds([]);
                    setBulkIsShared(false);
                  }}
                  className="text-slate-600 font-semibold hover:underline"
                >
                  Clear Selection
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkIsShared}
                    onChange={(e) => {
                      setBulkIsShared(e.target.checked);
                      if (e.target.checked) setBulkDeptIds([]);
                    }}
                  />
                  Shared (All Sections)
                </label>
                {sortedDepartments.map((d) => {
                  const checked = !bulkIsShared && bulkDeptIds.includes(d.id);
                  return (
                    <label
                      key={d.id}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border cursor-pointer ${
                        checked ? 'bg-[#0F2A44] text-white border-[#0F2A44]' : 'bg-white border-slate-300 text-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={checked}
                        onChange={() => {
                          setBulkIsShared(false);
                          setBulkDeptIds((prev) =>
                            prev.includes(d.id) ? prev.filter((id) => id !== d.id) : [...prev, d.id]
                          );
                        }}
                      />
                      {d.code} — {d.name}
                    </label>
                  );
                })}
                <button
                  type="button"
                  disabled={!bulkIsShared && bulkDeptIds.length === 0}
                  onClick={() => void handleApplyBulkDepartments()}
                  className="ml-auto rounded-lg bg-[#0F2A44] text-white px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                >
                  Apply to Selected
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50 border-y border-slate-200 text-left text-xs uppercase tracking-wide text-slate-600">
                  {props.canManage && (
                    <th className="py-2.5 px-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all visible subjects"
                        checked={allVisibleSelected}
                        onChange={() =>
                          setSelectedSubjectIds((prev) =>
                            allVisibleSelected
                              ? prev.filter((id) => !visibleSubjectIds.includes(id))
                              : Array.from(new Set([...prev, ...visibleSubjectIds]))
                          )
                        }
                      />
                    </th>
                  )}
                  <th className="py-2.5 px-3 w-12 text-center">S/N</th>
                  <th className="py-2.5 px-3">Code</th>
                  <th className="py-2.5 px-3">Subject</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Classes Using Subject</th>
                  {props.canManage && <th className="py-2.5 px-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSubjects.map((sub, idx) => {
                  const active = isEntityActive(sub);
                  const isShared = Boolean(
                    sub.isShared || (!sub.departmentId && (!sub.departmentIds || sub.departmentIds.length === 0))
                  );
                  const deptLabel = isShared
                    ? 'Shared (All)'
                    : resolveSubjectDeptIds(sub)
                        .map((id) => deptMap.get(id)?.code)
                        .filter(Boolean)
                        .join(', ') || 'Shared (All)';
                  const usedClasses = getClassesUsingSubject(props.dataset.classes, sub.id);
                  const isEditing = editingSubId === sub.id;
                  const isSelected = selectedSubjectIds.includes(sub.id);

                  return (
                    <tr key={sub.id} className={isSelected ? 'bg-[#0F2A44]/5' : 'hover:bg-slate-50/70'}>
                      {props.canManage && (
                        <td className="py-2.5 px-3">
                          <input
                            type="checkbox"
                            aria-label={`Select ${sub.name}`}
                            checked={isSelected}
                            onChange={() =>
                              setSelectedSubjectIds((prev) =>
                                prev.includes(sub.id) ? prev.filter((id) => id !== sub.id) : [...prev, sub.id]
                              )
                            }
                          />
                        </td>
                      )}
                      <td className="py-2.5 px-3 text-center font-mono text-xs text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#0F2A44]">
                        {isEditing ? (
                          <input
                            value={editSubCode}
                            onChange={(e) => setEditSubCode(e.target.value)}
                            className="w-20 rounded border border-slate-300 px-2 py-1 text-xs uppercase"
                          />
                        ) : (
                          sub.code
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900">
                        {isEditing ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              value={editSubName}
                              onChange={(e) => setEditSubName(e.target.value)}
                              className="w-44 rounded border border-slate-300 px-2 py-1 text-xs"
                            />
                            <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={editSubIsCore}
                                onChange={(e) => setEditSubIsCore(e.target.checked)}
                              />
                              Core
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={99}
                              value={editSubSortOrder}
                              onChange={(e) => setEditSubSortOrder(e.target.value)}
                              placeholder="Order"
                              className="w-16 rounded border border-slate-300 px-2 py-1 text-[11px] tabular-nums"
                            />
                          </div>
                        ) : (
                          <span>
                            {formatSubjectDisplay(sub.code, sub.name)}
                            {sub.isCore && (
                              <span className="ml-2 text-[10px] font-bold uppercase text-blue-900 border border-blue-200 bg-blue-50 px-1.5 py-0.5 rounded">
                                CORE
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-700">{deptLabel}</td>
                      <td className="py-2.5 px-3 text-xs font-semibold">
                        <span className={active ? 'text-emerald-700' : 'text-amber-700'}>
                          {active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">
                        {usedClasses.length
                          ? `${usedClasses.length}: ${usedClasses.map((c) => c.code || c.name).join(', ')}`
                          : 'None configured'}
                      </td>
                      {props.canManage && (
                        <td className="py-2.5 px-3 text-right space-x-2 text-xs">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleSaveSubjectEdit(sub)}
                                className="font-semibold text-[#0F2A44] hover:underline"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingSubId(null)}
                                className="text-slate-500 hover:underline"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingSubId(sub.id);
                                  setEditSubName(sub.name);
                                  setEditSubCode(sub.code);
                                  setEditSubIsCore(Boolean(sub.isCore));
                                  setEditSubSortOrder(
                                    typeof sub.sortOrder === 'number' ? String(sub.sortOrder) : ''
                                  );
                                }}
                                className="font-semibold text-[#0F2A44] hover:underline"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleSubjectActive(sub)}
                                className="font-semibold text-slate-600 hover:underline"
                              >
                                {active ? 'Deactivate' : 'Activate'}
                              </button>
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
                {filteredSubjects.length === 0 && (
                  <tr>
                    <td colSpan={props.canManage ? 8 : 6} className="py-8 text-center text-slate-500">
                      No subjects match your current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION D: CLASS SUBJECT CONFIGURATION */}
      {activeTab === 'class_subjects' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-[#0F2A44]">Class Subject Configuration</h2>
            <p className="text-xs text-slate-500">
              Choose which active subjects from the central catalogue each class is authorized to study. Subject Teacher assignment is handled separately by each class&apos;s Class Master.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <select
              aria-label="Filter by Section"
              value={cfgDeptId}
              onChange={(e) => {
                setCfgDeptId(e.target.value);
                setCfgTrackId('all');
                setCfgDraftSubjectIds(null);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All Sections</option>
              {sortedDepartments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by Department"
              value={cfgTrackId}
              onChange={(e) => {
                setCfgTrackId(e.target.value);
                setCfgDraftSubjectIds(null);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All Departments</option>
              {cfgTrackOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by Arm / Level"
              value={cfgArmId}
              onChange={(e) => {
                setCfgArmId(e.target.value);
                setCfgDraftSubjectIds(null);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All Arms / Levels</option>
              {sortedArms.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.code})
                </option>
              ))}
            </select>
            <select
              aria-label="Select Class to Configure"
              value={selectedCfgClass?.id ?? ''}
              onChange={(e) => {
                setCfgClassId(e.target.value);
                setCfgDraftSubjectIds(null);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-[#0F2A44]"
            >
              {filteredCfgClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {formatClassHierarchyLabel(c, props.dataset.departments)}
                  {c.isActive === false ? ' [Inactive]' : ''}
                </option>
              ))}
            </select>
          </div>

          {!selectedCfgClass ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No matching classes found. Create classes under <strong>Classes &amp; Assignments</strong> first.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs">
                <div className="space-y-1">
                  <span>
                    Configuring:{' '}
                    <strong className="text-[#0F2A44]">
                      {formatClassHierarchyLabel(selectedCfgClass, props.dataset.departments)}
                    </strong>{' '}
                    — <strong>{currentCfgSubjectIds.length}</strong> subject(s) selected
                  </span>
                  {props.canManage && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                      <label className="font-semibold text-slate-700">Apply to:</label>
                      <select
                        aria-label="Subject allocation target scope"
                        value={cfgApplyScope}
                        onChange={(e) =>
                          setCfgApplyScope(e.target.value as 'single' | 'track' | 'section' | 'multi')
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                      >
                        <option value="single">Selected class only</option>
                        <option value="track">All active classes in same Department</option>
                        <option value="section">All active classes in same Section</option>
                        <option value="multi">Multiple selected classes</option>
                      </select>
                    </div>
                  )}
                </div>
                {props.canManage && (
                  <div className="flex items-center gap-2">
                    {cfgDraftSubjectIds !== null && (
                      <button
                        type="button"
                        onClick={() => cfgGuard.requestClose(() => setCfgDraftSubjectIds(null))}
                        className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={cfgDraftSubjectIds === null}
                      onClick={() => void handleSaveClassSubjects()}
                      className="rounded-lg bg-[#0F2A44] text-white px-4 py-1.5 text-xs font-semibold hover:bg-[#163A5F] disabled:opacity-40"
                    >
                      Save Class-Subject Configuration
                    </button>
                  </div>
                )}
              </div>

              {props.canManage && cfgApplyScope === 'multi' && (
                <div className="p-3 bg-blue-50/50 border border-blue-200 rounded-lg space-y-2">
                  <p className="text-[11px] font-semibold text-[#0F2A44]">
                    Choose exact classes to receive this subject set ({cfgMultiClassIds.length} selected):
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {props.dataset.classes
                      .filter((c) => !c.isArchived)
                      .map((c) => {
                        const checked = cfgMultiClassIds.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] cursor-pointer ${
                              checked
                                ? 'bg-[#0F2A44] text-white border-[#0F2A44]'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setCfgMultiClassIds((prev) =>
                                  prev.includes(c.id)
                                    ? prev.filter((id) => id !== c.id)
                                    : [...prev, c.id]
                                )
                              }
                            />
                            <span>{formatClassHierarchyLabel(c, props.dataset.departments)}</span>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {activeCatalogueSubjects.map((sub) => {
                  const checked = currentCfgSubjectIds.includes(sub.id);
                  return (
                    <label
                      key={sub.id}
                      className={`flex items-center gap-2.5 p-3 rounded-lg border text-sm cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#0F2A44] text-white border-[#0F2A44]'
                          : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!props.canManage}
                        checked={checked}
                        onChange={() => toggleDraftSubject(sub.id)}
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-xs truncate">
                          {formatSubjectDisplay(sub.code, sub.name)}
                        </p>
                        <p className={`text-[11px] ${checked ? 'text-blue-100' : 'text-slate-500'}`}>
                          {sub.isShared ? 'Shared across sections' : 'Section-specific'}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500">
                Note: Unchecking a subject removes it from future score entry for this class without deleting historical scores or report-card snapshots.
              </p>
            </div>
          )}
        </div>
      )}

      <ConfirmDiscardModal
        open={cfgGuard.confirmOpen}
        title="Discard unsaved subject setup changes?"
        message="You have unsaved changes to this class's approved subjects. Discard them without saving?"
        onConfirmDiscard={cfgGuard.handleConfirmDiscard}
        onContinueEditing={cfgGuard.handleContinueEditing}
      />

      {pendingDeleteArm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-arm-modal-title"
        >
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
            <div className="space-y-1">
              <h3 id="delete-arm-modal-title" className="text-base font-bold text-slate-950">
                Delete Arm / Level?
              </h3>
              <p className="text-xs text-slate-600">
                Are you sure you want to permanently delete{' '}
                <strong className="text-slate-900">
                  {pendingDeleteArm.name} ({pendingDeleteArm.code})
                </strong>{' '}
                from your reusable school-wide arms/levels? This action cannot be undone.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={deletingArm}
                onClick={() => setPendingDeleteArm(null)}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingArm}
                onClick={() => void handleConfirmDeleteArm()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                {deletingArm ? 'Deleting...' : 'Delete Arm / Level'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
