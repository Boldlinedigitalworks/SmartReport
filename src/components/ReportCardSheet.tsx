import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Lock, Printer, X } from 'lucide-react';
import type { ReportCardSnapshot, Subject } from '../types/smartreport';
import {
  downloadBatchReportCardsPdf,
  downloadReportCardPdf,
} from '../utils/pdfReportCard';
import { isSafeDataImageUrl } from '../utils/security';
import { formatApprovalStatusDisplay, sortReportCardLines } from '../utils/academicEngine';
import { formatReportCardUpper } from '../utils/formatting';
import {
  buildReportVerificationUrl,
  formatSessionHeaderLabel,
} from '../utils/reportVerification';

function SchoolLogoBox({
  logoDataUrl,
  schoolName,
  initials,
}: {
  logoDataUrl?: string;
  schoolName: string;
  initials: string;
}) {
  if (isSafeDataImageUrl(logoDataUrl)) {
    return (
      <div className="w-[74px] h-[74px] sm:w-[86px] sm:h-[86px] shrink-0 flex items-center justify-center">
        <img
          src={logoDataUrl}
          alt={`${schoolName} emblem`}
          referrerPolicy="no-referrer"
          className="max-w-full max-h-full w-auto h-auto object-contain"
        />
      </div>
    );
  }
  return (
    <div className="w-[74px] h-[74px] sm:w-[82px] sm:h-[82px] shrink-0 bg-[#0F2A44] text-white flex items-center justify-center text-xl font-extrabold tracking-wider">
      {initials}
    </div>
  );
}

