import React from 'react';
import type {
  School,
  SchoolClass,
  SchoolMember,
  Subject,
  TimetableDaySchedule,
  TimetableEntry,
  TimetableRecord,
} from '../../types/smartreport';
import { formatClassFullLabel } from '../../utils/academicEngine';
import {
  formatPeriodSpanLabel,
  getEntryDurationPeriods,
  splitStandardAndFridaySchedules,
} from '../../utils/timetableEngine';

export interface TimetablePrintSheetProps {
  mode: 'class' | 'personal' | 'master';
  school: School;
  sessionName: string;
  termName: string;
  record: TimetableRecord;
  schoolClass?: SchoolClass;
  teacher?: SchoolMember;
  classes: SchoolClass[];
  subjects: Subject[];
  members: SchoolMember[];
  departmentName?: string;
  masterEntries?: TimetableEntry[];
  masterFilterSummary?: string;
}

function ScheduleGridTable({
  label,
  days,
  entries,
  renderCell,
  hasSplitSchedule,
}: {
  label?: string;
  days: TimetableDaySchedule[];
  entries: TimetableEntry[];
  renderCell: (entry: TimetableEntry) => { line1: string; line2?: string };
  hasSplitSchedule?: boolean;
}) {
  if (days.length === 0) return null;
  const refDay = days.reduce((best, d) => (d.slots.length > best.slots.length ? d : best), days[0]);
  const slots = refDay.slots;

  return (
    <div className="space-y-1 flex-1 flex flex-col">
      {label && (
        <div className="text-xs font-bold uppercase tracking-wider text-black">
          {label}
        </div>
      )}
      <div className="overflow-x-auto print:overflow-visible flex-1 flex flex-col">
        <table className="w-full h-full border-collapse border border-black text-black table-fixed">
          <thead>
            <tr>
              <th
                rowSpan={2}
                className="border border-black bg-white px-2 py-2 text-center font-bold uppercase text-xs w-[112px]"
              >
                Day / Period
              </th>
              {slots.map((slot) =>
                slot.isBreak ? (
                  <th
                    key={slot.id}
                    rowSpan={2 + days.length}
                    className="border border-black bg-neutral-100 px-1 py-2 text-center font-bold uppercase w-[32px] align-middle"
                  >
                    <div className="flex flex-col items-center justify-center gap-2 h-full">
                      <span className="text-[9px] font-bold tabular-nums leading-tight">
                        {slot.startTime}
                        <br />
                        {slot.endTime}
                      </span>
                      <span
                        className="text-xs font-bold tracking-[0.18em] whitespace-nowrap"
                        style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
                      >
                        {(slot.breakName || 'BREAK').toUpperCase()}
                      </span>
                    </div>
                  </th>
                ) : (
                  <th
                    key={slot.id}
                    className="border border-black bg-white px-1 py-1.5 text-center font-bold text-base tabular-nums leading-tight"
                  >
                    {slot.periodNumber}
                  </th>
                )
              )}
            </tr>
            <tr>
              {slots
                .filter((s) => !s.isBreak)
                .map((slot) => (
                  <th
                    key={`${slot.id}_time`}
                    className="border border-black bg-white px-1 py-1 text-center font-semibold text-[11px] tabular-nums whitespace-nowrap"
                  >
                    {slot.startTime}–{slot.endTime}
                  </th>
                ))}
            </tr>
          </thead>
          <tbody>
            {days.map((dayObj) => {
              const teachingSlots = slots.filter((s) => !s.isBreak);
              const renderedCells: React.ReactNode[] = [];
              let skipNext = false;

              teachingSlots.forEach((slot, sIdx) => {
                if (skipNext) {
                  skipNext = false;
                  return;
                }
                const dayHasSlot = dayObj.slots.some(
                  (ds) => !ds.isBreak && ds.periodNumber === slot.periodNumber
                );
                if (!dayHasSlot) {
                  renderedCells.push(
                    <td
                      key={`${dayObj.day}_${slot.id}`}
                      className="border border-black bg-neutral-100 text-center text-xs text-neutral-500"
                    >
                      —
                    </td>
                  );
                  return;
                }
                const entry = entries.find(
                  (e) => e.day === dayObj.day && e.periodNumber === slot.periodNumber
                );
                if (!entry) {
                  renderedCells.push(
                    <td
                      key={`${dayObj.day}_${slot.id}`}
                      className="border border-black px-1 py-2 text-center bg-white"
                    />
                  );
                  return;
                }

                // Merge horizontally across two adjacent teaching slots when entry is a valid double period with no break between them
                const nextTeaching = teachingSlots[sIdx + 1];
                const slotIdxInAll = slots.findIndex((s) => s.id === slot.id);
                const nextIdxInAll = nextTeaching ? slots.findIndex((s) => s.id === nextTeaching.id) : -1;
                const noBreakBetween =
                  Boolean(nextTeaching) &&
                  nextTeaching.periodNumber === slot.periodNumber + 1 &&
                  nextIdxInAll === slotIdxInAll + 1;
                const nextDayHasSlot =
                  Boolean(nextTeaching) &&
                  dayObj.slots.some((ds) => !ds.isBreak && ds.periodNumber === nextTeaching.periodNumber);
                const isDoubleMerged =
                  getEntryDurationPeriods(entry) === 2 && noBreakBetween && nextDayHasSlot;

                if (isDoubleMerged) {
                  skipNext = true;
                }

                const { line1, line2 } = renderCell(entry);
                renderedCells.push(
                  <td
                    key={`${dayObj.day}_${slot.id}`}
                    colSpan={isDoubleMerged ? 2 : 1}
                    className={`border border-black px-1.5 text-center align-middle bg-white ${
                      hasSplitSchedule ? 'py-3 print:py-4' : 'py-4 print:py-6'
                    }`}
                  >
                    <div className="font-bold text-base leading-tight break-words">
                      {isDoubleMerged ? `${formatPeriodSpanLabel(entry)} | ${line1}` : line1}
                    </div>
                    {line2 && (
                      <div className="text-xs font-medium leading-tight mt-1 break-words text-neutral-900">
                        {line2}
                      </div>
                    )}
                  </td>
                );
              });

              return (
                <tr key={dayObj.day}>
                  <td
                    className={`border border-black px-2 font-bold uppercase text-center text-sm bg-white ${
                      hasSplitSchedule ? 'py-4 print:py-5' : 'py-6 print:py-7'
                    }`}
                  >
                    {dayObj.day}
                  </td>
                  {renderedCells}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function TimetablePrintSheet({
  mode,
  school,
  sessionName,
  termName,
  record,
  schoolClass,
  teacher,
  classes,
  subjects,
  members,
  departmentName,
  masterEntries,
  masterFilterSummary,
}: TimetablePrintSheetProps) {
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const classMap = new Map(classes.map((c) => [c.id, c]));
  const memberMap = new Map(members.map((m) => [m.uid, m]));
  const { standardDays, fridaySchedule } = splitStandardAndFridaySchedules(record.configSnapshot);

  const authorityHeading = record.configSnapshot.educationAuthorityHeading?.trim();

  const renderSingleSheet = (opts: {
    keyId: string;
    title: string;
    meta: Array<{ label: string; value: string }>;
    entries: TimetableEntry[];
    renderCell: (entry: TimetableEntry) => { line1: string; line2?: string };
    pageBreakBefore?: boolean;
  }) => (
    <div
      key={opts.keyId}
      className={`bg-white text-black border border-black p-3 print:p-2 flex flex-col gap-2.5 print:min-h-[199mm] ${
        opts.pageBreakBefore ? 'break-before-page mt-6 print:mt-0' : ''
      }`}
    >
      {/* Formal Black-and-White Institutional Header */}
      <div className="relative text-center border-b-2 border-black pb-2">
        {school.logoDataUrl && school.logoDataUrl.startsWith('data:image/') && (
          <img
            src={school.logoDataUrl}
            alt={`${school.name} logo`}
            className="w-14 h-14 object-contain absolute left-0 top-0"
          />
        )}
        {authorityHeading && (
          <p className="text-xs font-bold uppercase tracking-wider text-black">
            {authorityHeading}
          </p>
        )}
        <h2 className="text-2xl font-bold uppercase tracking-wide text-black leading-tight">
          {school.name}
        </h2>
        {school.address && (
          <p className="text-xs text-black">{school.address}</p>
        )}
      </div>

      <div className="text-center">
        <h3 className="text-base font-bold uppercase tracking-[0.14em] text-black">
          {opts.title}
        </h3>
      </div>

      {/* Adapted Identification Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 border border-black text-xs">
        {opts.meta.map((item, idx) => (
          <div
            key={`${item.label}_${idx}`}
            className="border border-black px-2.5 py-1.5 flex flex-wrap gap-1"
          >
            <span className="font-bold uppercase">{item.label}:</span>
            <span>{item.value || '—'}</span>
          </div>
        ))}
      </div>

      <div className="flex-1 flex flex-col gap-2.5">
        <ScheduleGridTable
          label={fridaySchedule ? 'Monday – Thursday Schedule' : undefined}
          days={standardDays}
          entries={opts.entries}
          renderCell={opts.renderCell}
          hasSplitSchedule={Boolean(fridaySchedule)}
        />

        {fridaySchedule && (
          <ScheduleGridTable
            label="Friday Schedule"
            days={[fridaySchedule]}
            entries={opts.entries}
            renderCell={opts.renderCell}
            hasSplitSchedule
          />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-black text-[11px] text-black">
        <span>
          Version {record.versionNumber} · Status: {record.status}
          {record.publishedAt ? ` · Published: ${record.publishedAt.slice(0, 10)}` : ''}
        </span>
        <span>Printed from SmartReport</span>
      </div>
    </div>
  );

  if (mode === 'class' && schoolClass) {
    const classEntries = record.entries.filter((e) => e.classId === schoolClass.id);
    return (
      <div className="timetable-landscape-sheet">
        {renderSingleSheet({
          keyId: `cls_${schoolClass.id}`,
          title: 'CLASS TIME TABLE',
          meta: [
            {
              label: 'Class',
              value: formatClassFullLabel(
                schoolClass.name,
                schoolClass.arm,
                schoolClass.departmentCode
              ),
            },
            { label: 'Section', value: departmentName || schoolClass.departmentCode || 'General' },
            { label: 'Session', value: sessionName },
            { label: 'Term', value: termName },
          ],
          entries: classEntries,
          renderCell: (entry) => {
            const sub = subjectMap.get(entry.subjectId);
            const t = memberMap.get(entry.teacherUid);
            return {
              line1: sub ? `${sub.code}` : entry.subjectId,
              line2: t
                ? t.displayName.split(' ').slice(0, 2).join(' ')
                : entry.teacherName.split(' ').slice(0, 2).join(' '),
            };
          },
        })}
      </div>
    );
  }

  if (mode === 'personal' && teacher) {
    const teacherEntries = record.entries.filter((e) => e.teacherUid === teacher.uid);
    const subjectCodes = Array.from(
      new Set(teacherEntries.map((e) => subjectMap.get(e.subjectId)?.code ?? e.subjectId))
    ).join(', ');
    return (
      <div className="timetable-landscape-sheet">
        {renderSingleSheet({
          keyId: `tch_${teacher.uid}`,
          title: 'PERSONAL TIME TABLE',
          meta: [
            { label: 'Teacher', value: teacher.displayName },
            { label: 'Staff ID', value: teacher.staffId },
            { label: 'Subjects', value: subjectCodes || '—' },
            {
              label: 'Periods / Week',
              value: String(
                teacherEntries.reduce((sum, e) => sum + getEntryDurationPeriods(e), 0)
              ),
            },
            { label: 'Session', value: sessionName },
            { label: 'Term', value: termName },
            { label: 'School Code', value: school.code },
            { label: 'Version', value: `v${record.versionNumber}` },
          ],
          entries: teacherEntries,
          renderCell: (entry) => {
            const sub = subjectMap.get(entry.subjectId);
            const cls = classMap.get(entry.classId);
            return {
              line1: sub ? sub.code : entry.subjectId,
              line2: cls
                ? cls.code || formatClassFullLabel(cls.name, cls.arm, cls.departmentCode)
                : entry.classId,
            };
          },
        })}
      </div>
    );
  }

  // Master timetable mode: render one landscape sheet per class matching active filters
  const scopedEntries = masterEntries ?? record.entries;
  return (
    <div className="timetable-landscape-sheet space-y-6 print:space-y-0">
      {classes.map((cls, idx) =>
        renderSingleSheet({
          keyId: `mst_${cls.id}`,
          title: 'MASTER TIME TABLE',
          meta: [
            {
              label: 'Class',
              value: formatClassFullLabel(cls.name, cls.arm, cls.departmentCode),
            },
            { label: 'Session', value: sessionName },
            { label: 'Term', value: termName },
            {
              label: 'Scope',
              value: masterFilterSummary || `${idx + 1} of ${classes.length}`,
            },
          ],
          entries: scopedEntries.filter((e) => e.classId === cls.id),
          renderCell: (entry) => {
            const sub = subjectMap.get(entry.subjectId);
            const t = memberMap.get(entry.teacherUid);
            return {
              line1: sub ? sub.code : entry.subjectId,
              line2: t
                ? t.displayName.split(' ').slice(0, 2).join(' ')
                : entry.teacherName.split(' ').slice(0, 2).join(' '),
            };
          },
          pageBreakBefore: idx > 0,
        })
      )}
    </div>
  );
}
