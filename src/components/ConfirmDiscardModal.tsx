import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDiscardModalProps {
  open: boolean;
  title?: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirmDiscard: () => void;
  onContinueEditing: () => void;
}

export function ConfirmDiscardModal({
  open,
  title = 'Discard unsaved changes?',
  message = 'You have unsaved changes. If you close or leave now, those changes will not be saved.',
  confirmLabel = 'Discard Changes',
  cancelLabel = 'Continue Editing',
  onConfirmDiscard,
  onContinueEditing,
}: ConfirmDiscardModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onContinueEditing();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onContinueEditing]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-discard-title"
      aria-describedby="confirm-discard-desc"
    >
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <h3
                id="confirm-discard-title"
                className="text-sm font-bold text-slate-900"
              >
                {title}
              </h3>
              <p
                id="confirm-discard-desc"
                className="text-xs text-slate-600 mt-1 leading-relaxed"
              >
                {message}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onContinueEditing}
            className="p-1 text-slate-400 hover:text-slate-700 rounded"
            aria-label="Close confirmation dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-3.5 bg-slate-50 border-t border-slate-200">
          <button
            type="button"
            onClick={onContinueEditing}
            className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirmDiscard}
            className="px-3.5 py-2 rounded-lg bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
