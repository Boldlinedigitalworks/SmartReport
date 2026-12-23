import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { AssessmentRecord, AssessmentStatus, Student } from '../types/smartreport';
import {
  normalizeStudentNameForDuplicateCheck,
  parseStrictWholeScore,
} from './academicEngine';

export interface ResultTemplateParams {
  schoolName: string;
  className: string;
  sessionName: string;
  termName: string;
  subjectLabel: string;
  maxCa1: number;
  maxCa2: number;
  maxExam: number;
  students: Pick<Student, 'studentNumber' | 'fullName'>[];
  existingByStudentId?: Record<string, { ca1: number | null; ca2: number | null; exam: number | null }>;
  existingScoresByStudentNumber?: Record<string, { ca1: number | null; ca2: number | null; exam: number | null }>;
}

export interface ValidatedResultImportRow {
  rowNumber: number;
  studentId: string;
  studentNumber: string;
  studentName: string;
  ca1: number | null;
  ca2: number | null;
  exam: number | null;
  status: 'valid' | 'invalid' | 'skipped';
  reason?: string;
  hasConflict?: boolean;
  existingCa1?: number | null;
  existingCa2?: number | null;
  existingExam?: number | null;
}

export interface ResultImportReport {
  fileError?: string;
  warnings: string[];
  rows: ValidatedResultImportRow[];
  validCount: number;
  invalidCount: number;
  skippedCount: number;
  conflictCount: number;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetter(index: number): string {
  let col = index + 1;
  let result = '';
  while (col > 0) {
    const rem = (col - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    col = Math.floor((col - 1) / 26);
  }
  return result;
}

/**
 * Prevents spreadsheet formula injection when exporting text cells.
 */
function sanitizeFormulaText(raw: string): string {
  const s = String(raw ?? '');
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function makeInlineStrCell(ref: string, value: string, styleIdx = 0): string {
  return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${escapeXml(
    sanitizeFormulaText(value)
  )}</t></is></c>`;
}

function makeNumberCell(ref: string, value: number, styleIdx = 0): string {
  return `<c r="${ref}" s="${styleIdx}"><v>${value}</v></c>`;
}

function makeEmptyCell(ref: string, styleIdx = 0): string {
  return `<c r="${ref}" s="${styleIdx}"/>`;
}

/**
 * Builds a genuine, Excel-compatible OOXML `.xlsx` template workbook entirely client-side
 * with zero paid APIs and zero macro support.
 * Identity columns (S/N, Student ID, Student Name) are marked locked and score columns
 * (CA1, CA2, EXAM) are marked unlocked for safe teacher editing.
 */
export function buildResultTemplateXlsx(params: ResultTemplateParams): Uint8Array {
  const sortedStudents = [...params.students].sort((a, b) => {
    const cmp = a.fullName.localeCompare(b.fullName, undefined, { sensitivity: 'base' });
    return cmp !== 0 ? cmp : a.studentNumber.localeCompare(b.studentNumber);
  });

  const rowsXml: string[] = [];

  // Row 1: Title banner
  rowsXml.push(
    `<row r="1" ht="24" customHeight="1">${makeInlineStrCell(
      'A1',
      `SMARTREPORT RESULT ENTRY TEMPLATE — ${params.schoolName.toUpperCase()}`,
      1
    )}${makeEmptyCell('B1', 1)}${makeEmptyCell('C1', 1)}${makeEmptyCell('D1', 1)}${makeEmptyCell('E1', 1)}${makeEmptyCell('F1', 1)}</row>`
  );

  // Row 2: Metadata (used on import to verify matching class/subject)
  rowsXml.push(
    `<row r="2" ht="18" customHeight="1">${makeInlineStrCell(
      'A2',
      'CLASS',
      4
    )}${makeInlineStrCell('B2', params.className, 4)}${makeInlineStrCell(
      'C2',
      `SESSION: ${params.sessionName} | TERM: ${params.termName} | SUBJECT: ${params.subjectLabel}`,
      4
    )}${makeInlineStrCell('D2', `Max CA1: ${params.maxCa1}`, 4)}${makeInlineStrCell(
      'E2',
      `Max CA2: ${params.maxCa2}`,
      4
    )}${makeInlineStrCell('F2', `Max EXAM: ${params.maxExam}`, 4)}</row>`
  );

  // Row 3: Instructions
  rowsXml.push(
    `<row r="3" ht="26" customHeight="1">${makeInlineStrCell(
      'A3',
      'INSTRUCTIONS: Enter WHOLE NUMBERS ONLY (no decimals, no negatives, no leading zeros like 02). Do not alter Student ID or Student Name. Leave blank if score is not entered (blank is not 0).',
      5
    )}${makeEmptyCell('B3', 5)}${makeEmptyCell('C3', 5)}${makeEmptyCell('D3', 5)}${makeEmptyCell('E3', 5)}${makeEmptyCell('F3', 5)}</row>`
  );

  // Row 4: Blank spacer
  rowsXml.push(`<row r="4" ht="8" customHeight="1"/>`);

  // Row 5: Column headers
  const headers = ['S/N', 'Student ID', 'Student Name', 'CA1', 'CA2', 'EXAM'];
  rowsXml.push(
    `<row r="5" ht="22" customHeight="1">${headers
      .map((h, i) => makeInlineStrCell(`${colIndexToLetter(i)}5`, h, 2))
      .join('')}</row>`
  );

  // Rows 6+: Registered students sorted alphabetically
  sortedStudents.forEach((stu, idx) => {
    const r = idx + 6;
    const prefill = params.existingScoresByStudentNumber?.[stu.studentNumber];
    const ca1Cell =
      prefill && prefill.ca1 !== null && prefill.ca1 !== undefined && Number.isInteger(prefill.ca1)
        ? makeNumberCell(`D${r}`, prefill.ca1, 3)
        : makeEmptyCell(`D${r}`, 3);
    const ca2Cell =
      prefill && prefill.ca2 !== null && prefill.ca2 !== undefined && Number.isInteger(prefill.ca2)
        ? makeNumberCell(`E${r}`, prefill.ca2, 3)
        : makeEmptyCell(`E${r}`, 3);
    const examCell =
      prefill && prefill.exam !== null && prefill.exam !== undefined && Number.isInteger(prefill.exam)
        ? makeNumberCell(`F${r}`, prefill.exam, 3)
        : makeEmptyCell(`F${r}`, 3);

    rowsXml.push(
      `<row r="${r}" ht="20" customHeight="1">${makeNumberCell(`A${r}`, idx + 1, 6)}${makeInlineStrCell(
        `B${r}`,
        stu.studentNumber,
        6
      )}${makeInlineStrCell(`C${r}`, stu.fullName, 6)}${ca1Cell}${ca2Cell}${examCell}</row>`
    );
  });

  const lastRow = Math.max(6, sortedStudents.length + 5);

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <dimension ref="A1:F${lastRow}"/>
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="5" topLeftCell="A6" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <cols>
    <col min="1" max="1" width="7" customWidth="1"/>
    <col min="2" max="2" width="18" customWidth="1"/>
    <col min="3" max="3" width="34" customWidth="1"/>
    <col min="4" max="4" width="12" customWidth="1"/>
    <col min="5" max="5" width="12" customWidth="1"/>
    <col min="6" max="6" width="12" customWidth="1"/>
  </cols>
  <sheetData>
    ${rowsXml.join('\n    ')}
  </sheetData>
  <mergeCells count="2">
    <mergeCell ref="A1:F1"/>
    <mergeCell ref="A3:F3"/>
  </mergeCells>
  <sheetProtection sheet="1" objects="1" scenarios="1" selectLockedCells="1" selectUnlockedCells="1"/>
</worksheet>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="4">
    <font><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="9"/><color rgb="FF0F2A44"/><name val="Calibri"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F2A44"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEFF6FF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="7">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1"><alignment horizontal="right" vertical="center"/><protection locked="0"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1" applyProtection="1"><alignment vertical="center"/><protection locked="1"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Results" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  return zipSync({
    '[Content_Types].xml': strToU8(contentTypesXml),
    '_rels/.rels': strToU8(rootRelsXml),
    'xl/workbook.xml': strToU8(workbookXml),
    'xl/_rels/workbook.xml.rels': strToU8(workbookRelsXml),
    'xl/styles.xml': strToU8(stylesXml),
    'xl/worksheets/sheet1.xml': strToU8(sheetXml),
  });
}

export function buildResultTemplateCsv(params: ResultTemplateParams): string {
  const sortedStudents = [...params.students].sort((a, b) => {
    const cmp = a.fullName.localeCompare(b.fullName, undefined, { sensitivity: 'base' });
    return cmp !== 0 ? cmp : a.studentNumber.localeCompare(b.studentNumber);
  });
  const quote = (v: string) => `"${sanitizeFormulaText(v).replace(/"/g, '""')}"`;
  const lines = [
    [quote('CLASS'), quote(params.className), quote(`SUBJECT: ${params.subjectLabel}`), quote(`Max CA1: ${params.maxCa1}`), quote(`Max CA2: ${params.maxCa2}`), quote(`Max EXAM: ${params.maxExam}`)].join(','),
    ['S/N', 'Student ID', 'Student Name', 'CA1', 'CA2', 'EXAM'].join(','),
    ...sortedStudents.map((stu, i) => {
      const pre = params.existingScoresByStudentNumber?.[stu.studentNumber];
      return [
        String(i + 1),
        quote(stu.studentNumber),
        quote(stu.fullName),
        pre?.ca1 !== null && pre?.ca1 !== undefined ? String(pre.ca1) : '',
        pre?.ca2 !== null && pre?.ca2 !== undefined ? String(pre.ca2) : '',
        pre?.exam !== null && pre?.exam !== undefined ? String(pre.exam) : '',
      ].join(',');
    }),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, '&');
}

function colRefToIndex(ref: string): number {
  const match = ref.match(/^([A-Z]+)/i);
  if (!match) return 0;
  const letters = match[1].toUpperCase();
  let index = 0;
  for (let i = 0; i < letters.length; i++) {
    index = index * 26 + (letters.charCodeAt(i) - 64);
  }
  return index - 1;
}

/**
 * Safely reads literal cell values from an `.xlsx` buffer.
 * Never evaluates formulas (flags formula cells explicitly with a sentinel string).
 */
export function parseXlsxRows(bytes: Uint8Array): string[][] {
  const files = unzipSync(bytes);
  // Reject macro-enabled workbooks defensively
  if (Object.keys(files).some((k) => /vbaProject\.bin/i.test(k))) {
    throw new Error('Macro-enabled workbooks are not permitted. Upload a standard .xlsx or .csv file.');
  }

  const sharedStringsXml = files['xl/sharedStrings.xml']
    ? strFromU8(files['xl/sharedStrings.xml'])
    : '';
  const sharedStrings: string[] = [];
  if (sharedStringsXml) {
    const siMatches = sharedStringsXml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) ?? [];
    for (const si of siMatches) {
      const tMatches = si.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g) ?? [];
      const joined = tMatches
        .map((t) => decodeXmlEntities(t.replace(/<t(?:\s[^>]*)?>/, '').replace(/<\/t>$/, '')))
        .join('');
      sharedStrings.push(joined);
    }
  }

  const sheetEntry =
    files['xl/worksheets/sheet1.xml'] ??
    files[Object.keys(files).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k)) ?? ''];
  if (!sheetEntry) {
    throw new Error('The uploaded .xlsx file does not contain a readable worksheet.');
  }
  const sheetXml = strFromU8(sheetEntry);
  const rows: string[][] = [];
  const rowMatches = sheetXml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) ?? [];

  for (const rowXml of rowMatches) {
    const cells: string[] = [];
    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let match: RegExpExecArray | null;
    while ((match = cellRegex.exec(rowXml)) !== null) {
      const attrs = match[1] ?? '';
      const inner = match[2] ?? '';
      const refMatch = attrs.match(/\br="([A-Z]+\d+)"/i);
      const typeMatch = attrs.match(/\bt="([^"]+)"/i);
      const colIdx = refMatch ? colRefToIndex(refMatch[1]) : cells.length;
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (/<f\b/.test(inner)) {
        // Never trust or evaluate formulas in uploaded score sheets!
        value = '__FORMULA__';
      } else if (cellType === 'inlineStr') {
        const tMatches = inner.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g) ?? [];
        value = tMatches
          .map((t) => decodeXmlEntities(t.replace(/<t(?:\s[^>]*)?>/, '').replace(/<\/t>$/, '')))
          .join('');
      } else if (cellType === 's') {
        const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
        const idx = vMatch ? Number.parseInt(vMatch[1].trim(), 10) : -1;
        value = Number.isFinite(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : '';
      } else {
        const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
        value = vMatch ? decodeXmlEntities(vMatch[1].trim()) : '';
      }
      cells[colIdx] = value;
    }
    rows.push(cells.map((c) => c ?? ''));
  }

  return rows;
}

