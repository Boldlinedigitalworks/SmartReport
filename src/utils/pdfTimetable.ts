import { jsPDF } from 'jspdf';
import type {
  School,
  SchoolClass,
  SchoolMember,
  Subject,
  TimetableDaySchedule,
  TimetableEntry,
  TimetableRecord,
} from '../types/smartreport';
import { formatClassFullLabel } from './academicEngine';
import {
  formatPeriodSpanLabel,
  getEntryDurationPeriods,
  splitStandardAndFridaySchedules,
} from './timetableEngine';

function detectImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (dataUrl.includes('image/jpeg') || dataUrl.includes('image/jpg')) return 'JPEG';
  if (dataUrl.includes('image/webp')) return 'WEBP';
  return 'PNG';
}

function drawFormalHeader(params: {
  pdf: jsPDF;
  school: School;
  educationAuthorityHeading?: string;
  documentTitle: string;
  metaLines: Array<{ label: string; value: string }>;
  margin: number;
  contentWidth: number;
}): number {
  const { pdf, school, educationAuthorityHeading, documentTitle, metaLines, margin, contentWidth } =
    params;

  let y = 6;
  const hasLogo = Boolean(school.logoDataUrl && school.logoDataUrl.startsWith('data:image/'));
  if (hasLogo && school.logoDataUrl) {
    try {
      pdf.addImage(school.logoDataUrl, detectImageFormat(school.logoDataUrl), margin, y, 17, 17);
    } catch {
      // Ignore unsupported logo format safely; never invent a replacement logo.
    }
  }

  pdf.setTextColor(0, 0, 0);
  if (educationAuthorityHeading?.trim()) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text(educationAuthorityHeading.trim().toUpperCase(), margin + contentWidth / 2, y + 4.2, {
      align: 'center',
    });
    y += 5;
  }

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(19);
  pdf.text(school.name.toUpperCase(), margin + contentWidth / 2, y + 6, {
    align: 'center',
  });
  y += 7.2;

  if (school.address?.trim()) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9.5);
    pdf.text(school.address.trim(), margin + contentWidth / 2, y + 4, { align: 'center' });
    y += 4.8;
  }

  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.6);
  pdf.line(margin, y + 1.8, margin + contentWidth, y + 1.8);
  y += 6.8;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.text(documentTitle.toUpperCase(), margin + contentWidth / 2, y, { align: 'center' });
  y += 4.2;

  // Bordered ID/metadata strip with larger readable text
  const cols = Math.min(4, Math.max(1, metaLines.length));
  const rows = Math.ceil(metaLines.length / cols);
  const cellW = contentWidth / cols;
  const rowH = 8;

  pdf.setLineWidth(0.3);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const idx = r * cols + c;
      const item = metaLines[idx];
      const cx = margin + c * cellW;
      const cy = y + r * rowH;
      pdf.rect(cx, cy, cellW, rowH);
      if (item) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.8);
        const labelText = `${item.label.toUpperCase()}: `;
        pdf.text(labelText, cx + 2, cy + 5.3);
        const labelW = pdf.getTextWidth(labelText);
        pdf.setFont('helvetica', 'normal');
        const maxValW = Math.max(8, cellW - labelW - 3.6);
        const val = pdf.splitTextToSize(item.value || '—', maxValW)[0] ?? '—';
        pdf.text(val, cx + 2 + labelW, cy + 5.3);
      }
    }
  }
  return y + rows * rowH + 4;
}

function fitFontSize(
  pdf: jsPDF,
  text: string,
  maxWidth: number,
  preferred: number,
  minSize: number,
  style: 'bold' | 'normal'
): number {
  pdf.setFont('helvetica', style);
  let size = preferred;
  while (size > minSize) {
    pdf.setFontSize(size);
    if (pdf.getTextWidth(text) <= maxWidth) return size;
    size -= 0.5;
  }
  return minSize;
}

