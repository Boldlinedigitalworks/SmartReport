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
import { splitStandardAndFridaySchedules } from './timetableEngine';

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

  let y = 11;
  const hasLogo = Boolean(school.logoDataUrl && school.logoDataUrl.startsWith('data:image/'));
  if (hasLogo && school.logoDataUrl) {
    try {
      pdf.addImage(school.logoDataUrl, detectImageFormat(school.logoDataUrl), margin, y, 16, 16);
    } catch {
      // Ignore unsupported logo format safely; never invent a replacement logo.
    }
  }

  pdf.setTextColor(0, 0, 0);
  if (educationAuthorityHeading?.trim()) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.text(educationAuthorityHeading.trim().toUpperCase(), margin + contentWidth / 2, y + 4, {
      align: 'center',
    });
    y += 5;
  }

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15);
  pdf.text(school.name.toUpperCase(), margin + contentWidth / 2, y + 5, {
    align: 'center',
  });
  y += 6;

  if (school.address?.trim()) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.text(school.address.trim(), margin + contentWidth / 2, y + 4, { align: 'center' });
    y += 4.5;
  }

  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.5);
  pdf.line(margin, y + 2, margin + contentWidth, y + 2);
  y += 7;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.text(documentTitle.toUpperCase(), margin + contentWidth / 2, y, { align: 'center' });
  y += 5;

  // Bordered ID/metadata strip
  const cols = Math.min(4, Math.max(1, metaLines.length));
  const rows = Math.ceil(metaLines.length / cols);
  const cellW = contentWidth / cols;
  const rowH = 6.5;

  pdf.setLineWidth(0.25);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const idx = r * cols + c;
      const item = metaLines[idx];
      const cx = margin + c * cellW;
      const cy = y + r * rowH;
      pdf.rect(cx, cy, cellW, rowH);
      if (item) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7);
        pdf.text(`${item.label.toUpperCase()}: `, cx + 1.8, cy + 4.2);
        const labelW = pdf.getTextWidth(`${item.label.toUpperCase()}: `);
        pdf.setFont('helvetica', 'normal');
        const maxValW = Math.max(8, cellW - labelW - 3.5);
        const val = pdf.splitTextToSize(item.value || '—', maxValW)[0] ?? '—';
        pdf.text(val, cx + 1.8 + labelW, cy + 4.2);
      }
    }
  }
  return y + rows * rowH + 5;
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
}): number {
  const { pdf, scheduleLabel, days, entries, cellText, margin, contentWidth } = params;
  let y = params.startY;
  if (days.length === 0) return y;

  // Use the reference day's slot layout (max slot count in block)
  const refDay = days.reduce((best, d) => (d.slots.length > best.slots.length ? d : best), days[0]);
  const slots = refDay.slots;
  const dayColW = 24;
  const breakWidthRatio = 0.55;
  const totalWeight = slots.reduce((sum, s) => sum + (s.isBreak ? breakWidthRatio : 1), 0);
  const slotWidths = slots.map((s) => ((s.isBreak ? breakWidthRatio : 1) / totalWeight) * (contentWidth - dayColW));

  if (scheduleLabel) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(0, 0, 0);
    pdf.text(scheduleLabel.toUpperCase(), margin, y + 3.5);
    y += 5;
  }

  const periodRowH = 7;
  const timeRowH = 7;
  const bodyRowH = Math.min(20, Math.max(13, days.length === 1 ? 18 : 16));

  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.35);

  // Header Row 1: Period numbers
  pdf.rect(margin, y, dayColW, periodRowH + timeRowH);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.5);
  pdf.text('DAY /', margin + dayColW / 2, y + 5.5, { align: 'center' });
  pdf.text('PERIOD', margin + dayColW / 2, y + 9.5, { align: 'center' });

  let x = margin + dayColW;
  slots.forEach((slot, idx) => {
    const w = slotWidths[idx];
    if (slot.isBreak) {
      // Vertically merged break column across header + all day rows
      const fullH = periodRowH + timeRowH + days.length * bodyRowH;
      pdf.setFillColor(242, 242, 242);
      pdf.rect(x, y, w, fullH, 'FD');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.5);
      const breakLabel = (slot.breakName || 'BREAK').toUpperCase();
      pdf.text(breakLabel, x + w / 2 + 1.5, y + fullH / 2, {
        align: 'center',
        angle: 90,
      });
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(5.5);
      pdf.text(`${slot.startTime}-${slot.endTime}`, x + w / 2, y + periodRowH + timeRowH - 2, {
        align: 'center',
      });
    } else {
      pdf.setFillColor(255, 255, 255);
      pdf.rect(x, y, w, periodRowH);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      pdf.text(String(slot.periodNumber), x + w / 2, y + 4.7, { align: 'center' });

      pdf.rect(x, y + periodRowH, w, timeRowH);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.2);
      pdf.text(`${slot.startTime} - ${slot.endTime}`, x + w / 2, y + periodRowH + 4.5, {
        align: 'center',
      });
    }
    x += w;
  });

  y += periodRowH + timeRowH;

  // Body rows per weekday
  for (const dayObj of days) {
    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.3);
    pdf.rect(margin, y, dayColW, bodyRowH);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.8);
    pdf.text(dayObj.day.toUpperCase(), margin + dayColW / 2, y + bodyRowH / 2 + 1.2, {
      align: 'center',
    });

    let cx = margin + dayColW;
    slots.forEach((slot, idx) => {
      const w = slotWidths[idx];
      if (!slot.isBreak) {
        pdf.rect(cx, y, w, bodyRowH);
        const dayHasSlot = dayObj.slots.some((ds) => !ds.isBreak && ds.periodNumber === slot.periodNumber);
        if (dayHasSlot) {
          const entry = entries.find(
            (e) => e.day === dayObj.day && e.periodNumber === slot.periodNumber
          );
          if (entry) {
            const { line1, line2 } = cellText(entry);
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7.2);
            const wrapped1 = pdf.splitTextToSize(line1, w - 2.4).slice(0, 2);
            const startTextY = line2 ? y + 5.2 : y + bodyRowH / 2 + 0.5;
            pdf.text(wrapped1, cx + w / 2, startTextY, { align: 'center' });
            if (line2) {
              pdf.setFont('helvetica', 'normal');
              pdf.setFontSize(6);
              const wrapped2 = pdf.splitTextToSize(line2, w - 2.4).slice(0, 1);
              pdf.text(wrapped2, cx + w / 2, y + bodyRowH - 3, { align: 'center' });
            }
          }
        } else {
          pdf.setFillColor(245, 245, 245);
          pdf.rect(cx, y, w, bodyRowH, 'FD');
        }
      }
      cx += w;
    });

    y += bodyRowH;
  }

  return y + 6;
}

