import React, { useMemo, useRef, useState } from 'react';
import { QrCode, Upload, UserPlus } from 'lucide-react';
import type {
  RoleTemplate,
  SchoolDataset,
  SchoolMember,
  SchoolPermission,
  Student,
  TeacherInvitation,
} from '../../types/smartreport';
import {
  ALL_PERMISSIONS,
  applyCustomRoleTemplatesToMember,
  applyRolePresetToMember,
  canRemoveSchoolMember,
  canToggleMemberStatus,
  countApprovedPrincipals,
  formatRoleTemplatesLabel,
  mergeRoleTemplatesPermissions,
  resolveRolePresetKey,
  resolveStaffDisplayRole,
  ROLE_PRESET_TEMPLATES,
  ROLE_TEMPLATE_LABELS,
  SCHOOL_SELECTABLE_ROLES,
  STAFF_ROLE_PRESET_OPTIONS,
  type StaffRolePresetKey,
} from '../../utils/permissions';
import {
  compareByName,
  formatClassFullLabel,
  formatClassWithArm,
  generateActivationCode,
  generateNextStaffIds,
  generateNextStudentIds,
  parseBulkStudentLines,
} from '../../utils/academicEngine';
import { generateSecureToken, makeUniqueId, sha256Hex } from '../../utils/security';
import { MaintenanceNotice, StatusText } from '../StatusText';
import { QrInviteModal } from '../QrInviteModal';