function drawScheduleBlock(params: {
  pdf: jsPDF;
  scheduleLabel?: string;
  days: TimetableDaySchedule[];
  entries: TimetableEntry[];
  cellText: (entry: TimetableEntry) => { line1: string; line2?: string };
  startY: number;
  margin: number;
  contentWidth: number;
  periodRowH: number;
  timeRowH: number;
  bodyRowH: number;
}): number {
  const {
    pdf,
    scheduleLabel,
    days,
    entries,
    cellText,
    margin,
    contentWidth,
    periodRowH,
    timeRowH,
    bodyRowH,
  } = params;
  let y = params.startY;
  if (days.length === 0) return y;

  // Use the reference day's slot layout (max slot count in block)
  const refDay = days.reduce((best, d) => (d.slots.length > best.slots.length ? d : best), days[0]);
  const slots = refDay.slots;
  const dayColW = 30;
  const breakWidthRatio = 0.44;
  const totalWeight = slots.reduce((sum, s) => sum + (s.isBreak ? breakWidthRatio : 1), 0);
  const slotWidths = slots.map(
    (s) => ((s.isBreak ? breakWidthRatio : 1) / totalWeight) * (contentWidth - dayColW)
  );

  if (scheduleLabel) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(0, 0, 0);
    pdf.text(scheduleLabel.toUpperCase(), margin, y + 3.8);
    y += 5.5;
  }

  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.4);

  // Header Row 1: Period numbers & Day/Period cell
  pdf.rect(margin, y, dayColW, periodRowH + timeRowH);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.text('DAY /', margin + dayColW / 2, y + (periodRowH + timeRowH) / 2 - 1.2, { align: 'center' });
  pdf.text('PERIOD', margin + dayColW / 2, y + (periodRowH + timeRowH) / 2 + 3.4, { align: 'center' });

  let x = margin + dayColW;
  slots.forEach((slot, idx) => {
    const w = slotWidths[idx];
    if (slot.isBreak) {
      // Vertically merged break column across header + all day rows
      const fullH = periodRowH + timeRowH + days.length * bodyRowH;
      pdf.setFillColor(238, 238, 238);
      pdf.rect(x, y, w, fullH, 'FD');

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6.6);
      pdf.text(slot.startTime, x + w / 2, y + 4.5, { align: 'center' });
      pdf.text(slot.endTime, x + w / 2, y + 7.5, { align: 'center' });

      const breakLabel = (slot.breakName || 'BREAK').toUpperCase();
      const breakFont = Math.min(11.5, Math.max(8, fullH / Math.max(6, breakLabel.length) * 1.45));
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(breakFont);
      pdf.text(breakLabel, x + w / 2 + breakFont * 0.14, y + (periodRowH + timeRowH + fullH) / 2, {
        align: 'center',
        angle: 90,
      });
    } else {
      pdf.setFillColor(255, 255, 255);
      pdf.rect(x, y, w, periodRowH);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(12.5);
      pdf.text(String(slot.periodNumber), x + w / 2, y + periodRowH / 2 + 1.8, { align: 'center' });

      pdf.rect(x, y + periodRowH, w, timeRowH);
      const timeStr = `${slot.startTime}-${slot.endTime}`;
      const timeFont = fitFontSize(pdf, timeStr, w - 1.8, 8.2, 6.2, 'bold');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(timeFont);
      pdf.text(timeStr, x + w / 2, y + periodRowH + timeRowH / 2 + 1.1, {
        align: 'center',
      });
    }
    x += w;
  });

  y += periodRowH + timeRowH;

  // Body rows per weekday
  for (const dayObj of days) {
    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.35);
    pdf.rect(margin, y, dayColW, bodyRowH);
    const dayLabel = dayObj.day.toUpperCase();
    const dayFont = fitFontSize(pdf, dayLabel, dayColW - 3, 11.2, 8.5, 'bold');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(dayFont);
    pdf.text(dayLabel, margin + dayColW / 2, y + bodyRowH / 2 + 1.5, {
      align: 'center',
    });

    let cx = margin + dayColW;
    let skipNextIdx = -1;
    slots.forEach((slot, idx) => {
      const w = slotWidths[idx];
      if (slot.isBreak) {
        cx += w;
        return;
      }
      if (idx === skipNextIdx) {
        skipNextIdx = -1;
        cx += w;
        return;
      }

      const dayHasSlot = dayObj.slots.some(
        (ds) => !ds.isBreak && ds.periodNumber === slot.periodNumber
      );
      if (!dayHasSlot) {
        pdf.setFillColor(242, 242, 242);
        pdf.rect(cx, y, w, bodyRowH, 'FD');
        cx += w;
        return;
      }

      const entry = entries.find(
        (e) => e.day === dayObj.day && e.periodNumber === slot.periodNumber
      );
      const nextSlot = slots[idx + 1];
      const canMergeDouble =
        Boolean(entry) &&
        Boolean(nextSlot) &&
        !nextSlot.isBreak &&
        nextSlot.periodNumber === slot.periodNumber + 1 &&
        getEntryDurationPeriods(entry!) === 2 &&
        dayObj.slots.some((ds) => !ds.isBreak && ds.periodNumber === nextSlot.periodNumber);

      const cellW = canMergeDouble ? w + slotWidths[idx + 1] : w;
      if (canMergeDouble) {
        skipNextIdx = idx + 1;
      }

      pdf.rect(cx, y, cellW, bodyRowH);
      if (entry) {
        const rawText = cellText(entry);
        const line1 = canMergeDouble ? `${formatPeriodSpanLabel(entry)} | ${rawText.line1}` : rawText.line1;
        const line2 = rawText.line2;
        const innerW = cellW - 2.6;
        const preferredL1 = cellW >= 36 ? 13 : cellW >= 28 ? 12.5 : cellW >= 22 ? 11.5 : 10;
        const l1Font = fitFontSize(pdf, line1, innerW, preferredL1, 8.5, 'bold');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(l1Font);
        const wrapped1 = pdf.splitTextToSize(line1, innerW).slice(0, 2);

        if (line2) {
          const preferredL2 = cellW >= 28 ? 9.5 : 8.5;
          const l2Font = fitFontSize(pdf, line2, innerW, preferredL2, 7.2, 'normal');
          const l1LineH = l1Font * 0.4;
          const l2LineH = l2Font * 0.4;
          const totalTextH = wrapped1.length * l1LineH + 2.2 + l2LineH;
          const firstY = y + (bodyRowH - totalTextH) / 2 + l1LineH * 0.85;
          pdf.text(wrapped1, cx + cellW / 2, firstY, { align: 'center' });

          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(l2Font);
          const wrapped2 = pdf.splitTextToSize(line2, innerW).slice(0, 2);
          pdf.text(wrapped2, cx + cellW / 2, firstY + wrapped1.length * l1LineH + 1.2, {
            align: 'center',
          });
        } else {
          const l1LineH = l1Font * 0.4;
          const firstY = y + (bodyRowH - wrapped1.length * l1LineH) / 2 + l1LineH * 0.85;
          pdf.text(wrapped1, cx + cellW / 2, firstY, { align: 'center' });
        }
      }
      cx += w;
    });

    y += bodyRowH;
  }

  return y;
}

