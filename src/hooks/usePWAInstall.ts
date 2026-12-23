import { useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type InstallPlatform = 'ios' | 'android' | 'desktop';
export type InstallAttemptResult = 'accepted' | 'dismissed' | 'manual';

export function detectInstallPlatform(userAgent: string): InstallPlatform {
  const ua = userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/android/.test(ua)) return 'android';
  return 'desktop';
}

export function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const standaloneMedia =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return Boolean(standaloneMedia || iosStandalone);
}

interface PWAInstallState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  platform: InstallPlatform;
  lastDismissed: boolean;
}

const listeners = new Set<() => void>();
let initialized = false;
let state: PWAInstallState = {
  deferredPrompt: null,
  isInstalled: false,
  platform: 'desktop',
  lastDismissed: false,
};

function emitChange(): void {
  listeners.forEach((fn) => fn());
}

function updateState(patch: Partial<PWAInstallState>): void {
  state = { ...state, ...patch };
  emitChange();
}

/**
 * Registers global `beforeinstallprompt`, `appinstalled`, and standalone display-mode
 * listeners once per page load so the install prompt is never lost across route changes
 * or component remounts.
 */
export function initPWAInstallListener(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  state = {
    deferredPrompt: null,
    isInstalled: isRunningStandalone(),
    platform: detectInstallPlatform(window.navigator.userAgent || ''),
    lastDismissed: false,
  };

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    updateState({
      deferredPrompt: e as BeforeInstallPromptEvent,
      isInstalled: false,
    });
  });

  window.addEventListener('appinstalled', () => {
    updateState({
      deferredPrompt: null,
      isInstalled: true,
      lastDismissed: false,
    });
  });

  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        updateState({
          deferredPrompt: null,
          isInstalled: true,
          lastDismissed: false,
        });
      }
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', handleDisplayModeChange);
    }
  }
}

export async function triggerPWAInstall(): Promise<InstallAttemptResult> {
  initPWAInstallListener();
  const promptEvent = state.deferredPrompt;
  if (!promptEvent) {
    return 'manual';
  }
  try {
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      updateState({
        deferredPrompt: null,
        isInstalled: true,
        lastDismissed: false,
      });
      return 'accepted';
    }
    // Native prompt events cannot be reused after dismissal; clear the consumed event
    // but keep `isInstalled: false` so the Install App button remains visible.
    updateState({
      deferredPrompt: null,
      lastDismissed: true,
    });
    return 'dismissed';
  } catch {
    updateState({ deferredPrompt: null });
    return 'manual';
  }
}

export function usePWAInstall() {
  initPWAInstallListener();
  const [snapshot, setSnapshot] = useState<PWAInstallState>(() => state);

  useEffect(() => {
    initPWAInstallListener();
    setSnapshot(state);
    const onChange = () => setSnapshot(state);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  return {
    isInstallable: Boolean(snapshot.deferredPrompt),
    isInstalled: snapshot.isInstalled,
    isIOS: snapshot.platform === 'ios',
    platform: snapshot.platform,
    lastDismissed: snapshot.lastDismissed,
    install: triggerPWAInstall,
  };
}
