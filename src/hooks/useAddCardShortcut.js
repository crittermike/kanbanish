import { useEffect } from 'react';

const isTypingTarget = target => {
  if (!target) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!target.isContentEditable;
};

/**
 * Pressing `N` outside of text fields, menus and dialogs opens the add-card
 * form of the focused column, or of the first expanded column otherwise.
 */
export function useAddCardShortcut(enabled) {
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    const handleKeyDown = e => {
      if ((e.key !== 'n' && e.key !== 'N') || e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (isTypingTarget(e.target) || e.target?.closest?.('[role="menu"]') || document.querySelector('[aria-modal="true"]')) {
        return;
      }

      const focusedColumn = e.target?.closest?.('.column:not(.collapsed)');
      const column = focusedColumn || document.querySelector('.column:not(.collapsed)');
      if (!column) {
        return;
      }

      const openTextarea = column.querySelector('.inline-card-textarea');
      const addButton = column.querySelector('.add-card');
      if (!openTextarea && !addButton) {
        return;
      }

      e.preventDefault();
      if (openTextarea) {
        openTextarea.focus();
      } else {
        addButton.click();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [enabled]);
}
