import { ref, set, remove, runTransaction } from 'firebase/database';
import { useState, useCallback, useMemo, useEffect } from 'react';
import { useNotification } from '../context/NotificationContext';
import { database } from '../utils/firebase';
import { areInteractionsDisabled } from '../utils/retrospectiveModeUtils';
import {
  areCommentsAllowed,
  areReactionsAllowed,
  areInteractionsRevealed,
  isCardEditingAllowed,
  isCardMetadataEditingAllowed
} from '../utils/workflowUtils';

const MAX_CANCELLED_VOTE_RETRIES = 3;

export function useCardOperations({
  boardId,
  columnId,
  cardId,
  cardData,
  user,
  multipleVotesAllowed = false, // pass this from the Card component
  downvotingEnabled = true,
  retrospectiveMode = false,
  workflowPhase = 'CREATION',
  votesPerUser = 0, // maximum votes per user
  getUserVoteCount = () => 0, // function to get current user vote count
  recordAction = null, // undo/redo recording function
  undo = null, // undo function for notification action buttons
  displayName = '',
  userColor = ''
}) {
  const { showNotification } = useNotification();
  // State
  const [isEditing, setIsEditing] = useState(false);
  const [editedContent, setEditedContent] = useState(cardData.content || '');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [emojiPickerPosition, setEmojiPickerPosition] = useState({ top: 0, left: 0 });

  // Authorship checking functions
  const isCardAuthor = useCallback(() => {
    // Allow editing if no createdBy field exists (for backward compatibility)
    if (!cardData.createdBy) {
      return true;
    }
    return cardData.createdBy && user?.uid && cardData.createdBy === user.uid;
  }, [cardData.createdBy, user?.uid]);

  const isCommentAuthor = useCallback(comment => {
    // Allow editing if no createdBy field exists (for backward compatibility)
    if (!comment.createdBy) {
      return true;
    }
    return comment.createdBy && user?.uid && comment.createdBy === user.uid;
  }, [user?.uid]);

  // Helper to check if interactions should be disabled due to reveal mode
  const isInteractionDisabled = useCallback(() => {
    return areInteractionsDisabled(retrospectiveMode, workflowPhase);
  }, [retrospectiveMode, workflowPhase]);

  const isCommentingAllowed = useCallback(() => {
    return areCommentsAllowed(workflowPhase, retrospectiveMode);
  }, [workflowPhase, retrospectiveMode]);

  const isReactionAllowed = useCallback(() => {
    return areReactionsAllowed(workflowPhase, retrospectiveMode);
  }, [workflowPhase, retrospectiveMode]);

  const isMetadataEditingAllowed = useCallback(() => {
    return isCardMetadataEditingAllowed(workflowPhase, retrospectiveMode);
  }, [workflowPhase, retrospectiveMode]);

  // Memoized database reference
  const cardRef = useMemo(() =>
    ref(database, `boards/${boardId}/columns/${columnId}/cards/${cardId}`),
  [boardId, columnId, cardId]
  );

  // Toggle edit mode (check authorship and workflow restrictions)
  const toggleEditMode = useCallback(e => {
    if (e) {
      e.stopPropagation();
    }

    // First check authorship (always show notification for non-authors)
    if (!isCardAuthor()) {
      showNotification('Only the author can edit this card');
      return;
    }

    // Then check workflow restrictions (only for authors)
    if (retrospectiveMode && !isCardEditingAllowed(workflowPhase, retrospectiveMode)) {
      // Don't show notification for workflow restrictions - these are silent
      return;
    }

    setIsEditing(!isEditing);
    setEditedContent(cardData.content || '');
  }, [isEditing, cardData.content, isCardAuthor, showNotification, retrospectiveMode, workflowPhase]);

  // Save card changes
  const saveCardChanges = useCallback(async () => {
    if (!boardId) {
      return;
    }

    const trimmedContent = editedContent.trim();
    const cardPath = `boards/${boardId}/columns/${columnId}/cards/${cardId}`;

    try {
      if (!trimmedContent) {
        await remove(cardRef);
        if (recordAction) {
          recordAction({
            description: 'Card deleted',
            undo: [{ type: 'set', path: cardPath, value: cardData }],
            redo: [{ type: 'remove', path: cardPath }]
          });
        }
        showNotification('Card deleted', {
          actionLabel: 'Undo',
          onAction: undo,
          timeoutMs: 6000
        });
        return;
      }

      await set(cardRef, {
        ...cardData,
        content: trimmedContent,
        displayName: displayName || cardData.displayName || '',
        userColor: userColor || cardData.userColor || ''
      });
      if (recordAction && trimmedContent !== cardData.content) {
        recordAction({
          description: 'Card edited',
          undo: [{ type: 'set', path: cardPath, value: cardData }],
          redo: [{ type: 'set', path: cardPath, value: { ...cardData, content: trimmedContent } }]
        });
      }
      setIsEditing(false);
    } catch (error) {
      console.error('Error saving card:', error);
      showNotification(trimmedContent ? 'Error saving card' : 'Error deleting card');
    }
  }, [boardId, columnId, cardId, cardRef, cardData, editedContent, showNotification, recordAction, undo, displayName, userColor]);

  // Delete card. Resolves to true once the card is removed. `onConfirm` runs as soon as the
  // user confirms, before the write, since Firebase removes the card locally right away.
  const deleteCard = useCallback(async (e, { onConfirm } = {}) => {
    e?.stopPropagation?.();

    if (!boardId) {
      return false;
    }

    if (window.confirm('Are you sure you want to delete this card?')) {
      onConfirm?.();
      const cardPath = `boards/${boardId}/columns/${columnId}/cards/${cardId}`;

      try {
        await remove(cardRef);
        if (recordAction) {
          recordAction({
            description: 'Card deleted',
            undo: [{ type: 'set', path: cardPath, value: cardData }],
            redo: [{ type: 'remove', path: cardPath }]
          });
        }
        showNotification('Card deleted', {
          actionLabel: 'Undo',
          onAction: undo,
          timeoutMs: 6000
        });
        return true;
      } catch (error) {
        console.error('Error deleting card:', error);
        showNotification('Error deleting card');
      }
    }
    return false;
  }, [boardId, columnId, cardId, cardRef, cardData, showNotification, recordAction, undo]);

  // Handle key press
  const handleKeyPress = useCallback(e => {
    // Enter or Escape during IME composition belongs to the IME
    if ((e.key === 'Enter' || e.key === 'Escape') && (e.nativeEvent?.isComposing || e.keyCode === 229)) {
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      saveCardChanges();
    } else if (e.key === 'Escape') {
      setIsEditing(false);
      setEditedContent(cardData.content || '');
    }
  }, [saveCardChanges, cardData.content]);

  // Voting operations
  const updateVotes = useCallback(async (delta, e) => {
    e.stopPropagation();

    if (!boardId || !user) {
      return;
    }

    // Check if interactions are disabled
    if (isInteractionDisabled()) {
      if (areInteractionsRevealed(workflowPhase, retrospectiveMode)) {
        showNotification('Voting is now frozen - no more changes allowed');
      } else {
        showNotification('Voting is disabled until cards are revealed');
      }
      return;
    }

    const currentVotes = cardData.votes || 0;

    // Get the user's current vote if any
    const userCurrentVote = cardData.voters && cardData.voters[user.uid] ? cardData.voters[user.uid] : 0;

    // Check vote limit (only for positive votes) - skip if votesPerUser is 0 (unlimited)
    if (delta > 0 && votesPerUser > 0) {
      const currentUserVotes = getUserVoteCount(user.uid);
      
      // For multiple votes allowed, check if adding this vote would exceed the limit
      if (multipleVotesAllowed) {
        if (currentUserVotes >= votesPerUser) {
          showNotification(`You've reached your vote limit (${votesPerUser} votes)`);
          return;
        }
      } else {
        // For single votes, check if user has already cast the maximum votes
        if (userCurrentVote === 0 && currentUserVotes >= votesPerUser) {
          showNotification(`You've reached your vote limit (${votesPerUser} votes)`);
          return;
        }
      }
    }

    // With downvotes off, the down arrow only removes one of the user's own upvotes
    if (delta < 0 && !downvotingEnabled && userCurrentVote <= 0) {
      return;
    }

    // With single votes, clicking either arrow after voting clears the existing vote
    const displayedDelta = !multipleVotesAllowed && userCurrentVote !== 0 ? -userCurrentVote : delta;

    // Prevent negative votes
    if (currentVotes + displayedDelta < 0) {
      showNotification("Can't have negative votes");
      return;
    }

    // Commit the total and this user's voter entry together against the server's current card, so
    // concurrent votes (other people, other open views of this card, or a vote reset) can never
    // leave them out of step or the total below zero, and a failed write leaves nothing to undo.
    // Votes on other items come from the cached count, minus this card's cached entry, so the vote
    // limit is rechecked against this card's latest entry.
    const otherItemsUsage = Math.max(0, getUserVoteCount(user.uid) - Math.abs(userCurrentVote));
    let rejection = null;
    const applyVote = card => {
      rejection = null;
      if (card === null) {
        return card;
      }
      const total = card.votes || 0;
      const userVote = card.voters?.[user.uid] || 0;
      if (delta < 0 && !downvotingEnabled && userVote <= 0) {
        rejection = 'noVoteToRemove';
        return undefined;
      }
      const change = !multipleVotesAllowed && userVote !== 0 ? -userVote : delta;
      if (total + change < 0) {
        rejection = 'negative';
        return undefined;
      }
      const newUserVote = userVote + change;
      if (delta > 0 && votesPerUser > 0 && Math.abs(newUserVote) > Math.abs(userVote) &&
        otherItemsUsage + Math.abs(newUserVote) > votesPerUser) {
        rejection = 'limit';
        return undefined;
      }
      const voters = { ...card.voters };
      if (newUserVote === 0) {
        delete voters[user.uid];
      } else {
        voters[user.uid] = newUserVote;
      }
      return { ...card, votes: total + change, voters };
    };
    try {
      let result;
      // The SDK cancels a pending transaction with Error('set') when this client writes an
      // overlapping path (a card edit, reaction, comment or vote reset); retry those instead of failing
      for (let attempt = 0; ; attempt++) {
        try {
          result = await runTransaction(cardRef, applyVote);
          break;
        } catch (error) {
          if (error?.message !== 'set' || attempt >= MAX_CANCELLED_VOTE_RETRIES) {
            throw error;
          }
        }
      }
      if (!result.committed && rejection === 'negative') {
        showNotification("Can't have negative votes");
      } else if (!result.committed && rejection === 'limit') {
        showNotification(`You've reached your vote limit (${votesPerUser} votes)`);
      }
    } catch (error) {
      console.error('Error updating votes:', error);
      showNotification('Error saving vote');
    }
  }, [boardId, user, cardRef, cardData.votes, cardData.voters, showNotification, multipleVotesAllowed, downvotingEnabled, isInteractionDisabled, workflowPhase, retrospectiveMode, votesPerUser, getUserVoteCount]);

  const upvoteCard = useCallback(e => {
    updateVotes(1, e);
  }, [updateVotes]);

  const downvoteCard = useCallback(e => {
    updateVotes(-1, e);
  }, [updateVotes]);


  // Reaction operations
  const hasUserReactedWithEmoji = useCallback(emoji => {
    return !!(cardData.reactions &&
            cardData.reactions[emoji] &&
            cardData.reactions[emoji].users &&
            cardData.reactions[emoji].users[user?.uid]);
  }, [cardData.reactions, user?.uid]);

  const getReactionCount = useCallback(emoji => {
    return (cardData.reactions &&
            cardData.reactions[emoji] &&
            cardData.reactions[emoji].count) || 0;
  }, [cardData.reactions]);

  const getReactionRefs = useCallback(emoji => {
    const basePath = `boards/${boardId}/columns/${columnId}/cards/${cardId}/reactions/${emoji}`;
    return {
      userRef: ref(database, `${basePath}/users/${user?.uid}`),
      countRef: ref(database, `${basePath}/count`)
    };
  }, [boardId, columnId, cardId, user?.uid]);

  const addReaction = useCallback(async (e, emoji) => {
    if (e) e.stopPropagation();

    if (!boardId || !user) {
      return;
    }

    if (!isReactionAllowed()) {
      showNotification('Reactions are disabled until cards are revealed');
      return;
    }

    const { userRef, countRef } = getReactionRefs(emoji);
    const hasUserReacted = hasUserReactedWithEmoji(emoji);

    let markerWritten = false;
    try {
      if (hasUserReacted) {
        await remove(userRef);
        markerWritten = true;
        const newCount = Math.max(0, getReactionCount(emoji) - 1);
        await set(countRef, newCount);
      } else {
        await set(userRef, true);
        markerWritten = true;
        const newCount = getReactionCount(emoji) + 1;
        await set(countRef, newCount);
      }
    } catch (error) {
      console.error('Error managing reaction:', error);
      showNotification('Error saving reaction');
      if (markerWritten) {
        // Count write failed after the marker changed: best-effort restore the marker so they agree
        try {
          await (hasUserReacted ? set(userRef, true) : remove(userRef));
        } catch (rollbackError) {
          console.error('Error reverting reaction:', rollbackError);
        }
      }
    }
  }, [boardId, user, getReactionRefs, hasUserReactedWithEmoji, getReactionCount, showNotification, isReactionAllowed]);

  // Comment operations
  const addComment = useCallback(async () => {
    if (!boardId || !newComment.trim()) {
      return;
    }

    // Check if interactions are disabled
    if (!isCommentingAllowed()) {
      showNotification('Comments are disabled until cards are revealed');
      return;
    }

    try {
      const commentId = `comment_${Date.now()}`;
      const commentData = {
        content: newComment.trim(),
        timestamp: Date.now(),
        createdBy: user?.uid || null, // Add creator information
        displayName: displayName || '',
        color: userColor || ''
      };
      const commentPath = `boards/${boardId}/columns/${columnId}/cards/${cardId}/comments/${commentId}`;
      await set(ref(database, commentPath), commentData);
      if (recordAction) {
        recordAction({
          description: 'Comment added',
          undo: [{ type: 'remove', path: commentPath }],
          redo: [{ type: 'set', path: commentPath, value: commentData }]
        });
      }
      setNewComment('');
    } catch (error) {
      console.error('Error adding comment:', error);
      showNotification('Error adding comment');
    }
  }, [boardId, columnId, cardId, newComment, showNotification, user?.uid, isCommentingAllowed, displayName, userColor, recordAction]);

  const editComment = useCallback(async (commentId, newContent) => {
    if (!boardId || !commentId || !newContent.trim()) {
      return;
    }

    // Check if interactions are disabled
    if (!isCommentingAllowed()) {
      showNotification('Comment editing is disabled until cards are revealed');
      return;
    }

    try {
      // Get current comment data to check authorship
      const existingComment = cardData.comments?.[commentId];
      if (!existingComment) {
        return;
      }

      // Check if user is the author of this comment
      if (!isCommentAuthor(existingComment)) {
        showNotification('Only the author can edit this comment');
        return;
      }

      const commentPath = `boards/${boardId}/columns/${columnId}/cards/${cardId}/comments/${commentId}`;
      const updatedComment = { ...existingComment, content: newContent.trim() };

      await set(ref(database, commentPath), updatedComment);
      if (recordAction) {
        recordAction({
          description: 'Comment edited',
          undo: [{ type: 'set', path: commentPath, value: existingComment }],
          redo: [{ type: 'set', path: commentPath, value: updatedComment }]
        });
      }
    } catch (error) {
      console.error('Error updating comment:', error);
      showNotification('Error updating comment');
    }
  }, [boardId, columnId, cardId, cardData.comments, showNotification, isCommentAuthor, isCommentingAllowed, recordAction]);

  const deleteComment = useCallback(async commentId => {
    if (!boardId || !commentId) {
      return;
    }

    // Check if interactions are disabled
    if (!isCommentingAllowed()) {
      showNotification('Comment deletion is disabled until cards are revealed');
      return;
    }

    try {
      // Get current comment data to check authorship
      const existingComment = cardData.comments?.[commentId];
      if (!existingComment) {
        return;
      }

      // Check if user is the author of this comment
      if (!isCommentAuthor(existingComment)) {
        showNotification('Only the author can delete this comment');
        return;
      }

      const commentPath = `boards/${boardId}/columns/${columnId}/cards/${cardId}/comments/${commentId}`;

      await remove(ref(database, commentPath));
      if (recordAction) {
        recordAction({
          description: 'Comment deleted',
          undo: [{ type: 'set', path: commentPath, value: existingComment }],
          redo: [{ type: 'remove', path: commentPath }]
        });
      }
      showNotification('Comment deleted', {
        actionLabel: 'Undo',
        onAction: undo,
        timeoutMs: 6000
      });
    } catch (error) {
      console.error('Error deleting comment:', error);
      showNotification('Error deleting comment');
    }
  }, [boardId, columnId, cardId, showNotification, cardData.comments, isCommentAuthor, isCommentingAllowed, recordAction, undo]);

  const toggleComments = useCallback(() => {
    setShowComments(!showComments);
    setShowEmojiPicker(false);
  }, [showComments]);

  // Effect for emoji picker clicks outside
  useEffect(() => {
    if (!showEmojiPicker) {
      return;
    }

    const handleClickOutside = event => {
      const pickerElement = document.querySelector('.emoji-picker');
      if (pickerElement && !pickerElement.contains(event.target) &&
          !event.target.closest('.add-reaction-button')) {
        setShowEmojiPicker(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showEmojiPicker]);

  const setCardColor = useCallback(async color => {
    if (!boardId) return;
    if (!isMetadataEditingAllowed()) {
      showNotification('Card labels and colors are unavailable until cards are revealed');
      return;
    }
    try {
      const colorPath = `boards/${boardId}/columns/${columnId}/cards/${cardId}/color`;
      const colorRef = ref(database, colorPath);
      const previousColor = cardData.color || null;
      const nextColor = color || null;
      if (nextColor) {
        await set(colorRef, nextColor);
      } else {
        await remove(colorRef);
      }
      if (recordAction && previousColor !== nextColor) {
        recordAction({
          description: 'Card color changed',
          undo: [previousColor ? { type: 'set', path: colorPath, value: previousColor } : { type: 'remove', path: colorPath }],
          redo: [nextColor ? { type: 'set', path: colorPath, value: nextColor } : { type: 'remove', path: colorPath }]
        });
      }
    } catch (error) {
      console.error('Error setting card color:', error);
      showNotification('Could not change the card color. Please try again.');
    }
  }, [boardId, columnId, cardId, cardData.color, isMetadataEditingAllowed, showNotification, recordAction]);

  const setCardTags = useCallback(async tags => {
    if (!boardId) return;
    if (!isMetadataEditingAllowed()) {
      showNotification('Card labels and colors are unavailable until cards are revealed');
      return;
    }
    try {
      const tagsPath = `boards/${boardId}/columns/${columnId}/cards/${cardId}/tags`;
      const tagsRef = ref(database, tagsPath);
      const previousTags = Array.isArray(cardData.tags) && cardData.tags.length > 0 ? cardData.tags : null;
      const nextTags = tags && tags.length > 0 ? tags : null;
      if (nextTags) {
        await set(tagsRef, nextTags);
      } else {
        await remove(tagsRef);
      }
      if (recordAction && JSON.stringify(previousTags) !== JSON.stringify(nextTags)) {
        recordAction({
          description: 'Card labels changed',
          undo: [previousTags ? { type: 'set', path: tagsPath, value: previousTags } : { type: 'remove', path: tagsPath }],
          redo: [nextTags ? { type: 'set', path: tagsPath, value: nextTags } : { type: 'remove', path: tagsPath }]
        });
      }
    } catch (error) {
      console.error('Error setting card tags:', error);
      showNotification('Could not change the card labels. Please try again.');
    }
  }, [boardId, columnId, cardId, cardData.tags, isMetadataEditingAllowed, showNotification, recordAction]);

  return {
    // State
    isEditing,
    editedContent,
    showEmojiPicker,
    showComments,
    newComment,
    emojiPickerPosition,

    // State setters
    setIsEditing,
    setEditedContent,
    setShowEmojiPicker,
    setShowComments,
    setNewComment,
    setEmojiPickerPosition,

    // Card operations
    toggleEditMode,
    saveCardChanges,
    deleteCard,
    handleKeyPress,
    setCardColor,
    setCardTags,

    // Voting operations
    upvoteCard,
    downvoteCard,

    // Reaction operations
    hasUserReactedWithEmoji,
    addReaction,

    // Comment operations
    addComment,
    editComment,
    deleteComment,
    toggleComments,

    // Authorship checking
    isCardAuthor,
    isCommentAuthor,

    // Reveal mode checking
    isInteractionDisabled
  };
}
