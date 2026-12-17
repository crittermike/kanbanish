import { useEffect, useMemo, useRef, useState } from 'react';
import { Layers } from 'react-feather';
import { useFocusTrap } from '../../hooks/useFocusTrap';

/**
 * Modal shown before starting the next board in a series. Lets the user pick
 * columns whose cards are copied to the new board (none by default).
 *
 * @param {Object} props
 * @param {boolean} props.isOpen - Whether the modal is open
 * @param {Function} props.onClose - Close handler
 * @param {Object} props.columns - The current board's columns map
 * @param {Function} props.onStart - async (copyColumnIds) => boolean; resolves true when started
 */
const StartNextBoardModal = ({ isOpen, onClose, columns, onStart }) => {
  const modalRef = useRef(null);
  const [selected, setSelected] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  useFocusTrap(modalRef, isOpen, { onClose });

  useEffect(() => {
    if (isOpen) setSelected([]);
  }, [isOpen]);

  const orderedColumns = useMemo(
    () => Object.entries(columns || {}).sort(([a], [b]) => a.localeCompare(b)),
    [columns]
  );

  if (!isOpen) return null;

  const toggleColumn = (columnId) => {
    setSelected(current => (current.includes(columnId)
      ? current.filter(id => id !== columnId)
      : [...current, columnId]));
  };

  const handleStart = async () => {
    setSubmitting(true);
    try {
      if (await onStart(selected)) onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose} role="presentation">
      <div
        className="modal-container start-next-modal"
        ref={modalRef}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="start-next-title"
      >
        <div className="modal-header">
          <h2 id="start-next-title">Start next board</h2>
          <button className="close-button" onClick={onClose} aria-label="Close">
            &times;
          </button>
        </div>

        <div className="modal-body">
          <p className="link-previous-help">
            The next board gets the same columns and settings. Its columns start empty unless
            you copy cards into them — copies keep their text, color, labels and description,
            with no votes, reactions, comments or groups.
          </p>
          {orderedColumns.length > 0 && (
            <fieldset className="start-next-columns">
              <legend className="link-previous-label">Copy cards</legend>
              {orderedColumns.map(([columnId, column]) => (
                <label key={columnId} className="start-next-column">
                  <input
                    type="checkbox"
                    checked={selected.includes(columnId)}
                    onChange={() => toggleColumn(columnId)}
                  />
                  <span>Copy cards from {column?.title || 'Untitled column'}</span>
                </label>
              ))}
            </fieldset>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn secondary-btn" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button className="btn primary-btn" onClick={handleStart} disabled={submitting}>
            <Layers size={16} aria-hidden="true" /> Start
          </button>
        </div>
      </div>
    </div>
  );
};

export default StartNextBoardModal;
