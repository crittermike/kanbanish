import React, { useState, useMemo, useRef } from 'react';
import ReactDOM from 'react-dom';
import useEmojiData from '../hooks/useEmojiData';
import { COMMON_EMOJIS } from '../utils/emoji';

const EmojiPicker = React.memo(({
  position,
  onEmojiSelect,
  onClose,
  hasUserReactedWithEmoji,
  pickerRef
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const { data, loading, error } = useEmojiData(true);
  // The element that opened the picker (usually the Add reaction button), captured before the search box takes focus
  const openerRef = useRef(typeof document !== 'undefined' ? document.activeElement : null);

  const handleKeyDown = e => {
    if (e.key !== 'Escape') {
      return;
    }
    // Escape during IME composition belongs to the IME
    if (e.nativeEvent?.isComposing || e.keyCode === 229) {
      return;
    }
    // Keep Escape from also closing an enclosing modal or other document-level handlers
    e.preventDefault();
    e.stopPropagation();
    const opener = openerRef.current;
    onClose();
    if (opener && opener !== document.body && opener.isConnected && typeof opener.focus === 'function') {
      opener.focus();
    }
  };

  const filteredEmojis = useMemo(() => {
    if (!searchTerm.trim()) {
      return COMMON_EMOJIS;
    }

    return data?.search(searchTerm).map(result => result.emoji) || [];
  }, [searchTerm, data]);

  return ReactDOM.createPortal(
    <div
      ref={pickerRef}
      className="emoji-picker"
      onClick={e => e.stopPropagation()}
      onKeyDown={handleKeyDown}
      data-testid="emoji-picker"
      style={{
        top: position.top,
        left: position.left
      }}
    >
      <div className="emoji-picker-search">
        <input
          type="text"
          placeholder="Search emojis..."
          value={searchTerm}
          onChange={e => setSearchTerm(e.target.value)}
          data-testid="emoji-search-input"
          className="emoji-search-input"
          autoFocus
          aria-label="Search emojis"
        />
      </div>
      <div className="emoji-picker-grid">
        {filteredEmojis.map(emoji => (
          <button
            key={emoji}
            className={`emoji-option ${hasUserReactedWithEmoji(emoji) ? 'selected' : ''}`}
            data-testid="emoji-option"
            aria-label={data?.getLabel(emoji) || emoji}
            onClick={e => {
              e.stopPropagation();
              onEmojiSelect(e, emoji);
              onClose();
            }}
          >
            {emoji}
          </button>
        ))}
        {searchTerm.trim() && loading && (
          <div className="emoji-picker-no-results" role="status">Loading emojis...</div>
        )}
        {error && (
          <div className="emoji-picker-no-results emoji-search-error" role="alert">
            Emoji search unavailable. <button className="emoji-search-reload" onClick={() => window.location.reload()}>Reload</button>
          </div>
        )}
        {filteredEmojis.length === 0 && searchTerm.trim() && !loading && !error && (
          <div className="emoji-picker-no-results" data-testid="emoji-no-results">
            No emojis found for &ldquo;{searchTerm}&rdquo;
          </div>
        )}
      </div>
    </div>,
    document.body
  );
});

export default EmojiPicker;
