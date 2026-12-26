import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { GradeBand, ReportCardSnapshot, Subject } from '../types/smartreport';
import {
  formatReportCardClassLabel,
  resolveReportCardGradingScale,
  sortReportCardLines,
} from './academicEngine';
import { formatApprovedByLine, formatReportCardStatusLabel } from './examWorkflow';
import { formatReportCardUpper } from './formatting';
import {
  buildReportVerificationUrl,
  formatSessionHeaderLabel,
} from './reportVerification';
import {
  resolveClassMasterSignatureUrl,
  resolvePrincipalSignatureUrl,
  resolveReportCardLogo,
  type ReportCardRenderOptions,
} from './reportCardAssets';

export type { ReportCardRenderOptions };

const NAVY_R = 15;
const NAVY_G = 42;
const NAVY_B = 68;

function detectImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (dataUrl.includes('image/jpeg') || dataUrl.includes('image/jpg')) return 'JPEG';
  if (dataUrl.includes('image/webp')) return 'WEBP';
  return 'PNG';
}

function drawAspectFitImage(
  pdf: jsPDF,
  dataUrl: string,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  alignBottom = false
): void {
  try {
    const props = pdf.getImageProperties(dataUrl);
    const imgRatio = props.width && props.height ? props.width / props.height : 1;
    const boxRatio = boxW / boxH;
    let drawW = boxW;
    let drawH = boxH;
    if (imgRatio > boxRatio) {
      drawW = boxW;
      drawH = boxW / imgRatio;
    } else {
      drawH = boxH;
      drawW = boxH * imgRatio;
    }
    const drawX = boxX + (boxW - drawW) / 2;
    const drawY = alignBottom ? boxY + (boxH - drawH) : boxY + (boxH - drawH) / 2;
    pdf.addImage(dataUrl, detectImageFormat(dataUrl), drawX, drawY, drawW, drawH);
  } catch {
    // Skip unsupported or corrupt image safely
  }
}

function drawOuterFrame(pdf: jsPDF, pageWidth: number, pageHeight: number): void {
  const outer = 6;
  pdf.setDrawColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.setLineWidth(0.95);
  pdf.rect(outer, outer, pageWidth - outer * 2, pageHeight - outer * 2);
  pdf.setLineWidth(0.28);
  pdf.rect(outer + 1.6, outer + 1.6, pageWidth - (outer + 1.6) * 2, pageHeight - (outer + 1.6) * 2);
}

function drawLogoBox(
  pdf: jsPDF,
  card: ReportCardSnapshot,
  x: number,
  y: number,
  size: number,
  renderOptions?: ReportCardRenderOptions
): void {
  const logoUrl = resolveReportCardLogo(card, renderOptions);
  if (logoUrl) {
    drawAspectFitImage(pdf, logoUrl, x, y, size, size, false);
  } else {
    pdf.setFillColor(NAVY_R, NAVY_G, NAVY_B);
    pdf.rect(x, y, size, size, 'F');
    const initials = card.schoolName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.text(initials, x + size / 2, y + size / 2 + 1.8, { align: 'center' });
  }
}

function drawSubjectTableHeader(
  pdf: jsPDF,
  margin: number,
  y: number,
  contentWidth: number,
  colWidths: number[]
): number {
  const headers = ['S/N', 'SUBJECT', 'C.A', 'EXAM', 'TOTAL', 'GRADE', 'REMARK'];
  const headerH = 8;
  pdf.setFillColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.rect(margin, y, contentWidth, headerH, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.6);
  pdf.setTextColor(255, 255, 255);

  let cx = margin;
  headers.forEach((h, i) => {
    const isLeft = i === 1 || i === 6;
    const tx = isLeft ? cx + 2 : cx + colWidths[i] / 2;
    pdf.text(h, tx, y + 5.3, { align: isLeft ? 'left' : 'center' });
    cx += colWidths[i];
  });
  return y + headerH;
}

