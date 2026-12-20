import { ref, remove } from 'firebase/database';
import { memo, useState, useRef, useEffect, useCallback } from 'react';
import { useDrop } from 'react-dnd';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, MoreVertical, Trash2, Plus } from 'react-feather';
import { useBoardContext } from '../context/BoardContext';
import { useNotification } from '../context/NotificationContext';
import useEmojiAutocomplete from '../hooks/useEmojiAutocomplete';
import { addCardsWithData } from '../utils/boardUtils';
import { formatCardCount } from '../utils/cardCount';
import { patchExistingNode } from '../utils/cardEdit';
import { database } from '../utils/firebase';
import { getDefaultGroupName } from '../utils/groupName';
import { parsePastedCards } from '../utils/pasteCards';
import { getVisibleVotes } from '../utils/retrospectiveModeUtils';
import { elapsedSecondsSince } from '../utils/serverTime';
import { areOthersInteractionsVisible, isGroupingAllowed, isCardCreationAllowed } from '../utils/workflowUtils';
import Card from './Card';
import CardGroup from './CardGroup';
import ColumnTimer from './ColumnTimer';
import EmojiAutocomplete from './EmojiAutocomplete';
import HeaderMenu from './HeaderMenu';

const TYPING_INDICATOR_TIMEOUT_MS = 5000;

const ColumnMenuItem = ({ icon: Icon, label, onSelect, close, danger, disabled, restoreFocus = false }) => (
  <button
    role="menuitem"
    className={`header-menu-item${danger ? ' header-menu-item-danger' : ''}`}
    disabled={disabled}
    onClick={() => {
      close(restoreFocus);
      onSelect();
    }}
  >
    <Icon size={15} aria-hidden="true" />
    <span>{label}</span>
  </button>
);

