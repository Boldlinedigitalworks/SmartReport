import React from 'react';
import { X } from 'lucide-react';
import { useAutoDismiss } from '../hooks/useAutoDismiss';

export function ActionNotice({
  message,
  kind = 'success',
  duration = '4s',
  onDismiss,
  className = '',
}: {
  message: string;
  kind?: 'success' | 'error';
  duration?: '4s' | '6s';
  onDismiss: () => void;
  className?: string;
}) {
  const delayMs = duration === '6s' ? 6000 : 4000;
  useAutoDismiss(message, onDismiss, delayMs);

  if (!message) return null;

  const isError = kind === 'error';
  const containerClasses = isError
    ? 'bg-red-50 border-red-200 text-red-800'
    : 'bg-emerald-50 border-emerald-200 text-emerald-900';
  const barClasses = isError ? 'bg-red-400/70' : 'bg-emerald-500/60';
  const barDurationClass =
    duration === '6s' ? 'sr-dismiss-bar-6s' : 'sr-dismiss-bar-4s';

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      className={`no-print relative overflow-hidden p-3 pb-3.5 border rounded-lg text-sm flex items-start justify-between gap-3 ${containerClasses} ${className}`}
    >
      <span className="flex-1">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="shrink-0 p-0.5 rounded opacity-60 hover:opacity-100 transition-opacity"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
      <span
        key={`${kind}-${message}`}
        aria-hidden="true"
        className={`absolute left-0 right-0 bottom-0 h-1 sr-dismiss-bar ${barDurationClass} ${barClasses}`}
      />
    </div>
  );
}
