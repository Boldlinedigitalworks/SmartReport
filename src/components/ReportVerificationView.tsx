import React, { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { AlertTriangle, ArrowLeft, CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import { db } from '../lib/firebase';
import type { ReportVerificationRecord } from '../types/smartreport';

export function ReportVerificationView({
  verificationRef,
  onBackHome,
}: {
  verificationRef: string;
  onBackHome: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [record, setRecord] = useState<ReportVerificationRecord | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let active = true;
    const run = async () => {
      setLoading(true);
      setNotFound(false);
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
      } catch {
        if (active) setNotFound(true);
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
          <ShieldCheck className="w-7 h-7 shrink-0 text-emerald-300" aria-hidden="true" />
          <div>
            <h1 className="text-lg font-bold tracking-tight">SmartReport Verification</h1>
            <p className="text-xs text-slate-200">Official Published Report Card Authenticity Check</p>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {loading ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Verifying report reference...
            </div>
          ) : notFound || !record ? (
            <div className="text-center space-y-3 py-6">
              <XCircle className="w-12 h-12 text-red-600 mx-auto" aria-hidden="true" />
              <h2 className="text-lg font-bold text-slate-900">Report Not Found or Invalid</h2>
              <p className="text-sm text-slate-600">
                No published SmartReport record matches reference{' '}
                <span className="font-mono text-slate-800">{verificationRef}</span>. Unpublished or altered cards cannot be verified.
              </p>
            </div>
          ) : (
            <>
              <div
                className={`p-4 rounded-xl border flex items-start gap-3 ${
                  record.status === 'Valid'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : record.status === 'Superseded'
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : 'bg-red-50 border-red-200 text-red-950'
                }`}
              >
                {record.status === 'Valid' ? (
                  <CheckCircle2 className="w-6 h-6 shrink-0 text-emerald-700 mt-0.5" aria-hidden="true" />
                ) : record.status === 'Superseded' ? (
                  <AlertTriangle className="w-6 h-6 shrink-0 text-amber-700 mt-0.5" aria-hidden="true" />
                ) : (
                  <XCircle className="w-6 h-6 shrink-0 text-red-700 mt-0.5" aria-hidden="true" />
                )}
                <div>
                  <p className="font-bold text-sm">
                    {record.status === 'Valid'
                      ? 'Valid & Officially Published'
                      : record.status === 'Superseded'
                      ? 'Superseded Revision (Outdated Copy)'
                      : 'Revoked Report Card'}
                  </p>
                  <p className="text-xs mt-0.5 opacity-90">
                    {record.status === 'Valid'
                      ? 'This report card matches the latest authentic published record issued by the school.'
                      : record.status === 'Superseded'
                      ? 'An updated revision has been published after an approved correction. Ask the school for the latest copy.'
                      : 'This report card has been revoked and is no longer valid.'}
                  </p>
                </div>
              </div>

              <dl className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-sm">
                {[
                  { label: 'School', value: `${record.schoolName} (${record.schoolCode})` },
                  { label: 'Student Name', value: record.studentName },
                  { label: 'Student ID (Masked)', value: record.maskedStudentId },
                  { label: 'Class', value: record.className },
                  { label: 'Academic Session', value: record.sessionName },
                  { label: 'Term', value: record.termName },
                  { label: 'Revision', value: `Rev ${record.revisionNumber}` },
                  { label: 'Reference Code', value: record.ref },
                  { label: 'Published Date', value: new Date(record.publishedAt).toLocaleDateString() },
                ].map((row) => (
                  <div key={row.label} className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-xs font-medium text-slate-500">{row.label}</dt>
                    <dd className="font-semibold text-slate-900 text-right font-mono text-xs sm:text-sm break-all">
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>

              <p className="text-[11px] text-slate-500 text-center">
                For student privacy, individual subject scores, grades, and rankings are never exposed on the public verification page.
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