function Column({ columnId, columnData, sortByVotes, collapsed, onToggleCollapse, isFiltering, matchingCardIds, matchingGroupIds, onExpandCard, onMoveColumn, isFirstColumn, isLastColumn }) {
  const { 
    boardId, 
    moveCard, 
    user, 
    createCardGroup, 
    retrospectiveMode, 
    workflowPhase, 
    columns,
    startCardCreation,
    stopCardCreation,
    displayName,
    userColor,
    recordAction,
    discardAction,
    undo
  } = useBoardContext();
  const { showNotification } = useNotification();

  // Check if column timer has expired
  const isColumnTimerExpired = columnData.timer && (
    (columnData.timer.isRunning && columnData.timer.startedAt &&
      elapsedSecondsSince(columnData.timer.startedAt) >= columnData.timer.duration) ||
    (columnData.timer.pausedRemaining !== null && columnData.timer.pausedRemaining !== undefined &&
      columnData.timer.pausedRemaining <= 0)
  );
  const [title, setTitle] = useState(columnData.title || 'New Column');
  const [isEditing, setIsEditing] = useState(false);
  const [newCardContent, setNewCardContent] = useState('');
  const [isAddingCard, setIsAddingCard] = useState(false);
  const [splitOnSave, setSplitOnSave] = useState(false);
  const [newGroupId, setNewGroupId] = useState(null);
  const columnRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const cancelingTitleEditRef = useRef(false);
  const newCardTextareaRef = useRef(null);

  const emojiAC = useEmojiAutocomplete(newCardContent, setNewCardContent, newCardTextareaRef, { multiline: true });

  const clearNewGroupId = useCallback(() => setNewGroupId(null), []);

  // Only a multi-line paste offers to split; typed multi-line text stays one card
  const pastedCards = splitOnSave ? parsePastedCards(newCardContent) : [];
  const isSplitting = pastedCards.length > 1;

  // Update local title when columnData changes (from Firebase)
  useEffect(() => {
    if (columnData && columnData.title !== title && !isEditing) {
      setTitle(columnData.title);
    }
  }, [columnData, isEditing, title]);

  // A new edit starts with no pending cancel
  useEffect(() => {
    if (isEditing) {
      cancelingTitleEditRef.current = false;
    }
  }, [isEditing]);

  // Hide add card form when card creation is no longer allowed
  useEffect(() => {
    if (retrospectiveMode && !isCardCreationAllowed(workflowPhase, retrospectiveMode) && isAddingCard) {
      setIsAddingCard(false);
      stopCardCreation(); // Also stop tracking when form is hidden due to phase change
    }
  }, [workflowPhase, retrospectiveMode, isAddingCard, stopCardCreation, columnId]);

  // A restored draft opens with the cursor at the end
  useEffect(() => {
    const textarea = newCardTextareaRef.current;
    if (isAddingCard && textarea) {
      const end = textarea.value.length;
      textarea.setSelectionRange(end, end);
    }
  }, [isAddingCard]);

  // Clean up typing timeout on unmount
  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
    };
  }, []);

  // Set up drop target for cards
  const [{ isOver }, drop] = useDrop(() => ({
    accept: 'CARD',
    drop: (item, monitor) => {
      // Only handle the drop if it wasn't handled by a child component (like CardGroup)
      if (monitor.didDrop()) {
        return; // Child component already handled the drop
      }

      if (item.columnId !== columnId) {
        // Moving card between different columns
        Promise.resolve(moveCard(item.cardId, item.columnId, columnId))
          .catch(() => showNotification('Could not move the card. Please try again.'));
      } else if (item.groupId) {
        // Moving card from group to column (ungrouping)
        Promise.resolve(moveCard(item.cardId, item.columnId, columnId, null))
          .catch(() => showNotification('Could not move the card. Please try again.'));
      }
    },
    collect: monitor => ({
      isOver: !!monitor.isOver()
    })
  }), [columnId, moveCard, showNotification]);

  // Apply the drop ref to column content
  drop(columnRef);

  // Handle column title change
  const handleTitleChange = e => {
    setTitle(e.target.value);
  };

  // Save column title
  const saveColumnTitle = () => {
    // The blur that follows an Escape cancel must not save
    if (cancelingTitleEditRef.current) {
      cancelingTitleEditRef.current = false;
      return;
    }
    if (boardId) {
      const trimmedTitle = title.trim();
      if (!trimmedTitle) {
        setTitle(columnData.title || 'New Column');
        setIsEditing(false);
        return;
      }
      setTitle(trimmedTitle);

      const previousTitle = columnData.title;
      if (trimmedTitle === previousTitle) {
        setIsEditing(false);
        return;
      }

      // Patch only an existing column so a stale rename, undo or redo never recreates a deleted one
      const columnPath = `boards/${boardId}/columns/${columnId}`;

      patchExistingNode(columnPath, { title: trimmedTitle })
        .then(() => {
          setIsEditing(false);
          if (recordAction) {
            recordAction({
              description: 'Column renamed',
              undo: [{ type: 'patch', path: columnPath, values: { title: previousTitle ?? null } }],
              redo: [{ type: 'patch', path: columnPath, values: { title: trimmedTitle } }]
            });
          }
        })
        .catch(error => {
          console.error('Error updating column title:', error);
          showNotification('Error renaming column');
        });
    }
  };

  // Save on Enter, cancel on Escape
  const handleTitleKeyDown = e => {
    if (e.key === 'Escape') {
      e.stopPropagation();
    }
    // Enter or Escape during IME composition belongs to the IME
    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      return;
    }
    if (e.key === 'Enter') {
      saveColumnTitle();
    } else if (e.key === 'Escape') {
      cancelingTitleEditRef.current = true;
      setTitle(columnData.title || 'New Column');
      setIsEditing(false);
    }
  };

  // Delete column
  const deleteColumn = () => {
    if (boardId && window.confirm('Are you sure you want to delete this column and all its cards?')) {
      const columnPath = `boards/${boardId}/columns/${columnId}`;
      // Undo restores a running timer paused, so it can't run alongside another timer
      const { timer } = columnData;
      const restoredColumn = timer?.isRunning ? {
        ...columnData,
        timer: {
          ...timer,
          isRunning: false,
          pausedRemaining: Math.max(0, (timer.duration || 0) - (timer.startedAt ? elapsedSecondsSince(timer.startedAt) : 0)),
          startedAt: null
        }
      } : columnData;
      remove(ref(database, columnPath))
        .then(() => {
          if (recordAction) {
            recordAction({
              description: 'Column deleted',
              undo: [{ type: 'set', path: columnPath, value: restoredColumn }],
              // Redo deletes it again only while it has no cards or groups added after the undo
              redo: [{
                type: 'removeUnchangedColumn',
                path: columnPath,
                cardIds: Object.keys(columnData.cards || {}),
                groupIds: Object.keys(columnData.groups || {})
              }]
            });
          }
          showNotification('Column deleted', undo ? {
            actionLabel: 'Undo',
            onAction: undo,
            timeoutMs: 6000
          } : undefined);
        })
        .catch(error => {
          console.error('Error deleting column:', error);
          showNotification('Error deleting column');
        });
    }
  };

  // Clear any pending typing indicator timeout
  const clearTypingTimeout = () => {
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
  };

  // Show the inline card form, restoring any unsaved draft
  const showAddCardForm = () => {
    setIsAddingCard(true);
  };

  // Hide the inline card form; the draft is kept until a card is saved
  const hideAddCardForm = () => {
    setIsAddingCard(false);
    clearTypingTimeout();
    stopCardCreation();
  };

  const clearDraftAndHideForm = () => {
    setNewCardContent('');
    setSplitOnSave(false);
    hideAddCardForm();
  };

  // Handle typing in the new card textarea — trigger typing indicator
  const handleNewCardChange = (e) => {
    setNewCardContent(e.target.value);
    emojiAC.onChange();
    startCardCreation(columnId);
    clearTypingTimeout();
    typingTimeoutRef.current = setTimeout(() => {
      stopCardCreation();
      typingTimeoutRef.current = null;
    }, TYPING_INDICATOR_TIMEOUT_MS);
  };

  const handleNewCardPaste = (e) => {
    const pasted = e.clipboardData?.getData('text') || '';
    if (parsePastedCards(pasted).length > 1) {
      setSplitOnSave(true);
    }
  };

  const highlightNewCards = (cardIds) => {
    setTimeout(() => {
      cardIds.forEach((cardId, index) => {
        const newCardElement = document.querySelector(`[data-card-id="${cardId}"]`);
        if (!newCardElement) {
          return;
        }
        if (index === 0) {
          newCardElement.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        // Add a subtle fading highlight effect via CSS animation
        newCardElement.classList.add('card-highlight');
        setTimeout(() => {
          newCardElement.classList.remove('card-highlight');
        }, 2000);
      });
    }, 100);
  };

  // Add a new card inline, or one card per line for a pasted list
  const saveNewCard = ({ split = isSplitting } = {}) => {
    if (boardId && newCardContent.trim()) {
      const contents = split ? pastedCards : [newCardContent];
      // Recorded when the cards appear locally rather than when the write settles, so a delete of
      // one of them while the add is still saving (and is retried) stays later in the undo stack
      let action = null;
      const recordAdd = cards => {
        if (!recordAction) {
          return;
        }
        const columnPath = `boards/${boardId}/columns/${columnId}`;
        action = {
          description: cards.length === 1 ? 'Card added' : `${cards.length} cards added`,
          undo: cards.map(card => ({ type: 'remove', path: `${columnPath}/cards/${card.id}` })),
          // One all-or-nothing transaction that fails instead of recreating the column if someone deleted it meanwhile
          redo: [{
            type: 'setChildren',
            path: columnPath,
            children: Object.fromEntries(cards.map(card => [`cards/${card.id}`, card.data]))
          }]
        };
        recordAction(action);
      };
      addCardsWithData(boardId, columnId, contents, user, displayName, userColor, recordAdd)
        .then((cards) => {
          clearDraftAndHideForm();
          highlightNewCards(cards.map(card => card.id));
        })
        .catch(error => {
          if (action) {
            discardAction?.(action);
          }
          if (error?.message === 'Card content is required') {
            clearDraftAndHideForm();
            showNotification('Empty cards are not allowed');
          } else {
            console.error('Error adding card:', error);
            showNotification('Error adding card');
          }
        });
    } else {
      // Don't add empty cards
      clearDraftAndHideForm();
      showNotification('Empty cards are not allowed');
    }
  };

  // Handle key press for new card
  const handleNewCardKeyPress = e => {
    // Let emoji autocomplete handle keys first when open
    if (emojiAC.isOpen) {
      emojiAC.onKeyDown(e);
      if (e.defaultPrevented) return;
    }
    // Enter or Escape during IME composition belongs to the IME
    if ((e.key === 'Enter' || e.key === 'Escape') && (e.nativeEvent?.isComposing || e.keyCode === 229)) {
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      saveNewCard();
    } else if (e.key === 'Escape') {
      hideAddCardForm();
    }
  };

  // Until Discuss, sort by the votes this user can see so the order doesn't reveal others' votes
  const hideOthersInteractions = retrospectiveMode && !areOthersInteractionsVisible(workflowPhase, retrospectiveMode);
  const visibleVotes = item => getVisibleVotes(item, user?.uid, hideOthersInteractions);
  // Equal votes fall back to the unsorted order (newest first), so ties don't depend on key order
  const byVisibleVotes = (a, b) => (visibleVotes(b) - visibleVotes(a)) || ((b.created || 0) - (a.created || 0));

  // Sort cards by votes or creation time - only ungrouped cards
  const sortedCards = () => {
    if (!columnData.cards) {
      return [];
    }

    const cardsArray = Object.entries(columnData.cards)
      .filter(([_id, data]) => !data.groupId) // Only include cards not in groups
      .map(([id, data]) => ({
        id,
        ...data
      }));

    if (sortByVotes) {
      return cardsArray.sort(byVisibleVotes);
    } else {
      // Sort by creation time - newest first (reverse chronological order)
      return cardsArray.sort((a, b) => (b.created || 0) - (a.created || 0));
    }
  };

  // Sort groups by votes or creation time
  const sortedGroups = () => {
    if (!columnData.groups) {
      return [];
    }

    const groupsArray = Object.entries(columnData.groups).map(([id, data]) => ({ id, ...data }));

    if (sortByVotes) {
      return groupsArray.sort(byVisibleVotes);
    } else {
      // Sort by creation time - newest first (reverse chronological order)
      return groupsArray.sort((a, b) => (b.created || 0) - (a.created || 0));
    }
  };

  // Combine and sort all items (groups and cards) when sorting by votes
  const getSortedItems = () => {
    const cards = sortedCards().map(card => ({ type: 'card', data: card }));
    const groups = sortedGroups().map(group => ({ type: 'group', data: group }));

    if (sortByVotes) {
      // Combine all items and sort by votes
      return [...cards, ...groups].sort((a, b) => byVisibleVotes(a.data, b.data));
    } else {
      // Sort by creation time - newest first, with groups and cards intermixed
      const allItems = [...groups, ...cards];
      return allItems.sort((a, b) => (b.data.created || 0) - (a.data.created || 0));
    }
  };

  // Handle creating a group when a card is dropped onto another card after "Reveal All Cards" is clicked
  // Handle creating a group when a card is dropped onto another card during grouping phase
  const handleCardDropOnCard = (draggedCardId, targetCardId) => {
    if (!isGroupingAllowed(workflowPhase, retrospectiveMode)) {
      return;
    } // Only allow grouping during GROUPING phase
    if (draggedCardId === targetCardId) {
      return;
    } // Can't group with itself

    // Find which column the dragged card belongs to
    let draggedCardColumn = null;
    Object.keys(columns || {}).forEach(colId => {
      if (columns[colId].cards && columns[colId].cards[draggedCardId]) {
        draggedCardColumn = colId;
      }
    });

    if (!draggedCardColumn) {
      showNotification('Error: Could not find dragged card');
      return;
    }

    // Create the group right away, named after the target card; the creator can rename it inline
    const targetCard = columnData.cards?.[targetCardId];
    const groupName = getDefaultGroupName(targetCard?.content);
    const targetCreatedTime = targetCard?.created;

    if (draggedCardColumn === columnId) {
      setNewGroupId(createCardGroup(columnId, [draggedCardId, targetCardId], groupName, targetCreatedTime));
    } else {
      moveCard(draggedCardId, draggedCardColumn, columnId, null)
        .then(() => {
          setNewGroupId(createCardGroup(columnId, [draggedCardId, targetCardId], groupName, targetCreatedTime));
        })
        .catch(() => {
          showNotification('Error creating group across columns');
        });
    }
  };

  // Count total cards in this column (including grouped cards)
  const getCardCount = () => {
    const cardCount = columnData.cards ? Object.keys(columnData.cards).length : 0;
    return cardCount;
  };

  // Collapsed column view
  if (collapsed) {
    return (
      <div
        className="column collapsed"
        onClick={() => onToggleCollapse(columnId)}
        role="button"
        tabIndex={0}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggleCollapse(columnId); } }}
        aria-label={`Expand ${title} column (${formatCardCount(getCardCount())})`}
        title={`${title} — ${formatCardCount(getCardCount())}. Click to expand.`}
      >
        <div className="column-header">
          <span className="collapsed-card-count">{getCardCount()}</span>
          <div className="collapsed-title-wrapper">
            <span className="collapsed-title">{title}</span>
          </div>
          <button
            className="collapse-toggle"
            aria-label={`Expand ${title} column`}
            onClick={e => { e.stopPropagation(); onToggleCollapse(columnId); }}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={columnRef}
      className={`column${isColumnTimerExpired ? ' column-timer-expired' : ''}${isOver ? ' drag-over' : ''}`}
    >
      <div className="column-header">
        {isEditing ? (
          <input
            type="text"
            value={title}
            onChange={handleTitleChange}
            onBlur={saveColumnTitle}
            onKeyDown={handleTitleKeyDown}
            className="column-title-input"
            autoFocus
            aria-label="Column title"
          />
        ) : (
          <h2
            className="column-title"
            onClick={() => setIsEditing(true)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setIsEditing(true); } }}
            role="button"
            tabIndex={0}
            title="Click to edit column title"
            aria-label={`Edit column title: ${title} (${formatCardCount(getCardCount())})`}
          >
            {title}
            <span className="column-card-count">{getCardCount()}</span>
          </h2>
        )}
        <div className="column-actions">
          <ColumnTimer columnId={columnId} timerData={columnData.timer} defaultTimerSeconds={columnData.defaultTimerSeconds} />
          <HeaderMenu
            className="column-actions-menu"
            buttonClassName="icon-button column-actions-btn"
            label={`${title} column actions`}
            title="Column actions"
            buttonContent={<MoreVertical size={16} aria-hidden="true" />}
          >
            {(close) => (
              <>
                {onMoveColumn && (
                  <>
                    <ColumnMenuItem icon={ArrowLeft} label="Move left" disabled={isFirstColumn} onSelect={() => onMoveColumn(columnId, 'left')} close={close} restoreFocus />
                    <ColumnMenuItem icon={ArrowRight} label="Move right" disabled={isLastColumn} onSelect={() => onMoveColumn(columnId, 'right')} close={close} restoreFocus />
                    <div className="header-menu-separator" role="separator" />
                  </>
                )}
                <ColumnMenuItem icon={ChevronLeft} label="Collapse column" onSelect={() => onToggleCollapse(columnId)} close={close} />
                {isCardCreationAllowed(workflowPhase, retrospectiveMode) && (
                  <>
                    <div className="header-menu-separator" role="separator" />
                    <ColumnMenuItem icon={Trash2} label="Delete column" onSelect={deleteColumn} close={close} danger restoreFocus />
                  </>
                )}
              </>
            )}
          </HeaderMenu>
        </div>
      </div>
      <div className="column-content">
        {/* Render card groups and individual cards in sorted order */}
        {getSortedItems().map(item => {
          if (item.type === 'group') {
            return (
              <CardGroup
                key={item.data.id}
                groupId={item.data.id}
                groupData={item.data}
                columnId={columnId}
                columnData={columnData}
                sortByVotes={sortByVotes}
                dimmed={isFiltering && matchingGroupIds && !matchingGroupIds.has(item.data.id)}
                isFiltering={isFiltering}
                matchingCardIds={matchingCardIds}
                onExpandCard={onExpandCard}
                autoEditName={item.data.id === newGroupId}
                onAutoEditName={clearNewGroupId}
              />
            );
          } else {
            return (
              <Card
                key={item.data.id}
                cardId={item.data.id}
                cardData={item.data}
                columnId={columnId}
                onCardDropOnCard={handleCardDropOnCard}
                dimmed={isFiltering && matchingCardIds && !matchingCardIds.has(item.data.id)}
                onExpandCard={onExpandCard}
              />
            );
          }
        })}
      </div>

      {/* Add Card button / inline form — outside scrollable area so it's always visible */}
      {isAddingCard ? (
        <div className="inline-card-form">
          <textarea
            ref={newCardTextareaRef}
            {...emojiAC.inputAriaProps}
            placeholder="Enter card content..."
            value={newCardContent}
            onChange={handleNewCardChange}
            onKeyDown={handleNewCardKeyPress}
            onPaste={handleNewCardPaste}
            className="inline-card-textarea"
            autoFocus
            aria-label="Card content"
          />
          <EmojiAutocomplete
            loading={emojiAC.loading}
            error={emojiAC.error}
            suggestions={emojiAC.suggestions}
            selectedIndex={emojiAC.selectedIndex}
            onSelect={emojiAC.onSelect}
            inputRef={newCardTextareaRef}
            listboxId={emojiAC.listboxId}
            getOptionId={emojiAC.getOptionId}
            announcement={emojiAC.announcement}
          />
          <div className="inline-card-actions">
            <button className="btn secondary-btn" onClick={hideAddCardForm}>Cancel</button>
            {isSplitting && (
              <button className="btn secondary-btn" onClick={() => saveNewCard({ split: false })}>Add as 1</button>
            )}
            <button className="btn primary-btn" onClick={() => saveNewCard()}>
              {isSplitting ? `Add ${pastedCards.length} cards` : 'Add'}
            </button>
          </div>
        </div>
      ) : (
        isCardCreationAllowed(workflowPhase, retrospectiveMode) && (
          <button className="add-card" onClick={showAddCardForm}>
            <Plus size={16} />
            Add Card
          </button>
        )
      )}
    </div>
  );
}

export default memo(Column);
