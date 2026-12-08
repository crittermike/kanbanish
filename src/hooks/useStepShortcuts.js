import { useEffect, useRef } from 'react';
import { isTypingTarget } from './useAddCardShortcut';

const STORAGE_KEY = 'kanbanish-step-shortcuts';

// Holds the choice for this session when localStorage can't save it.
let unsavedChoice = null;

export const isStepShortcutsOn = () => {
  if (unsavedChoice !== null) {
    return unsavedChoice;
  }
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
};

export const setStepShortcutsOn = on => {
  try {
    if (on) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, 'off');
    }
    unsavedChoice = null;
  } catch {
    unsavedChoice = !!on;
  }
};

/**
 * Returns the step `[` (direction -1) or `]` (direction 1) moves to from
 * `current`, or null at the ends. From the plain board only `]` works and
 * goes to `firstStep`; Board itself is never a target.
 */
export const getAdjacentStep = (stepIds, current, direction, firstStep) => {
  const index = stepIds.indexOf(current);
  if (index === -1) {
    return direction > 0 ? firstStep : null;
  }
  return stepIds[index + direction] ?? null;
};

/**
 * Pressing `[` / `]` outside of text fields, menus and dialogs moves to the
 * previous / next step through `onSelect`, the same path as clicking a step.
 * Users can turn it off in the Keyboard shortcuts dialog (WCAG 2.1.4).
 */
export function useStepShortcuts({ stepIds, current, firstStep, onSelect }) {
  const latest = useRef({ stepIds, current, firstStep, onSelect });
  latest.current = { stepIds, current, firstStep, onSelect };

  useEffect(() => {
    const handleKeyDown = e => {
      if ((e.key !== '[' && e.key !== ']') || e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (!isStepShortcutsOn()) {
        return;
      }
      if (isTypingTarget(e.target) || e.target?.closest?.('[role="menu"]') || document.querySelector('[aria-modal="true"]')) {
        return;
      }
      const { stepIds: ids, current: from, firstStep: first, onSelect: select } = latest.current;
      const target = getAdjacentStep(ids, from, e.key === ']' ? 1 : -1, first);
      if (!target) {
        return;
      }
      e.preventDefault();
      select(target);
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);
}
