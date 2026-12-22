import { jsPDF } from 'jspdf';
import type { ReportCardSnapshot, Subject } from '../types/smartreport';
import { formatApprovalStatusDisplay, sortReportCardLines } from './academicEngine';
import { formatReportCardUpper } from './formatting';

function detectImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (dataUrl.includes('image/jpeg') || dataUrl.includes('image/jpg')) return 'JPEG';
  if (dataUrl.includes('image/webp')) return 'WEBP';
  return 'PNG';
}

function drawReportCardPage(
  pdf: jsPDF,
  card: ReportCardSnapshot,
  subjectsCatalog?: Subject[]
): void {
  const pageWidth = pdf.internal.pageSize.getWidth(); // 210mm
  const pageHeight = pdf.internal.pageSize.getHeight(); // 297mm
  const outer = 7;
  const margin = 12;
  const contentWidth = pageWidth - margin * 2; // 186mm

  // Outer double institutional frame filling the full A4 portrait sheet
  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(0.7);
  pdf.rect(outer, outer, pageWidth - outer * 2, pageHeight - outer * 2);
  pdf.setLineWidth(0.2);
  pdf.rect(outer + 1.5, outer + 1.5, pageWidth - (outer + 1.5) * 2, pageHeight - (outer + 1.5) * 2);

  let y = 13;

  // School Header Box with Enlarged Logo & School Name
  const headerH = 34;
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(23, 37, 84);
  pdf.setLineWidth(0.6);
  pdf.rect(margin, y, contentWidth, headerH, 'FD');

  const logoSize = 26;
  const logoX = margin + 4;
  const logoY = y + 4;
  if (card.schoolLogoDataUrl && card.schoolLogoDataUrl.startsWith('data:image/')) {
    pdf.setFillColor(255, 255, 255);
    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.25);
    pdf.rect(logoX, logoY, logoSize, logoSize, 'FD');
    try {
      pdf.addImage(
        card.schoolLogoDataUrl,
        detectImageFormat(card.schoolLogoDataUrl),
        logoX + 1,
        logoY + 1,
        logoSize - 2,
        logoSize - 2
      );
    } catch {
      // Skip unsupported image safely
    }
  } else {
    pdf.setFillColor(23, 37, 84);
    pdf.rect(logoX, logoY, logoSize, logoSize, 'F');
    const initials = card.schoolName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.text(initials, logoX + logoSize / 2, logoY + logoSize / 2 + 2, { align: 'center' });
  }

  const textAreaX = margin + logoSize + 8;
  const textAreaW = contentWidth - logoSize - 12;
  const textCenterX = textAreaX + textAreaW / 2;

  pdf.setTextColor(23, 37, 84);
  pdf.setFont('helvetica', 'bold');
  const titleLines = pdf.splitTextToSize(formatReportCardUpper(card.schoolName), textAreaW) as string[];
  const schoolFontSize = titleLines.length > 1 ? 16 : 20;
  pdf.setFontSize(schoolFontSize);
  let titleY = titleLines.length > 1 ? y + 11 : y + 14;
  titleLines.slice(0, 2).forEach((ln) => {
    pdf.text(ln, textCenterX, titleY, { align: 'center' });
    titleY += 6.8;
  });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.8);
  pdf.setTextColor(51, 65, 85);
  if (card.schoolAddress) {
    pdf.text(card.schoolAddress, textCenterX, Math.min(titleY + 1, y + 25.5), {
      align: 'center',
      maxWidth: textAreaW,
    });
  }
  if (card.schoolContact) {
    pdf.setFontSize(8);
    pdf.setTextColor(71, 85, 105);
    pdf.text(card.schoolContact, textCenterX, y + 30.5, {
      align: 'center',
      maxWidth: textAreaW,
    });
  }

  y += headerH + 3.5;

  // Report Title Banner
  pdf.setFillColor(23, 37, 84);
  pdf.rect(margin, y, contentWidth, 9, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.setTextColor(255, 255, 255);
  pdf.text('STUDENT ACADEMIC REPORT CARD', pageWidth / 2, y + 6.2, { align: 'center' });
  y += 12.5;

  // Boxed Student Bio Grid (3 columns x 2 rows)
  const bioH = 22;
  const colW3 = contentWidth / 3;
  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(0.35);
  pdf.rect(margin, y, contentWidth, bioH);
  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.2);
  pdf.line(margin, y + bioH / 2, margin + contentWidth, y + bioH / 2);
  pdf.line(margin + colW3, y, margin + colW3, y + bioH);
  pdf.line(margin + colW3 * 2, y, margin + colW3 * 2, y + bioH);

  const bioFields = [
    { label: 'STUDENT NAME', val: formatReportCardUpper(card.studentName), x: margin, y0: y },
    { label: 'STUDENT ID', val: formatReportCardUpper(card.studentNumber), x: margin + colW3, y0: y },
    { label: 'CLASS', val: formatReportCardUpper(card.className), x: margin + colW3 * 2, y0: y },
    { label: 'ACADEMIC SESSION', val: formatReportCardUpper(card.sessionName), x: margin, y0: y + bioH / 2 },
    { label: 'TERM', val: formatReportCardUpper(card.termName), x: margin + colW3, y0: y + bioH / 2 },
    { label: 'APPROVAL STATUS', val: formatReportCardUpper(formatApprovalStatusDisplay(card.status)), x: margin + colW3 * 2, y0: y + bioH / 2 },
  ];
  bioFields.forEach((f, idx) => {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(f.label, f.x + 2.5, f.y0 + 4);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.2);
    pdf.setTextColor(idx === 5 ? 6 : 15, idx === 5 ? 95 : 23, idx === 5 ? 70 : 42);
    pdf.text(f.val, f.x + 2.5, f.y0 + 8.8, { maxWidth: colW3 - 5 });
  });

  y += bioH + 5;

  // Subject Table Header — ALL CAPITAL, S/N first, C.A only
  const colWidths = [11, 74, 18, 18, 18, 16, 31]; // sum = 186mm
  const headers = ['S/N', 'SUBJECT', 'C.A', 'EXAM', 'TOTAL', 'GRADE', 'REMARK'];
  pdf.setFillColor(15, 23, 42);
  pdf.rect(margin, y, contentWidth, 9, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.2);
  pdf.setTextColor(255, 255, 255);

  let cx = margin;
  headers.forEach((h, i) => {
    const align = i === 0 || i === 5 ? 'center' : i === 1 || i === 6 ? 'left' : 'right';
    const tx =
      align === 'center'
        ? cx + colWidths[i] / 2
        : align === 'left'
        ? cx + 2.5
        : cx + colWidths[i] - 2.5;
    pdf.text(h, tx, y + 6, { align });
    cx += colWidths[i];
  });
  y += 9;

  // Calculate dynamic row height so table fills nicely even with 6–15 subjects
  const orderedSubjects = sortReportCardLines(card.subjects, subjectsCatalog);
  const subjectCount = Math.max(orderedSubjects.length, 1);
  const availTableH = Math.min(108, Math.max(66, subjectCount * 8.2));
  const rowH = Math.min(9.5, Math.max(6.8, availTableH / subjectCount));

  pdf.setFontSize(8.8);
  orderedSubjects.forEach((line, idx) => {
    if (y + rowH > 205) return;
    if (idx % 2 === 1) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(margin, y, contentWidth, rowH, 'F');
    }
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.2);

    const vals = [
      String(idx + 1),
      `${formatReportCardUpper(line.subjectCode)} | ${formatReportCardUpper(line.subjectName)}`,
      String(line.combinedCa),
      String(line.exam),
      String(line.totalScore),
      formatReportCardUpper(line.grade),
      formatReportCardUpper(line.gradeRemark ?? line.gradeDescription),
    ];
    let rx = margin;
    vals.forEach((val, i) => {
      pdf.rect(rx, y, colWidths[i], rowH);
      const align = i === 0 || i === 5 ? 'center' : i === 1 || i === 6 ? 'left' : 'right';
      const tx =
        align === 'center'
          ? rx + colWidths[i] / 2
          : align === 'left'
          ? rx + 2.5
          : rx + colWidths[i] - 2.5;
      if (i === 1 || i === 4 || i === 5) pdf.setFont('helvetica', 'bold');
      else pdf.setFont('helvetica', 'normal');
      pdf.setTextColor(i === 5 ? 23 : 15, i === 5 ? 37 : 23, i === 5 ? 84 : 42);
      pdf.text(val, tx, y + rowH / 2 + 1.2, { align });
      rx += colWidths[i];
    });
    y += rowH;
  });

  y += 5;

  // Performance Summary Box with Highlighted Average (%)
  const kpiH = 19;
  const kpiW = contentWidth / 4;
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(23, 37, 84);
  pdf.setLineWidth(0.5);
  pdf.rect(margin, y, contentWidth, kpiH, 'FD');

  // Highlight Average (%) cell
  pdf.setFillColor(239, 246, 255);
  pdf.rect(margin + kpiW, y, kpiW, kpiH, 'FD');

  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.2);
  for (let i = 1; i < 4; i++) {
    pdf.line(margin + i * kpiW, y, margin + i * kpiW, y + kpiH);
  }

  const kpis = [
    { label: 'AGGREGATE SCORE', value: String(card.aggregate), highlight: false },
    { label: 'AVERAGE (%)', value: `${card.average.toFixed(2)}%`, highlight: true },
    { label: 'CLASS POSITION', value: `${card.positionDisplay} of ${card.totalStudentsInClass}`, highlight: false },
    { label: 'SUBJECTS OFFERED', value: String(card.subjects.length), highlight: false },
  ];
  kpis.forEach((k, i) => {
    const center = margin + i * kpiW + kpiW / 2;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.8);
    pdf.setTextColor(k.highlight ? 30 : 71, k.highlight ? 58 : 85, k.highlight ? 138 : 105);
    pdf.text(k.label, center, y + 6, { align: 'center' });
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(13);
    pdf.setTextColor(k.highlight ? 23 : 15, k.highlight ? 37 : 23, k.highlight ? 84 : 42);
    pdf.text(k.value, center, y + 14, { align: 'center' });
  });

  y += kpiH + 4.5;

  // Grading Scale Key Box
  if (card.gradingConfigSnapshot && card.gradingConfigSnapshot.length > 0) {
    const keyH = 12;
    pdf.setFillColor(255, 255, 255);
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.25);
    pdf.rect(margin, y, contentWidth, keyH, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.8);
    pdf.setTextColor(71, 85, 105);
    pdf.text('GRADING SCALE KEY:', margin + 2.5, y + 4.5);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.6);
    pdf.setTextColor(15, 23, 42);
    const keyLine = card.gradingConfigSnapshot
      .map((b) => `${formatReportCardUpper(b.label)}: ${b.minScore}-${b.maxScore}% (${formatReportCardUpper(b.description)})`)
      .join('   |   ');
    pdf.text(keyLine, margin + 2.5, y + 9.2, { maxWidth: contentWidth - 5 });
    y += keyH + 4.5;
  }

  // Bordered Remark Boxes pinned smoothly above bottom footer
  const footerH = 29;
  const footerY = pageHeight - outer - 4 - footerH;
  const remarkGap = 4;
  const availableRemarkSpace = Math.max(38, footerY - y - 5 - remarkGap);
  const remarkH = Math.min(28, availableRemarkSpace / 2);

  // Teacher's Remark Box
  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(0.3);
  pdf.rect(margin, y, contentWidth, remarkH);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(23, 37, 84);
  pdf.text("CLASS MASTER / TEACHER'S REMARK", margin + 3, y + 5.5);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(15, 23, 42);
  pdf.text(card.teacherRemark, margin + 3, y + 12, { maxWidth: contentWidth - 6 });
  y += remarkH + remarkGap;

  // Principal's Remark Box
  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(0.3);
  pdf.rect(margin, y, contentWidth, remarkH);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(23, 37, 84);
  pdf.text("PRINCIPAL'S REMARK", margin + 3, y + 5.5);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(15, 23, 42);
  pdf.text(card.principalRemark, margin + 3, y + 12, { maxWidth: contentWidth - 6 });

  // Bottom Resumption & Principal Approval / Signature Box
  const principalDisplay =
    card.signaturePrincipalName || card.approvedByName || 'School Principal';

  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(0.35);
  pdf.rect(margin, footerY, contentWidth, footerH, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.5);
  pdf.setTextColor(71, 85, 105);
  pdf.text('NEXT TERM RESUMPTION DATE', margin + 4, footerY + 7);
  pdf.setTextColor(15, 23, 42);
  pdf.setFontSize(11);
  pdf.text(card.nextTermResumptionDate || 'To be announced', margin + 4, footerY + 13.5);

  if (card.approvedAt) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(51, 65, 85);
    pdf.text(
      `Approved by ${principalDisplay} (Principal) on ${new Date(card.approvedAt).toLocaleDateString()}`,
      margin + 4,
      footerY + 23
    );
  }

  const sigRight = pageWidth - margin - 66;
  if (card.signatureDataUrl && card.signatureDataUrl.startsWith('data:image/')) {
    try {
      pdf.addImage(
        card.signatureDataUrl,
        detectImageFormat(card.signatureDataUrl),
        sigRight + 6,
        footerY + 2.5,
        52,
        15.5
      );
    } catch {
      // Skip unsupported format safely
    }
  }
  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(0.4);
  pdf.line(sigRight, footerY + 19.5, pageWidth - margin - 4, footerY + 19.5);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(15, 23, 42);
  pdf.text(`Principal · ${principalDisplay}`, sigRight + 2, footerY + 24.5);
}

