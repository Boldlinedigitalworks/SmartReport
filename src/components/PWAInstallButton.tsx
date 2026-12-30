import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall, type InstallPlatform } from '../hooks/usePWAInstall';
import { getActiveSystemLogoDataUrl } from '../lib/dynamicPwaBranding';
import { isSafeDataImageUrl } from '../utils/security';

function getInstallInstructions(platform: InstallPlatform): {
  title: string;
  steps: React.ReactNode[];
  note: string;
} {
  if (platform === 'ios') {
    return {
      title: 'Install on iPhone / iPad',
      steps: [
        <>
          Open this link in <strong>Safari</strong> (not an in-app browser).
        </>,
        <>
          Tap the <strong>Share</strong> button in the toolbar.
        </>,
        <>
          Scroll down and tap <strong>Add to Home Screen</strong>.
        </>,
        <>
          Keep the name as <strong>SmartReport</strong> and tap <strong>Add</strong>.
        </>,
      ],
      note: 'This button remains visible until SmartReport is launched from your home screen.',
    };
  }

  if (platform === 'android') {
    return {
      title: 'Install on Android',
      steps: [
        <>
          Tap the browser menu (<strong>⋮</strong>) in the top-right corner of Chrome, Edge, or Samsung Internet.
        </>,
        <>
          Select <strong>Install app</strong> or <strong>Add to Home screen</strong>.
        </>,
        <>
          Confirm installation as <strong>SmartReport</strong>.
        </>,
      ],
      note: 'This button stays visible until SmartReport is installed on your device.',
    };
  }

  return {
    title: 'Install on Desktop',
    steps: [
      <>
        Click the <strong>Install</strong> icon inside the right side of the browser address bar (Chrome or Edge).
      </>,
      <>
        Or open the menu (<strong>⋮</strong>) and choose <strong>Save and share → Install SmartReport</strong>.
      </>,
    ],
    note: 'This button stays visible until SmartReport is installed and opened as an app.',
  };
}

export function PWAInstallButton({
  variant = 'light',
  className = '',
}: {
  variant?: 'light' | 'dark' | 'sidebar';
  className?: string;
}) {
  const { isInstallable, isInstalled, isIOS, platform, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Stay visible on every browser session until the app is genuinely installed/launched standalone.
  if (isInstalled) return null;

  const baseStyles =
    variant === 'sidebar'
      ? 'w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-amber-200 bg-white/10 hover:bg-white/20 rounded-md transition-colors'
      : variant === 'dark'
      ? 'inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold bg-white/15 hover:bg-white/25 text-white border border-white/25 rounded-md transition-colors whitespace-nowrap'
      : 'inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-md transition-colors whitespace-nowrap';

  const handleClick = async () => {
    if (isInstallable) {
      const result = await install();
      if (result === 'dismissed' || result === 'manual') {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  const instructions = getInstallInstructions(platform);
  const systemLogo = getActiveSystemLogoDataUrl();
  const previewIcon = isSafeDataImageUrl(systemLogo) ? systemLogo : '/pwa-192x192.png';

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={`${baseStyles} ${className}`}
      >
        {isIOS && !isInstallable ? (
          <Share className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>
          Install<span className="hidden sm:inline"> App</span>
        </span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-xl bg-white shadow-2xl border border-slate-200 text-slate-900 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#0F2A44] px-5 py-4 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={previewIcon}
                  alt="SmartReport icon"
                  className="w-11 h-11 rounded-xl bg-white p-1 object-contain border border-white/20 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-base font-bold leading-tight truncate">SmartReport</p>
                  <p className="text-xs text-blue-100 truncate">
                    Official School Academic Platform
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="text-blue-200 hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                <span id="pwa-install-guide-title">{instructions.title}</span>
              </div>

              <ol className="mt-3 space-y-2.5 text-sm text-slate-700 list-decimal list-inside">
                {instructions.steps.map((step, idx) => (
                  <li key={idx} className="leading-snug">
                    {step}
                  </li>
                ))}
              </ol>

              <p className="mt-4 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-md px-3 py-2 leading-relaxed">
                {instructions.note}
              </p>

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-4 w-full rounded-md bg-[#0F2A44] py-2.5 text-sm font-semibold text-white hover:bg-[#1A3F63] transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
