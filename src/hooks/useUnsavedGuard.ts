import { useCallback, useRef, useState } from 'react';

/**
 * Reusable unsaved-changes guard hook for forms, drawers, modals, and config panels.
 * - Clean state: immediately runs `onDiscard()` with zero friction.
 * - Dirty state: opens ConfirmDiscardModal so the user can Continue Editing or Discard Changes.
 */
export function useUnsavedGuard(isDirty: boolean) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const pendingActionRef = useRef<(() => void) | null>(null);

  const requestClose = useCallback(
    (onDiscard: () => void) => {
      if (!isDirty) {
        onDiscard();
        return;
      }
      pendingActionRef.current = onDiscard;
      setConfirmOpen(true);
    },
    [isDirty]
  );

  const handleContinueEditing = useCallback(() => {
    pendingActionRef.current = null;
    setConfirmOpen(false);
  }, []);

  const handleConfirmDiscard = useCallback(() => {
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    setConfirmOpen(false);
    action?.();
  }, []);

  return {
    confirmOpen,
    requestClose,
    handleContinueEditing,
    handleConfirmDiscard,
  };
}