function drawSchedulesFullPage(params: {
  pdf: jsPDF;
  standardDays: TimetableDaySchedule[];
  fridaySchedule?: TimetableDaySchedule;
  entries: TimetableEntry[];
  cellText: (entry: TimetableEntry) => { line1: string; line2?: string };
  startY: number;
  margin: number;
  contentWidth: number;
}): void {
  const { pdf, standardDays, fridaySchedule, entries, cellText, startY, margin, contentWidth } =
    params;
  const pageH = pdf.internal.pageSize.getHeight();
  const maxContentY = pageH - 11.5; // reserve space for crisp bottom footer
  const availableH = Math.max(80, maxContentY - startY);

  if (!fridaySchedule) {
    const periodRowH = 9.5;
    const timeRowH = 8.5;
    const dayCount = Math.max(1, standardDays.length);
    const bodyRowH = Math.max(16, (availableH - periodRowH - timeRowH) / dayCount);
    drawScheduleBlock({
      pdf,
      days: standardDays,
      entries,
      cellText,
      startY,
      margin,
      contentWidth,
      periodRowH,
      timeRowH,
      bodyRowH,
    });
    return;
  }

  const labelH = 5.5;
  const blockGap = 4.5;
  const periodRowH = 8.5;
  const timeRowH = 7.5;
  const totalFixedH = labelH * 2 + (periodRowH + timeRowH) * 2 + blockGap;
  const totalDayRows = Math.max(1, standardDays.length + 1);
  const bodyRowH = Math.max(14, (availableH - totalFixedH) / totalDayRows);

  const afterStandardY = drawScheduleBlock({
    pdf,
    scheduleLabel: 'Monday – Thursday Schedule',
    days: standardDays,
    entries,
    cellText,
    startY,
    margin,
    contentWidth,
    periodRowH,
    timeRowH,
    bodyRowH,
  });

  drawScheduleBlock({
    pdf,
    scheduleLabel: 'Friday Schedule',
    days: [fridaySchedule],
    entries,
    cellText,
    startY: afterStandardY + blockGap,
    margin,
    contentWidth,
    periodRowH,
    timeRowH,
    bodyRowH,
  });
}

