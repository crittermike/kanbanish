import { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'react-feather';
import { AVATAR_COLORS, generateRandomName, getAvatarColorName, getInitials } from '../utils/avatarColors';

/**
 * Header button that opens a popover for editing display name and color.
 * Only visible when showDisplayNames is enabled on the board.
 */
const ProfileButton = ({
  showDisplayNames,
  displayName,
  userColor,
  updateDisplayName,
  updateUserColor
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [localName, setLocalName] = useState(displayName || '');
  const popoverRef = useRef(null);
  const buttonRef = useRef(null);
  const nameInputRef = useRef(null);
  const localNameRef = useRef(localName);

  useEffect(() => {
    localNameRef.current = localName;
  }, [localName]);

  useEffect(() => {
    setLocalName(displayName || '');
  }, [displayName]);

  // Save pending name changes
  const savePendingName = useCallback(() => {
    const trimmed = localNameRef.current.trim();
    if (trimmed && trimmed !== displayName) {
      updateDisplayName(trimmed);
    } else if (!trimmed) {
      setLocalName(displayName || '');
    }
  }, [displayName, updateDisplayName]);

  const handleNameBlur = () => {
    savePendingName();
  };

  const handleRandomize = () => {
    const newName = generateRandomName();
    setLocalName(newName);
    updateDisplayName(newName);
  };

  const handleToggle = useCallback(() => {
    setIsOpen(prev => !prev);
  }, []);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e) => {
      if (
        popoverRef.current && !popoverRef.current.contains(e.target) &&
        buttonRef.current && !buttonRef.current.contains(e.target)
      ) {
        savePendingName();
        setIsOpen(false);
      }
    };

    const handleEscape = (e) => {
      // Escape that cancels an IME composition must not close the popover
      if (e.key === 'Escape' && !e.isComposing && e.keyCode !== 229) {
        // Moving focus off the name input blurs it, which already saves
        if (document.activeElement !== nameInputRef.current) {
          savePendingName();
        }
        setIsOpen(false);
        buttonRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen, savePendingName]);

  if (!showDisplayNames) return null;

  return (
    <div className="profile-button-wrapper">
      <button
        ref={buttonRef}
        className="btn icon-btn profile-toggle-btn"
        onClick={handleToggle}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        title="Edit your profile"
        aria-label="Edit your profile"
      >
        <User size={16} aria-hidden="true" />
      </button>

      {isOpen && (
        <div ref={popoverRef} className="profile-popover" role="dialog" aria-label="Edit profile">
          <div className="profile-popover-header">
            <span className="profile-popover-title">Your Profile</span>
          </div>
          <div className="profile-popover-body">
            <div className="profile-popover-preview">
              <div className="avatar-circle profile-popover-avatar" style={{ backgroundColor: userColor || 'var(--accent)' }}>
                {getInitials(localName || displayName || 'A')}
              </div>
            </div>
            <div className="profile-popover-name-row">
              <input
                ref={nameInputRef}
                type="text"
                className="profile-popover-input"
                value={localName}
                onChange={(e) => setLocalName(e.target.value)}
                onBlur={handleNameBlur}
                onKeyDown={(e) => {
                  // Enter that confirms an IME composition must not blur (and save)
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    e.target.blur();
                  }
                }}
                placeholder="Enter display name"
                maxLength={30}
                aria-label="Display name"
              />
              <button
                className="display-name-randomize-btn"
                onClick={handleRandomize}
                title="Randomize name"
                aria-label="Randomize name"
              >
                🎲
              </button>
            </div>
            <div className="profile-popover-colors">
              {AVATAR_COLORS.map(color => (
                <button
                  key={color}
                  className={`display-name-color-swatch ${userColor === color ? 'selected' : ''}`}
                  style={{ backgroundColor: color }}
                  onClick={() => updateUserColor(color)}
                  aria-label={`Select color ${getAvatarColorName(color)}`}
                  aria-pressed={userColor === color}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProfileButton;
