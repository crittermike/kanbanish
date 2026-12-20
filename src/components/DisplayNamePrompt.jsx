import { useCallback, useEffect, useRef, useState } from 'react';
import { useBoardContext } from '../context/BoardContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { AVATAR_COLORS, generateRandomName, getAvatarColorName, getInitials, getRandomColor } from '../utils/avatarColors';

/**
 * Lightweight modal prompt for picking a display name and color when first joining a board.
 * Shows automatically when user has no displayName set.
 */
const DisplayNamePrompt = () => {
  const { displayName, updateDisplayName, updateUserColor, boardId, showDisplayNames, prefsLoaded } = useBoardContext();
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState('');
  const dialogRef = useRef(null);
  const nameInputRef = useRef(null);

  // Show prompt when user joins a board without a display name, AND showDisplayNames is enabled
  useEffect(() => {
    if (boardId && !displayName && showDisplayNames && prefsLoaded) {
      const suggested = generateRandomName();
      const suggestedColor = getRandomColor();
      setName(suggested);
      setColor(suggestedColor);
      setIsOpen(true);
    }
  }, [boardId, displayName, showDisplayNames, prefsLoaded]);

  const handleSubmit = useCallback(() => {
    const trimmed = name.trim();
    if (trimmed) {
      updateDisplayName(trimmed);
      updateUserColor(color);
      setIsOpen(false);
    }
  }, [name, color, updateDisplayName, updateUserColor]);

  // Dismissing with an empty name closes without saving, so nobody gets stuck in the dialog
  const handleDismiss = useCallback(() => {
    if (name.trim()) {
      handleSubmit();
    } else {
      setIsOpen(false);
    }
  }, [name, handleSubmit]);

  useFocusTrap(dialogRef, isOpen, { onClose: handleDismiss });

  // Registered after useFocusTrap's initial-focus timer, so the name input wins
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => nameInputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [isOpen]);

  const handleRandomize = useCallback(() => {
    setName(generateRandomName());
    setColor(getRandomColor());
  }, []);

  const handleOverlayClick = useCallback((e) => {
    if (e.target.classList.contains('modal-overlay')) {
      handleDismiss();
    }
  }, [handleDismiss]);

  const handleKeyDown = useCallback((e) => {
    // Enter that confirms an IME composition must not submit the name
    if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) {
      return;
    }
    if (e.key === 'Enter' && name.trim()) {
      handleSubmit();
    }
  }, [handleSubmit, name]);

  if (!isOpen) return null;

  const initials = getInitials(name);

  return (
    <div className="modal-overlay" role="presentation" onClick={handleOverlayClick}>
      <div ref={dialogRef} className="modal-container display-name-modal" role="dialog" aria-modal="true" aria-labelledby="display-name-title" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="display-name-title">Welcome!</h2>
          <button className="close-button" onClick={handleDismiss} aria-label="Close">&times;</button>
        </div>
        <div className="modal-body">
          <p className="display-name-subtitle">Pick a name so others can identify you on this board.</p>

          <div className="display-name-preview">
            <div className="avatar-circle" style={{ backgroundColor: color }}>
              {initials}
            </div>
            <span className="display-name-preview-text">{name || 'Anonymous'}</span>
          </div>

          <div className="display-name-input-row">
            <input
              ref={nameInputRef}
              type="text"
              className="display-name-input"
              value={name}
              onChange={e => setName(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Enter your name"
              maxLength={30}
              autoFocus
              aria-label="Display name"
            />
            <button className="display-name-randomize-btn" onClick={handleRandomize} title="Generate random name" aria-label="Generate random name">
              🎲
            </button>
          </div>

          <div className="display-name-color-picker">
            <span className="display-name-color-label">Pick a color</span>
            <div className="display-name-color-options">
              {AVATAR_COLORS.map(c => (
                <button
                  key={c}
                  className={`display-name-color-swatch ${c === color ? 'selected' : ''}`}
                  style={{ backgroundColor: c }}
                  onClick={() => setColor(c)}
                  aria-label={`Select color ${getAvatarColorName(c)}`}
                  aria-pressed={c === color}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="primary-button" onClick={handleSubmit} disabled={!name.trim()}>
            Join Board
          </button>
        </div>
      </div>
    </div>
  );
};

export default DisplayNamePrompt;
