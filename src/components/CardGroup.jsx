import { memo, useEffect, useState, useRef } from 'react';
import { useDrop } from 'react-dnd';
import { ChevronDown, ChevronRight, Layers, Edit2, MessageSquare } from 'react-feather';
import { useBoardContext } from '../context/BoardContext';
import { useNotification } from '../context/NotificationContext';
import { useGroupOperations } from '../hooks/useGroupOperations';
import { getStoredGroupExpanded, storeGroupExpanded } from '../utils/groupCollapse';
import {
  filterVisibleInteractionData,
  getDisabledReason,
  getVisibleVotes
} from '../utils/retrospectiveModeUtils';
import {
  areCommentsAllowed,
  areInteractionsVisible,
  areOthersInteractionsVisible,
  areInteractionsAllowed,
  areReactionsAllowed,
  areReactionsVisible,
  areReviewToolsVisible,
  isGroupingAllowed,
  shouldObfuscateCards
} from '../utils/workflowUtils';
import Card from './Card';
import CardHoverActions from './CardHoverActions';
import CardReactions from './CardReactions';
import Comments from './Comments';
import MarkdownContent from './MarkdownContent';
import VotingControls from './VotingControls';

/**
 * CardGroup component renders a group of cards with expand/collapse functionality
 */
function CardGroup({
  groupId,
  groupData,
  columnId,
  columnData,
  sortByVotes,
  dimmed = false,
  isFiltering = false,
  matchingCardIds = null,
  onExpandCard = null,
  autoEditName = false,
  onAutoEditName = null
}) {
  const {
    boardId,
    user,
    moveCard,
    ungroupCards,
    updateGroupName,
    votingEnabled,
    downvotingEnabled,
    multipleVotesAllowed,
    votesPerUser,
    getUserVoteCount,
    upvoteGroup,
    downvoteGroup,
    retrospectiveMode,
    workflowPhase,
    presenceData,
    displayName,
    userColor,
    recordAction,
    undo
  } = useBoardContext();
  const { showNotification } = useNotification();

  // Initialize group operations hook
  const groupOperations = useGroupOperations({
    boardId,
    columnId,
    groupId,
    groupData,
    user,
    retrospectiveMode,
    workflowPhase,
    displayName,
    userColor,
    recordAction,
    undo
  });

  const [isExpanded, setIsExpanded] = useState(
    () => getStoredGroupExpanded(boardId, groupId, groupData.expanded !== false)
  );
  const toggleExpanded = () => {
    const next = !isExpanded;
    setIsExpanded(next);
    storeGroupExpanded(boardId, groupId, next);
  };
  const [isEditingName, setIsEditingName] = useState(autoEditName);
  const [editedName, setEditedName] = useState(groupData.name || 'Unnamed Group');
  const groupRef = useRef(null);

  // A freshly created group opens its name for editing once; tell the parent so it isn't reopened on remount
  useEffect(() => {
    if (autoEditName) {
      setIsEditingName(true);
      setEditedName(groupData.name || 'Unnamed Group');
      onAutoEditName?.();
    }
  }, [autoEditName, groupData.name, onAutoEditName]);

  // When retrospective mode is enabled, hide others' interactions based on workflow phase
  const shouldHideOthersInteractions = retrospectiveMode && !areOthersInteractionsVisible(workflowPhase, retrospectiveMode);

  // Create filtered group data for display
  const displayGroupData = filterVisibleInteractionData(groupData, user?.uid, shouldHideOthersInteractions);
  const disabledReason = getDisabledReason(retrospectiveMode, workflowPhase);
  const votingDisabled = !areInteractionsAllowed(workflowPhase, retrospectiveMode);
  const reactionsVisible = areReactionsVisible(workflowPhase, retrospectiveMode);
  const reactionsDisabled = !areReactionsAllowed(workflowPhase, retrospectiveMode);
  const reactionDisabledReason = reactionsDisabled ? 'cards-not-revealed' : null;
  const commentsVisible = areReviewToolsVisible(workflowPhase, retrospectiveMode);
  const commentsAllowed = areCommentsAllowed(workflowPhase, retrospectiveMode);
  const canUngroup = areInteractionsAllowed(workflowPhase, retrospectiveMode);
  const votesVisible = votingEnabled && areInteractionsVisible(workflowPhase, retrospectiveMode);
  const userVotes = (user?.uid && groupData.voters?.[user.uid]) || 0;
  const voteLimitReached = votesVisible && votesPerUser > 0 && !!user?.uid &&
    getUserVoteCount(user.uid) >= votesPerUser && (multipleVotesAllowed || userVotes === 0);
  const commentCount = Object.keys(displayGroupData.comments || {}).length;

  // Set up drop target for cards to be added to this group
  const [{ isOver }, drop] = useDrop(() => ({
    accept: 'CARD',
    drop: item => {
      // Allow dropping cards from any column, as long as the card is not already in this group
      if (!groupData.cardIds?.includes(item.cardId) && item.groupId !== groupId) {
        Promise.resolve(moveCard(item.cardId, item.columnId, columnId, groupId))
          .catch(() => showNotification('Could not move the card. Please try again.'));
        return { handled: true }; // Signal that this drop was handled
      }
    },
    collect: monitor => ({
      isOver: !!monitor.isOver()
    })
  }), [columnId, groupId, groupData.cardIds, moveCard, showNotification]);

  // Apply the drop ref to group element
  drop(groupRef);

  // Voting handlers
  const handleUpvoteGroup = e => {
    e.stopPropagation();
    upvoteGroup(columnId, groupId, groupData.votes || 0);
  };

  const handleDownvoteGroup = e => {
    e.stopPropagation();
    downvoteGroup(columnId, groupId, groupData.votes || 0);
  };

  // Sort cards within the group
  const sortedCards = () => {
    if (!groupData.cardIds || !columnData.cards) {
      return [];
    }

    // Get actual card data from column for cards in this group
    const cardsArray = groupData.cardIds
      .map(cardId => {
        const cardData = columnData.cards[cardId];
        return cardData ? { id: cardId, ...cardData } : null;
      })
      .filter(Boolean); // Remove null entries

    if (sortByVotes) {
      // Equal votes fall back to the unsorted order (oldest first)
      return cardsArray.sort((a, b) =>
        (getVisibleVotes(b, user?.uid, shouldHideOthersInteractions) - getVisibleVotes(a, user?.uid, shouldHideOthersInteractions)) ||
        ((a.created || 0) - (b.created || 0))
      );
    } else {
      return cardsArray.sort((a, b) => (a.created || 0) - (b.created || 0));
    }
  };

  // Handle group name editing
  const handleNameChange = e => {
    setEditedName(e.target.value);
  };

  const saveGroupName = () => {
    if (!editedName.trim()) {
      setEditedName(groupData.name || 'Unnamed Group');
      setIsEditingName(false);
      return;
    }
    if (boardId) {
      updateGroupName(columnId, groupId, editedName.trim());
      setIsEditingName(false);
    }
  };

  const handleKeyPress = e => {
    // Keep typing (e.g. spaces) from toggling the header's expand/collapse
    e.stopPropagation();
    // Enter or Escape during IME composition belongs to the IME
    if ((e.key === 'Enter' || e.key === 'Escape') && (e.nativeEvent?.isComposing || e.keyCode === 229)) {
      return;
    }
    if (e.key === 'Enter') {
      saveGroupName();
    } else if (e.key === 'Escape') {
      setIsEditingName(false);
      setEditedName(groupData.name || 'Unnamed Group');
    }
  };

  // Handle ungrouping
  const handleUngroup = () => {
    if (window.confirm('Are you sure you want to ungroup these cards?')) {
      ungroupCards(columnId, groupId);
    }
  };

  // Count only cards that still exist: a deleted card's ID stays in cardIds so Undo can restore it
  const groupCards = sortedCards();
  const cardCount = groupCards.length;

  return (
    <div
      ref={groupRef}
      className={`card-group ${isOver ? 'drag-over' : ''}${dimmed ? ' card-group-filtered-out' : ''}`}
    >
      <div
        className="card-group-header"
        onClick={toggleExpanded}
        onKeyDown={e => {
          // Let nested controls (rename, ungroup, hover actions) handle their own keys.
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleExpanded(); }
        }}
        role="button"
        tabIndex={0}
        aria-expanded={isExpanded}
        aria-label={`${groupData.name || 'Unnamed Group'} group, ${isExpanded ? 'collapse' : 'expand'}`}
      >
        <div className="card-group-title-section">
          {isExpanded ? (
            <ChevronDown size={16} className="expand-icon" />
          ) : (
            <ChevronRight size={16} className="expand-icon" />
          )}

          {isEditingName ? (
            <input
              type="text"
              value={editedName}
              onChange={handleNameChange}
              onBlur={saveGroupName}
              onKeyDown={handleKeyPress}
              onFocus={e => e.target.select()}
              className="group-name-input"
              autoFocus
              aria-label="Group name"
              onClick={e => e.stopPropagation()}
            />
          ) : (
            <div className="group-name-container">
              <h3
                className={`card-group-name ${!isGroupingAllowed(workflowPhase, retrospectiveMode) ? 'non-editable' : ''}`}
                onClick={e => {
                  e.stopPropagation();
                  if (isGroupingAllowed(workflowPhase, retrospectiveMode)) {
                    setIsEditingName(true);
                  }
                }}
                onKeyDown={e => {
                  if ((e.key === 'Enter' || e.key === ' ') && isGroupingAllowed(workflowPhase, retrospectiveMode)) {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsEditingName(true);
                  }
                }}
                role={isGroupingAllowed(workflowPhase, retrospectiveMode) ? 'button' : undefined}
                tabIndex={isGroupingAllowed(workflowPhase, retrospectiveMode) ? 0 : undefined}
                title={isGroupingAllowed(workflowPhase, retrospectiveMode) ? 'Click to edit group name' : groupData.name}
              >
                {groupData.name || 'Unnamed Group'}
              </h3>
              {isGroupingAllowed(workflowPhase, retrospectiveMode) && (
                <button
                  className="edit-group-name-btn"
                  onClick={e => {
                    e.stopPropagation();
                    setIsEditingName(true);
                  }}
                  title="Edit group name"
                  aria-label="Edit group name"
                >
                  <Edit2 size={12} aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          <span className="card-count-badge" title={`${cardCount} card${cardCount !== 1 ? 's' : ''}`}>
            {cardCount}
          </span>
        </div>

        <div className="card-group-actions">
          {(commentsVisible || canUngroup) && (
            <CardHoverActions
              showEmojiPicker={groupOperations.showEmojiPicker}
              setShowEmojiPicker={groupOperations.setShowEmojiPicker}
              setShowComments={groupOperations.setShowComments}
              toggleComments={groupOperations.toggleComments}
              setEmojiPickerPosition={groupOperations.setEmojiPickerPosition}
              emojiPickerPosition={groupOperations.emojiPickerPosition}
              addReaction={groupOperations.addReaction}
              hasUserReactedWithEmoji={groupOperations.hasUserReactedWithEmoji}
              emojiButtonRef={groupOperations.emojiButtonRef}
              emojiPickerRef={groupOperations.emojiPickerRef}
              reactionDisabled={reactionsDisabled}
              reactionDisabledReason={reactionDisabledReason}
              showEmojiAction={reactionsVisible}
              showCommentAction={commentsVisible}
            >
              {canUngroup && (
                <button
                  className="card-hover-action ungroup-action"
                  onClick={e => {
                    e.stopPropagation();
                    handleUngroup();
                  }}
                  title="Ungroup cards"
                  aria-label="Ungroup cards"
                >
                  <Layers size={16} aria-hidden="true" />
                </button>
              )}
            </CardHoverActions>
          )}

          {commentsVisible && commentCount > 0 && (
            <button
              className="group-comment-badge"
              onClick={e => {
                e.stopPropagation();
                groupOperations.toggleComments();
              }}
              title="Toggle comments"
              aria-label={`${groupOperations.showComments ? 'Hide' : 'Show'} comments (${commentCount === 1 ? '1 comment' : `${commentCount} comments`})`}
            >
              <MessageSquare size={12} aria-hidden="true" />
              <span>{commentCount}</span>
            </button>
          )}

          {votesVisible && (
            <VotingControls
              votes={displayGroupData.votes || 0}
              onUpvote={handleUpvoteGroup}
              onDownvote={handleDownvoteGroup}
              showDownvoteButton={downvotingEnabled || (multipleVotesAllowed && userVotes > 0)}
              downvoteRemovesVote={!downvotingEnabled}
              disabled={votingDisabled}
              disabledReason={disabledReason}
              userVote={userVotes}
              limitReached={voteLimitReached}
              orientation="horizontal"
            />
          )}
        </div>
      </div>

      {reactionsVisible && (
        <div className="group-reactions-row">
          <CardReactions
            reactions={displayGroupData.reactions}
            userId={user?.uid}
            addReaction={groupOperations.addReaction}
            disabled={reactionsDisabled}
            disabledReason={reactionDisabledReason}
          />
        </div>
      )}

      {/* Group Comments Section - only show when comments are toggled on */}
      {commentsVisible && groupOperations.showComments && (
        <div className="group-comments-section">
          <Comments
            comments={displayGroupData.comments}
            onAddComment={groupOperations.addComment}
            newComment={groupOperations.newComment}
            onCommentChange={groupOperations.setNewComment}
            onEditComment={groupOperations.editComment}
            onDeleteComment={groupOperations.deleteComment}
            isCommentAuthor={groupOperations.isCommentAuthor}
            interactionsDisabled={!commentsAllowed}
            disabledReason={!commentsAllowed ? 'cards-not-revealed' : null}
            presenceData={presenceData}
          />
        </div>
      )}

      {isExpanded && (
        <div className="card-group-content">
          {groupCards.length === 0 ? (
            <div className="empty-group-placeholder">
              <span>No cards in this group</span>
              <span>Drag cards here to add them</span>
            </div>
          ) : (
            groupCards.map(card => (
              <Card
                key={card.id}
                cardId={card.id}
                cardData={card}
                columnId={columnId}
                groupId={groupId}
                dimmed={isFiltering && matchingCardIds && !matchingCardIds.has(card.id)}
                onExpandCard={onExpandCard}
              />
            ))
          )}
        </div>
      )}

      {!isExpanded && cardCount > 0 && (
        <div className="card-group-preview">
          {/* Main card with multiple box-shadows to simulate stack */}
          <div 
            className={`card-preview main-card ${cardCount > 1 ? 'with-stack-shadow' : ''}`}
            style={{
              boxShadow: cardCount > 1 ? 
                `0 2px 8px rgba(0, 0, 0, 0.15), 
                 0 1px 3px rgba(0, 0, 0, 0.1),
                 ${Array.from({ length: Math.min(cardCount - 1, 5) }, (_, i) => {
                   const offset = (i + 1) * 3;
                   return `${offset}px ${offset}px 0 0 var(--card-bg), ${offset}px ${offset}px 0 1px var(--border-color)`;
                 }).join(', ')}` : 
                '0 2px 8px rgba(0, 0, 0, 0.15), 0 1px 3px rgba(0, 0, 0, 0.1)'
            }}
          >
            {shouldObfuscateCards(workflowPhase, retrospectiveMode) && groupCards[0]?.createdBy !== user?.uid && !groupCards[0]?.carriedOver ? (
              <div className="card-preview-content card-content obfuscated" role="img" aria-label="Hidden card">
                <span className="card-skeleton-line" style={{ width: '60%' }} />
              </div>
            ) : (
              <div className="card-preview-content">
                <MarkdownContent content={groupCards[0]?.content} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default memo(CardGroup);
