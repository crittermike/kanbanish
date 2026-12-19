import { ref, remove } from 'firebase/database';
import { useState, useCallback, useEffect, useRef } from 'react';
import { useNotification } from '../context/NotificationContext';
import { setChildOfExistingNode, supersedeChildWrites } from '../utils/cardEdit';
import { database } from '../utils/firebase';
import { generateId } from '../utils/ids';
import { toggleReaction } from '../utils/reactionToggle';
import { areCommentsAllowed, areReactionsAllowed } from '../utils/workflowUtils';

/**
 * Custom hook for group-specific operations (comments, reactions)
 * Similar to useCardOperations but focused on groups
 */
export function useGroupOperations({
  boardId,
  columnId,
  groupId,
  groupData,
  user,
  retrospectiveMode = false,
  workflowPhase = 'CREATION',
  displayName = '',
  userColor = '',
  recordAction = null, // undo/redo recording function
  undo = null // undo function for notification action buttons
}) {
  const { showNotification } = useNotification();
  // State for group interactions
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [emojiPickerPosition, setEmojiPickerPosition] = useState({ top: 0, left: 0 });
  
  // This group's own Add reaction button and picker, so outside clicks are judged per group
  const emojiButtonRef = useRef(null);
  const emojiPickerRef = useRef(null);

  // Check if interactions are disabled due to workflow phase
  const isReactionDisabled = useCallback(() => {
    return !areReactionsAllowed(workflowPhase, retrospectiveMode);
  }, [workflowPhase, retrospectiveMode]);

  const isCommentingAllowed = useCallback(() => {
    return areCommentsAllowed(workflowPhase, retrospectiveMode);
  }, [workflowPhase, retrospectiveMode]);

  // Reaction operations
  const hasUserReactedWithEmoji = useCallback(emoji => {
    return !!(groupData.reactions &&
            groupData.reactions[emoji] &&
            groupData.reactions[emoji].users &&
            groupData.reactions[emoji].users[user?.uid]);
  }, [groupData.reactions, user?.uid]);

  const addReaction = useCallback(async (e, emoji) => {
    e.stopPropagation();

    if (!boardId || !user) {
      return;
    }

    if (isReactionDisabled()) {
      showNotification('Reactions are disabled until cards are revealed');
      return;
    }

    try {
      const reactionRef = ref(database, `boards/${boardId}/columns/${columnId}/groups/${groupId}/reactions/${emoji}`);
      await toggleReaction(reactionRef, user.uid);
    } catch (error) {
      console.error('Error managing reaction:', error);
      showNotification('Error saving reaction');
    }
  }, [boardId, columnId, groupId, user, showNotification, isReactionDisabled]);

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

    const commentId = generateId();
    const parentPath = `boards/${boardId}/columns/${columnId}/groups/${groupId}`;
    const commentChild = `comments/${commentId}`;
    const commentPath = `${parentPath}/${commentChild}`;

    const commentData = {
      content: newComment.trim(),
      createdBy: user.uid,
      createdAt: Date.now(),
      displayName: displayName || '',
      color: userColor || ''
    };

    try {
      await setChildOfExistingNode(parentPath, commentChild, commentData);
      if (recordAction) {
        recordAction({
          description: 'Comment added',
          undo: [{ type: 'remove', path: commentPath }],
          redo: [{ type: 'setChild', path: parentPath, child: commentChild, value: commentData }]
        });
      }
      setNewComment('');
    } catch (error) {
      console.error('Error adding comment:', error);
      showNotification('Error adding comment');
    }
  }, [boardId, columnId, groupId, newComment, user, showNotification, isCommentingAllowed, displayName, userColor, recordAction]);

  const isCommentAuthor = useCallback((comment) => {
    return comment?.createdBy === user?.uid;
  }, [user?.uid]);

  const editComment = useCallback(async (commentId, newContent) => {
    if (!boardId || !commentId || !newContent.trim()) {
      return;
    }

    // Check if interactions are disabled
    if (!isCommentingAllowed()) {
      showNotification('Comment editing is disabled until cards are revealed');
      // false keeps the editor open with the draft
      return false;
    }

    const existingComment = groupData.comments?.[commentId];
    if (!existingComment) {
      return;
    }
    if (!isCommentAuthor(existingComment)) {
      showNotification('Only the author can edit this comment');
      return;
    }

    const parentPath = `boards/${boardId}/columns/${columnId}/groups/${groupId}`;
    const commentChild = `comments/${commentId}`;
    const updatedComment = { ...existingComment, content: newContent.trim() };

    try {
      await setChildOfExistingNode(parentPath, commentChild, updatedComment);
      if (recordAction) {
        recordAction({
          description: 'Comment edited',
          undo: [{ type: 'setChild', path: parentPath, child: commentChild, value: existingComment }],
          redo: [{ type: 'setChild', path: parentPath, child: commentChild, value: updatedComment }]
        });
      }
      return true;
    } catch (error) {
      console.error('Error updating comment:', error);
      showNotification('Error updating comment');
      return false;
    }
  }, [boardId, columnId, groupId, groupData.comments, showNotification, isCommentingAllowed, isCommentAuthor, recordAction]);

  const deleteComment = useCallback(async commentId => {
    if (!boardId || !commentId) {
      return;
    }

    // Check if interactions are disabled
    if (!isCommentingAllowed()) {
      showNotification('Comments are disabled until cards are revealed');
      return;
    }

    const existingComment = groupData.comments?.[commentId];
    if (!existingComment || !isCommentAuthor(existingComment)) {
      return;
    }

    const parentPath = `boards/${boardId}/columns/${columnId}/groups/${groupId}`;
    const commentChild = `comments/${commentId}`;
    const commentPath = `${parentPath}/${commentChild}`;

    try {
      await supersedeChildWrites(commentPath, remove(ref(database, commentPath)));
      if (recordAction) {
        recordAction({
          description: 'Comment deleted',
          undo: [{ type: 'setChild', path: parentPath, child: commentChild, value: existingComment }],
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
  }, [boardId, columnId, groupId, groupData.comments, showNotification, isCommentingAllowed, isCommentAuthor, recordAction, undo]);

  const toggleComments = useCallback(() => {
    setShowComments(!showComments);
    setShowEmojiPicker(false); // Close emoji picker when toggling comments
  }, [showComments]);

  // Close the emoji picker on clicks outside it, as cards do
  useEffect(() => {
    if (!showEmojiPicker) {
      return;
    }

    const handleClickOutside = event => {
      const pickerElement = emojiPickerRef.current;
      const buttonElement = emojiButtonRef.current;
      if (pickerElement?.contains(event.target) || buttonElement?.contains(event.target)) {
        return;
      }
      setShowEmojiPicker(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showEmojiPicker]);

  return {
    // State
    showEmojiPicker,
    showComments,
    newComment,
    emojiPickerPosition,
    emojiButtonRef,
    emojiPickerRef,

    // State setters
    setShowEmojiPicker,
    setShowComments,
    setNewComment,
    setEmojiPickerPosition,

    // Reaction operations
    hasUserReactedWithEmoji,
    addReaction,

    // Comment operations
    addComment,
    editComment,
    deleteComment,
    toggleComments,

    // Authorship checking
    isCommentAuthor
  };
}