export function StudentsPanel({
  dataset,
  canManage,
  scopedClassIds,
  manageableClassIds,
  maintenance,
  onSaveStudent,
  onBulkSaveStudents,
  onViewStudentHistory,
}: {
  dataset: SchoolDataset;
  canManage: boolean;
  scopedClassIds?: string[];
  manageableClassIds?: string[];
  maintenance?: { underMaintenance: boolean; reason: string };
  onSaveStudent: (student: Student) => void;
  onBulkSaveStudents: (students: Student[]) => void;
  onViewStudentHistory: (studentId: string) => void;
}) {
  const availableClasses = useMemo(() => {
    if (!scopedClassIds) return dataset.classes;
    const allowed = new Set(scopedClassIds);
    return dataset.classes.filter((c) => allowed.has(c.id));
  }, [dataset.classes, scopedClassIds]);

  const registrableClasses = useMemo(() => {
    const source = manageableClassIds ?? scopedClassIds;
    if (!source) return dataset.classes;
    const allowed = new Set(source);
    return dataset.classes.filter((c) => allowed.has(c.id));
  }, [dataset.classes, manageableClassIds, scopedClassIds]);

  const scopedStudents = useMemo(() => {
    if (!scopedClassIds) return dataset.students;
    const allowed = new Set(scopedClassIds);
    return dataset.students.filter((s) => allowed.has(s.classId));
  }, [dataset.students, scopedClassIds]);

  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'class' | 'name' | 'id'>('name');
  const [fullName, setFullName] = useState('');
  const lockedGender: Student['gender'] | null =
    dataset.school.schoolGender === 'Male'
      ? 'Male'
      : dataset.school.schoolGender === 'Female'
      ? 'Female'
      : null;
  const [gender, setGender] = useState<Student['gender']>(lockedGender ?? 'Female');
  const [classId, setClassId] = useState(registrableClasses[0]?.id ?? '');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [page, setPage] = useState(0);
  const pageSize = 20;

  // Bulk import state
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkClassId, setBulkClassId] = useState(registrableClasses[0]?.id ?? '');

  const effectiveClassId = registrableClasses.some((c) => c.id === classId)
    ? classId
    : registrableClasses[0]?.id ?? '';
  const effectiveBulkClassId = registrableClasses.some((c) => c.id === bulkClassId)
    ? bulkClassId
    : registrableClasses[0]?.id ?? '';

  const existingIds = useMemo(
    () => dataset.students.map((s) => s.studentNumber),
    [dataset.students]
  );

  const nextAutoId = useMemo(
    () => generateNextStudentIds(existingIds, dataset.school.code, 1)[0] ?? '',
    [existingIds, dataset.school.code]
  );

  const bulkPreview = useMemo(() => {
    const parsed = parseBulkStudentLines(bulkText);
    const ids = generateNextStudentIds(existingIds, dataset.school.code, parsed.length);
    return parsed.map((row, i) => {
      const matchedClass = row.className
        ? registrableClasses.find((c) => c.name.toLowerCase() === row.className?.toLowerCase())
        : undefined;
      return {
        ...row,
        gender: lockedGender ?? row.gender,
        assignedId: ids[i],
        targetClassId: matchedClass?.id ?? effectiveBulkClassId,
        targetClassName:
          matchedClass?.name ??
          registrableClasses.find((c) => c.id === effectiveBulkClassId)?.name ??
          'Unassigned',
      };
    });
  }, [bulkText, existingIds, dataset.school.code, registrableClasses, effectiveBulkClassId, lockedGender]);

  const classLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of dataset.classes) {
      map.set(c.id, formatClassFullLabel(c.name, c.arm, c.departmentCode));
    }
    return map;
  }, [dataset.classes]);

  const filtered = useMemo(() => {
    const list = scopedStudents.filter((s) => {
      if (classFilter !== 'all' && s.classId !== classFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        s.fullName.toLowerCase().includes(q) || s.studentNumber.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'class') {
        const clsA = classLabelById.get(a.classId) ?? 'ZZZ';
        const clsB = classLabelById.get(b.classId) ?? 'ZZZ';
        if (clsA !== clsB) return clsA.localeCompare(clsB);
        return compareByName(a.fullName, b.fullName);
      }
      if (sortBy === 'id') return a.studentNumber.localeCompare(b.studentNumber);
      return compareByName(a.fullName, b.fullName);
    });
  }, [scopedStudents, classFilter, search, sortBy, classLabelById]);

  const paged = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    if (!effectiveClassId) {
      setError(
        scopedClassIds
          ? 'No class is currently assigned to your Class Master account. Ask your Principal to assign a class first.'
          : 'Create or select a class before adding students.'
      );
      return;
    }
    const now = new Date().toISOString();
    const assignedId = generateNextStudentIds(existingIds, dataset.school.code, 1)[0];
    onSaveStudent({
      id: makeUniqueId('stu'),
      schoolId: dataset.school.id,
      studentNumber: assignedId,
      fullName: fullName.trim(),
      gender: lockedGender ?? gender,
      classId: effectiveClassId,
      status: 'Active',
      createdAt: now,
      updatedAt: now,
    });
    setFullName('');
    setFeedback(`Added student with auto-generated ID ${assignedId}.`);
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setBulkText(text);
    e.target.value = '';
  };

  const handleBulkImportSubmit = () => {
    setError('');
    setFeedback('');
    if (!bulkPreview.length) {
      setError('Paste or upload at least one student row to import.');
      return;
    }
    if (!effectiveBulkClassId) {
      setError('Select an assigned class for imported students.');
      return;
    }
    const now = new Date().toISOString();
    const created: Student[] = bulkPreview.map((row) => ({
      id: makeUniqueId('stu'),
      schoolId: dataset.school.id,
      studentNumber: row.assignedId,
      fullName: row.fullName,
      gender: lockedGender ?? row.gender,
      classId: row.targetClassId,
      status: 'Active',
      createdAt: now,
      updatedAt: now,
    }));
    onBulkSaveStudents(created);
    setBulkText('');
    setShowBulkImport(false);
    setFeedback(
      `Imported ${created.length} students with continuous IDs (${created[0].studentNumber} to ${created[created.length - 1].studentNumber}).`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Student Management</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {canManage
              ? 'Register and manage students strictly within your assigned class(es). Unique student IDs are generated automatically.'
              : 'Read-only directory across all school classes. Student registration and updates are performed by each Class Master.'}
          </p>
        </div>
        {canManage && registrableClasses.length > 0 && !maintenance?.underMaintenance && (
          <button
            type="button"
            onClick={() => setShowBulkImport((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            {showBulkImport ? 'Hide Bulk Import' : 'Bulk Import Students'}
          </button>
        )}
      </div>

      {canManage && registrableClasses.length === 0 && (
        <div role="alert" className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-900">
          Your account currently has no assigned class. Ask your Principal to assign your Class Master class before registering students.
        </div>
      )}

      {maintenance?.underMaintenance && (
        <MaintenanceNotice moduleLabel="Student Management" reason={maintenance.reason} />
      )}
      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-800">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded text-sm text-emerald-900">
          {feedback}
        </div>
      )}

      {/* Bulk Import Panel */}
      {canManage && showBulkImport && !maintenance?.underMaintenance && (
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-950">Bulk Import Student List</h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {lockedGender
                  ? `Paste one student per line (Full Name, optional Class) or upload a CSV file. All students are recorded automatically as ${lockedGender}.`
                  : 'Paste one student per line (Full Name, optional Gender, optional Class) or upload a CSV file.'}
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md cursor-pointer hover:bg-slate-50 bg-white">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Upload CSV File
              <input type="file" accept=".csv,.txt" className="sr-only" onChange={handleCsvUpload} />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label htmlFor="bulk-textarea" className="block text-xs font-medium text-slate-700 mb-1">
                Student List (one per line)
              </label>
              <textarea
                id="bulk-textarea"
                rows={4}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={
                  lockedGender
                    ? 'Isyaku Ibrahim Tofa\nSadiq Abdullahi\nBello Danjuma'
                    : 'Isyaku Ibrahim Tofa, Male\nAmina Bello Kano, Female\nSadiq Abdullahi'
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
              />
            </div>
            <div className="space-y-3">
              <div>
                <label htmlFor="bulk-class" className="block text-xs font-medium text-slate-700 mb-1">
                  Default Class
                </label>
                <select
                  id="bulk-class"
                  value={effectiveBulkClassId}
                  onChange={(e) => setBulkClassId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white"
                >
                  {registrableClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {formatClassFullLabel(c.name, c.arm, c.departmentCode)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="text-xs text-slate-600">
                Next ID starts at:{' '}
                <strong className="font-mono text-slate-900">{nextAutoId}</strong>
              </div>
              <button
                type="button"
                disabled={!bulkPreview.length}
                onClick={handleBulkImportSubmit}
                className="w-full py-2 px-4 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800 disabled:opacity-40"
              >
                Import {bulkPreview.length || ''} Student{bulkPreview.length === 1 ? '' : 's'}
              </button>
            </div>
          </div>

          {bulkPreview.length > 0 && (
            <div className="border-t border-slate-200 pt-3 overflow-x-auto">
              <p className="text-xs font-semibold text-slate-700 mb-2">
                Preview with Auto-Generated Student IDs ({bulkPreview.length})
              </p>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 text-left">
                  <tr>
                    <th className="py-1.5 px-2">S/N</th>
                    <th className="py-1.5 px-2">Auto Student ID</th>
                    <th className="py-1.5 px-2">Full Name</th>
                    <th className="py-1.5 px-2">Gender</th>
                    <th className="py-1.5 px-2">Class</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bulkPreview.slice(0, 15).map((row, i) => (
                    <tr key={row.assignedId}>
                      <td className="py-1.5 px-2 font-mono text-slate-500">{i + 1}</td>
                      <td className="py-1.5 px-2 font-mono font-semibold text-blue-900">{row.assignedId}</td>
                      <td className="py-1.5 px-2 font-medium text-slate-900">{row.fullName}</td>
                      <td className="py-1.5 px-2 text-slate-600">{row.gender}</td>
                      <td className="py-1.5 px-2 text-slate-600">{row.targetClassName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {bulkPreview.length > 15 && (
                <p className="text-xs text-slate-500 mt-1">Showing first 15 of {bulkPreview.length} students.</p>
              )}
            </div>
          )}
        </section>
      )}

      {/* Single Add Form with Read-Only System-Generated Student ID */}
      {canManage && registrableClasses.length > 0 && !maintenance?.underMaintenance && (
        <form
          onSubmit={handleAdd}
          className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
        >
          <div className="lg:col-span-2">
            <label htmlFor="stu-name" className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
            <input id="stu-name" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. Isyaku Ibrahim Tofa" className="w-full px-3 py-2 border border-slate-300 rounded text-sm" />
          </div>
          <div>
            <label htmlFor="stu-auto-id" className="block text-xs font-medium text-slate-700 mb-1">Auto Student ID</label>
            <input id="stu-auto-id" readOnly value={nextAutoId} className="w-full px-3 py-2 border border-slate-200 bg-slate-50 rounded text-sm font-mono text-slate-700" />
          </div>
          <div>
            <label htmlFor="stu-class" className="block text-xs font-medium text-slate-700 mb-1">Assigned Class</label>
            <select id="stu-class" value={effectiveClassId} onChange={(e) => setClassId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white">
              {registrableClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {formatClassFullLabel(c.name, c.arm, c.departmentCode)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2 items-center">
            {lockedGender ? (
              <span className="px-2.5 py-2 border border-slate-200 bg-slate-50 rounded text-xs font-medium text-slate-600 whitespace-nowrap">
                {lockedGender}
              </span>
            ) : (
              <select aria-label="Student gender" value={gender} onChange={(e) => setGender(e.target.value as Student['gender'])} className="px-2 py-2 border border-slate-300 rounded text-xs bg-white">
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Not specified">Other</option>
              </select>
            )}
            <button type="submit" className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-medium bg-blue-900 text-white rounded hover:bg-blue-800 whitespace-nowrap">
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              Add
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Search by name or ID..."
            aria-label="Search students"
            className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white w-60"
          />
          <select
            aria-label="Filter students by class"
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setPage(0);
            }}
            className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white"
          >
            <option value="all">{scopedClassIds ? 'All Assigned Classes' : 'All Classes'}</option>
            {availableClasses.map((c) => (
              <option key={c.id} value={c.id}>
                {formatClassFullLabel(c.name, c.arm, c.departmentCode)}
              </option>
            ))}
          </select>
          <select
            aria-label="Sort students"
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as 'class' | 'name' | 'id');
              setPage(0);
            }}
            className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white"
          >
            <option value="class">Sort by: Class</option>
            <option value="name">Sort by: Name</option>
            <option value="id">Sort by: Student ID</option>
          </select>
        </div>
        <p className="text-xs text-slate-500 font-mono tabular-nums">
          {filtered.length} students · Page {page + 1} of {totalPages}
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
            <tr>
              <th className="py-3 px-4 w-12">S/N</th>
              <th className="py-3 px-4">Student ID</th>
              <th className="py-3 px-4">Full Name</th>
              <th className="py-3 px-4">Class</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {paged.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-500">
                  No students match the current filter.
                </td>
              </tr>
            ) : (
              paged.map((stu, idx) => {
                const cls = dataset.classes.find((c) => c.id === stu.classId);
                return (
                  <tr key={stu.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-500">
                      {page * pageSize + idx + 1}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700">{stu.studentNumber}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{stu.fullName}</td>
                    <td className="py-2.5 px-4 text-slate-700">{cls?.name ?? 'Unassigned'}</td>
                    <td className="py-2.5 px-4">
                      {canManage &&
                      !maintenance?.underMaintenance &&
                      registrableClasses.some((c) => c.id === stu.classId) ? (
                        <select
                          aria-label={`Status for ${stu.fullName}`}
                          value={stu.status}
                          onChange={(e) =>
                            onSaveStudent({
                              ...stu,
                              status: e.target.value as Student['status'],
                              updatedAt: new Date().toISOString(),
                            })
                          }
                          className="px-2 py-1 border border-slate-200 rounded text-xs bg-white"
                        >
                          <option value="Active">Active</option>
                          <option value="Transferred">Transferred</option>
                          <option value="Graduated">Graduated</option>
                          <option value="Inactive">Inactive</option>
                        </select>
                      ) : (
                        <StatusText status={stu.status} className="text-xs" />
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onViewStudentHistory(stu.id)}
                        className="text-xs font-medium text-blue-900 hover:underline"
                      >
                        Academic History
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex justify-end gap-2">
          <button type="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 text-xs border border-slate-300 rounded disabled:opacity-40">
            Previous
          </button>
          <button type="button" disabled={page >= totalPages - 1} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 text-xs border border-slate-300 rounded disabled:opacity-40">
            Next
          </button>
        </div>
      )}
    </div>
  );
}

export function TeachersAndInvitesPanel({
  dataset,
  actor,
  canManageTeachers,
  canManagePermissions,
  maintenance,
  onCreateInvite,
  onRevokeInvite,
  onUpdateMember,
  onDeleteMember,
}: {
  dataset: SchoolDataset;
  actor: SchoolMember;
  canManageTeachers: boolean;
  canManagePermissions: boolean;
  maintenance?: { underMaintenance: boolean; reason: string };
  onCreateInvite: (invite: TeacherInvitation) => void;
  onRevokeInvite: (inviteId: string) => void;
  onUpdateMember: (member: SchoolMember) => void;
  onDeleteMember: (member: SchoolMember) => void;
}) {
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [teacherName, setTeacherName] = useState('');
  const [phone, setPhone] = useState('');
  const [rolePreset, setRolePreset] = useState<StaffRolePresetKey>('subject_teacher');
  const [inviteRoles, setInviteRoles] = useState<Exclude<RoleTemplate, 'platform_owner' | 'school_admin'>[]>([
    'subject_teacher',
  ]);
  const [isPrincipalTakeover, setIsPrincipalTakeover] = useState(false);
  const [expiresHours, setExpiresHours] = useState(72);
  const [selectedClassId, setSelectedClassId] = useState(dataset.classes[0]?.id ?? '');
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [activeModal, setActiveModal] = useState<{ inv: TeacherInvitation; raw: string } | null>(null);

  const selectInvitePreset = (preset: StaffRolePresetKey) => {
    setRolePreset(preset);
    setInviteRoles(
      ROLE_PRESET_TEMPLATES[preset].filter(
        (t): t is Exclude<RoleTemplate, 'platform_owner' | 'school_admin'> =>
          t !== 'platform_owner' && t !== 'school_admin'
      )
    );
    if (preset !== 'principal') setIsPrincipalTakeover(false);
  };

  const toggleInviteRole = (role: 'exam_officer' | 'class_master' | 'subject_teacher') => {
    const next = inviteRoles.includes(role)
      ? inviteRoles.filter((r) => r !== role)
      : [...inviteRoles.filter((r) => r !== 'principal'), role];
    const effective = next.length > 0 ? next : [role];
    setInviteRoles(effective);
    const hasE = effective.includes('exam_officer');
    const hasC = effective.includes('class_master');
    const hasS = effective.includes('subject_teacher');
    if (hasE && hasC && hasS) setRolePreset('exam_officer_class_master_teacher');
    else if (hasE && hasC) setRolePreset('exam_officer_class_master');
    else if (hasE && hasS) setRolePreset('exam_officer_teacher');
    else if (hasE) setRolePreset('exam_officer');
    else if (hasC && hasS) setRolePreset('class_master_teacher');
    else if (hasC) setRolePreset('class_master');
    else setRolePreset('subject_teacher');
  };

  const existingStaffIds = useMemo(
    () => [
      ...dataset.members.map((m) => m.staffId),
      ...dataset.invitations.map((i) => i.staffId),
    ],
    [dataset.members, dataset.invitations]
  );

  const nextAutoStaffId = useMemo(() => {
    const tag = inviteRoles.includes('principal')
      ? 'PRN'
      : inviteRoles.includes('exam_officer')
      ? 'EXM'
      : inviteRoles.includes('class_master')
      ? 'CLS'
      : 'TCH';
    return generateNextStaffIds(existingStaffIds, dataset.school.code, 1, tag)[0] ?? 'STF-001';
  }, [existingStaffIds, dataset.school.code, inviteRoles]);

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | StaffRolePresetKey>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SchoolMember['status']>('all');
  const [editingMemberUid, setEditingMemberUid] = useState<string | null>(null);
  const [editClassId, setEditClassId] = useState(dataset.classes[0]?.id ?? '');
  const [confirmDeactivateUid, setConfirmDeactivateUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const editorRef = useRef<HTMLElement | null>(null);

  const editingMember = dataset.members.find((m) => m.uid === editingMemberUid);
  const activeCount = dataset.members.filter((m) => m.status === 'Active').length;
  const deactivatedCount = dataset.members.filter((m) => m.status === 'Suspended').length;
  const pendingInvitesCount = dataset.invitations.filter((i) => i.status === 'Pending').length;
  const approvedPrincipalsCount = countApprovedPrincipals(dataset.members);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dataset.members
      .filter((m) => {
        if (statusFilter !== 'all' && m.status !== statusFilter) return false;
        if (roleFilter !== 'all' && resolveRolePresetKey(m) !== roleFilter) return false;
        if (!q) return true;
        const roleText = resolveStaffDisplayRole(m).toLowerCase();
        return (
          m.displayName.toLowerCase().includes(q) ||
          m.staffId.toLowerCase().includes(q) ||
          (m.email ?? '').toLowerCase().includes(q) ||
          roleText.includes(q)
        );
      })
      .sort((a, b) => compareByName(a.displayName, b.displayName));
  }, [dataset.members, searchQuery, roleFilter, statusFilter]);

  const showSuccess = (msg: string) => {
    setErrorMsg('');
    setFeedback(msg);
  };

  const handleOpenEditor = (uid: string) => {
    if (editingMemberUid === uid) {
      setEditingMemberUid(null);
      return;
    }
    setEditingMemberUid(uid);
    if (!editClassId && dataset.classes[0]?.id) {
      setEditClassId(dataset.classes[0].id);
    }
    setTimeout(() => {
      editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };

  const handleGenerateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawToken = generateSecureToken(18);
    const tokenHash = await sha256Hex(rawToken);
    const activationCode = generateActivationCode(dataset.school.code);
    const activationCodeHash = await sha256Hex(activationCode.toUpperCase().replace(/\s+/g, ''));
    const now = new Date();
    const expiresAt = new Date(now.getTime() + expiresHours * 3600 * 1000).toISOString();

    const roleTemplates: RoleTemplate[] = inviteRoles.length > 0 ? inviteRoles : ['subject_teacher'];
    const permissions = mergeRoleTemplatesPermissions(roleTemplates);
    const roleLabel = formatRoleTemplatesLabel(roleTemplates);
    const includesClassMaster = roleTemplates.includes('class_master');
    const includesPrincipal = roleTemplates.includes('principal');

    const inv: TeacherInvitation = {
      id: makeUniqueId('inv'),
      schoolId: dataset.school.id,
      tokenHash,
      activationCode,
      activationCodeHash,
      displayTokenPreview: `${rawToken.slice(0, 8)}...${rawToken.slice(-4)}`,
      teacherName: teacherName.trim(),
      staffId: nextAutoStaffId,
      phone: phone.trim() || undefined,
      roleLabel,
      roleTemplates,
      permissions,
      assignedSubjectAssignments:
        selectedClassId && roleTemplates.includes('subject_teacher')
          ? selectedSubjectIds.map((subjectId) => ({ classId: selectedClassId, subjectId }))
          : [],
      classMasterClassIds: includesClassMaster && selectedClassId ? [selectedClassId] : [],
      isPrincipalTakeover: includesPrincipal && isPrincipalTakeover,
      status: 'Pending',
      expiresAt,
      createdBy: actor.uid,
      createdByName: actor.displayName,
      createdAt: now.toISOString(),
    };
    onCreateInvite(inv);
    setActiveModal({ inv, raw: rawToken });
    setTeacherName('');
    setPhone('');
    setSelectedSubjectIds([]);
    selectInvitePreset('subject_teacher');
    setIsPrincipalTakeover(false);
    setShowInviteForm(false);
    showSuccess(`Created invitation for ${inv.teacherName} (${inv.staffId}) — Code: ${activationCode}`);
  };

  const handleRolePresetChange = (member: SchoolMember, preset: StaffRolePresetKey) => {
    const isDemotingSolePrincipal =
      member.isApprovedPrincipal &&
      preset !== 'principal' &&
      approvedPrincipalsCount <= 1;
    if (isDemotingSolePrincipal) {
      setFeedback('');
      setErrorMsg('Assign another approved Principal before changing this Principal to a different role.');
      return;
    }
    const updated = applyRolePresetToMember(member, preset);
    onUpdateMember(updated);
    showSuccess(`Updated role for ${member.displayName} to ${updated.roleLabel}.`);
  };

  const handleToggleStatus = (member: SchoolMember) => {
    const guard = canToggleMemberStatus(actor.uid, member, dataset.members, canManagePermissions);
    if (!guard.allowed) {
      setFeedback('');
      setErrorMsg(guard.reason ?? 'Unable to update staff status.');
      return;
    }
    const nextStatus: SchoolMember['status'] =
      member.status === 'Active' ? 'Suspended' : 'Active';
    onUpdateMember({
      ...member,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });
    setConfirmDeactivateUid(null);
    showSuccess(
      nextStatus === 'Suspended'
        ? `Deactivated ${member.displayName} (${member.staffId}).`
        : `Reactivated ${member.displayName} (${member.staffId}).`
    );
  };

  const handleDeleteConfirm = (member: SchoolMember) => {
    const guard = canRemoveSchoolMember(actor.uid, member, dataset.members, canManagePermissions);
    if (!guard.allowed) {
      setFeedback('');
      setErrorMsg(guard.reason ?? 'Unable to remove staff member.');
      return;
    }
    onDeleteMember(member);
    setConfirmDeleteUid(null);
    if (editingMemberUid === member.uid) setEditingMemberUid(null);
    showSuccess(`Removed ${member.displayName} (${member.staffId}) from school staff.`);
  };

  const toggleMemberPermission = (member: SchoolMember, perm: SchoolPermission) => {
    const has = member.permissions.includes(perm);
    const permissions = has
      ? member.permissions.filter((p) => p !== perm)
      : [...member.permissions, perm];
    onUpdateMember({ ...member, permissions, updatedAt: new Date().toISOString() });
  };

  const toggleMemberAdditionalRole = (
    member: SchoolMember,
    role: 'exam_officer' | 'class_master' | 'subject_teacher'
  ) => {
    const base = member.roleTemplates.filter(
      (r) => r !== 'platform_owner' && r !== 'school_admin' && r !== 'principal'
    );
    const hasRole = base.includes(role);
    const nextTemplates = hasRole ? base.filter((r) => r !== role) : [...base, role];
    if (nextTemplates.length === 0) {
      setFeedback('');
      setErrorMsg('Keep at least one active role assigned to this staff member.');
      return;
    }
    const updated = applyCustomRoleTemplatesToMember(member, nextTemplates);
    onUpdateMember(updated);
    showSuccess(`Updated roles for ${member.displayName} to ${updated.roleLabel}.`);
  };

  const toggleMemberClassMaster = (member: SchoolMember, classId: string) => {
    const exists = member.classMasterClassIds.includes(classId);
    const nextClassMasterIds = exists
      ? member.classMasterClassIds.filter((id) => id !== classId)
      : [...member.classMasterClassIds, classId];
    onUpdateMember({
      ...member,
      classMasterClassIds: nextClassMasterIds,
      updatedAt: new Date().toISOString(),
    });
  };

  const toggleMemberSubjectAssignment = (member: SchoolMember, classId: string, subjectId: string) => {
    const exists = member.assignedSubjectAssignments.some(
      (a) => a.classId === classId && a.subjectId === subjectId
    );
    const nextAssignments = exists
      ? member.assignedSubjectAssignments.filter(
          (a) => !(a.classId === classId && a.subjectId === subjectId)
        )
      : [...member.assignedSubjectAssignments, { classId, subjectId }];
    const nextClassIds = [...new Set(nextAssignments.map((a) => a.classId))];
    onUpdateMember({
      ...member,
      assignedClassIds: nextClassIds,
      assignedSubjectAssignments: nextAssignments,
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Teachers &amp; Staff Management</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Change staff roles, assign classes and subjects, deactivate or reactivate accounts, remove staff, and issue QR invitations.
          </p>
        </div>
        {canManageTeachers && !maintenance?.underMaintenance && (
          <button
            type="button"
            onClick={() => setShowInviteForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800 whitespace-nowrap"
          >
            <QrCode className="w-4 h-4" aria-hidden="true" />
            {showInviteForm ? 'Hide Invite Form' : 'Invite Teacher (QR)'}
          </button>
        )}
      </div>

      {/* Staff Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Total Staff</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-950 mt-0.5">
            {dataset.members.length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Active</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
            {activeCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Deactivated</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-red-700 mt-0.5">
            {deactivatedCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Pending Invites</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-blue-900 mt-0.5">
            {pendingInvitesCount}
          </p>
        </div>
      </div>

      {maintenance?.underMaintenance && (
        <MaintenanceNotice moduleLabel="Teacher Activities" reason={maintenance.reason} />
      )}
      {errorMsg && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-800">
          {errorMsg}
        </div>
      )}
      {feedback && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded text-sm text-emerald-900">
          {feedback}
        </div>
      )}

      {canManageTeachers && showInviteForm && !maintenance?.underMaintenance && (
        <form onSubmit={handleGenerateInvite} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 text-blue-900" aria-hidden="true" />
            <h3 className="text-base font-semibold text-slate-950">Create Staff QR Invitation</h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label htmlFor="inv-tname" className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input id="inv-tname" required value={teacherName} onChange={(e) => setTeacherName(e.target.value)} placeholder="e.g. Isyaku Ibrahim Tofa" className="w-full px-3 py-2 border border-slate-300 rounded text-sm" />
            </div>
            <div>
              <label htmlFor="inv-sid" className="block text-xs font-medium text-slate-700 mb-1">Auto Staff ID</label>
              <input id="inv-sid" readOnly value={nextAutoStaffId} className="w-full px-3 py-2 border border-slate-200 bg-slate-50 rounded text-sm font-mono text-slate-800" />
            </div>
            <div>
              <label htmlFor="inv-phone" className="block text-xs font-medium text-slate-700 mb-1">Phone (optional)</label>
              <input id="inv-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0803 000 0000" className="w-full px-3 py-2 border border-slate-300 rounded text-sm" />
            </div>
            <div>
              <label htmlFor="inv-role" className="block text-xs font-medium text-slate-700 mb-1">Primary Role</label>
              <select
                id="inv-role"
                value={rolePreset}
                onChange={(e) => selectInvitePreset(e.target.value as StaffRolePresetKey)}
                className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white"
              >
                {STAFF_ROLE_PRESET_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="inv-exp" className="block text-xs font-medium text-slate-700 mb-1">Expiry (hours)</label>
              <input id="inv-exp" type="number" min={1} max={168} value={expiresHours} onChange={(e) => setExpiresHours(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded text-sm font-mono" />
            </div>
          </div>

          {!inviteRoles.includes('principal') && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2">
              <p className="text-xs font-semibold text-slate-800">
                Mix Responsibilities (combine roles as needed — can also be changed anytime later):
              </p>
              <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                {(['exam_officer', 'class_master', 'subject_teacher'] as const).map((r) => (
                  <label key={r} className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={inviteRoles.includes(r)}
                      onChange={() => toggleInviteRole(r)}
                    />
                    <span className="font-medium text-slate-900">{ROLE_TEMPLATE_LABELS[r]}</span>
                  </label>
                ))}
              </div>
              <p className="text-[11px] text-slate-500">
                Assigned role label: <strong className="text-slate-800">{formatRoleTemplatesLabel(inviteRoles)}</strong>
              </p>
            </div>
          )}

          {inviteRoles.includes('principal') && (
            <label className="inline-flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-3 py-2">
              <input
                type="checkbox"
                checked={isPrincipalTakeover}
                onChange={(e) => setIsPrincipalTakeover(e.target.checked)}
              />
              Principal takeover: automatically revoke temporary Common Staff onboarding account(s) when activated
            </label>
          )}

          {dataset.classes.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-600 font-medium">Assign class/subjects:</span>
              <select
                aria-label="Assignment class"
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="px-2 py-1 border border-slate-300 rounded bg-white"
              >
                {dataset.classes.map((c) => (
                  <option key={c.id} value={c.id}>{formatClassWithArm(c.name, c.arm)}</option>
                ))}
              </select>
              {dataset.subjects.map((sub) => {
                const checked = selectedSubjectIds.includes(sub.id);
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() =>
                      setSelectedSubjectIds((prev) =>
                        checked ? prev.filter((id) => id !== sub.id) : [...prev, sub.id]
                      )
                    }
                    className={`px-2 py-1 rounded border ${
                      checked ? 'bg-blue-900 text-white border-blue-900' : 'bg-white text-slate-600 border-slate-300'
                    }`}
                  >
                    {sub.code} | {sub.name}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button type="submit" className="px-4 py-2 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800">
              Generate QR Invitation
            </button>
            <button
              type="button"
              onClick={() => setShowInviteForm(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, staff ID, or email..."
            aria-label="Search teachers and staff"
            className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white w-64"
          />
          <select
            aria-label="Filter staff by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | StaffRolePresetKey)}
            className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white"
          >
            <option value="all">All Roles</option>
            {STAFF_ROLE_PRESET_OPTIONS.map((opt) => (
              <option key={opt.key} value={opt.key}>{opt.label}</option>
            ))}
          </select>
          <select
            aria-label="Filter staff by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | SchoolMember['status'])}
            className="px-3 py-1.5 border border-slate-300 rounded-md text-sm bg-white"
          >
            <option value="all">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Suspended">Deactivated</option>
            <option value="Pending">Pending</option>
          </select>
        </div>
        <p className="text-xs text-slate-500 font-mono tabular-nums">
          Showing {filteredMembers.length} of {dataset.members.length} staff
        </p>
      </div>

      {/* Active Staff Roster */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-950">School Teachers &amp; Staff Directory</h3>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
            <tr>
              <th className="py-3 px-4">Staff ID</th>
              <th className="py-3 px-4">Teacher / Staff</th>
              <th className="py-3 px-4">Role</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {filteredMembers.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-slate-500 text-sm">
                  No staff members match the current search or filter.
                </td>
              </tr>
            ) : (
              filteredMembers.map((m) => {
                const isSelf = m.uid === actor.uid;
                const toggleGuard = canToggleMemberStatus(
                  actor.uid,
                  m,
                  dataset.members,
                  canManagePermissions
                );
                const deleteGuard = canRemoveSchoolMember(
                  actor.uid,
                  m,
                  dataset.members,
                  canManagePermissions
                );
                const isDeactivated = m.status === 'Suspended';
                const currentPreset = resolveRolePresetKey(m);
                const isSolePrincipal =
                  m.isApprovedPrincipal && approvedPrincipalsCount <= 1;

                return (
                  <tr
                    key={m.uid}
                    className={`${isDeactivated ? 'bg-slate-50/70' : 'hover:bg-slate-50'}`}
                  >
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 align-top">
                      {m.staffId}
                    </td>
                    <td className="py-3 px-4 align-top">
                      <p className={`font-medium ${isDeactivated ? 'text-slate-500 line-through' : 'text-slate-900'}`}>
                        {m.displayName}
                        {isSelf && (
                          <span className="ml-2 text-xs font-normal text-blue-900">(You)</span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500">
                        {m.email || `Activated via ${m.activationMethod}`}
                      </p>
                      {m.isApprovedPrincipal && (
                        <p className="text-xs font-medium text-emerald-700 mt-0.5">Approved Principal</p>
                      )}
                      {m.isInitialRegistrant && !m.isApprovedPrincipal && (
                        <p className="text-xs text-amber-800 mt-0.5">Initial Registrant (removable after Principal assignment)</p>
                      )}
                    </td>
                    <td className="py-3 px-4 align-top">
                      {canManagePermissions ? (
                        <div className="space-y-1">
                          <select
                            aria-label={`Change role for ${m.displayName}`}
                            value={currentPreset}
                            disabled={isSolePrincipal}
                            title={isSolePrincipal ? 'Assign another approved Principal before changing this role.' : 'Change staff role'}
                            onChange={(e) =>
                              handleRolePresetChange(m, e.target.value as StaffRolePresetKey)
                            }
                            className="px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                          >
                            {STAFF_ROLE_PRESET_OPTIONS.map((opt) => (
                              <option key={opt.key} value={opt.key}>{opt.label}</option>
                            ))}
                          </select>
                          <p className="text-[11px] text-slate-500 font-mono">
                            {m.permissions.length} permissions
                            {m.assignedSubjectAssignments.length > 0
                              ? ` · ${m.assignedSubjectAssignments.length} subject${m.assignedSubjectAssignments.length === 1 ? '' : 's'}`
                              : ''}
                          </p>
                        </div>
                      ) : (
                        <span className="text-slate-700">{resolveStaffDisplayRole(m)}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 align-top">
                      <StatusText status={isDeactivated ? 'Deactivated' : m.status} className="text-xs" />
                    </td>
                    <td className="py-3 px-4 text-right align-top whitespace-nowrap">
                      <div className="inline-flex flex-wrap items-center justify-end gap-3">
                        {canManagePermissions && (
                          <button
                            type="button"
                            onClick={() => handleOpenEditor(m.uid)}
                            className="text-xs font-medium text-blue-900 hover:underline"
                          >
                            {editingMemberUid === m.uid ? 'Close' : 'Permissions'}
                          </button>
                        )}

                        {toggleGuard.allowed && (
                          isDeactivated ? (
                            <button
                              type="button"
                              onClick={() => handleToggleStatus(m)}
                              aria-label={`Activate ${m.displayName}`}
                              className="text-xs font-medium text-emerald-700 hover:underline"
                            >
                              Activate
                            </button>
                          ) : confirmDeactivateUid === m.uid ? (
                            <span className="inline-flex items-center gap-2 text-xs">
                              <button
                                type="button"
                                onClick={() => handleToggleStatus(m)}
                                className="font-semibold text-amber-800 hover:underline"
                              >
                                Confirm Deactivate
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeactivateUid(null)}
                                className="text-slate-500 hover:underline"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteUid(null);
                                setConfirmDeactivateUid(m.uid);
                              }}
                              aria-label={`Deactivate ${m.displayName}`}
                              className="text-xs font-medium text-amber-800 hover:underline"
                            >
                              Deactivate
                            </button>
                          )
                        )}

                        {deleteGuard.allowed && (
                          confirmDeleteUid === m.uid ? (
                            <span className="inline-flex items-center gap-2 text-xs">
                              <button
                                type="button"
                                onClick={() => handleDeleteConfirm(m)}
                                className="font-semibold text-red-700 hover:underline"
                              >
                                Confirm Remove
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUid(null)}
                                className="text-slate-500 hover:underline"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeactivateUid(null);
                                setConfirmDeleteUid(m.uid);
                              }}
                              aria-label={`Remove ${m.displayName}`}
                              className="text-xs font-medium text-red-700 hover:underline"
                            >
                              {m.isInitialRegistrant ? 'Delete Registrant' : 'Remove'}
                            </button>
                          )
                        )}

                        {!toggleGuard.allowed && !deleteGuard.allowed && isSelf && (
                          <span className="text-xs text-slate-400">Current account</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </section>

      {editingMember && canManagePermissions && (
        <section
          ref={editorRef}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-950">
                Manage Role &amp; Permissions — {editingMember.displayName} ({editingMember.staffId})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Assign a standard role preset, configure class/subject duties, or adjust individual permissions.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditingMemberUid(null)}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-300 rounded px-2.5 py-1"
            >
              Close
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SCHOOL_SELECTABLE_ROLES.map((tpl) => (
              <button
                key={tpl}
                type="button"
                onClick={() => handleRolePresetChange(editingMember, tpl)}
                className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded hover:bg-slate-50 text-slate-800"
              >
                {tpl === 'principal' ? 'Assign as Approved Principal' : ROLE_TEMPLATE_LABELS[tpl]}
              </button>
            ))}
          </div>

          {!editingMember.roleTemplates.includes('principal') &&
            !editingMember.roleTemplates.includes('school_admin') && (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                <div className="text-xs text-slate-700">
                  <p className="font-semibold text-slate-900">
                    Multi-Role Assignment (Combine Responsibilities Anytime)
                  </p>
                  <p className="mt-0.5">
                    Combine Exam Officer, Class Master (shows &ldquo;My Assigned Class&rdquo; &amp; &ldquo;Subjects &amp; Subject Teachers&rdquo;), and Subject Teacher on the same account — even if originally invited as a single role.
                  </p>
                </div>
                <div className="flex flex-wrap gap-4 text-xs">
                  {(['exam_officer', 'class_master', 'subject_teacher'] as const).map((r) => (
                    <label key={r} className="inline-flex items-center gap-2 font-medium text-slate-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editingMember.roleTemplates.includes(r)}
                        onChange={() => toggleMemberAdditionalRole(editingMember, r)}
                      />
                      {ROLE_TEMPLATE_LABELS[r]}
                    </label>
                  ))}
                </div>
              </div>
            )}

          {/* Class & Subject Assignments */}
          {dataset.classes.length > 0 && (
            <div className="border-t border-slate-200 pt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <h4 className="text-sm font-semibold text-slate-900">Assigned Class &amp; Subjects</h4>
                <select
                  aria-label="Select class for assignment"
                  value={editClassId}
                  onChange={(e) => setEditClassId(e.target.value)}
                  className="px-2.5 py-1 border border-slate-300 rounded text-xs bg-white"
                >
                  {dataset.classes.map((c) => (
                    <option key={c.id} value={c.id}>{formatClassWithArm(c.name, c.arm)}</option>
                  ))}
                </select>
                {editClassId && (
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingMember.classMasterClassIds.includes(editClassId)}
                      onChange={() => toggleMemberClassMaster(editingMember, editClassId)}
                    />
                    Class Master for this class
                  </label>
                )}
              </div>
              {editClassId && dataset.subjects.length > 0 && (
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {dataset.subjects.map((sub) => {
                    const assigned = editingMember.assignedSubjectAssignments.some(
                      (a) => a.classId === editClassId && a.subjectId === sub.id
                    );
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => toggleMemberSubjectAssignment(editingMember, editClassId, sub.id)}
                        className={`px-2.5 py-1 rounded border transition-colors ${
                          assigned
                            ? 'bg-blue-900 text-white border-blue-900'
                            : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {sub.code} | {sub.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="border-t border-slate-200 pt-4">
            <h4 className="text-sm font-semibold text-slate-900 mb-2">Individual Permissions</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
              {ALL_PERMISSIONS.map((perm) => {
                const checked = editingMember.permissions.includes(perm.key);
                return (
                  <label
                    key={perm.key}
                    className="flex items-start gap-2 p-2 border border-slate-200 rounded cursor-pointer hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMemberPermission(editingMember, perm.key)}
                      className="mt-0.5"
                    />
                    <span>
                      <span className="font-medium text-slate-900 block">{perm.label}</span>
                      <span className="text-slate-500">{perm.group}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Invitation History */}
      {dataset.invitations.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <div className="px-5 py-3 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-950">Invitation History</h3>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-2.5 px-4">Staff Member</th>
                <th className="py-2.5 px-4">Staff ID</th>
                <th className="py-2.5 px-4">Role</th>
                <th className="py-2.5 px-4">Token Preview</th>
                <th className="py-2.5 px-4">Expires</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {dataset.invitations.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-2.5 px-4 font-medium">{inv.teacherName}</td>
                  <td className="py-2.5 px-4 font-mono text-xs">{inv.staffId}</td>
                  <td className="py-2.5 px-4 text-xs text-slate-700">{inv.roleLabel}</td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-500">{inv.displayTokenPreview}</td>
                  <td className="py-2.5 px-4 text-xs text-slate-600">{new Date(inv.expiresAt).toLocaleString()}</td>
                  <td className="py-2.5 px-4">
                    <StatusText status={inv.status} className="text-xs" />
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    {inv.status === 'Pending' && canManageTeachers && (
                      <button
                        type="button"
                        onClick={() => onRevokeInvite(inv.id)}
                        className="text-xs font-medium text-red-700 hover:underline"
                      >
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {activeModal && (
        <QrInviteModal
          invitation={activeModal.inv}
          rawToken={activeModal.raw}
          schoolCode={dataset.school.code}
          onClose={() => setActiveModal(null)}
        />
      )}
    </div>
  );
}
