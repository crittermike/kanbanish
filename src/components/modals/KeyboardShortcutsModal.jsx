import { useEffect, useRef, useState } from 'react';
import { isAddCardShortcutOn, setAddCardShortcutOn } from '../../hooks/useAddCardShortcut';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { isSearchShortcutOn, setSearchShortcutOn } from '../../hooks/useSearchFilter';
import { isStepShortcutsOn, setStepShortcutsOn } from '../../hooks/useStepShortcuts';
import { isMacPlatform } from '../../utils/platform';

const getShortcutGroups = isMac => {
  const mod = isMac ? '⌘' : 'Ctrl';
  return [
    {
      title: 'Board',
      shortcuts: [
        { keys: ['N'], description: 'Add a card' },
        { keys: ['['], description: 'Previous step' },
        { keys: [']'], description: 'Next step' },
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
 * Dialog listing the board's keyboard shortcuts, with options to turn off
 * the single-key N, [ / ] and / shortcuts.
 */
const KeyboardShortcutsModal = ({ isOpen, onClose }) => {
  const modalRef = useRef(null);
  const [addCardShortcutOn, setAddCardShortcutOnState] = useState(isAddCardShortcutOn);
  const [stepShortcutsOn, setStepShortcutsOnState] = useState(isStepShortcutsOn);
  const [searchShortcutOn, setSearchShortcutOnState] = useState(isSearchShortcutOn);
  useFocusTrap(modalRef, isOpen);

  useEffect(() => {
    if (isOpen) {
      setAddCardShortcutOnState(isAddCardShortcutOn());
      setStepShortcutsOnState(isStepShortcutsOn());
      setSearchShortcutOnState(isSearchShortcutOn());
    }
  }, [isOpen]);

  const handleAddCardShortcutChange = e => {
    setAddCardShortcutOn(e.target.checked);
    setAddCardShortcutOnState(e.target.checked);
  };

  const handleStepShortcutsChange = e => {
    setStepShortcutsOn(e.target.checked);
    setStepShortcutsOnState(e.target.checked);
  };

  const handleSearchShortcutChange = e => {
    setSearchShortcutOn(e.target.checked);
    setSearchShortcutOnState(e.target.checked);
  };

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
          <label className="keyboard-shortcuts-setting">
            <input
              type="checkbox"
              checked={addCardShortcutOn}
              onChange={handleAddCardShortcutChange}
            />
            Use <kbd>N</kbd> to add a card
          </label>
          <label className="keyboard-shortcuts-setting">
            <input
              type="checkbox"
              checked={stepShortcutsOn}
              onChange={handleStepShortcutsChange}
            />
            Use <kbd>[</kbd> and <kbd>]</kbd> to change steps
          </label>
          <label className="keyboard-shortcuts-setting">
            <input
              type="checkbox"
              checked={searchShortcutOn}
              onChange={handleSearchShortcutChange}
            />
            Use <kbd>/</kbd> to search the board
          </label>
        </div>
      </div>
    </div>
  );
};

export default KeyboardShortcutsModal;
