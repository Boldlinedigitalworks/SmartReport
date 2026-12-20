import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { getQuotaHelpUrl, isQuotaExceededError } from '../lib/firebase';

interface State {
  hasError: boolean;
  errorMessage: string;
  isQuota: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, errorMessage: '', isQuota: false };

  static getDerivedStateFromError(error: Error): State {
    const quota = isQuotaExceededError(error);
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected application error occurred.',
      isQuota: quota,
    };
  }

  componentDidCatch(error: Error): void {
    console.error('SmartReport ErrorBoundary caught:', error);
  }

  render(): React.ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-3 min-w-0">
              <h1 className="text-lg font-semibold text-slate-900">
                {this.state.isQuota
                  ? 'Free-Tier Daily Quota Reached'
                  : 'Unable to Complete Request'}
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                {this.state.isQuota
                  ? 'Your Firebase Spark daily free-tier read/write quota has been reached. Existing school data remains safely preserved. Quotas reset automatically at midnight Pacific time.'
                  : 'SmartReport caught an error while communicating with the database. Please review your permissions or try again.'}
              </p>
              {this.state.isQuota && (
                <a
                  href={getQuotaHelpUrl()}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block text-sm font-medium text-blue-800 underline"
                >
                  Open Firebase Database Console
                </a>
              )}
              <pre className="text-xs font-mono bg-slate-50 border border-slate-200 rounded p-3 overflow-x-auto text-slate-700 max-h-40">
                {this.state.errorMessage}
              </pre>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                Reload SmartReport
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