function drawFooter(pdf: jsPDF, record: TimetableRecord, margin: number, contentWidth: number): void {
  const pageH = pdf.internal.pageSize.getHeight();
  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.25);
  pdf.line(margin, pageH - 8.8, margin + contentWidth, pageH - 8.8);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(30, 30, 30);
  const statusInfo = `Version ${record.versionNumber} | Status: ${record.status}${
    record.publishedAt ? ` | Published: ${record.publishedAt.slice(0, 10)}` : ''
  }`;
  pdf.text(statusInfo, margin, pageH - 5);
  pdf.text('Printed from SmartReport', margin + contentWidth, pageH - 5, { align: 'right' });
}

export function downloadClassTimetablePdf(params: {
  school: School;
  sessionName: string;
  termName: string;
  record: TimetableRecord;
  schoolClass: SchoolClass;
  subjects: Subject[];
  members: SchoolMember[];
  departmentName?: string;
}): void {
  const { school, sessionName, termName, record, schoolClass, subjects, members, departmentName } =
    params;
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const margin = 5;
  const contentWidth = pdf.internal.pageSize.getWidth() - margin * 2;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const memberMap = new Map(members.map((m) => [m.uid, m]));
  const classEntries = record.entries.filter((e) => e.classId === schoolClass.id);

  const metaLines = [
    { label: 'Class', value: formatClassFullLabel(schoolClass.name, schoolClass.arm, schoolClass.departmentCode) },
    { label: 'Department', value: departmentName || schoolClass.departmentCode || 'General' },
    { label: 'Session', value: sessionName },
    { label: 'Term', value: termName },
  ];

  const y = drawFormalHeader({
    pdf,
    school,
    educationAuthorityHeading: record.configSnapshot.educationAuthorityHeading,
    documentTitle: 'CLASS TIME TABLE',
    metaLines,
    margin,
    contentWidth,
  });

  const { standardDays, fridaySchedule } = splitStandardAndFridaySchedules(record.configSnapshot);
  const cellText = (entry: TimetableEntry) => {
    const sub = subjectMap.get(entry.subjectId);
    const t = memberMap.get(entry.teacherUid);
    return {
      line1: sub ? sub.code || sub.name : entry.subjectId,
      line2: t ? t.displayName.split(' ').slice(0, 2).join(' ') : entry.teacherName.split(' ').slice(0, 2).join(' '),
    };
  };

  drawSchedulesFullPage({
    pdf,
    standardDays,
    fridaySchedule,
    entries: classEntries,
    cellText,
    startY: y,
    margin,
    contentWidth,
  });

  drawFooter(pdf, record, margin, contentWidth);
  const safeName = `${schoolClass.name}_${schoolClass.arm ?? ''}`.replace(/[^a-zA-Z0-9]+/g, '_');
  pdf.save(`Class_Timetable_${safeName}_v${record.versionNumber}.pdf`);
}

