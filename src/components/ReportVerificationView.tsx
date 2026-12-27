import React, { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { AlertTriangle, ArrowLeft, CheckCircle2, WifiOff, XCircle } from 'lucide-react';
import { db } from '../lib/firebase';
import { getActiveSystemLogoDataUrl } from '../lib/dynamicPwaBranding';
import { isSafeDataImageUrl } from '../utils/security';
import type { ReportVerificationRecord } from '../types/smartreport';
import { formatReportCardClassLabel } from '../utils/academicEngine';

export function ReportVerificationView({
  verificationRef,
  systemLogoDataUrl,
  onBackHome,
}: {
  verificationRef: string;
  systemLogoDataUrl?: string;
  onBackHome: () => void;
}) {
  const activeLogo = systemLogoDataUrl ?? getActiveSystemLogoDataUrl();
  const logoSrc = isSafeDataImageUrl(activeLogo) ? activeLogo : '/pwa-192x192.png';
  const [loading, setLoading] = useState(true);
  const [record, setRecord] = useState<ReportVerificationRecord | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [networkError, setNetworkError] = useState(false);

  useEffect(() => {
    let active = true;
    const run = async () => {
      setLoading(true);
      setNotFound(false);
      setNetworkError(false);
      setRecord(null);
      if (!verificationRef || verificationRef === 'invalid' || !/^[a-zA-Z0-9_-]{8,128}$/.test(verificationRef)) {
        if (active) {
          setNotFound(true);
          setLoading(false);
        }
        return;
      }
      try {
        const snap = await getDoc(doc(db, 'report_verifications', verificationRef));
        if (!active) return;
        if (!snap.exists()) {
          setNotFound(true);
        } else {
          setRecord(snap.data() as ReportVerificationRecord);
        }
      } catch (err) {
        const code = (err as { code?: string })?.code ?? '';
        if (active) {
          if (code === 'unavailable' || code === 'deadline-exceeded') {
            setNetworkError(true);
          } else {
            setNotFound(true);
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [verificationRef]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="bg-[#0F2A44] text-white px-6 py-5 flex items-center gap-3">
          <img
            src={logoSrc}
            alt="SmartReport logo"
            className="w-9 h-9 object-contain rounded-full bg-white p-0.5 shrink-0"
          />
          <div>
            <h1 className="text-lg font-bold tracking-tight">SmartReport Verification</h1>
            <p className="text-xs text-slate-200">Official Report Card Authenticity Check</p>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {loading ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Verifying report reference...
            </div>
          ) : networkError ? (
            <div className="text-center space-y-3 py-6">
              <WifiOff className="w-12 h-12 text-amber-600 mx-auto" aria-hidden="true" />
              <h2 className="text-lg font-bold text-slate-900">Unable to Verify Right Now</h2>
              <p className="text-sm text-slate-600">
                Please check your internet connection and scan or reload this verification link again.
              </p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[#0F2A44] text-white text-xs font-semibold hover:bg-[#163A5F]"
              >
                Try Again
              </button>
            </div>
          ) : notFound || !record ? (
            <div className="text-center space-y-3 py-6">
              <XCircle className="w-12 h-12 text-red-600 mx-auto" aria-hidden="true" />
              <h2 className="text-lg font-bold text-slate-900">Report Not Found or Unissued</h2>
              <p className="text-sm text-slate-600">
                No officially issued SmartReport record matches reference{' '}
                <span className="font-mono text-slate-800 break-all">{verificationRef}</span>. Unissued, invalid, or altered report cards cannot be verified.
              </p>
            </div>
          ) : (
            <>
              <div
                className={`p-5 rounded-xl border text-center space-y-2 ${
                  record.status === 'Valid'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : record.status === 'Superseded'
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : 'bg-red-50 border-red-200 text-red-950'
                }`}
              >
                {record.status === 'Valid' ? (
                  <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-700" aria-hidden="true" />
                ) : record.status === 'Superseded' ? (
                  <AlertTriangle className="w-10 h-10 mx-auto text-amber-700" aria-hidden="true" />
                ) : (
                  <XCircle className="w-10 h-10 mx-auto text-red-700" aria-hidden="true" />
                )}
                <p className="text-2xl font-black tracking-wide uppercase">
                  {record.status === 'Valid'
                    ? 'APPROVED'
                    : record.status === 'Superseded'
                    ? 'SUPERSEDED'
                    : 'WITHDRAWN'}
                </p>
                <p className="text-xs opacity-90 max-w-sm mx-auto">
                  {record.status === 'Valid'
                    ? 'This report card is authentic and officially issued by the school.'
                    : record.status === 'Superseded'
                    ? 'This copy has been superseded by an updated revision. Contact the school for the latest issued copy.'
                    : 'This report card has been withdrawn and is no longer valid.'}
                </p>
              </div>

              <dl className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-sm">
                {[
                  { label: 'School', value: `${record.schoolName}${record.schoolCode ? ` (${record.schoolCode})` : ''}` },
                  { label: 'Student Name', value: record.studentName },
                  ...(record.className
                    ? [{ label: 'Class', value: formatReportCardClassLabel(record.className) }]
                    : []),
                  {
                    label: 'Verification Status',
                    value:
                      record.status === 'Valid'
                        ? 'APPROVED — Officially Issued'
                        : record.status === 'Superseded'
                        ? 'SUPERSEDED — Outdated Copy'
                        : 'WITHDRAWN — Invalid',
                  },
                  { label: 'Reference Code', value: record.ref },
                ].map((row) => (
                  <div key={row.label} className="px-4 py-3 flex items-center justify-between gap-3">
                    <dt className="text-xs font-medium text-slate-500">{row.label}</dt>
                    <dd className="font-semibold text-slate-900 text-right text-xs sm:text-sm break-all">
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>

              <p className="text-[11px] text-slate-500 text-center">
                To protect student privacy, examination marks, averages, positions, and subject grades are never exposed on the public verification page.
              </p>
            </>
          )}

          <button
            type="button"
            onClick={onBackHome}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-[#0F2A44] hover:bg-slate-50"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Return to SmartReport
          </button>
        </div>
      </div>
    </div>
  );
}