function sanitizePdfFilename(raw: string): string {
  return (raw || 'Report_Card')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function downloadReportCardPdf(
  card: ReportCardSnapshot,
  subjectsCatalog?: Subject[]
): void {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  drawReportCardPage(pdf, card, subjectsCatalog);
  const safeStudent = sanitizePdfFilename(card.studentName);
  pdf.save(`${safeStudent}_Report_Card.pdf`);
}

export function downloadBatchReportCardsPdf(
  cards: ReportCardSnapshot[],
  filenameLabel: string,
  subjectsCatalog?: Subject[]
): void {
  if (!cards.length) return;
  if (cards.length === 1) {
    downloadReportCardPdf(cards[0], subjectsCatalog);
    return;
  }
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  cards.forEach((card, idx) => {
    if (idx > 0) pdf.addPage();
    drawReportCardPage(pdf, card, subjectsCatalog);
  });
  const safeLabel = sanitizePdfFilename(filenameLabel);
  pdf.save(`${safeLabel}_Report_Cards.pdf`);
}

export interface ExamTimetablePdfRow {
  examDate: string;
  time: string;
  className: string;
  subjectName: string;
  venue: string;
  invigilator: string;
}

export function downloadExamTimetablePdf(params: {
  schoolName: string;
  schoolAddress?: string;
  schoolLogoDataUrl?: string;
  sessionName: string;
  termName: string;
  rows: ExamTimetablePdfRow[];
}): void {
  const { schoolName, schoolAddress, schoolLogoDataUrl, sessionName, termName, rows } = params;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;

  const drawHeader = (): number => {
    let y = 14;
    if (schoolLogoDataUrl && schoolLogoDataUrl.startsWith('data:image/')) {
      try {
        pdf.addImage(schoolLogoDataUrl, detectImageFormat(schoolLogoDataUrl), margin, y, 16, 16);
      } catch {
        // Ignore unsupported image format safely
      }
    }
    pdf.setTextColor(15, 42, 68);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(15);
    pdf.text(schoolName.toUpperCase(), pageWidth / 2, y + 6, { align: 'center' });
    if (schoolAddress) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.5);
      pdf.setTextColor(71, 85, 105);
      pdf.text(schoolAddress, pageWidth / 2, y + 11.5, { align: 'center' });
    }
    y += 18;
    pdf.setDrawColor(15, 42, 68);
    pdf.setLineWidth(0.6);
    pdf.line(margin, y, pageWidth - margin, y);
    y += 6;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.setTextColor(15, 23, 42);
    pdf.text('OFFICIAL EXAMINATION TIMETABLE', pageWidth / 2, y, { align: 'center' });
    y += 5;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(71, 85, 105);
    pdf.text(`${sessionName}  ·  ${termName}`, pageWidth / 2, y, { align: 'center' });
    y += 7;

    // Table header
    const cols = [
      { label: 'DATE', w: 24 },
      { label: 'TIME', w: 26 },
      { label: 'CLASS', w: 36 },
      { label: 'SUBJECT', w: 46 },
      { label: 'VENUE', w: 26 },
      { label: 'INVIGILATOR', w: contentWidth - 158 },
    ];
    pdf.setFillColor(15, 42, 68);
    pdf.rect(margin, y, contentWidth, 8, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.5);
    let x = margin + 2;
    cols.forEach((c) => {
      pdf.text(c.label, x, y + 5.3);
      x += c.w;
    });
    return y + 8;
  };

  let y = drawHeader();
  const colWidths = [24, 26, 36, 46, 26, contentWidth - 158];

  rows.forEach((row, idx) => {
    const rowHeight = 8.5;
    if (y + rowHeight > pageHeight - 16) {
      pdf.addPage();
      y = drawHeader();
    }
    if (idx % 2 === 1) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(margin, y, contentWidth, rowHeight, 'F');
    }
    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.2);
    pdf.rect(margin, y, contentWidth, rowHeight, 'S');
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(15, 23, 42);
    const values = [row.examDate, row.time, row.className, row.subjectName, row.venue || '—', row.invigilator || '—'];
    let x = margin + 2;
    values.forEach((val, i) => {
      const clipped = pdf.splitTextToSize(val, colWidths[i] - 3)[0] ?? '';
      pdf.text(clipped, x, y + 5.4);
      x += colWidths[i];
    });
    y += rowHeight;
  });

  pdf.setFont('helvetica', 'italic');
  pdf.setFontSize(7.5);
  pdf.setTextColor(100, 116, 139);
  pdf.text(
    `Generated from SmartReport · ${new Date().toLocaleDateString()}`,
    margin,
    pageHeight - 8
  );

  const safeSchool = sanitizePdfFilename(schoolName);
  const safeTerm = sanitizePdfFilename(termName);
  pdf.save(`${safeSchool}_${safeTerm}_Exam_Timetable.pdf`);
}

