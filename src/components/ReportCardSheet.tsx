import React from 'react';
import { Download, Lock, Printer, X } from 'lucide-react';
import type { ReportCardSnapshot, Subject } from '../types/smartreport';
import {
  downloadBatchReportCardsPdf,
  downloadReportCardPdf,
} from '../utils/pdfReportCard';
import { isSafeDataImageUrl } from '../utils/security';
import { formatApprovalStatusDisplay, sortReportCardLines } from '../utils/academicEngine';
import { formatReportCardUpper } from '../utils/formatting';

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

  return (
    <article className="print-only-sheet bg-white border-2 border-slate-900 w-full max-w-[210mm] min-h-[275mm] mx-auto p-5 sm:p-8 text-slate-900 flex flex-col justify-between shadow-sm">
      <div className="space-y-4">
        {/* School Header Box — Enlarged Logo & School Name */}
        <header className="border-2 border-blue-950 bg-slate-50/70 p-4 sm:p-5 flex flex-col sm:flex-row items-center gap-4">
          {isSafeDataImageUrl(card.schoolLogoDataUrl) ? (
            <div className="w-24 h-24 shrink-0 border border-slate-300 bg-white p-1.5 flex items-center justify-center">
              <img
                src={card.schoolLogoDataUrl}
                alt={`${card.schoolName} logo`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-20 h-20 shrink-0 border border-blue-950 bg-blue-950 text-white flex items-center justify-center text-2xl font-extrabold tracking-wide">
              {card.schoolName
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() ?? '')
                .join('')}
            </div>
          )}

          <div className="text-center flex-1 min-w-0">
            <h2 className="text-2xl sm:text-3xl md:text-[32px] font-extrabold text-blue-950 uppercase tracking-tight leading-tight">
              {formatReportCardUpper(card.schoolName)}
            </h2>
            {card.schoolAddress && (
              <p className="text-xs sm:text-sm font-medium text-slate-700 mt-1">
                {card.schoolAddress}
              </p>
            )}
            {card.schoolContact && (
              <p className="text-xs text-slate-600 mt-0.5">{card.schoolContact}</p>
            )}
          </div>
        </header>

        {/* Report Title Banner */}
        <div className="bg-blue-950 text-white py-2 px-4 text-center border border-blue-950">
          <p className="text-sm sm:text-base font-bold tracking-widest uppercase">
            STUDENT ACADEMIC REPORT CARD
          </p>
        </div>

        {/* Boxed Student Information */}
        <section className="grid grid-cols-2 sm:grid-cols-3 border border-slate-800 text-xs sm:text-sm">
          <div className="p-2.5 border-b border-r border-slate-400">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              STUDENT NAME
            </p>
            <p className="font-bold text-slate-950 mt-0.5">{formatReportCardUpper(card.studentName)}</p>
          </div>
          <div className="p-2.5 border-b sm:border-r border-slate-400">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              STUDENT ID
            </p>
            <p className="font-mono font-bold text-slate-950 mt-0.5">{formatReportCardUpper(card.studentNumber)}</p>
          </div>
          <div className="p-2.5 border-b border-r sm:border-r-0 border-slate-400">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              CLASS
            </p>
            <p className="font-bold text-slate-950 mt-0.5">{formatReportCardUpper(card.className)}</p>
          </div>
          <div className="p-2.5 border-b sm:border-b-0 sm:border-r border-slate-400">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              ACADEMIC SESSION
            </p>
            <p className="font-semibold text-slate-900 mt-0.5">{formatReportCardUpper(card.sessionName)}</p>
          </div>
          <div className="p-2.5 border-r border-slate-400">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              TERM
            </p>
            <p className="font-semibold text-slate-900 mt-0.5">{formatReportCardUpper(card.termName)}</p>
          </div>
          <div className="p-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              APPROVAL STATUS
            </p>
            <p className="font-bold text-emerald-800 mt-0.5">{formatReportCardUpper(formatApprovalStatusDisplay(card.status))}</p>
          </div>
        </section>

        {/* Subject Results Table: S/N | SUBJECT | C.A | EXAM | TOTAL | GRADE | REMARK */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm border-collapse border border-slate-800">
            <thead>
              <tr className="bg-slate-900 text-white text-[11px] sm:text-xs tracking-wide uppercase">
                <th className="py-2.5 px-2 font-bold text-center border border-slate-700 whitespace-nowrap w-11">
                  S/N
                </th>
                <th className="py-2.5 px-3 font-bold text-left border border-slate-700 whitespace-nowrap">
                  SUBJECT
                </th>
                <th className="py-2.5 px-2.5 font-bold text-right border border-slate-700 whitespace-nowrap">
                  C.A
                </th>
                <th className="py-2.5 px-2.5 font-bold text-right border border-slate-700 whitespace-nowrap">
                  EXAM
                </th>
                <th className="py-2.5 px-2.5 font-bold text-right border border-slate-700 whitespace-nowrap">
                  TOTAL
                </th>
                <th className="py-2.5 px-2.5 font-bold text-center border border-slate-700 whitespace-nowrap">
                  GRADE
                </th>
                <th className="py-2.5 px-3 font-bold text-left border border-slate-700 whitespace-nowrap">
                  REMARK
                </th>
              </tr>
            </thead>
            <tbody>
              {orderedSubjects.map((line, index) => (
                <tr
                  key={line.subjectId}
                  className={index % 2 === 1 ? 'bg-slate-50/90' : 'bg-white'}
                >
                  <td className="py-2.5 px-2 border border-slate-400 text-center font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {index + 1}
                  </td>
                  <td className="py-2.5 px-3 border border-slate-400 font-semibold text-slate-950 whitespace-nowrap">
                    <span className="font-mono text-xs text-blue-950 mr-1.5">
                      {formatReportCardUpper(line.subjectCode)}
                    </span>
                    <span className="text-slate-400 mr-1.5" aria-hidden="true">
                      |
                    </span>
                    <span>{formatReportCardUpper(line.subjectName)}</span>
                  </td>
                  <td className="py-2.5 px-2.5 border border-slate-400 text-right font-mono tabular-nums whitespace-nowrap">
                    {line.combinedCa}
                  </td>
                  <td className="py-2.5 px-2.5 border border-slate-400 text-right font-mono tabular-nums whitespace-nowrap">
                    {line.exam}
                  </td>
                  <td className="py-2.5 px-2.5 border border-slate-400 text-right font-mono font-bold tabular-nums text-slate-950 whitespace-nowrap">
                    {line.totalScore}
                  </td>
                  <td className="py-2.5 px-2.5 border border-slate-400 text-center font-mono font-extrabold text-blue-950 whitespace-nowrap">
                    {formatReportCardUpper(line.grade)}
                  </td>
                  <td className="py-2.5 px-3 border border-slate-400 text-slate-800 whitespace-nowrap">
                    {formatReportCardUpper(line.gradeRemark ?? line.gradeDescription)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Performance Summary Box with Highlighted Average (%) */}
        <section className="grid grid-cols-2 sm:grid-cols-4 border-2 border-blue-950 bg-slate-50">
          <div className="p-3 border-b sm:border-b-0 border-r border-slate-400 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
              AGGREGATE SCORE
            </p>
            <p className="text-2xl font-extrabold font-mono tabular-nums text-slate-950 mt-0.5">
              {card.aggregate}
            </p>
          </div>
          <div className="p-3 border-b sm:border-b-0 sm:border-r border-slate-400 bg-blue-50 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wide text-blue-900">
              AVERAGE (%)
            </p>
            <p className="text-2xl font-extrabold font-mono tabular-nums text-blue-950 mt-0.5">
              {card.average.toFixed(2)}%
            </p>
          </div>
          <div className="p-3 border-r border-slate-400 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
              CLASS POSITION
            </p>
            <p className="text-2xl font-extrabold font-mono tabular-nums text-blue-950 mt-0.5">
              {card.positionDisplay}
              <span className="text-xs font-semibold text-slate-500 ml-1">
                of {card.totalStudentsInClass}
              </span>
            </p>
          </div>
          <div className="p-3 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
              SUBJECTS OFFERED
            </p>
            <p className="text-2xl font-extrabold font-mono tabular-nums text-slate-950 mt-0.5">
              {orderedSubjects.length}
            </p>
          </div>
        </section>

        {/* Grading Key Legend Box */}
        {card.gradingConfigSnapshot && card.gradingConfigSnapshot.length > 0 && (
          <section className="border border-slate-400 px-3 py-2 bg-white">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600 mb-1">
              GRADING SCALE KEY
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-800">
              {card.gradingConfigSnapshot.map((b) => (
                <span key={b.label} className="whitespace-nowrap">
                  <strong className="font-mono text-blue-950">{formatReportCardUpper(b.label)}</strong>:{' '}
                  <span className="font-mono">
                    {b.minScore}–{b.maxScore}%
                  </span>{' '}
                  ({formatReportCardUpper(b.description)})
                </span>
              ))}
            </div>
          </section>
        )}

        {/* Bordered Remarks Text Boxes */}
        <section className="grid grid-cols-1 gap-3 text-sm">
          <div className="border border-slate-800 p-3.5 min-h-[68px]">
            <p className="text-xs font-bold uppercase tracking-wide text-blue-950">
              CLASS MASTER / TEACHER&apos;S REMARK
            </p>
            <p className="mt-1.5 text-slate-900 leading-relaxed font-medium">
              {card.teacherRemark}
            </p>
          </div>
          <div className="border border-slate-800 p-3.5 min-h-[68px]">
            <p className="text-xs font-bold uppercase tracking-wide text-blue-950">
              PRINCIPAL&apos;S REMARK
            </p>
            <p className="mt-1.5 text-slate-900 leading-relaxed font-medium">
              {card.principalRemark}
            </p>
          </div>
        </section>
      </div>

      {/* Resumption & Principal Approval / Signature Box */}
      <footer className="mt-5 border border-slate-800 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
        <div className="space-y-1 text-sm">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
            NEXT TERM RESUMPTION DATE
          </p>
          <p className="text-base font-bold text-slate-950">
            {card.nextTermResumptionDate || 'To be announced'}
          </p>
          {card.approvedAt && (
            <p className="text-xs text-slate-600 pt-1">
              Approved by <strong className="text-slate-900">{principalDisplay}</strong> (Principal)
              on {new Date(card.approvedAt).toLocaleDateString()}
            </p>
          )}
        </div>
        <div className="text-center sm:w-64">
          <div className="h-16 flex items-end justify-center mb-1">
            {isSafeDataImageUrl(card.signatureDataUrl) ? (
              <img
                src={card.signatureDataUrl}
                alt="Principal official signature"
                referrerPolicy="no-referrer"
                className="max-h-16 max-w-full object-contain"
              />
            ) : (
              <span className="text-xs text-slate-400 italic">Official signature not uploaded</span>
            )}
          </div>
          <div className="border-t-2 border-slate-800 pt-1 text-xs font-semibold text-slate-900">
            Principal · {principalDisplay}
          </div>
        </div>
      </footer>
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
                onClick={() => downloadReportCardPdf(card, subjectsCatalog)}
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
          Batch Report Cards · {cards.length} approved student{cards.length === 1 ? '' : 's'}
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
            onClick={() => downloadBatchReportCardsPdf(cards, batchLabel, subjectsCatalog)}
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
