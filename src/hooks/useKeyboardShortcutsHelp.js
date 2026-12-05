import { useCallback, useEffect, useState } from 'react';

const isTypingTarget = target => {
  if (!target) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!target.isContentEditable;
};

/**
 * Open state for the keyboard shortcuts dialog, opened by pressing `?` outside
 * of text fields and other dialogs.
 */
export function useKeyboardShortcutsHelp() {
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);

  useEffect(() => {
    const handleKeyDown = e => {
      if (e.key !== '?' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      // An open header menu has no focus-return path once the dialog closes it.
      if (isTypingTarget(e.target) || e.target?.closest?.('[role="menu"]') || document.querySelector('[aria-modal="true"]')) {
        return;
      }
      e.preventDefault();
      setIsOpen(true);
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  return { isOpen, open, close };
}
