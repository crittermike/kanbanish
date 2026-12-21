import { useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight } from 'react-feather';
import { useBoardContext } from '../context/BoardContext';
import { useNotification } from '../context/NotificationContext';
import { addCardsWithData } from '../utils/boardUtils';
import { sortColumnEntries } from '../utils/columnOrder';
import { WORKFLOW_PHASES } from '../utils/workflowUtils';
import Card from './Card';
import CardGroup from './CardGroup';

const isTypingTarget = target => {
  if (!target) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
};

const getItemLabel = item => {
  const text = item.type === 'group'
    ? (item.data?.name || 'Unnamed Group')
    : (item.data?.content || 'Untitled card');
  return String(text).replace(/\s+/g, ' ').trim();
};

const ActionItemInput = ({ columnId, columnTitle, onCardsAdded }) => {
  const { boardId, user, displayName, userColor, recordAction, discardAction } = useBoardContext();
  const { showNotification } = useNotification();
  const [text, setText] = useState('');

  const save = () => {
    if (!boardId || !text.trim()) {
      return;
    }
    const submitted = text;
    let action = null;
    // Same "Card added" history as adding a card in the column itself
    const recordAdd = cards => {
      onCardsAdded?.(cards);
      if (!recordAction) {
        return;
      }
      const columnPath = `boards/${boardId}/columns/${columnId}`;
      action = {
        description: 'Card added',
        undo: cards.map(card => ({ type: 'remove', path: `${columnPath}/cards/${card.id}` })),
        redo: [{
          type: 'setChildren',
          path: columnPath,
          children: Object.fromEntries(cards.map(card => [`cards/${card.id}`, card.data]))
        }]
      };
      recordAction(action);
    };
    setText('');
    addCardsWithData(boardId, columnId, [submitted], user, displayName, userColor, recordAdd)
      .catch(error => {
        if (action) {
          discardAction?.(action);
        }
        console.error('Error adding card:', error);
        // Keep the failed text, next to anything typed (or restored by another failed save) meanwhile
        setText(current => (current.trim() ? `${submitted} ${current}` : submitted));
        showNotification('Error adding card');
      });
  };

  const handleKeyDown = e => {
    if (e.key !== 'Enter' || e.nativeEvent?.isComposing || e.keyCode === 229) {
      return;
    }
    e.preventDefault();
    save();
  };

  const placeholder = `Add an action item to ${columnTitle || 'Untitled'}…`;

  return (
    <div className="results-action-item">
      <input
        type="text"
        className="results-action-item-input"
        value={text}
        onChange={e => setText(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        aria-label={placeholder}
      />
    </div>
  );
};

const ResultsJumpList = ({ items, currentIndex, discussedItems = {}, onSelect }) => {
  const [isOpen, setIsOpen] = useState(false);
  const wrapperRef = useRef(null);
  const toggleRef = useRef(null);
  const itemRefs = useRef([]);
  const focusTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(focusTimerRef.current), []);

  const close = (returnFocus = true) => {
    setIsOpen(false);
    if (returnFocus) {
      toggleRef.current?.focus();
    }
  };

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    itemRefs.current[currentIndex]?.focus();

    const handlePointerDown = e => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        const hadFocus = wrapperRef.current.contains(document.activeElement);
        setIsOpen(false);
        if (hadFocus) {
          // Clicking non-focusable background would otherwise drop focus on the document
          focusTimerRef.current = setTimeout(() => {
            const active = document.activeElement;
            if (!active || active === document.body || !active.isConnected) {
              toggleRef.current?.focus();
            }
          }, 0);
        }
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
    // Only move focus when the list opens, not when the shared index changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const focusItem = index => {
    const clamped = Math.max(0, Math.min(items.length - 1, index));
    itemRefs.current[clamped]?.focus();
  };

  const handleKeyDown = e => {
    if (!isOpen) {
      return;
    }
    const focusedIndex = itemRefs.current.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusItem(focusedIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusItem(focusedIndex - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusItem(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusItem(items.length - 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      // Keep the list in charge of the keyboard while it is open
      e.preventDefault();
    }
  };

  // Tabbing out of the counter and list dismisses it, so it never lingers without keyboard control
  const handleBlur = e => {
    if (isOpen && e.relatedTarget && !wrapperRef.current?.contains(e.relatedTarget)) {
      setIsOpen(false);
    }
  };

  // The current item counts as discussed even before its shared mark arrives
  const isDiscussed = (item, index) => index === currentIndex || !!discussedItems[item.id];
  const discussedCount = items.filter(isDiscussed).length;
  const progressText = `${discussedCount} of ${items.length} discussed`;

  const handleSelect = index => {
    onSelect(index);
    close();
  };

  return (
    <div
      className="results-jump"
      ref={wrapperRef}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
    >
      <button
        ref={toggleRef}
        type="button"
        className="results-counter results-counter-btn"
        aria-expanded={isOpen}
        aria-controls="results-jump-list"
        aria-label={`Item ${currentIndex + 1} of ${items.length}, ${progressText}. Show all items`}
        title="Show all items (Home / End jump to first / last)"
        onClick={() => (isOpen ? close() : setIsOpen(true))}
      >
        <span className="current-position">{currentIndex + 1}</span>
        <span className="divider"> / </span>
        <span className="total-count">{items.length}</span>
        <span className="results-discussed-count" aria-hidden="true">{progressText}</span>
      </button>

      {isOpen && (
        <ol
          id="results-jump-list"
          className="results-jump-list"
          aria-label="Discussion items"
        >
          {items.map((item, index) => {
            const label = getItemLabel(item);
            const isCurrent = index === currentIndex;
            const discussed = isDiscussed(item, index);
            const className = [
              'results-jump-item',
              isCurrent && 'current',
              discussed && !isCurrent && 'discussed'
            ].filter(Boolean).join(' ');
            return (
              <li key={`${item.type}-${item.id}`}>
                <button
                  ref={el => { itemRefs.current[index] = el; }}
                  type="button"
                  className={className}
                  aria-current={isCurrent ? 'true' : undefined}
                  title={label}
                  onClick={() => handleSelect(index)}
                >
                  <span className="results-jump-index">{index + 1}</span>
                  <span className="results-jump-votes">
                    {item.votes} {Math.abs(item.votes) === 1 ? 'vote' : 'votes'}
                  </span>
                  <span className="results-jump-label">
                    {item.type === 'group' && <span className="results-jump-kind">Group: </span>}
                    {label}
                    {discussed && <span className="visually-hidden">, discussed</span>}
                  </span>
                  {discussed && (
                    <Check
                      className={isCurrent ? 'results-jump-current-icon' : 'results-jump-discussed-icon'}
                      size={14}
                      aria-hidden="true"
                    />
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};

const ResultsView = ({ onExpandCard = null }) => {
  const {
    workflowPhase,
    resultsViewIndex,
    navigateResults,
    goToResult,
    getSortedItemsForResults,
    columns,
    discussedItems,
    markItemDiscussed,
    flowStartedAt,
    columnOrder
  } = useBoardContext();
  // Marks this client already tried to write, so a rejected write is not retried in a loop
  const attemptedMarksRef = useRef(new Set());
  // An added action item joins the sorted list and can shift the item under discussion,
  // so that item stays current until the shared index is moved to its new position
  const [keptItem, setKeptItem] = useState(null);

  const isResults = workflowPhase === WORKFLOW_PHASES.RESULTS;
  const resultItems = isResults ? getSortedItemsForResults() : [];
  const sharedIndex = Math.max(0, Math.min(resultsViewIndex, resultItems.length - 1));
  const keptIndex = keptItem && resultsViewIndex === keptItem.fromIndex
    ? resultItems.findIndex(item => item.id === keptItem.itemId)
    : -1;
  const shownIndex = keptIndex >= 0 ? keptIndex : sharedIndex;
  const currentItemId = resultItems.length ? resultItems[shownIndex].id : null;
  const keptCardsShown = !!keptItem && keptItem.cardIds.every(cardId => resultItems.some(item => item.id === cardId));

  useEffect(() => {
    if (!keptItem) {
      return;
    }
    if (keptIndex < 0) {
      // Someone navigated meanwhile, or the item is gone
      setKeptItem(null);
    } else if (keptIndex !== sharedIndex) {
      goToResult(keptIndex);
    } else if (keptCardsShown) {
      setKeptItem(null);
    }
  }, [keptItem, keptIndex, sharedIndex, keptCardsShown, goToResult]);
  const currentAlreadyDiscussed = !!(currentItemId && discussedItems?.[currentItemId]);

  // Whoever sees an item as current records it, so the mark is shared with the whole board
  useEffect(() => {
    if (!currentItemId || currentAlreadyDiscussed || !markItemDiscussed) {
      return;
    }
    const attemptKey = `${flowStartedAt ?? ''}:${currentItemId}`;
    if (attemptedMarksRef.current.has(attemptKey)) {
      return;
    }
    attemptedMarksRef.current.add(attemptKey);
    markItemDiscussed(currentItemId);
  }, [currentItemId, currentAlreadyDiscussed, markItemDiscussed, flowStartedAt]);

  useEffect(() => {
    if (workflowPhase !== WORKFLOW_PHASES.RESULTS) {
      return undefined;
    }

    const handleKeyDown = e => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || isTypingTarget(e.target)) {
        return;
      }
      if (document.querySelector('[aria-modal="true"]')) {
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        navigateResults('next');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        navigateResults('prev');
      } else if (e.key === 'Home') {
        e.preventDefault();
        goToResult(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        goToResult(getSortedItemsForResults().length - 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [workflowPhase, navigateResults, goToResult, getSortedItemsForResults]);

  if (workflowPhase !== WORKFLOW_PHASES.RESULTS) {
    return null;
  }

  const sortedItems = resultItems;
  const totalItems = sortedItems.length;
  // The shared index can outlive a shrinking item list; show the last item instead of getting stuck
  const currentIndex = shownIndex;
  const currentItem = sortedItems[currentIndex];

  if (totalItems === 0) {
    return (
      <div className="results-view">
        <div className="no-results">
          <p>No cards or groups to display in results.</p>
        </div>
      </div>
    );
  }

  if (!currentItem) {
    return (
      <div className="results-view">
        <div className="no-results">
          <p>Invalid result index.</p>
        </div>
      </div>
    );
  }

  const columnData = columns[currentItem.columnId];
  const reviewCardList = sortedItems.flatMap(item => {
    if (item.type === 'card') {
      return [{ cardId: item.id, columnId: item.columnId }];
    }

    return (item.data.cardIds || [])
      .filter(cardId => columns[item.columnId]?.cards?.[cardId])
      .map(cardId => ({ cardId, columnId: item.columnId }));
  });

  const handleExpandResultCard = (nextCardId, nextColumnId) => {
    if (!onExpandCard) {
      return;
    }

    onExpandCard(nextCardId, nextColumnId, {
      cardList: reviewCardList,
      contextLabel: 'Discuss'
    });
  };

  const actionColumn = sortColumnEntries(columns, columnOrder)
    .find(([, column]) => /action/i.test(column?.title || ''));

  const atFirst = currentIndex === 0;
  const atLast = currentIndex === totalItems - 1;

  return (
    <div className="results-view">
      <div className="results-navigation">
        {/* aria-disabled, not disabled, so keyboard focus stays on the button at the ends */}
        <button
          className="btn navigation-btn"
          onClick={() => !atFirst && navigateResults('prev')}
          aria-disabled={atFirst}
          title="Previous result (←)"
        >
          <ChevronLeft size={20} />
          Previous
        </button>

        <ResultsJumpList
          items={sortedItems}
          currentIndex={currentIndex}
          discussedItems={discussedItems || {}}
          onSelect={goToResult}
        />

        <button
          className="btn navigation-btn"
          onClick={() => !atLast && navigateResults('next')}
          aria-disabled={atLast}
          title="Next result (→)"
        >
          Next
          <ChevronRight size={20} />
        </button>
      </div>

      {currentItem.type === 'group' ? (
        <CardGroup
          key={currentItem.id}
          groupId={currentItem.id}
          groupData={currentItem.data}
          columnId={currentItem.columnId}
          columnData={columnData}
          sortByVotes={true}
          onExpandCard={handleExpandResultCard}
        />
      ) : (
        <Card
          key={currentItem.id}
          cardId={currentItem.id}
          cardData={currentItem.data}
          columnId={currentItem.columnId}
          onExpandCard={handleExpandResultCard}
        />
      )}

      {actionColumn && (
        <ActionItemInput
          key={actionColumn[0]}
          columnId={actionColumn[0]}
          columnTitle={actionColumn[1].title}
          onCardsAdded={cards => setKeptItem({
            itemId: currentItem.id,
            fromIndex: resultsViewIndex,
            cardIds: cards.map(card => card.id)
          })}
        />
      )}
    </div>
  );
};

export default ResultsView;