function drawReportCardPage(
  pdf: jsPDF,
  card: ReportCardSnapshot,
  subjectsCatalog?: Subject[],
  qrDataUrl?: string,
  renderOptions?: ReportCardRenderOptions
): void {
  const pageWidth = pdf.internal.pageSize.getWidth(); // 210mm
  const pageHeight = pdf.internal.pageSize.getHeight(); // 297mm
  const outer = 6;
  const margin = 12;
  const contentWidth = pageWidth - margin * 2; // 186mm

  drawOuterFrame(pdf, pageWidth, pageHeight);

  let y = 12;

  // Dual-Logo Official Header
  const logoSize = 23;
  const headerH = 29;
  drawLogoBox(pdf, card, margin, y + (headerH - logoSize) / 2, logoSize, renderOptions);
  drawLogoBox(
    pdf,
    card,
    margin + contentWidth - logoSize,
    y + (headerH - logoSize) / 2,
    logoSize,
    renderOptions
  );

  const textAreaX = margin + logoSize + 4;
  const textAreaW = contentWidth - logoSize * 2 - 8;
  const textCenterX = textAreaX + textAreaW / 2;

  pdf.setTextColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.setFont('helvetica', 'bold');
  let schoolFontSize = 18;
  pdf.setFontSize(schoolFontSize);
  let titleLines = pdf.splitTextToSize(formatReportCardUpper(card.schoolName), textAreaW) as string[];
  if (titleLines.length > 2) {
    schoolFontSize = 14.5;
    pdf.setFontSize(schoolFontSize);
    titleLines = pdf.splitTextToSize(formatReportCardUpper(card.schoolName), textAreaW) as string[];
  }
  const lineStep = schoolFontSize >= 17 ? 6.2 : 5.2;
  let titleY = titleLines.length > 1 ? y + 7.2 : y + 10.6;
  titleLines.slice(0, 2).forEach((ln) => {
    pdf.text(ln, textCenterX, titleY, { align: 'center' });
    titleY += lineStep;
  });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.8);
  pdf.setTextColor(51, 65, 85);
  if (card.schoolAddress) {
    const addrLines = pdf.splitTextToSize(card.schoolAddress, textAreaW) as string[];
    pdf.text(addrLines.slice(0, 2).join(' '), textCenterX, Math.min(titleY + 0.5, y + 19.5), {
      align: 'center',
      maxWidth: textAreaW,
    });
  }
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.8);
  pdf.setTextColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.text(formatSessionHeaderLabel(card.sessionName), textCenterX, y + 23.8, {
    align: 'center',
    maxWidth: textAreaW,
  });
  if (card.schoolContact) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(card.schoolContact, textCenterX, y + 27.6, {
      align: 'center',
      maxWidth: textAreaW,
    });
  }

  y += headerH + 1.5;
  pdf.setDrawColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.setLineWidth(0.55);
  pdf.line(margin, y, margin + contentWidth, y);
  y += 3;

  // Full-Width Navy Banner
  pdf.setFillColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.rect(margin, y, contentWidth, 8.2, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10.5);
  pdf.setTextColor(255, 255, 255);
  pdf.text('STUDENT ACADEMIC REPORT CARD', pageWidth / 2, y + 5.6, { align: 'center' });
  y += 11;

  // Bordered Student Information Table (3 cols x 2 rows)
  const bioH = 20;
  const colW1 = contentWidth * 0.38;
  const colW2 = contentWidth * 0.31;
  const colW3 = contentWidth * 0.31;
  pdf.setDrawColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.setLineWidth(0.35);
  pdf.rect(margin, y, contentWidth, bioH);
  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.2);
  pdf.line(margin, y + bioH / 2, margin + contentWidth, y + bioH / 2);
  pdf.line(margin + colW1, y, margin + colW1, y + bioH);
  pdf.line(margin + colW1 + colW2, y, margin + colW1 + colW2, y + bioH);

  const bioFields = [
    { label: 'STUDENT NAME', val: formatReportCardUpper(card.studentName), x: margin, w: colW1, y0: y },
    { label: 'STUDENT ID', val: formatReportCardUpper(card.studentNumber), x: margin + colW1, w: colW2, y0: y },
    { label: 'CLASS', val: formatReportCardUpper(formatReportCardClassLabel(card.className)), x: margin + colW1 + colW2, w: colW3, y0: y },
    { label: 'ACADEMIC SESSION', val: formatReportCardUpper(card.sessionName), x: margin, w: colW1, y0: y + bioH / 2 },
    { label: 'TERM', val: formatReportCardUpper(card.termName), x: margin + colW1, w: colW2, y0: y + bioH / 2 },
    { label: 'APPROVAL STATUS', val: formatReportCardUpper(formatReportCardStatusLabel(card.status)), x: margin + colW1 + colW2, w: colW3, y0: y + bioH / 2 },
  ];
  bioFields.forEach((f, idx) => {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(5.9);
    pdf.setTextColor(100, 116, 139);
    pdf.text(f.label, f.x + 2.2, f.y0 + 3.6);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.2);
    pdf.setTextColor(idx === 5 ? 6 : 15, idx === 5 ? 95 : 23, idx === 5 ? 70 : 42);
    const valLine = (pdf.splitTextToSize(f.val, f.w - 4.4) as string[])[0] ?? f.val;
    pdf.text(valLine, f.x + 2.2, f.y0 + 8);
  });

  y += bioH + 3.8;

  // Subject Table — NEVER drops rows; dynamically tightens padding/wrapping to fit 1 page A4
  const colWidths = [12, 72, 16, 16, 16, 16, 38]; // sum = 186mm
  const orderedSubjects = sortReportCardLines(card.subjects, subjectsCatalog);
  const gradingScale = resolveReportCardGradingScale(
    card.gradingConfigSnapshot,
    orderedSubjects,
    renderOptions?.gradingBandsFallback
  );

  // Reserve space below subject table for 5-col summary, grading key, combined 2-col remarks, compact resumption row, signatures/QR, and footer strip
  const hasGradingKey = gradingScale.length > 0;
  const footerReservedH = 31;
  const bottomLimit = pageHeight - outer - 4 - footerReservedH; // ~256mm
  const summaryAndSectionsMinH = 16.5 + (hasGradingKey ? 12 : 0) + 21 + 8.5 + 8; // ~66mm
  const maxTableHeight = Math.max(85, bottomLimit - y - summaryAndSectionsMinH);

  // Choose typography & row spacing that fits all subjects cleanly on 1 A4 page
  const count = Math.max(orderedSubjects.length, 1);
  let bodyFontSize = count >= 16 ? 7.0 : count >= 13 ? 7.5 : 8.2;
  let lineHeightMm = count >= 16 ? 3.1 : count >= 13 ? 3.4 : 3.8;
  let minRowH = count >= 16 ? 5.6 : count >= 13 ? 6.2 : 7.4;

  const measureRows = (fontSize: number, lh: number, minH: number) => {
    pdf.setFontSize(fontSize);
    return orderedSubjects.map((line) => {
      const subjLabel = formatReportCardUpper(line.subjectName);
      const remarkLabel = formatReportCardUpper(line.gradeRemark ?? line.gradeDescription);
      const subjLines = pdf.splitTextToSize(subjLabel, colWidths[1] - 3.6) as string[];
      const remarkLines = pdf.splitTextToSize(remarkLabel, colWidths[6] - 3.6) as string[];
      const linesNeeded = Math.max(1, subjLines.length, remarkLines.length);
      const h = Math.max(minH, linesNeeded * lh + 2.2);
      return { line, subjLines, remarkLines, h };
    });
  };

  let measured = measureRows(bodyFontSize, lineHeightMm, minRowH);
  let totalRowsH = measured.reduce((sum, r) => sum + r.h, 0);
  if (totalRowsH + 8 > maxTableHeight && bodyFontSize > 6.5) {
    bodyFontSize = 6.5;
    lineHeightMm = 2.8;
    minRowH = 5.0;
    measured = measureRows(bodyFontSize, lineHeightMm, minRowH);
    totalRowsH = measured.reduce((sum, r) => sum + r.h, 0);
  }

  // Only add extra breathing room per row when there is plenty of space
  if (totalRowsH + 8 < maxTableHeight && count <= 11) {
    const sparePerRow = Math.min(2.0, (maxTableHeight - totalRowsH - 8) / count);
    if (sparePerRow > 0.3) {
      measured = measured.map((r) => ({ ...r, h: r.h + sparePerRow }));
    }
  }

  y = drawSubjectTableHeader(pdf, margin, y, contentWidth, colWidths);

  measured.forEach((row, idx) => {
    // Only spill to a continuation page if genuinely exceeding safe page height
    if (y + row.h > pageHeight - outer - 8) {
      pdf.addPage();
      drawOuterFrame(pdf, pageWidth, pageHeight);
      y = drawSubjectTableHeader(pdf, margin, 14, contentWidth, colWidths);
    }

    if (idx % 2 === 1) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(margin, y, contentWidth, row.h, 'F');
    }
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.2);

    const { line, subjLines, remarkLines } = row;
    let rx = margin;
    const centerBaselineY = y + row.h / 2 + bodyFontSize * 0.13;

    // S/N
    pdf.rect(rx, y, colWidths[0], row.h);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(bodyFontSize);
    pdf.setTextColor(71, 85, 105);
    pdf.text(String(idx + 1), rx + colWidths[0] / 2, centerBaselineY, { align: 'center' });
    rx += colWidths[0];

    // SUBJECT (wrapped)
    pdf.rect(rx, y, colWidths[1], row.h);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(bodyFontSize);
    pdf.setTextColor(15, 23, 42);
    const subjBlockH = subjLines.length * lineHeightMm;
    const subjStartY = y + (row.h - subjBlockH) / 2 + lineHeightMm * 0.78;
    subjLines.forEach((ln, li) => {
      pdf.text(ln, rx + 1.8, subjStartY + li * lineHeightMm);
    });
    rx += colWidths[1];

    // C.A, EXAM, TOTAL, GRADE
    const numericCols = [
      { val: String(line.combinedCa), bold: false, navy: false },
      { val: String(line.exam), bold: false, navy: false },
      { val: String(line.totalScore), bold: true, navy: false },
      { val: formatReportCardUpper(line.grade), bold: true, navy: true },
    ];
    numericCols.forEach((col, ci) => {
      const w = colWidths[2 + ci];
      pdf.rect(rx, y, w, row.h);
      pdf.setFont('helvetica', col.bold ? 'bold' : 'normal');
      pdf.setFontSize(bodyFontSize);
      pdf.setTextColor(col.navy ? NAVY_R : 15, col.navy ? NAVY_G : 23, col.navy ? NAVY_B : 42);
      pdf.text(col.val, rx + w / 2, centerBaselineY, { align: 'center' });
      rx += w;
    });

    // REMARK (wrapped)
    pdf.rect(rx, y, colWidths[6], row.h);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(Math.max(6.2, bodyFontSize - 0.3));
    pdf.setTextColor(30, 41, 59);
    const remBlockH = remarkLines.length * lineHeightMm;
    const remStartY = y + (row.h - remBlockH) / 2 + lineHeightMm * 0.78;
    remarkLines.forEach((ln, li) => {
      pdf.text(ln, rx + 1.8, remStartY + li * lineHeightMm);
    });

    y += row.h;
  });

  y += 3.5;

  // If continuation page is needed for summary/remarks block
  if (y + summaryAndSectionsMinH > pageHeight - outer - 4) {
    pdf.addPage();
    drawOuterFrame(pdf, pageWidth, pageHeight);
    y = 14;
  }

  // 5-Column Academic Summary Table
  const kpiH = 16.5;
  const kpiHeaderH = 6.2;
  const kpiW = contentWidth / 5;
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.setLineWidth(0.5);
  pdf.rect(margin, y, contentWidth, kpiH, 'FD');

  // Header tint & Average highlight
  pdf.setFillColor(238, 242, 246);
  pdf.rect(margin, y, contentWidth, kpiHeaderH, 'F');
  pdf.setFillColor(239, 246, 255);
  pdf.rect(margin + kpiW, y, kpiW, kpiH, 'FD');

  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.22);
  pdf.line(margin, y + kpiHeaderH, margin + contentWidth, y + kpiHeaderH);
  for (let i = 1; i < 5; i++) {
    pdf.line(margin + i * kpiW, y, margin + i * kpiW, y + kpiH);
  }

  const kpis = [
    { label: 'AGGREGATE SCORE', value: String(card.aggregate), highlight: false },
    { label: 'AVERAGE', value: `${card.average.toFixed(2)}%`, highlight: true },
    { label: 'CLASS POSITION', value: card.positionDisplay, highlight: false },
    { label: 'SUBJECT OFFERED', value: String(orderedSubjects.length), highlight: false },
    { label: 'NO. IN CLASS', value: String(card.totalStudentsInClass), highlight: false },
  ];
  kpis.forEach((k, i) => {
    const center = margin + i * kpiW + kpiW / 2;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(5.9);
    pdf.setTextColor(NAVY_R, NAVY_G, NAVY_B);
    pdf.text(k.label, center, y + 4.1, { align: 'center' });
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11.5);
    pdf.setTextColor(k.highlight ? NAVY_R : 15, k.highlight ? NAVY_G : 23, k.highlight ? NAVY_B : 42);
    pdf.text(k.value, center, y + 12.8, { align: 'center' });
  });

  y += kpiH + 3.2;

  // Dynamic Grading Scale Key — matches exact grades & remarks printed on the report card
  if (hasGradingKey) {
    const bandLabels = gradingScale.map(
      (b) => `${formatReportCardUpper(b.label)}: ${b.minScore}-${b.maxScore}% (${formatReportCardUpper(b.remark)})`
    );
    const bandFontSize = gradingScale.length > 7 ? 5.6 : gradingScale.length > 5 ? 6.1 : 6.5;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(bandFontSize);

    const perRow = gradingScale.length <= 6 ? gradingScale.length : Math.ceil(gradingScale.length / 2);
    const rowsOfBands: string[][] = [];
    for (let i = 0; i < bandLabels.length; i += perRow) {
      rowsOfBands.push(bandLabels.slice(i, i + perRow));
    }

    const keyH = Math.max(9.5, 5.6 + rowsOfBands.length * 3.4);
    pdf.setFillColor(255, 255, 255);
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.22);
    pdf.rect(margin, y, contentWidth, keyH, 'FD');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(5.9);
    pdf.setTextColor(NAVY_R, NAVY_G, NAVY_B);
    pdf.text('GRADING SCALE KEY', pageWidth / 2, y + 3.6, { align: 'center' });

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(bandFontSize);
    pdf.setTextColor(15, 23, 42);
    const innerX = margin + 3;
    const innerW = contentWidth - 6;

    rowsOfBands.forEach((rowItems, ri) => {
      const rowY = y + 7.2 + ri * 3.4;
      if (rowItems.length === 1) {
        pdf.text(rowItems[0], pageWidth / 2, rowY, { align: 'center', maxWidth: innerW });
      } else {
        const colW = innerW / rowItems.length;
        rowItems.forEach((label, ci) => {
          const cx = innerX + ci * colW + colW / 2;
          pdf.text(label, cx, rowY, { align: 'center', maxWidth: colW - 1.2 });
        });
      }
    });
    y += keyH + 3;
  }

  // Combined Principal & Class Master Remarks (one shared outer border, 2 balanced columns)
  const sigFooterY = pageHeight - outer - 32.5;
  const gap = 2.8;
  const resumptionH = 7.6;
  const availForRemarks = Math.max(15, sigFooterY - y - resumptionH - gap * 2);
  const remarkH = Math.min(24, availForRemarks);
  const halfW = contentWidth / 2;

  pdf.setDrawColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.setLineWidth(0.35);
  pdf.rect(margin, y, contentWidth, remarkH);
  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.22);
  pdf.line(margin + halfW, y, margin + halfW, y + remarkH);

  // Left Column: PRINCIPAL'S REMARK
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(6.4);
  pdf.setTextColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.text("PRINCIPAL'S REMARK", margin + 2.8, y + 4.3);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.0);
  pdf.setTextColor(15, 23, 42);
  const pLines = pdf.splitTextToSize(card.principalRemark || '—', halfW - 5.6) as string[];
  pdf.text(pLines.slice(0, 4), margin + 2.8, y + 8.8);

  // Right Column: CLASS MASTER'S REMARK
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(6.4);
  pdf.setTextColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.text("CLASS MASTER'S REMARK", margin + halfW + 2.8, y + 4.3);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.0);
  pdf.setTextColor(15, 23, 42);
  const cmLines = pdf.splitTextToSize(card.teacherRemark || '—', halfW - 5.6) as string[];
  pdf.text(cmLines.slice(0, 4), margin + halfW + 2.8, y + 8.8);
  y += remarkH + gap;

  // Compact Horizontal Next Term Resumption Row (heading and date on same line)
  const dateText = card.nextTermResumptionDate || 'To be announced';
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(6.4);
  const labelW = pdf.getTextWidth('NEXT TERM RESUMPTION') + 7;
  pdf.setFontSize(8.0);
  const dateW = Math.max(30, pdf.getTextWidth(dateText) + 8);
  const boxW = Math.min(contentWidth, labelW + dateW);
  const boxX = margin + (contentWidth - boxW) / 2;

  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.setLineWidth(0.32);
  pdf.rect(boxX, y, labelW, resumptionH, 'FD');
  pdf.setFillColor(255, 255, 255);
  pdf.rect(boxX + labelW, y, boxW - labelW, resumptionH, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(6.4);
  pdf.setTextColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.text('NEXT TERM RESUMPTION', boxX + labelW / 2, y + resumptionH / 2 + 1.0, { align: 'center' });
  pdf.setFontSize(8.0);
  pdf.setTextColor(15, 23, 42);
  pdf.text(dateText, boxX + labelW + (boxW - labelW) / 2, y + resumptionH / 2 + 1.2, { align: 'center' });

  const footerTopY = pageHeight - outer - 8.5;
  const sigLineY = footerTopY - 8.5;
  const sigBoxW = 54;

  // Bottom-Left: Class Master's Sign Area
  const cmFallback = renderOptions?.classMasterFallbackMap?.[card.classId];
  const classMasterDisplay =
    card.classMasterName?.trim() || cmFallback?.name?.trim() || 'Class Master';
  const classMasterSigUrl = resolveClassMasterSignatureUrl(card, renderOptions);
  const cmBoxX = margin;

  if (classMasterSigUrl) {
    drawAspectFitImage(pdf, classMasterSigUrl, cmBoxX + 4, sigLineY - 13.5, sigBoxW - 8, 12.2, true);
  }
  pdf.setDrawColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.setLineWidth(0.45);
  pdf.line(cmBoxX, sigLineY, cmBoxX + sigBoxW, sigLineY);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.4);
  pdf.setTextColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.text("Class Master's Sign", cmBoxX + sigBoxW / 2, sigLineY + 3.5, { align: 'center' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(6.4);
  pdf.setTextColor(71, 85, 105);
  const cmDispClip = (pdf.splitTextToSize(classMasterDisplay, sigBoxW) as string[])[0] ?? classMasterDisplay;
  pdf.text(cmDispClip, cmBoxX + sigBoxW / 2, sigLineY + 6.4, { align: 'center' });

  // Bottom-Center: QR Verification Area (published cards only) — SCAN TO VERIFY + Ref only
  if (card.status === 'Published' && card.verificationRef && qrDataUrl) {
    const qrSize = 15.5;
    const qrX = pageWidth / 2 - qrSize / 2;
    const qrY = sigLineY - 14.5;
    try {
      pdf.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(5.4);
      pdf.setTextColor(NAVY_R, NAVY_G, NAVY_B);
      pdf.text('SCAN TO VERIFY', pageWidth / 2, qrY + qrSize + 2.6, { align: 'center' });
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(5.2);
      pdf.setTextColor(71, 85, 105);
      pdf.text(`Ref: ${card.verificationRef.slice(0, 10)}`, pageWidth / 2, qrY + qrSize + 5.1, {
        align: 'center',
      });
    } catch {
      // Skip QR gracefully if image encoding fails
    }
  }

  // Bottom-Right: Principal's Sign Area (aspect-ratio preserved)
  const principalDisplay =
    card.signaturePrincipalName?.trim() || 'School Principal';
  const principalSigUrl = resolvePrincipalSignatureUrl(card, renderOptions);
  const sigBoxX = margin + contentWidth - sigBoxW;

  if (principalSigUrl) {
    drawAspectFitImage(pdf, principalSigUrl, sigBoxX + 4, sigLineY - 13.5, sigBoxW - 8, 12.2, true);
  }
  pdf.setDrawColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.setLineWidth(0.45);
  pdf.line(sigBoxX, sigLineY, sigBoxX + sigBoxW, sigLineY);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.4);
  pdf.setTextColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.text("Principal's Sign", sigBoxX + sigBoxW / 2, sigLineY + 3.5, { align: 'center' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(6.4);
  pdf.setTextColor(71, 85, 105);
  const prnDispClip = (pdf.splitTextToSize(principalDisplay, sigBoxW) as string[])[0] ?? principalDisplay;
  pdf.text(prnDispClip, sigBoxX + sigBoxW / 2, sigLineY + 6.4, { align: 'center' });

  // Single-Line Footer Bar: Exam Officer Approval + SmartReport Credit
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.25);
  pdf.line(margin, footerTopY, margin + contentWidth, footerTopY);
  const approvedByLine = formatApprovedByLine(card);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(6.2);
  pdf.setTextColor(NAVY_R, NAVY_G, NAVY_B);
  pdf.text(approvedByLine, margin, footerTopY + 3.8, { maxWidth: contentWidth - 44 });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(6.1);
  pdf.setTextColor(100, 116, 139);
  pdf.text('Generated By: SmartReport', margin + contentWidth, footerTopY + 3.8, {
    align: 'right',
  });
}

function sanitizePdfFilename(raw: string): string {
  return (raw || 'Report_Card')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

async function generateQrForCard(card: ReportCardSnapshot): Promise<string | undefined> {
  if (card.status !== 'Published' || !card.verificationRef) return undefined;
  try {
    return await QRCode.toDataURL(buildReportVerificationUrl(card.verificationRef), {
      width: 180,
      margin: 1,
      errorCorrectionLevel: 'M',
    });
  } catch {
    return undefined;
  }
}

export async function downloadReportCardPdf(
  card: ReportCardSnapshot,
  subjectsCatalog?: Subject[],
  renderOptions?: ReportCardRenderOptions
): Promise<void> {
  const qrDataUrl = await generateQrForCard(card);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  drawReportCardPage(pdf, card, subjectsCatalog, qrDataUrl, renderOptions);
  const safeStudent = sanitizePdfFilename(card.studentName);
  pdf.save(`${safeStudent}_Report_Card.pdf`);
}

export async function downloadBatchReportCardsPdf(
  cards: ReportCardSnapshot[],
  filenameLabel: string,
  subjectsCatalog?: Subject[],
  renderOptions?: ReportCardRenderOptions
): Promise<void> {
  if (!cards.length) return;
  if (cards.length === 1) {
    await downloadReportCardPdf(cards[0], subjectsCatalog, renderOptions);
    return;
  }
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  for (let idx = 0; idx < cards.length; idx++) {
    if (idx > 0) pdf.addPage();
    const qrDataUrl = await generateQrForCard(cards[idx]);
    drawReportCardPage(pdf, cards[idx], subjectsCatalog, qrDataUrl, renderOptions);
  }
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
      drawAspectFitImage(pdf, schoolLogoDataUrl, margin, y, 16, 16, false);
    }
    pdf.setTextColor(NAVY_R, NAVY_G, NAVY_B);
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
    pdf.setDrawColor(NAVY_R, NAVY_G, NAVY_B);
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

    const cols = [
      { label: 'DATE', w: 24 },
      { label: 'TIME', w: 26 },
      { label: 'CLASS', w: 36 },
      { label: 'SUBJECT', w: 46 },
      { label: 'VENUE', w: 26 },
      { label: 'INVIGILATOR', w: contentWidth - 158 },
    ];
    pdf.setFillColor(NAVY_R, NAVY_G, NAVY_B);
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