function drawFooter(pdf: jsPDF, record: TimetableRecord, margin: number, contentWidth: number): void {
  const pageH = pdf.internal.pageSize.getHeight();
  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.2);
  pdf.line(margin, pageH - 11, margin + contentWidth, pageH - 11);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(6.5);
  pdf.setTextColor(40, 40, 40);
  const statusInfo = `Version ${record.versionNumber} | Status: ${record.status}${
    record.publishedAt ? ` | Published: ${record.publishedAt.slice(0, 10)}` : ''
  }`;
  pdf.text(statusInfo, margin, pageH - 7);
  pdf.text('Printed from SmartReport', margin + contentWidth, pageH - 7, { align: 'right' });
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
  const margin = 12;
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

  let y = drawFormalHeader({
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

  y = drawScheduleBlock({
    pdf,
    scheduleLabel: fridaySchedule ? 'Monday – Thursday Schedule' : undefined,
    days: standardDays,
    entries: classEntries,
    cellText,
    startY: y,
    margin,
    contentWidth,
  });

  if (fridaySchedule) {
    drawScheduleBlock({
      pdf,
      scheduleLabel: 'Friday Schedule',
      days: [fridaySchedule],
      entries: classEntries,
      cellText,
      startY: y,
      margin,
      contentWidth,
    });
  }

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
  const margin = 12;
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
    { label: 'Periods / Week', value: String(teacherEntries.length) },
    { label: 'Session', value: sessionName },
    { label: 'Term', value: termName },
  ];

  let y = drawFormalHeader({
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

  y = drawScheduleBlock({
    pdf,
    scheduleLabel: fridaySchedule ? 'Monday – Thursday Schedule' : undefined,
    days: standardDays,
    entries: teacherEntries,
    cellText,
    startY: y,
    margin,
    contentWidth,
  });

  if (fridaySchedule) {
    drawScheduleBlock({
      pdf,
      scheduleLabel: 'Friday Schedule',
      days: [fridaySchedule],
      entries: teacherEntries,
      cellText,
      startY: y,
      margin,
      contentWidth,
    });
  }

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
  const margin = 12;
  const contentWidth = pdf.internal.pageSize.getWidth() - margin * 2;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const memberMap = new Map(members.map((m) => [m.uid, m]));
  const { standardDays, fridaySchedule } = splitStandardAndFridaySchedules(record.configSnapshot);

  // One concise landscape page per class so every master entry stays legible in B&W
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
    let y = drawFormalHeader({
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

    y = drawScheduleBlock({
      pdf,
      scheduleLabel: fridaySchedule ? 'Monday – Thursday Schedule' : undefined,
      days: standardDays,
      entries: classEntries,
      cellText,
      startY: y,
      margin,
      contentWidth,
    });

    if (fridaySchedule) {
      drawScheduleBlock({
        pdf,
        scheduleLabel: 'Friday Schedule',
        days: [fridaySchedule],
        entries: classEntries,
        cellText,
        startY: y,
        margin,
        contentWidth,
      });
    }

    drawFooter(pdf, record, margin, contentWidth);
  });

  pdf.save(`Master_Timetable_v${record.versionNumber}.pdf`);
}