export function downloadPersonalTimetablePdf(params: {
  school: School;
  sessionName: string;
  termName: string;
  record: TimetableRecord;
  teacher: SchoolMember;
  classes: SchoolClass[];
  subjects: Subject[];
}): void {
  const { school, sessionName, termName, record, teacher, classes, subjects } = params;
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const margin = 5;
  const contentWidth = pdf.internal.pageSize.getWidth() - margin * 2;
  const classMap = new Map(classes.map((c) => [c.id, c]));
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const teacherEntries = record.entries.filter((e) => e.teacherUid === teacher.uid);

  const uniqueSubjects = Array.from(
    new Set(teacherEntries.map((e) => subjectMap.get(e.subjectId)?.code ?? e.subjectId))
  ).join(', ');

  const metaLines = [
    { label: 'Teacher', value: teacher.displayName },
    { label: 'Staff ID', value: teacher.staffId },
    { label: 'Subjects', value: uniqueSubjects || '—' },
    {
      label: 'Periods / Week',
      value: String(teacherEntries.reduce((sum, e) => sum + getEntryDurationPeriods(e), 0)),
    },
    { label: 'Session', value: sessionName },
    { label: 'Term', value: termName },
  ];

  const y = drawFormalHeader({
    pdf,
    school,
    educationAuthorityHeading: record.configSnapshot.educationAuthorityHeading,
    documentTitle: 'PERSONAL TIME TABLE',
    metaLines,
    margin,
    contentWidth,
  });

  const { standardDays, fridaySchedule } = splitStandardAndFridaySchedules(record.configSnapshot);
  const cellText = (entry: TimetableEntry) => {
    const cls = classMap.get(entry.classId);
    const sub = subjectMap.get(entry.subjectId);
    return {
      line1: sub ? sub.code || sub.name : entry.subjectId,
      line2: cls ? cls.code || formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : entry.classId,
    };
  };

  drawSchedulesFullPage({
    pdf,
    standardDays,
    fridaySchedule,
    entries: teacherEntries,
    cellText,
    startY: y,
    margin,
    contentWidth,
  });

  drawFooter(pdf, record, margin, contentWidth);
  const safeName = teacher.staffId.replace(/[^a-zA-Z0-9]+/g, '_');
  pdf.save(`Personal_Timetable_${safeName}_v${record.versionNumber}.pdf`);
}

export function downloadMasterTimetablePdf(params: {
  school: School;
  sessionName: string;
  termName: string;
  record: TimetableRecord;
  classes: SchoolClass[];
  subjects: Subject[];
  members: SchoolMember[];
  filterSummary?: string;
}): void {
  const { school, sessionName, termName, record, classes, subjects, members, filterSummary } =
    params;
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const margin = 5;
  const contentWidth = pdf.internal.pageSize.getWidth() - margin * 2;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const memberMap = new Map(members.map((m) => [m.uid, m]));
  const { standardDays, fridaySchedule } = splitStandardAndFridaySchedules(record.configSnapshot);

  // One full-bleed landscape page per class so every master entry stays large & legible
  const targetClasses = classes.length > 0 ? classes : [];
  if (targetClasses.length === 0) {
    drawFormalHeader({
      pdf,
      school,
      educationAuthorityHeading: record.configSnapshot.educationAuthorityHeading,
      documentTitle: 'MASTER TIME TABLE',
      metaLines: [
        { label: 'Session', value: sessionName },
        { label: 'Term', value: termName },
        { label: 'Version', value: `v${record.versionNumber} (${record.status})` },
        { label: 'Scope', value: filterSummary || 'All Classes' },
      ],
      margin,
      contentWidth,
    });
    drawFooter(pdf, record, margin, contentWidth);
    pdf.save(`Master_Timetable_v${record.versionNumber}.pdf`);
    return;
  }

  targetClasses.forEach((cls, idx) => {
    if (idx > 0) pdf.addPage();
    const classEntries = record.entries.filter((e) => e.classId === cls.id);
    const y = drawFormalHeader({
      pdf,
      school,
      educationAuthorityHeading: record.configSnapshot.educationAuthorityHeading,
      documentTitle: 'MASTER TIME TABLE',
      metaLines: [
        { label: 'Class', value: formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) },
        { label: 'Session', value: sessionName },
        { label: 'Term', value: termName },
        { label: 'Scope', value: filterSummary || `Page ${idx + 1} of ${targetClasses.length}` },
      ],
      margin,
      contentWidth,
    });

    const cellText = (entry: TimetableEntry) => {
      const sub = subjectMap.get(entry.subjectId);
      const t = memberMap.get(entry.teacherUid);
      return {
        line1: sub ? sub.code || sub.name : entry.subjectId,
        line2: t ? t.displayName.split(' ').slice(0, 2).join(' ') : entry.teacherName.split(' ').slice(0, 2).join(' '),
      };
    };

    drawSchedulesFullPage({
      pdf,
      standardDays,
      fridaySchedule,
      entries: classEntries,
      cellText,
      startY: y,
      margin,
      contentWidth,
    });

    drawFooter(pdf, record, margin, contentWidth);
  });

  pdf.save(`Master_Timetable_v${record.versionNumber}.pdf`);
}
