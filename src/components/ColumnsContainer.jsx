import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'react-feather';
import { useBoardContext } from '../context/BoardContext';
import { useNotification } from '../context/NotificationContext';
import { moveColumn } from '../utils/boardUtils';
import { sortColumnEntries } from '../utils/columnOrder';
import { WORKFLOW_PHASES } from '../utils/workflowUtils';
import Column from './Column';

const STORAGE_KEY_PREFIX = 'kanbanish-collapsed-';

/**
 * Renders the board columns grid with an optional "Add Column" button.
 * Columns are sorted by the board's `columnOrder`, then their optional `order`, then their ID prefix (a_, b_, c_).
 * Manages per-column collapsed state, persisted to localStorage per board.
 *
 * @param {Object} props
 * @param {Object} props.columns - Column data keyed by column ID
 * @param {boolean} props.sortByVotes - Whether cards within columns are sorted by votes
 * @param {Function} props.addNewColumn - Callback to add a new column
 */
const ColumnsContainer = ({ columns, sortByVotes, addNewColumn, isFiltering, matchingCardIds, matchingGroupIds, onExpandCard }) => {
  const { retrospectiveMode, workflowPhase, boardId, columnOrder, recordAction } = useBoardContext();
  const { showNotification } = useNotification();
  const [moveAnnouncement, setMoveAnnouncement] = useState({ text: '', id: 0 });

  // Load collapsed columns from localStorage
  const [collapsedColumns, setCollapsedColumns] = useState(() => {
    if (!boardId) return new Set();
    try {
      const stored = localStorage.getItem(STORAGE_KEY_PREFIX + boardId);
      return stored ? new Set(JSON.parse(stored)) : new Set();
    } catch {
      return new Set();
    }
  });

  // Persist collapsed state to localStorage whenever it changes
  useEffect(() => {
    if (!boardId) return;
    try {
      localStorage.setItem(
        STORAGE_KEY_PREFIX + boardId,
        JSON.stringify([...collapsedColumns])
      );
    } catch {
      // localStorage full or unavailable — silently ignore
    }
  }, [collapsedColumns, boardId]);

  const toggleCollapse = useCallback((columnId) => {
    setCollapsedColumns(prev => {
      const next = new Set(prev);
      if (next.has(columnId)) {
        next.delete(columnId);
      } else {
        next.add(columnId);
      }
      return next;
    });
  }, []);

  const handleMoveColumn = useCallback((columnId, direction) => {
    const title = columns?.[columnId]?.title?.trim() || 'Column';
    // Full rank map of the order shown before the move, so undo restores it
    // even on boards that had no columnOrder yet
    const previousOrder = Object.fromEntries(
      sortColumnEntries(columns, columnOrder).map(([id], rank) => [id, rank])
    );
    const path = `boards/${boardId}`;
    moveColumn(boardId, columnId, direction).then(orders => {
      recordAction?.({
        description: 'Column moved',
        undo: [{ type: 'setChildren', path, children: { columnOrder: previousOrder } }],
        redo: [{ type: 'setChildren', path, children: { columnOrder: orders } }]
      });
      if (orders?.[columnId] !== undefined) {
        const text = `${title} moved to position ${orders[columnId] + 1} of ${Object.keys(orders).length}`;
        // Bumping the key replaces the text node, so a repeated message is announced again
        setMoveAnnouncement(prev => ({ text, id: prev.id + 1 }));
      }
    }, () => {
      showNotification('Could not move the column. Please try again.');
    });
  }, [boardId, columns, columnOrder, recordAction, showNotification]);

  const sortedColumns = sortColumnEntries(columns, columnOrder);

  // Hide add column button during reveal phases when board structure should be stable
  const shouldShowAddColumn = !retrospectiveMode || workflowPhase === WORKFLOW_PHASES.CREATION;

  return (
    <div className="board-container">
      <span className="visually-hidden" role="status" aria-live="polite" aria-atomic="true" data-testid="move-announcement">{moveAnnouncement.text && <span key={moveAnnouncement.id}>{moveAnnouncement.text}</span>}</span>
      <div id="board" className="board">
        {/* Render columns in sorted order */}
        {sortedColumns.map(([columnId, columnData], index) => (
          <Column
            key={columnId}
            columnId={columnId}
            columnData={columnData}
            sortByVotes={sortByVotes}
            collapsed={collapsedColumns.has(columnId)}
            onToggleCollapse={toggleCollapse}
            isFiltering={isFiltering}
            matchingCardIds={matchingCardIds}
            matchingGroupIds={matchingGroupIds}
            onExpandCard={onExpandCard}
            onMoveColumn={shouldShowAddColumn ? handleMoveColumn : undefined}
            isFirstColumn={index === 0}
            isLastColumn={index === sortedColumns.length - 1}
          />
        ))}
        {/* Add column button - hidden during interaction/results phases */}
        {shouldShowAddColumn && (
          <div className="add-column-container">
            <button id="add-column" className="add-column" onClick={addNewColumn}>
              <Plus size={16} />
              Add Column
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default ColumnsContainer;
