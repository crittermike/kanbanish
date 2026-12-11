import React, { useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { X, Check } from 'react-feather';
import { CARD_COLORS } from '../utils/cardColors';

const focusOpener = (opener) => {
  if (opener && opener !== document.body && opener.isConnected && typeof opener.focus === 'function') {
    opener.focus();
  }
};

const CardColorPicker = React.memo(({
  position,
  onColorSelect,
  onClose,
  currentColor,
  anchorRef
}) => {
  const pickerRef = useRef(null);
  // Restore focus to the anchor (the Color button); Safari doesn't focus buttons on click,
  // so the active element is only a fallback, captured before a swatch takes focus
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
    // Focus may still be on the opener inside the card modal, so listen in the capture
    // phase to close only the picker before the modal's Escape handlers see the event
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

  useEffect(() => {
    const picker = pickerRef.current;
    (picker?.querySelector('.color-option.selected') || picker?.querySelector('.color-option'))?.focus();
  }, []);

  // The picker is portaled outside the card modal, so keep Tab and arrow keys cycling
  // through the swatches instead of leaving the picker or navigating between cards
  const handleKeyDown = (e) => {
    const swatches = Array.from(pickerRef.current?.querySelectorAll('.color-option') || []);
    if (!swatches.length) return;
    const currentIndex = swatches.indexOf(document.activeElement);
    let nextIndex;
    if (e.key === 'Tab') nextIndex = currentIndex + (e.shiftKey ? -1 : 1);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIndex = currentIndex + 1;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIndex = currentIndex - 1;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = swatches.length - 1;
    else return;

    e.preventDefault();
    e.stopPropagation();
    swatches[(nextIndex + swatches.length) % swatches.length].focus();
  };

  const selectColor = (e, color) => {
    e.stopPropagation();
    onColorSelect(color);
    onClose();
    focusOpener(openerRef.current);
  };

  return ReactDOM.createPortal(
    <div
      className="card-color-picker"
      ref={pickerRef}
      role="group"
      aria-label="Card color"
      style={{
        top: position.top,
        left: position.left
      }}
      onClick={e => e.stopPropagation()}
      onKeyDown={handleKeyDown}
    >
      <button
        type="button"
        className={`color-option no-color ${!currentColor ? 'selected' : ''}`}
        onClick={e => selectColor(e, null)}
        title="No color"
        aria-label="No color"
        aria-pressed={!currentColor}
      >
        <X size={14} aria-hidden="true" />
      </button>
      {CARD_COLORS.map(({ value, label }) => (
        <button
          type="button"
          key={value}
          className={`color-option ${currentColor === value ? 'selected' : ''}`}
          style={{ backgroundColor: value }}
          onClick={e => selectColor(e, value)}
          title={label}
          aria-label={label}
          aria-pressed={currentColor === value}
        >
          {currentColor === value && <Check size={14} color="#fff" aria-hidden="true" />}
        </button>
      ))}
    </div>,
    document.body
  );
});

export default CardColorPicker;