function VerificationQrBlock({ verificationRef }: { verificationRef: string }) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  useEffect(() => {
    let active = true;
    const url = buildReportVerificationUrl(verificationRef);
    QRCode.toDataURL(url, { width: 160, margin: 1, errorCorrectionLevel: 'M' })
      .then((res) => {
        if (active) setQrDataUrl(res);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [verificationRef]);

  if (!qrDataUrl) return null;
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex flex-col items-center shrink-0">
        <img
          src={qrDataUrl}
          alt="Report verification QR code"
          className="w-[62px] h-[62px] sm:w-[68px] sm:h-[68px] object-contain"
        />
        <p className="mt-0.5 text-[7.5px] font-extrabold uppercase tracking-[0.12em] text-[#0F2A44] text-center whitespace-nowrap">
          SCAN TO VERIFY
        </p>
      </div>
      <div className="text-[8.5px] text-slate-600 leading-tight max-w-[130px]">
        <p className="font-semibold text-[#0F2A44]">Official Published Copy</p>
        <p className="mt-0.5">Verify authenticity without exposing scores.</p>
        <p className="font-mono text-[8px] text-slate-500 mt-0.5 break-all">
          Ref: {verificationRef.slice(0, 10)}
        </p>
      </div>
    </div>
  );
}

function SingleCardArticle({
  card,
  subjectsCatalog,
}: {
  card: ReportCardSnapshot;
  subjectsCatalog?: Subject[];
}) {
  const principalDisplay =
    card.signaturePrincipalName || card.approvedByName || 'School Principal';
  const orderedSubjects = sortReportCardLines(card.subjects, subjectsCatalog);
  const schoolInitials = card.schoolName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  const showQr = card.status === 'Published' && Boolean(card.verificationRef);

  // Tighten cell padding dynamically for schools with many subjects so 1-page A4 stays crisp
  const isDense = orderedSubjects.length >= 13;
  const isVeryDense = orderedSubjects.length >= 16;
  const cellPy = isVeryDense ? 'py-[3px]' : isDense ? 'py-1' : 'py-1.5';
  const tableText = isVeryDense ? 'text-[10px]' : isDense ? 'text-[11px]' : 'text-xs';

  return (
    <article className="print-only-sheet bg-white border-[3px] border-[#0F2A44] p-[3px] w-full max-w-[210mm] min-h-[289mm] mx-auto text-slate-900 shadow-sm box-border">
      <div className="border border-[#0F2A44] h-full min-h-[281mm] p-3 sm:p-4 flex flex-col justify-between box-border bg-white">
        <div className={isDense ? 'space-y-2' : 'space-y-2.5'}>
          {/* Official Dual-Logo Header (borderless natural artwork) */}
          <header className="flex items-center justify-between gap-3 pb-2.5 border-b-2 border-[#0F2A44]">
            <SchoolLogoBox
              logoDataUrl={card.schoolLogoDataUrl}
              schoolName={card.schoolName}
              initials={schoolInitials}
            />

            <div className="text-center flex-1 min-w-0 px-1">
              <h2 className="text-xl sm:text-[26px] font-black text-[#0F2A44] uppercase tracking-tight leading-[1.12] break-words">
                {formatReportCardUpper(card.schoolName)}
              </h2>
              {card.schoolAddress && (
                <p className="text-[11px] font-semibold text-slate-700 mt-0.5 leading-snug break-words">
                  {card.schoolAddress}
                </p>
              )}
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#0F2A44] mt-1">
                {formatSessionHeaderLabel(card.sessionName)}
              </p>
              {card.schoolContact && (
                <p className="text-[10px] text-slate-500 mt-0.5 break-words">{card.schoolContact}</p>
              )}
            </div>

            <SchoolLogoBox
              logoDataUrl={card.schoolLogoDataUrl}
              schoolName={card.schoolName}
              initials={schoolInitials}
            />
          </header>

          {/* Full-Width Navy Banner */}
          <div className="bg-[#0F2A44] text-white py-1.5 px-4 text-center">
            <p className="text-xs sm:text-sm font-extrabold tracking-[0.14em] uppercase">
              STUDENT ACADEMIC REPORT CARD
            </p>
          </div>

          {/* Bordered Student Information Table */}
          <section className="overflow-hidden border border-[#0F2A44]">
            <table className="w-full table-fixed border-collapse text-[11px] sm:text-xs">
              <tbody>
                <tr className="border-b border-slate-400">
                  <td className="w-[38%] py-1.5 px-2.5 border-r border-slate-400 align-top">
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-500">
                      Student Name
                    </span>
                    <span className="font-bold text-slate-950 break-words">
                      {formatReportCardUpper(card.studentName)}
                    </span>
                  </td>
                  <td className="w-[31%] py-1.5 px-2.5 border-r border-slate-400 align-top">
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-500">
                      Student ID
                    </span>
                    <span className="font-mono font-bold text-slate-950 break-all">
                      {formatReportCardUpper(card.studentNumber)}
                    </span>
                  </td>
                  <td className="w-[31%] py-1.5 px-2.5 align-top">
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-500">
                      Class
                    </span>
                    <span className="font-bold text-slate-950 break-words">
                      {formatReportCardUpper(card.className)}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td className="py-1.5 px-2.5 border-r border-slate-400 align-top">
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-500">
                      Academic Session
                    </span>
                    <span className="font-semibold text-slate-900 break-words">
                      {formatReportCardUpper(card.sessionName)}
                    </span>
                  </td>
                  <td className="py-1.5 px-2.5 border-r border-slate-400 align-top">
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-500">
                      Term
                    </span>
                    <span className="font-semibold text-slate-900 break-words">
                      {formatReportCardUpper(card.termName)}
                    </span>
                  </td>
                  <td className="py-1.5 px-2.5 align-top">
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-500">
                      Approval Status
                    </span>
                    <span className="font-bold text-emerald-800 break-words">
                      {formatReportCardUpper(formatApprovalStatusDisplay(card.status))}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </section>

          {/* Formal Subject Results Table (full subject names only — no subject codes) */}
          <div>
            <table className={`w-full table-fixed border-collapse border border-[#0F2A44] ${tableText}`}>
              <thead>
                <tr className="bg-[#0F2A44] text-white text-[10px] sm:text-[11px] tracking-wide uppercase">
                  <th className="py-2 px-1 font-bold text-center border border-[#1E3A5F] w-[7%]">
                    S/N
                  </th>
                  <th className="py-2 px-2.5 font-bold text-left border border-[#1E3A5F] w-[39%]">
                    SUBJECT
                  </th>
                  <th className="py-2 px-1 font-bold text-center border border-[#1E3A5F] w-[9%]">
                    C.A
                  </th>
                  <th className="py-2 px-1 font-bold text-center border border-[#1E3A5F] w-[9%]">
                    EXAM
                  </th>
                  <th className="py-2 px-1 font-bold text-center border border-[#1E3A5F] w-[9%]">
                    TOTAL
                  </th>
                  <th className="py-2 px-1 font-bold text-center border border-[#1E3A5F] w-[9%]">
                    GRADE
                  </th>
                  <th className="py-2 px-2 font-bold text-left border border-[#1E3A5F] w-[18%]">
                    REMARK
                  </th>
                </tr>
              </thead>
              <tbody>
                {orderedSubjects.map((line, index) => (
                  <tr
                    key={line.subjectId}
                    className={index % 2 === 1 ? 'bg-slate-50' : 'bg-white'}
                  >
                    <td className={`${cellPy} px-1 border border-slate-400 text-center font-mono tabular-nums text-slate-700 align-middle`}>
                      {index + 1}
                    </td>
                    <td className={`${cellPy} px-2.5 border border-slate-400 font-semibold text-slate-950 leading-snug break-words align-middle`}>
                      {formatReportCardUpper(line.subjectName)}
                    </td>
                    <td className={`${cellPy} px-1 border border-slate-400 text-center font-mono tabular-nums align-middle`}>
                      {line.combinedCa}
                    </td>
                    <td className={`${cellPy} px-1 border border-slate-400 text-center font-mono tabular-nums align-middle`}>
                      {line.exam}
                    </td>
                    <td className={`${cellPy} px-1 border border-slate-400 text-center font-mono font-bold tabular-nums text-slate-950 align-middle`}>
                      {line.totalScore}
                    </td>
                    <td className={`${cellPy} px-1 border border-slate-400 text-center font-mono font-extrabold text-[#0F2A44] align-middle`}>
                      {formatReportCardUpper(line.grade)}
                    </td>
                    <td className={`${cellPy} px-2 border border-slate-400 text-slate-800 leading-snug break-words align-middle`}>
                      {formatReportCardUpper(line.gradeRemark ?? line.gradeDescription)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 5-Column Academic Summary Table */}
          <section className="border-2 border-[#0F2A44] bg-slate-50">
            <table className="w-full table-fixed border-collapse text-center">
              <thead>
                <tr className="bg-[#0F2A44]/5 border-b border-slate-400 text-[9px] sm:text-[10px] font-bold uppercase tracking-wide text-[#0F2A44]">
                  <th className="py-1.5 px-1 border-r border-slate-400 w-[20%]">
                    Aggregate Score
                  </th>
                  <th className="py-1.5 px-1 border-r border-slate-400 bg-blue-50 w-[20%]">
                    Average
                  </th>
                  <th className="py-1.5 px-1 border-r border-slate-400 w-[20%]">
                    Class Position
                  </th>
                  <th className="py-1.5 px-1 border-r border-slate-400 w-[20%]">
                    Subject Offered
                  </th>
                  <th className="py-1.5 px-1 w-[20%]">
                    No. in Class
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="text-base sm:text-xl font-extrabold font-mono tabular-nums text-slate-950">
                  <td className="py-2 px-1 border-r border-slate-400">{card.aggregate}</td>
                  <td className="py-2 px-1 border-r border-slate-400 bg-blue-50 text-[#0F2A44]">
                    {card.average.toFixed(2)}%
                  </td>
                  <td className="py-2 px-1 border-r border-slate-400 text-[#0F2A44]">
                    {card.positionDisplay}
                  </td>
                  <td className="py-2 px-1 border-r border-slate-400">
                    {orderedSubjects.length}
                  </td>
                  <td className="py-2 px-1">{card.totalStudentsInClass}</td>
                </tr>
              </tbody>
            </table>
          </section>

          {/* Dynamic Grading Scale Key — centered heading + evenly justified bands */}
          {card.gradingConfigSnapshot && card.gradingConfigSnapshot.length > 0 && (
            <section className="border border-slate-400 px-2.5 py-1.5 bg-white">
              <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#0F2A44] text-center mb-1">
                GRADING SCALE KEY
              </p>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[9.5px] text-slate-800 leading-snug text-center">
                {card.gradingConfigSnapshot.map((b) => (
                  <span key={b.label} className="whitespace-nowrap px-0.5">
                    <strong className="font-mono text-[#0F2A44]">
                      {formatReportCardUpper(b.label)}
                    </strong>
                    :{' '}
                    <span className="font-mono">
                      {b.minScore}–{b.maxScore}%
                    </span>{' '}
                    ({formatReportCardUpper(b.description)})
                  </span>
                ))}
              </div>
            </section>
          )}

          {/* Combined Principal & Class Master Remarks (one shared outer border, 2 balanced columns) */}
          <section className="border border-[#0F2A44] grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#0F2A44]/40 text-xs">
            <div className={`px-3 ${isDense ? 'py-1.5' : 'py-2'} min-w-0`}>
              <p className="text-[9.5px] font-bold uppercase tracking-wider text-[#0F2A44]">
                PRINCIPAL&apos;S REMARK
              </p>
              <p className="mt-1 text-slate-900 leading-snug font-medium break-words">
                {card.principalRemark || '—'}
              </p>
            </div>
            <div className={`px-3 ${isDense ? 'py-1.5' : 'py-2'} min-w-0`}>
              <p className="text-[9.5px] font-bold uppercase tracking-wider text-[#0F2A44]">
                CLASS MASTER&apos;S REMARK
              </p>
              <p className="mt-1 text-slate-900 leading-snug font-medium break-words">
                {card.teacherRemark || '—'}
              </p>
            </div>
          </section>

          {/* Compact Horizontal Next Term Resumption Row */}
          <section className="flex justify-center">
            <div className="border border-[#0F2A44] inline-flex items-center divide-x divide-[#0F2A44]/40 text-xs bg-slate-50/70">
              <span className="px-3 py-1 text-[9.5px] font-bold uppercase tracking-wider text-[#0F2A44] whitespace-nowrap">
                NEXT TERM RESUMPTION
              </span>
              <span className="px-3 py-1 font-bold text-slate-950 whitespace-nowrap bg-white">
                {card.nextTermResumptionDate || 'To be announced'}
              </span>
            </div>
          </section>
        </div>

        {/* Footer: QR Verification (Bottom-Left) & Principal Signature (Bottom-Right) */}
        <footer className="pt-4 flex items-end justify-between gap-4">
          <div className="min-w-0">
            {showQr && card.verificationRef ? (
              <VerificationQrBlock verificationRef={card.verificationRef} />
            ) : (
              <p className="text-[9px] text-slate-400 italic">
                Verification QR appears once published.
              </p>
            )}
          </div>

          <div className="text-center w-60 max-w-full shrink-0">
            <div className="h-14 flex items-end justify-center mb-1">
              {isSafeDataImageUrl(card.signatureDataUrl) ? (
                <img
                  src={card.signatureDataUrl}
                  alt="Principal official signature"
                  referrerPolicy="no-referrer"
                  className="max-h-14 max-w-full w-auto h-auto object-contain"
                />
              ) : (
                <span className="text-[10px] text-slate-400 italic">Official signature space</span>
              )}
            </div>
            <div className="border-t-2 border-[#0F2A44] pt-1">
              <p className="text-xs font-bold text-[#0F2A44]">Principal&apos;s Sign</p>
              <p className="text-[10px] text-slate-600">{principalDisplay}</p>
            </div>
          </div>
        </footer>
      </div>
    </article>
  );
}

export function ReportCardSheet({
  card,
  subjectsCatalog,
  canPrintDownload,
  onClose,
}: {
  card: ReportCardSnapshot;
  subjectsCatalog?: Subject[];
  canPrintDownload: boolean;
  onClose?: () => void;
}) {
  return (
    <div className="print-container">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="text-sm text-slate-600">
          <span>Report Card Preview</span>
          <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
          <span className="font-mono text-slate-800">{card.studentNumber}</span>
        </div>
        <div className="flex items-center gap-2">
          {canPrintDownload ? (
            <>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-white border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                Print
              </button>
              <button
                type="button"
                onClick={() => void downloadReportCardPdf(card, subjectsCatalog)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                Download PDF
              </button>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Printing &amp; PDF download restricted to Exam Officer
            </span>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close report card preview"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md border border-slate-200 bg-white"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <SingleCardArticle card={card} subjectsCatalog={subjectsCatalog} />
    </div>
  );
}

export function BatchReportCardsView({
  cards,
  subjectsCatalog,
  batchLabel,
  onClose,
}: {
  cards: ReportCardSnapshot[];
  subjectsCatalog?: Subject[];
  batchLabel: string;
  onClose: () => void;
}) {
  return (
    <div className="print-container">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 mb-4 bg-white border border-slate-200 rounded-md p-3">
        <div className="text-sm text-slate-700 font-medium">
          Batch Report Cards · {cards.length} student{cards.length === 1 ? '' : 's'}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-white border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            Print All ({cards.length})
          </button>
          <button
            type="button"
            onClick={() => void downloadBatchReportCardsPdf(cards, batchLabel, subjectsCatalog)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800 whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Download Batch PDF
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close batch report cards view"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md border border-slate-200 bg-white"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="space-y-6">
        {cards.map((card, i) => (
          <div key={card.id} className={i > 0 ? 'break-before-page' : ''}>
            <SingleCardArticle card={card} subjectsCatalog={subjectsCatalog} />
          </div>
        ))}
      </div>
    </div>
  );
}