/**
 * Safely parses RFC-4180 CSV text (handles quoted fields, commas, semicolons, tabs).
 */
export function parseCsvRows(rawText: string): string[][] {
  const cleaned = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function isLockedAssessmentStatus(status?: AssessmentStatus): boolean {
  return (
    status === 'Verified' ||
    status === 'Approved' ||
    status === 'Report Card Generated' ||
    status === 'Published'
  );
}

export function validateResultImportRows(params: {
  rows: string[][];
  students: Pick<Student, 'id' | 'studentNumber' | 'fullName' | 'classId' | 'status'>[];
  existingAssessments: Pick<AssessmentRecord, 'studentId' | 'ca1' | 'ca2' | 'exam' | 'status'>[];
  expectedClassName?: string;
  expectedSubjectLabel?: string;
  maxCa1: number;
  maxCa2: number;
  maxExam: number;
  canEnterCa: boolean;
  canEnterExam: boolean;
}): ResultImportReport {
  const warnings: string[] = [];
  const { rows } = params;
  if (!rows.length) {
    return {
      fileError: 'The uploaded file is empty.',
      warnings,
      rows: [],
      validCount: 0,
      invalidCount: 0,
      skippedCount: 0,
      conflictCount: 0,
    };
  }

  // Locate header row containing Student ID and score columns
  const normalizeHeader = (h: string) => (h ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  let headerIdx = -1;
  let idCol = -1;
  let nameCol = -1;
  let ca1Col = -1;
  let ca2Col = -1;
  let examCol = -1;

  for (let i = 0; i < Math.min(rows.length, 12); i++) {
    const norm = rows[i].map(normalizeHeader);
    const maybeId = norm.findIndex((c) => c === 'studentid' || c === 'studentnumber' || c === 'id');
    const maybeCa1 = norm.findIndex((c) => c === 'ca1' || c === 'ca1score' || c === 'firstca');
    const maybeCa2 = norm.findIndex((c) => c === 'ca2' || c === 'ca2score' || c === 'secondca');
    const maybeExam = norm.findIndex((c) => c === 'exam' || c === 'examination' || c === 'examscore');
    if (maybeId !== -1 && (maybeCa1 !== -1 || maybeCa2 !== -1 || maybeExam !== -1)) {
      headerIdx = i;
      idCol = maybeId;
      nameCol = norm.findIndex((c) => c === 'studentname' || c === 'fullname' || c === 'name');
      ca1Col = maybeCa1;
      ca2Col = maybeCa2;
      examCol = maybeExam;
      break;
    }
  }

  if (headerIdx === -1) {
    return {
      fileError:
        'Could not find required column headers (Student ID, CA1, CA2, EXAM). Please download the official template and upload it without removing headers.',
      warnings,
      rows: [],
      validCount: 0,
      invalidCount: 0,
      skippedCount: 0,
      conflictCount: 0,
    };
  }

  // Metadata mismatch check (class / subject safety guard)
  const metaRows = rows.slice(0, headerIdx);
  for (const mRow of metaRows) {
    const first = (mRow[0] ?? '').trim().toUpperCase();
    if ((first === 'CLASS' || first === 'CLASS:') && params.expectedClassName) {
      const fileClass = (mRow[1] ?? '').trim();
      if (
        fileClass &&
        normalizeStudentNameForDuplicateCheck(fileClass) !==
          normalizeStudentNameForDuplicateCheck(params.expectedClassName)
      ) {
        return {
          fileError: `Template class mismatch: file is for "${fileClass}", but "${params.expectedClassName}" is currently selected.`,
          warnings,
          rows: [],
          validCount: 0,
          invalidCount: 0,
          skippedCount: 0,
          conflictCount: 0,
        };
      }
    }
    const rowText = mRow.join(' ');
    if (params.expectedSubjectLabel && /SUBJECT:/i.test(rowText)) {
      const subjectMatch = rowText.match(/SUBJECT:\s*([^|]+)/i);
      const fileSubj = subjectMatch?.[1]?.trim() ?? '';
      const expectedCode = params.expectedSubjectLabel.split('|')[0]?.trim() ?? '';
      if (
        fileSubj &&
        expectedCode &&
        !fileSubj.toUpperCase().includes(expectedCode.toUpperCase())
      ) {
        warnings.push(
          `Uploaded template subject ("${fileSubj}") may differ from selected subject ("${params.expectedSubjectLabel}"). Verify rows carefully before confirming.`
        );
      }
    }
  }

  const studentByNumber = new Map(
    params.students.map((s) => [s.studentNumber.trim().toUpperCase(), s])
  );
  const existingByStudentId = new Map(params.existingAssessments.map((a) => [a.studentId, a]));
  const seenStudentNumbers = new Set<string>();

  const outRows: ValidatedResultImportRow[] = [];

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    const rowNumber = i + 1;
    const rawId = (row[idCol] ?? '').trim();
    const rawName = nameCol !== -1 ? (row[nameCol] ?? '').trim() : '';
    const rawCa1 = ca1Col !== -1 ? (row[ca1Col] ?? '').trim() : '';
    const rawCa2 = ca2Col !== -1 ? (row[ca2Col] ?? '').trim() : '';
    const rawExam = examCol !== -1 ? (row[examCol] ?? '').trim() : '';

    // Skip completely empty trailing rows
    if (!rawId && !rawName && !rawCa1 && !rawCa2 && !rawExam) {
      continue;
    }

    if (
      rawId === '__FORMULA__' ||
      rawName === '__FORMULA__' ||
      rawCa1 === '__FORMULA__' ||
      rawCa2 === '__FORMULA__' ||
      rawExam === '__FORMULA__'
    ) {
      outRows.push({
        rowNumber,
        studentId: '',
        studentNumber: rawId === '__FORMULA__' ? '—' : rawId,
        studentName: rawName === '__FORMULA__' ? '—' : rawName,
        ca1: null,
        ca2: null,
        exam: null,
        status: 'invalid',
        reason: 'Spreadsheet formulas are not allowed. Paste plain whole-number values only.',
      });
      continue;
    }

    if (!rawId) {
      outRows.push({
        rowNumber,
        studentId: '',
        studentNumber: '—',
        studentName: rawName || 'Unknown',
        ca1: null,
        ca2: null,
        exam: null,
        status: 'invalid',
        reason: 'Missing Student ID.',
      });
      continue;
    }

    const upperId = rawId.toUpperCase();
    if (seenStudentNumbers.has(upperId)) {
      outRows.push({
        rowNumber,
        studentId: '',
        studentNumber: rawId,
        studentName: rawName || '—',
        ca1: null,
        ca2: null,
        exam: null,
        status: 'invalid',
        reason: `Duplicate Student ID "${rawId}" appears more than once in this file.`,
      });
      continue;
    }
    seenStudentNumbers.add(upperId);

    const matched = studentByNumber.get(upperId);
    if (!matched) {
      outRows.push({
        rowNumber,
        studentId: '',
        studentNumber: rawId,
        studentName: rawName || '—',
        ca1: null,
        ca2: null,
        exam: null,
        status: 'invalid',
        reason: `Student ID "${rawId}" is not registered in this class.`,
      });
      continue;
    }

    // Reject if Student Name column was altered to a different student's name
    if (
      rawName &&
      normalizeStudentNameForDuplicateCheck(rawName) !==
        normalizeStudentNameForDuplicateCheck(matched.fullName)
    ) {
      outRows.push({
        rowNumber,
        studentId: matched.id,
        studentNumber: matched.studentNumber,
        studentName: rawName,
        ca1: null,
        ca2: null,
        exam: null,
        status: 'invalid',
        reason: `Student Name mismatch for ${matched.studentNumber} (expected "${matched.fullName}", got "${rawName}").`,
      });
      continue;
    }

    const existing = existingByStudentId.get(matched.id);
    if (existing && isLockedAssessmentStatus(existing.status)) {
      outRows.push({
        rowNumber,
        studentId: matched.id,
        studentNumber: matched.studentNumber,
        studentName: matched.fullName,
        ca1: null,
        ca2: null,
        exam: null,
        status: 'skipped',
        reason: `Record is locked (${existing.status}).`,
      });
      continue;
    }

    // If all score cells are blank, skip without overwriting existing scores
    if (rawCa1 === '' && rawCa2 === '' && rawExam === '') {
      outRows.push({
        rowNumber,
        studentId: matched.id,
        studentNumber: matched.studentNumber,
        studentName: matched.fullName,
        ca1: null,
        ca2: null,
        exam: null,
        status: 'skipped',
        reason: 'All score columns are blank.',
      });
      continue;
    }

    const pCa1 = params.canEnterCa
      ? parseStrictWholeScore(rawCa1, params.maxCa1, 'CA 1')
      : { empty: true, valid: true, value: existing?.ca1 ?? null };
    const pCa2 = params.canEnterCa
      ? parseStrictWholeScore(rawCa2, params.maxCa2, 'CA 2')
      : { empty: true, valid: true, value: existing?.ca2 ?? null };
    const pExam = params.canEnterExam
      ? parseStrictWholeScore(rawExam, params.maxExam, 'EXAM')
      : { empty: true, valid: true, value: existing?.exam ?? null };

    const scoreErrors = [pCa1.error, pCa2.error, pExam.error].filter(Boolean);
    if (scoreErrors.length > 0) {
      outRows.push({
        rowNumber,
        studentId: matched.id,
        studentNumber: matched.studentNumber,
        studentName: matched.fullName,
        ca1: pCa1.value,
        ca2: pCa2.value,
        exam: pExam.value,
        status: 'invalid',
        reason: scoreErrors.join(' '),
      });
      continue;
    }

    // Preserve existing score for any cell left blank when importing partial columns
    const finalCa1 = pCa1.empty ? (existing?.ca1 ?? null) : pCa1.value;
    const finalCa2 = pCa2.empty ? (existing?.ca2 ?? null) : pCa2.value;
    const finalExam = pExam.empty ? (existing?.exam ?? null) : pExam.value;

    const hasConflict = Boolean(
      existing &&
        ((!pCa1.empty && existing.ca1 !== null && existing.ca1 !== undefined && existing.ca1 !== pCa1.value) ||
          (!pCa2.empty && existing.ca2 !== null && existing.ca2 !== undefined && existing.ca2 !== pCa2.value) ||
          (!pExam.empty && existing.exam !== null && existing.exam !== undefined && existing.exam !== pExam.value))
    );

    outRows.push({
      rowNumber,
      studentId: matched.id,
      studentNumber: matched.studentNumber,
      studentName: matched.fullName,
      ca1: finalCa1,
      ca2: finalCa2,
      exam: finalExam,
      status: 'valid',
      hasConflict,
      existingCa1: existing?.ca1 ?? null,
      existingCa2: existing?.ca2 ?? null,
      existingExam: existing?.exam ?? null,
    });
  }

  return {
    warnings,
    rows: outRows,
    validCount: outRows.filter((r) => r.status === 'valid').length,
    invalidCount: outRows.filter((r) => r.status === 'invalid').length,
    skippedCount: outRows.filter((r) => r.status === 'skipped').length,
    conflictCount: outRows.filter((r) => r.status === 'valid' && r.hasConflict).length,
  };
}
