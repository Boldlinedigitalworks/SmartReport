import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initPWAInstallListener } from './hooks/usePWAInstall';

// Capture `beforeinstallprompt` immediately before first render so route switches
// or delayed component mounts never miss the browser's install event.
initPWAInstallListener();

// Ensure mobile browsers automatically pick up newly deployed Service Worker builds
// when returning to the app, without requiring repeated hard refreshes.
const SW_RELOAD_KEY = 'smartreport_sw_reloaded_at';
const SW_RELOAD_COOLDOWN_MS = 10_000;

function registerAutoUpdateCheck(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    try {
      const last = Number(sessionStorage.getItem(SW_RELOAD_KEY) || '0');
      if (Date.now() - last < SW_RELOAD_COOLDOWN_MS) return;
      sessionStorage.setItem(SW_RELOAD_KEY, String(Date.now()));
    } catch {
      // sessionStorage may be unavailable in strict privacy contexts
    }
    reloading = true;
    window.location.reload();
  });

  const checkForUpdate = () => {
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.update().catch(() => undefined))
      .catch(() => undefined);
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkForUpdate();
    }
  });

  window.setInterval(checkForUpdate, 15 * 60 * 1000);
}

registerAutoUpdateCheck();

createRoot(document.getElementById('root')!).render(<App />);
