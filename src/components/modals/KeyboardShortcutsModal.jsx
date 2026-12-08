import { useEffect, useRef } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { isMacPlatform } from '../../utils/platform';

const getShortcutGroups = isMac => {
  const mod = isMac ? '⌘' : 'Ctrl';
  return [
    {
      title: 'Board',
      shortcuts: [
        { keys: [mod, 'F'], description: 'Search the board' },
        { keys: ['/'], description: 'Search the board' },
        { keys: [mod, 'Shift', 'F'], description: 'Toggle the filter panel' },
        { keys: [mod, 'Z'], description: 'Undo' },
        { keys: [mod, 'Shift', 'Z'], description: 'Redo' },
        ...(isMac ? [] : [{ keys: ['Ctrl', 'Y'], description: 'Redo' }]),
        { keys: ['?'], description: 'Show keyboard shortcuts' },
      ],
    },
    {
      title: 'Editing',
      shortcuts: [
        { keys: [mod, 'Enter'], description: 'Save' },
        { keys: ['Esc'], description: 'Cancel or close' },
      ],
    },
    {
      title: 'Discuss / card detail',
      shortcuts: [
        { keys: ['←'], description: 'Previous card' },
        { keys: ['→'], description: 'Next card' },
        { keys: ['Home'], description: 'First item (Discuss)' },
        { keys: ['End'], description: 'Last item (Discuss)' },
      ],
    },
  ];
};

/**
 * Read-only dialog listing the board's keyboard shortcuts.
 */
const KeyboardShortcutsModal = ({ isOpen, onClose }) => {
  const modalRef = useRef(null);
  useFocusTrap(modalRef, isOpen);

  // Board shortcuts listen on document/window; keep them from acting behind the
  // dialog. Escape closes it here; Tab is left to useFocusTrap.
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = e => {
      if (e.key === 'Tab') return;
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const groups = getShortcutGroups(isMacPlatform());

  return (
    <div className="modal-overlay" onClick={onClose} role="presentation">
      <div
        className="modal-container keyboard-shortcuts-modal"
        ref={modalRef}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="keyboard-shortcuts-title"
      >
        <div className="modal-header">
          <h2 id="keyboard-shortcuts-title">Keyboard shortcuts</h2>
          <button className="close-button" onClick={onClose} aria-label="Close">
            &times;
          </button>
        </div>
        <div className="modal-body" tabIndex={0} role="region" aria-label="Shortcut list">
          {groups.map(group => (
            <section key={group.title} className="keyboard-shortcuts-group">
              <h3>{group.title}</h3>
              <dl>
                {group.shortcuts.map(shortcut => (
                  <div key={shortcut.keys.join('+')} className="keyboard-shortcuts-row">
                    <dt>
                      {shortcut.keys.map((key, i) => (
                        <span key={key}>
                          {i > 0 && <span className="keyboard-shortcuts-plus" aria-hidden="true">+</span>}
                          <kbd>{key}</kbd>
                        </span>
                      ))}
                    </dt>
                    <dd>{shortcut.description}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};

export default KeyboardShortcutsModal;
