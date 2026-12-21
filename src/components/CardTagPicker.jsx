import React, { useState, useEffect, useRef, useMemo } from 'react';
import ReactDOM from 'react-dom';

const focusOpener = (opener) => {
  if (opener && opener !== document.body && opener.isConnected && typeof opener.focus === 'function') {
    opener.focus();
  }
};

const CardTagPicker = React.memo(({
  position,
  onTagAdd,
  onTagRemove,
  currentTags = [],
  boardTags = [],
  onClose,
  anchorRef
}) => {
  const [inputValue, setInputValue] = useState('');
  const pickerRef = useRef(null);
  // Restore focus to the anchor (the Tags button); Safari doesn't focus buttons on click,
  // so the active element is only a fallback, captured before the input takes focus
  const openerRef = useRef(anchorRef?.current || (typeof document !== 'undefined' ? document.activeElement : null));

  useEffect(() => {
    const handleClickOutside = (e) => {
      // The opener toggles the picker itself, so a mousedown on it must not close it first
      if (pickerRef.current && !pickerRef.current.contains(e.target) && !anchorRef?.current?.contains(e.target)) {
        onClose();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [onClose, anchorRef]);

  useEffect(() => {
    // The picker is portaled outside the card modal, so listen in the capture phase to
    // close only the picker, wherever focus is in it, before the modal's Escape handlers run
    const handleEscape = (e) => {
      if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      onClose();
      focusOpener(openerRef.current);
    };

    document.addEventListener('keydown', handleEscape, true);
    return () => document.removeEventListener('keydown', handleEscape, true);
  }, [onClose]);

  const handleAddTag = (e) => {
    e.preventDefault();
    const typedTag = inputValue.trim();
    const lowerTag = typedTag.toLowerCase();
    const matchesTyped = tag => tag.toLowerCase() === lowerTag;
    const newTag = boardTags.find(matchesTyped) || typedTag;
    if (newTag && newTag.length <= 20 && !currentTags.some(matchesTyped)) {
      onTagAdd(newTag);
      setInputValue('');
    }
  };

  const handleKeyDown = (e) => {
    // Enter during IME composition belongs to the IME
    if (e.key === 'Enter' && !(e.nativeEvent?.isComposing || e.keyCode === 229)) {
      handleAddTag(e);
    }
  };

  const toggleTag = (tag) => {
    if (currentTags.includes(tag)) {
      onTagRemove(tag);
    } else {
      onTagAdd(tag);
    }
  };

  const filteredBoardTags = useMemo(() => {
    if (!inputValue.trim()) return boardTags;
    const lowerInput = inputValue.toLowerCase().trim();
    return boardTags.filter(tag => tag.toLowerCase().includes(lowerInput));
  }, [boardTags, inputValue]);

  return ReactDOM.createPortal(
    <div
      className="card-tag-picker"
      ref={pickerRef}
      style={{
        top: position.top,
        left: position.left
      }}
      onClick={e => e.stopPropagation()}
    >
      <input
        type="text"
        className="tag-picker-input"
        placeholder="Add a tag..."
        aria-label="Add a tag"
        value={inputValue}
        onChange={(e) => setInputValue(e.target.value.slice(0, 20))}
        onKeyDown={handleKeyDown}
        autoFocus
        maxLength={20}
      />
      <div className="tag-picker-tags">
        {filteredBoardTags.map(tag => (
          <button
            key={tag}
            type="button"
            className={`tag-picker-tag ${currentTags.includes(tag) ? 'active' : ''}`}
            aria-pressed={currentTags.includes(tag)}
            onClick={(e) => {
              e.stopPropagation();
              toggleTag(tag);
            }}
          >
            {tag}
          </button>
        ))}
        {filteredBoardTags.length === 0 && !inputValue.trim() && (
          <div className="tag-picker-empty">No existing tags. Type to create one!</div>
        )}
      </div>
    </div>,
    document.body
  );
});

export default CardTagPicker;
