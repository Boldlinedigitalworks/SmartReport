import React, { useState } from 'react';
import { KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { PasswordInput } from './PasswordInput';
import { validateNewPassword } from '../utils/userMessages';

export function SetPasswordGate({
  displayName,
  staffId,
  schoolName,
  onComplete,
  onSignOut,
}: {
  displayName: string;
  staffId: string;
  schoolName: string;
  onComplete: (newPassword: string) => Promise<string | null>;
  onSignOut: () => void;
}) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const check = validateNewPassword(newPassword, confirmPassword);
    if (!check.valid) {
      setError(check.error || 'Please choose a stronger password.');
      return;
    }
    setSaving(true);
    try {
      const err = await onComplete(newPassword);
      if (err) setError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-sm max-w-md w-full p-6 sm:p-7 space-y-5">
        <div className="flex items-start gap-3 border-b border-slate-100 pb-4">
          <div className="w-10 h-10 rounded-lg bg-blue-950 text-white flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-950">
              Set Your Account Password
            </h1>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Welcome, <strong>{displayName}</strong>. Complete this one-time security step to enable future sign-in with your Staff ID and password at <strong>{schoolName}</strong>.
            </p>
          </div>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-xs text-slate-700 flex items-center justify-between gap-2">
          <span>Your Staff ID</span>
          <span className="font-mono font-bold text-slate-950">{staffId}</span>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 border border-red-200 bg-red-50 rounded-md text-xs text-red-800"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="first-pw-new"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              New Password
            </label>
            <PasswordInput
              id="first-pw-new"
              required
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 8 characters with letters and numbers"
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-950"
            />
          </div>
          <div>
            <label
              htmlFor="first-pw-confirm"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Confirm New Password
            </label>
            <PasswordInput
              id="first-pw-confirm"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your new password"
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-950"
            />
          </div>

          <p className="text-[11px] text-slate-500 flex items-start gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Your password must be at least 8 characters long and include both letters and numbers. It is stored securely and never visible to school staff or administrators.
            </span>
          </p>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 px-4 bg-blue-950 text-white text-sm font-semibold rounded-md hover:bg-blue-900 disabled:opacity-60 transition-colors"
          >
            {saving ? 'Saving Password...' : 'Save Password & Continue'}
          </button>
        </form>

        <div className="pt-2 border-t border-slate-100 flex justify-center">
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
