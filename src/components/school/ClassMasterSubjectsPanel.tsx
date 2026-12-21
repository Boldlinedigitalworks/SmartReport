import React, { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, UserPlus, UserX, AlertTriangle } from 'lucide-react';
import type {
  SchoolDataset,
  SchoolMember,
  SubjectTeacherAssignment,
} from '../../types/smartreport';
import { formatClassFullLabel, formatSubjectDisplay } from '../../utils/academicEngine';
import {
  getActiveAssignmentsForClassSubject,
  getClassMasterClasses,
  getEligibleSubjectTeachers,
  isEntityActive,
  validateSubjectTeacherAssignment,
} from '../../utils/academicStructure';
import { ActionNotice } from '../ActionNotice';

export function ClassMasterSubjectsPanel({
  dataset,
  actor,
  isPrincipalOrOwner,
  onAssignTeacher,
  onRevokeAssignment,
}: {
  dataset: SchoolDataset;
  actor: SchoolMember;
  isPrincipalOrOwner: boolean;
  onAssignTeacher: (params: {
    classId: string;
    subjectId: string;
    teacher: SchoolMember;
  }) => Promise<void> | void;
  onRevokeAssignment: (assignment: SubjectTeacherAssignment, reason: string) => Promise<void> | void;
}) {
  const accessibleClasses = useMemo(() => {
    if (isPrincipalOrOwner) {
      return dataset.classes.filter((c) => isEntityActive(c));
    }
    return getClassMasterClasses(dataset.classes, actor).filter((c) => isEntityActive(c));
  }, [dataset.classes, actor, isPrincipalOrOwner]);

  const [selectedClassId, setSelectedClassId] = useState(accessibleClasses[0]?.id ?? '');
  const activeClassId = accessibleClasses.some((c) => c.id === selectedClassId)
    ? selectedClassId
    : accessibleClasses[0]?.id ?? '';
  const activeClass = accessibleClasses.find((c) => c.id === activeClassId);

  const eligibleTeachers = useMemo(
    () => getEligibleSubjectTeachers(dataset.members),
    [dataset.members]
  );

  const approvedSubjects = useMemo(() => {
    if (!activeClass) return [];
    const allowedIds = new Set(activeClass.subjectIds);
    return dataset.subjects
      .filter((s) => allowedIds.has(s.id) && isEntityActive(s))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }, [activeClass, dataset.subjects]);

  const [teacherPickBySub, setTeacherPickBySub] = useState<Record<string, string>>({});
  const [revokeReasonById, setRevokeReasonById] = useState<Record<string, string>>({});
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const assignedSubjectCount = useMemo(() => {
    if (!activeClass) return 0;
    return approvedSubjects.filter(
      (s) => getActiveAssignmentsForClassSubject(dataset.subjectAssignments, activeClass.id, s.id).length > 0
    ).length;
  }, [activeClass, approvedSubjects, dataset.subjectAssignments]);

  const handleAssign = async (subjectId: string) => {
    setError('');
    setFeedback('');
    if (!activeClass) return;
    const pickedUid = teacherPickBySub[subjectId];
    if (!pickedUid) {
      setError('Please select an eligible active Subject Teacher first.');
      return;
    }
    const targetTeacher = dataset.members.find((m) => m.uid === pickedUid);
    const check = validateSubjectTeacherAssignment({
      dataset,
      actor,
      isPrincipalOrOwner,
      classId: activeClass.id,
      subjectId,
      targetTeacher,
    });
    if (!check.allowed || !targetTeacher) {
      setError(check.reason ?? 'Assignment not allowed.');
      return;
    }
    await onAssignTeacher({
      classId: activeClass.id,
      subjectId,
      teacher: targetTeacher,
    });
    const sub = dataset.subjects.find((s) => s.id === subjectId);
    setFeedback(
      `Assigned ${targetTeacher.displayName} to ${sub ? formatSubjectDisplay(sub.code, sub.name) : 'subject'} for ${formatClassFullLabel(activeClass.name, activeClass.arm, activeClass.departmentCode)}.`
    );
    setTeacherPickBySub((prev) => ({ ...prev, [subjectId]: '' }));
  };

  const handleConfirmRevoke = async (assignment: SubjectTeacherAssignment) => {
    setError('');
    setFeedback('');
    const reason = (revokeReasonById[assignment.id] ?? '').trim() || 'Class Master assignment update';
    await onRevokeAssignment(assignment, reason);
    setRevokingId(null);
    setRevokeReasonById((prev) => ({ ...prev, [assignment.id]: '' }));
    setFeedback(
      `Removed ${assignment.teacherName} from this subject assignment. Historical scores remain preserved.`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2A44]">Subjects &amp; Subject Teachers</h1>
          <p className="text-sm text-slate-600 mt-1">
            Assign eligible active Subject Teachers to the Principal-approved subjects for your assigned class(es). All changes are audited.
          </p>
        </div>
        {accessibleClasses.length > 0 && (
          <select
            aria-label="Select assigned class"
            value={activeClassId}
            onChange={(e) => {
              setSelectedClassId(e.target.value);
              setError('');
              setFeedback('');
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-[#0F2A44]"
          >
            {accessibleClasses.map((c) => (
              <option key={c.id} value={c.id}>
                {formatClassFullLabel(c.name, c.arm, c.departmentCode)}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className={`p-3.5 rounded-lg border text-xs ${
        !isPrincipalOrOwner && dataset.school.allowClassMasterSubjectAssignment === false
          ? 'border-amber-300 bg-amber-50 text-amber-950'
          : 'border-blue-200 bg-blue-50 text-blue-950'
      }`}>
        {!isPrincipalOrOwner && dataset.school.allowClassMasterSubjectAssignment === false ? (
          <>
            <strong>Delegation Disabled by Principal:</strong> The Principal has currently restricted Subject Teacher assignment to the Principal office via <strong>Staffs</strong>. You can still view approved subjects and assigned teachers for your class.
          </>
        ) : (
          <>
            <strong>Class Master Scope:</strong> You can assign, replace, or remove eligible Subject Teachers only within your assigned class and only for subjects approved by the Principal. Adding subjects, editing departments/arms/classes, or modifying staff roles remains Principal authority.
          </>
        )}
      </div>

      <ActionNotice message={error} kind="error" duration="6s" onDismiss={() => setError('')} />
      <ActionNotice message={feedback} kind="success" duration="4s" onDismiss={() => setFeedback('')} />

      {!activeClass ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
          No class is currently assigned to your Class Master account. Please ask your Principal to assign you to a class first.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Status Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Approved Class Subjects</p>
              <p className="text-2xl font-bold font-mono text-[#0F2A44] mt-1">{approvedSubjects.length}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">With Assigned Teacher</p>
              <p className="text-2xl font-bold font-mono text-emerald-700 mt-1">{assignedSubjectCount}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Unassigned Subjects</p>
              <p className="text-2xl font-bold font-mono text-amber-700 mt-1">
                {Math.max(0, approvedSubjects.length - assignedSubjectCount)}
              </p>
            </div>
          </div>

          {eligibleTeachers.length === 0 && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
              No active staff members currently hold the Subject Teacher role/permission. Ask your Principal to invite or authorize Subject Teachers in <strong>Staffs</strong>.
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <BookOpen className="w-5 h-5 text-[#0F2A44]" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-semibold text-[#0F2A44]">
                    {formatClassFullLabel(activeClass.name, activeClass.arm, activeClass.departmentCode)}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Multiple teachers may be assigned to the same subject without duplicating the subject record.
                  </p>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-600">
                    <th className="py-2.5 px-3 w-12 text-center">S/N</th>
                    <th className="py-2.5 px-4">Approved Subject</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Assigned Subject Teacher(s)</th>
                    <th className="py-2.5 px-4">Assign Eligible Teacher</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {approvedSubjects.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        No Principal-approved subjects have been configured for this class yet.
                      </td>
                    </tr>
                  ) : (
                    approvedSubjects.map((sub, idx) => {
                      const activeAssignments = getActiveAssignmentsForClassSubject(
                        dataset.subjectAssignments,
                        activeClass.id,
                        sub.id
                      );
                      const assignedUids = new Set(activeAssignments.map((a) => a.teacherUid));
                      const availableToAdd = eligibleTeachers.filter((t) => !assignedUids.has(t.uid));
                      const delegationBlocked =
                        !isPrincipalOrOwner &&
                        dataset.school.allowClassMasterSubjectAssignment === false;

                      return (
                        <tr key={sub.id} className="align-top hover:bg-slate-50/60">
                          <td className="py-3 px-3 text-center font-mono text-xs text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#0F2A44]">
                              {formatSubjectDisplay(sub.code, sub.name)}
                            </p>
                          </td>
                          <td className="py-3 px-4 text-xs">
                            {activeAssignments.length > 0 ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Assigned ({activeAssignments.length})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                                Needs Teacher
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 space-y-2">
                            {activeAssignments.length === 0 ? (
                              <span className="text-xs text-slate-400 italic">No teacher assigned yet</span>
                            ) : (
                              activeAssignments.map((a) => (
                                <div
                                  key={a.id}
                                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div>
                                      <p className="font-semibold text-slate-800">{a.teacherName}</p>
                                      <p className="text-[11px] text-slate-500">
                                        By {a.assignedByName} · {new Date(a.assignedAt).toLocaleDateString()}
                                      </p>
                                    </div>
                                    {!delegationBlocked && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setRevokingId(revokingId === a.id ? null : a.id)
                                        }
                                        className="inline-flex items-center gap-1 text-red-700 hover:underline font-medium shrink-0"
                                      >
                                        <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                                        Remove
                                      </button>
                                    )}
                                  </div>
                                  {revokingId === a.id && (
                                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200">
                                      <input
                                        value={revokeReasonById[a.id] ?? ''}
                                        onChange={(e) =>
                                          setRevokeReasonById((prev) => ({
                                            ...prev,
                                            [a.id]: e.target.value,
                                          }))
                                        }
                                        placeholder="Reason (optional)"
                                        className="flex-1 min-w-[140px] rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => void handleConfirmRevoke(a)}
                                        className="rounded bg-red-700 text-white px-2.5 py-1 text-[11px] font-semibold hover:bg-red-800"
                                      >
                                        Confirm Removal
                                      </button>
                                    </div>
                                  )}
                                </div>
                              ))
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                aria-label={`Select teacher for ${sub.name}`}
                                disabled={delegationBlocked}
                                value={teacherPickBySub[sub.id] ?? ''}
                                onChange={(e) =>
                                  setTeacherPickBySub((prev) => ({
                                    ...prev,
                                    [sub.id]: e.target.value,
                                  }))
                                }
                                className="flex-1 min-w-[170px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-400"
                              >
                                <option value="">{delegationBlocked ? 'Delegation disabled' : 'Select eligible teacher...'}</option>
                                {availableToAdd.map((t) => (
                                  <option key={t.uid} value={t.uid}>
                                    {t.displayName} ({t.staffId})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={delegationBlocked || !teacherPickBySub[sub.id]}
                                onClick={() => void handleAssign(sub.id)}
                                className="inline-flex items-center gap-1 rounded-md bg-[#0F2A44] text-white px-3 py-1.5 text-xs font-semibold hover:bg-[#163A5F] disabled:opacity-40"
                              >
                                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                                Assign
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
