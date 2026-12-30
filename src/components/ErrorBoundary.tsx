import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { isQuotaExceededError } from '../lib/firebase';
import { logSafeDiagnostic } from '../utils/userMessages';

interface State {
  hasError: boolean;
  isQuota: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, isQuota: false };

  static getDerivedStateFromError(error: Error): State {
    const quota = isQuotaExceededError(error);
    return {
      hasError: true,
      isQuota: quota,
    };
  }

  componentDidCatch(error: Error): void {
    logSafeDiagnostic('error_boundary', error);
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
                  ? 'Service Temporarily Busy'
                  : 'Unable to Complete Request'}
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                {this.state.isQuota
                  ? 'SmartReport is temporarily busy and could not finish loading right now. All school records remain safely preserved — please try again shortly.'
                  : 'SmartReport encountered an unexpected issue while loading this page. Please refresh the page or contact your System Administrator if the problem continues.'}
              </p>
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
