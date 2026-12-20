import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, X } from 'lucide-react';
import type { TeacherInvitation } from '../types/smartreport';

export function QrInviteModal({
  invitation,
  rawToken,
  schoolCode,
  onClose,
}: {
  invitation: TeacherInvitation;
  rawToken: string;
  schoolCode: string;
  onClose: () => void;
}) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const activationUrl = `${window.location.origin}/?invite=${encodeURIComponent(rawToken)}&school=${encodeURIComponent(schoolCode)}`;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(activationUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [activationUrl]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activationUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleCopyCode = async () => {
    if (!invitation.activationCode) return;
    try {
      await navigator.clipboard.writeText(invitation.activationCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="qr-modal-title" className="text-lg font-semibold text-slate-900">
              {invitation.isPrincipalTakeover ? 'Approved Principal Invitation' : 'Staff Activation Invitation'}
            </h3>
            <p className="text-sm text-slate-600 mt-0.5">
              {invitation.teacherName} · <span className="font-mono font-semibold">{invitation.staffId}</span>
            </p>
            <p className="text-xs text-slate-500 mt-0.5">{invitation.roleLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR invitation dialog"
            className="p-1 text-slate-500 hover:text-slate-900 rounded"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col items-center py-4 border-y border-slate-200 space-y-3">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR activation code for ${invitation.teacherName}`}
              className="w-48 h-48 border border-slate-200 p-2 bg-white"
            />
          ) : (
            <div className="w-48 h-48 bg-slate-100 flex items-center justify-center text-sm text-slate-500">
              Generating QR code...
            </div>
          )}

          {invitation.activationCode && (
            <div className="w-full bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wide text-slate-500">Activation Code</div>
                <div className="text-base font-mono font-bold text-[#0F2A44] tracking-wider">
                  {invitation.activationCode}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCode ? 'Copied' : 'Copy Code'}
              </button>
            </div>
          )}

          <p className="text-xs text-slate-600 text-center">
            Single-use invitation · Expires {new Date(invitation.expiresAt).toLocaleString()}
          </p>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          {invitation.isPrincipalTakeover
            ? 'When the approved Principal activates this invitation, the temporary Common Staff onboarding account will be automatically suspended and its permissions revoked.'
            : 'The invited staff member can scan the QR code, open the link, or enter the Activation Code on the central Activate Staff Account page to set their password and sign in with their Staff ID.'}
        </p>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#0F2A44] text-white rounded-md hover:bg-[#163A5F] transition-colors"
          >
            {copied ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
            {copied ? 'Copied Link' : 'Copy Activation Link'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
