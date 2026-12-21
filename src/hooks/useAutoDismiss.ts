import { useEffect, useRef } from 'react';

/**
 * Automatically clears an action notification / feedback message after `delayMs` ms.
 * Keeps `onClear` fresh via ref, resets cleanly whenever `value` or `delayMs` changes,
 * and cancels pending timers on unmount.
 */
export function useAutoDismiss<T>(
  value: T,
  onClear: () => void,
  delayMs = 4000,
  enabled = true
): void {
  const onClearRef = useRef(onClear);
  onClearRef.current = onClear;

  const isActive =
    value !== null && value !== undefined && value !== '' && value !== false;

  useEffect(() => {
    if (!enabled || !isActive || delayMs <= 0) return;
    const timer = globalThis.setTimeout(() => {
      onClearRef.current();
    }, delayMs);
    return () => {
      globalThis.clearTimeout(timer);
    };
  }, [value, isActive, delayMs, enabled]);
}
