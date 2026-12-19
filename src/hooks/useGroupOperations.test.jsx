import { renderHook, act } from '@testing-library/react';
import { ref, remove, runTransaction, set } from 'firebase/database';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { areCommentsAllowed, areReactionsAllowed } from '../utils/workflowUtils';
import { useGroupOperations } from './useGroupOperations';
import { useUndoRedo } from './useUndoRedo';

// Mock Firebase
vi.mock('../utils/firebase', () => ({
  database: {}
}));

vi.mock('firebase/database', () => ({
  ref: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
  runTransaction: vi.fn()
}));

// Mock utilities
vi.mock('../utils/ids', () => ({
  generateId: vi.fn(() => 'mock-id-123')
}));

vi.mock('../utils/workflowUtils', () => ({
  areReactionsAllowed: vi.fn(() => true),
  areCommentsAllowed: vi.fn(() => true)
}));
const { mockShowNotification } = vi.hoisted(() => ({
  mockShowNotification: vi.fn()
}));
vi.mock('../context/NotificationContext', () => ({
  useNotification: () => ({
    showNotification: mockShowNotification,
    notification: { message: '', show: false }
  }),
  NotificationProvider: ({ children }) => children
}));


const mockProps = {
  boardId: 'board-123',
  columnId: 'column-456',
  groupId: 'group-789',
  groupData: {
    reactions: {
      '👍': { count: 2, users: { 'user1': true, 'user2': true } },
      '😄': { count: 1, users: { 'user1': true } }
    },
    comments: {
      'comment1': { content: 'Test comment', createdBy: 'user1', createdAt: 123456 }
    }
  },
  user: { uid: 'user1' },
  retrospectiveMode: false,
  workflowPhase: 'CREATION'
};

describe('useGroupOperations', () => {
  // Simulated server copy of the reaction node, so each transaction sees the latest reactors
  let serverReaction;

  beforeEach(() => {
    vi.clearAllMocks();
    areReactionsAllowed.mockReturnValue(true);
    serverReaction = null;
    runTransaction.mockImplementation(async (_ref, update) => {
      serverReaction = update(serverReaction === null ? null : JSON.parse(JSON.stringify(serverReaction)));
      return { committed: true };
    });
  });

  describe('Initial State', () => {
    it('should initialize with correct default state', () => {
      const { result } = renderHook(() => useGroupOperations(mockProps));

      expect(result.current.showEmojiPicker).toBe(false);
      expect(result.current.showComments).toBe(false);
      expect(result.current.newComment).toBe('');
      expect(result.current.emojiPickerPosition).toEqual({ top: 0, left: 0 });
    });
  });

  describe('Reaction Operations', () => {
    it('should correctly identify user reactions', () => {
      const { result } = renderHook(() => useGroupOperations(mockProps));

      expect(result.current.hasUserReactedWithEmoji('👍')).toBe(true);
      expect(result.current.hasUserReactedWithEmoji('😄')).toBe(true);
      expect(result.current.hasUserReactedWithEmoji('❤️')).toBe(false);
    });

    it('should handle missing reactions data', () => {
      const propsWithoutReactions = {
        ...mockProps,
        groupData: {}
      };
      const { result } = renderHook(() => useGroupOperations(propsWithoutReactions));

      expect(result.current.hasUserReactedWithEmoji('👍')).toBe(false);
    });

    it('shows a revealed-cards notification when reactions are not available yet', async () => {
      areReactionsAllowed.mockReturnValue(false);
      const { result } = renderHook(() => useGroupOperations(mockProps));

      await act(async () => {
        await result.current.addReaction({ stopPropagation: vi.fn() }, '👍');
      });

      expect(mockShowNotification).toHaveBeenCalledWith('Reactions are disabled until cards are revealed');
    });

    it('keeps the comment editor open when editing is not available yet', async () => {
      areCommentsAllowed.mockReturnValueOnce(false);
      const { result } = renderHook(() => useGroupOperations(mockProps));

      let saved;
      await act(async () => {
        saved = await result.current.editComment('comment1', 'Updated');
      });

      expect(saved).toBe(false);
      expect(mockShowNotification).toHaveBeenCalledWith('Comment editing is disabled until cards are revealed');
      expect(runTransaction).not.toHaveBeenCalled();
    });

    const reactAs = async (uid, groupData = {}) => {
      const { result } = renderHook(() => useGroupOperations({ ...mockProps, groupData, user: { uid } }));
      await act(async () => {
        await result.current.addReaction({ stopPropagation: vi.fn() }, '👍');
      });
    };

    it('allows reactions during review phases', async () => {
      const { result } = renderHook(() => useGroupOperations({
        ...mockProps,
        retrospectiveMode: true,
        workflowPhase: 'RESULTS',
        groupData: {}
      }));

      await act(async () => {
        await result.current.addReaction({ stopPropagation: vi.fn() }, '👍');
      });

      expect(serverReaction).toEqual({ count: 1, users: { user1: true } });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('saves the marker and count together in one transaction on the reaction node', async () => {
      await reactAs('user1');

      expect(ref).toHaveBeenCalledWith(expect.anything(), 'boards/board-123/columns/column-456/groups/group-789/reactions/👍');
      expect(runTransaction).toHaveBeenCalledTimes(1);
      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });

    it('counts both people when two react at once from the same stale snapshot', async () => {
      await reactAs('alice');
      await reactAs('bob');
      expect(serverReaction).toEqual({ count: 2, users: { alice: true, bob: true } });

      await reactAs('alice', { reactions: { '👍': { count: 1, users: { alice: true } } } });
      expect(serverReaction).toEqual({ count: 1, users: { bob: true } });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('never makes the count negative when toggling off', async () => {
      serverReaction = { count: 0, users: { user1: true, user2: true } };
      await reactAs('user1');
      await reactAs('user2');
      expect(serverReaction).toEqual({ count: 0, users: {} });
    });

    it('retries a transaction the SDK cancels for an overlapping local write', async () => {
      runTransaction.mockRejectedValueOnce(new Error('set'));
      await reactAs('user1');
      expect(runTransaction).toHaveBeenCalledTimes(2);
      expect(serverReaction).toEqual({ count: 1, users: { user1: true } });
    });

    it('shows an error and leaves the reaction unchanged when the save fails', async () => {
      serverReaction = { count: 1, users: { user1: true } };
      runTransaction.mockRejectedValueOnce(new Error('denied'));
      await reactAs('user1');
      expect(mockShowNotification).toHaveBeenCalledWith('Error saving reaction');
      expect(serverReaction).toEqual({ count: 1, users: { user1: true } });
      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });
  });

  describe('Comment Operations', () => {
    it('should identify comment authorship correctly', () => {
      const { result } = renderHook(() => useGroupOperations(mockProps));

      const userComment = { createdBy: 'user1' };
      const otherComment = { createdBy: 'user2' };

      expect(result.current.isCommentAuthor(userComment)).toBe(true);
      expect(result.current.isCommentAuthor(otherComment)).toBe(false);
    });

    it('should toggle comments visibility', () => {
      const { result } = renderHook(() => useGroupOperations(mockProps));

      expect(result.current.showComments).toBe(false);

      act(() => {
        result.current.toggleComments();
      });

      expect(result.current.showComments).toBe(true);

      act(() => {
        result.current.toggleComments();
      });

      expect(result.current.showComments).toBe(false);
    });

    it('should close emoji picker when toggling comments', () => {
      const { result } = renderHook(() => useGroupOperations(mockProps));

      act(() => {
        result.current.setShowEmojiPicker(true);
      });

      expect(result.current.showEmojiPicker).toBe(true);

      act(() => {
        result.current.toggleComments();
      });

      expect(result.current.showEmojiPicker).toBe(false);
    });

    const createPickerElements = () => {
      const picker = document.createElement('div');
      picker.className = 'emoji-picker';
      const pickerOption = document.createElement('button');
      picker.appendChild(pickerOption);
      const reactionButton = document.createElement('button');
      reactionButton.className = 'card-hover-action emoji-action';
      document.body.append(picker, reactionButton);
      return { picker, pickerOption, reactionButton };
    };

    const mousedown = element => element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

    it('closes the emoji picker on a click outside it, but not inside it or on its Add reaction button', () => {
      const { picker, pickerOption, reactionButton } = createPickerElements();
      const outside = document.createElement('div');
      document.body.append(outside);

      try {
        const { result } = renderHook(() => useGroupOperations(mockProps));
        result.current.emojiPickerRef.current = picker;
        result.current.emojiButtonRef.current = reactionButton;
        act(() => {
          result.current.setShowEmojiPicker(true);
        });

        act(() => {
          mousedown(pickerOption);
          mousedown(reactionButton);
        });
        expect(result.current.showEmojiPicker).toBe(true);

        act(() => {
          mousedown(outside);
        });
        expect(result.current.showEmojiPicker).toBe(false);
      } finally {
        picker.remove();
        reactionButton.remove();
        outside.remove();
      }
    });

    it("closes one group's picker when another group's picker is opened or used", () => {
      const a = createPickerElements();
      const b = createPickerElements();

      try {
        const { result: groupA } = renderHook(() => useGroupOperations(mockProps));
        const { result: groupB } = renderHook(() => useGroupOperations({ ...mockProps, groupId: 'group-other' }));
        groupA.current.emojiPickerRef.current = a.picker;
        groupA.current.emojiButtonRef.current = a.reactionButton;
        groupB.current.emojiPickerRef.current = b.picker;
        groupB.current.emojiButtonRef.current = b.reactionButton;

        act(() => {
          groupA.current.setShowEmojiPicker(true);
        });

        // Pressing group B's Add reaction button closes group A's picker
        act(() => {
          mousedown(b.reactionButton);
        });
        expect(groupA.current.showEmojiPicker).toBe(false);

        act(() => {
          groupB.current.setShowEmojiPicker(true);
        });

        // Using group B's picker keeps it open, even though group A's picker element is first in the DOM
        act(() => {
          mousedown(b.pickerOption);
        });
        expect(groupB.current.showEmojiPicker).toBe(true);

        act(() => {
          mousedown(a.reactionButton);
        });
        expect(groupB.current.showEmojiPicker).toBe(false);
      } finally {
        [a, b].forEach(({ picker, reactionButton }) => {
          picker.remove();
          reactionButton.remove();
        });
      }
    });
  });

  describe('Comment edit and delete undo', () => {
    const groupPath = 'boards/board-123/columns/column-456/groups/group-789';
    const commentPath = `${groupPath}/comments/comment1`;
    const existingComment = mockProps.groupData.comments.comment1;
    // Simulated server copy of the group, so comment writes only land on a group that exists
    let serverGroup;

    beforeEach(() => {
      serverGroup = { name: 'Group', cardIds: ['card-1'], comments: { comment1: existingComment } };
      runTransaction.mockImplementation(async (_ref, update) => {
        serverGroup = update(serverGroup === null ? null : JSON.parse(JSON.stringify(serverGroup)));
        return { committed: true, snapshot: { exists: () => serverGroup !== null } };
      });
    });

    const undoAction = async action => {
      const showNotification = vi.fn();
      const { result } = renderHook(() => useUndoRedo({ boardId: 'board-123', showNotification }));
      act(() => {
        result.current.recordAction(action);
      });
      await act(async () => {
        await result.current.undo();
      });
      return showNotification;
    };

    it('records an undoable edit that restores the previous comment', async () => {
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroupOperations({ ...mockProps, recordAction }));

      await act(async () => {
        await result.current.editComment('comment1', '  Updated  ');
      });

      const updatedComment = { ...existingComment, content: 'Updated' };
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Comment edited',
        undo: [{ type: 'setChild', path: groupPath, child: 'comments/comment1', value: existingComment }],
        redo: [{ type: 'setChild', path: groupPath, child: 'comments/comment1', value: updatedComment }]
      });
      expect(serverGroup.comments.comment1).toEqual(updatedComment);
    });

    it('records an undoable delete that restores the full comment', async () => {
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroupOperations({ ...mockProps, recordAction }));

      await act(async () => {
        await result.current.deleteComment('comment1');
      });

      expect(recordAction).toHaveBeenCalledWith({
        description: 'Comment deleted',
        undo: [{ type: 'setChild', path: groupPath, child: 'comments/comment1', value: existingComment }],
        redo: [{ type: 'remove', path: commentPath }]
      });
      expect(remove).toHaveBeenCalled();
    });

    it('shows a "Comment deleted" toast whose Undo runs the shared undo', async () => {
      const undo = vi.fn();
      const { result } = renderHook(() => useGroupOperations({ ...mockProps, recordAction: vi.fn(), undo }));

      await act(async () => {
        await result.current.deleteComment('comment1');
      });

      expect(mockShowNotification).toHaveBeenCalledWith('Comment deleted', {
        actionLabel: 'Undo',
        onAction: undo,
        timeoutMs: 6000
      });
    });

    it('records an undoable add that removes the new comment', async () => {
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroupOperations({ ...mockProps, recordAction }));

      act(() => {
        result.current.setNewComment('New comment');
      });
      await act(async () => {
        await result.current.addComment();
      });

      const commentData = serverGroup.comments['mock-id-123'];
      expect(commentData).toEqual(expect.objectContaining({ content: 'New comment', createdBy: 'user1' }));
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Comment added',
        undo: [{ type: 'remove', path: `${groupPath}/comments/mock-id-123` }],
        redo: [{ type: 'setChild', path: groupPath, child: 'comments/mock-id-123', value: commentData }]
      });
    });

    it('does not record an add that fails to save', async () => {
      const recordAction = vi.fn();
      runTransaction.mockRejectedValueOnce(new Error('denied'));
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result } = renderHook(() => useGroupOperations({ ...mockProps, recordAction }));

      act(() => {
        result.current.setNewComment('New comment');
      });
      await act(async () => {
        await result.current.addComment();
      });

      expect(recordAction).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Error adding comment');
      expect(result.current.newComment).toBe('New comment');
      consoleSpy.mockRestore();
    });

    it('does not record an edit that fails to save', async () => {
      const recordAction = vi.fn();
      runTransaction.mockRejectedValueOnce(new Error('denied'));
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result } = renderHook(() => useGroupOperations({ ...mockProps, recordAction }));

      let saved;
      await act(async () => {
        saved = await result.current.editComment('comment1', 'Updated');
      });

      expect(saved).toBe(false);
      expect(recordAction).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Error updating comment');
      consoleSpy.mockRestore();
    });

    it('does not record a delete that fails to save', async () => {
      const recordAction = vi.fn();
      remove.mockRejectedValueOnce(new Error('denied'));
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result } = renderHook(() => useGroupOperations({ ...mockProps, recordAction }));

      await act(async () => {
        await result.current.deleteComment('comment1');
      });

      expect(recordAction).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Error deleting comment');
      expect(mockShowNotification).not.toHaveBeenCalledWith('Comment deleted', expect.anything());
      consoleSpy.mockRestore();
    });

    it('ignores edits and deletes from non-authors', async () => {
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroupOperations({
        ...mockProps,
        user: { uid: 'user2' },
        recordAction
      }));

      let saved;
      await act(async () => {
        saved = await result.current.editComment('comment1', 'Hijacked');
        await result.current.deleteComment('comment1');
      });

      expect(saved).toBeUndefined();
      expect(mockShowNotification).toHaveBeenCalledWith('Only the author can edit this comment');
      expect(recordAction).not.toHaveBeenCalled();
      expect(set).not.toHaveBeenCalled();
      expect(runTransaction).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });

    describe('when the group no longer exists', () => {
      const recordWith = async operation => {
        const recordAction = vi.fn();
        const { result } = renderHook(() => useGroupOperations({ ...mockProps, recordAction }));
        await act(async () => {
          await operation(result.current);
        });
        return recordAction.mock.calls[0][0];
      };

      beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
      });

      afterEach(() => {
        console.error.mockRestore();
      });

      it('does not recreate the group when adding a comment', async () => {
        serverGroup = null;
        const recordAction = vi.fn();
        const { result } = renderHook(() => useGroupOperations({ ...mockProps, recordAction }));
        act(() => {
          result.current.setNewComment('Late comment');
        });
        await act(async () => {
          await result.current.addComment();
        });

        expect(serverGroup).toBeNull();
        expect(set).not.toHaveBeenCalled();
        expect(recordAction).not.toHaveBeenCalled();
        expect(mockShowNotification).toHaveBeenCalledWith('Error adding comment');
      });

      it('does not recreate the group when undoing a comment edit', async () => {
        const action = await recordWith(ops => ops.editComment('comment1', 'Updated'));
        serverGroup = null;

        const showNotification = await undoAction(action);

        expect(serverGroup).toBeNull();
        expect(set).not.toHaveBeenCalled();
        expect(showNotification).toHaveBeenCalledWith('Undo failed');
      });

      it('does not recreate the group when undoing a comment delete', async () => {
        const action = await recordWith(ops => ops.deleteComment('comment1'));
        serverGroup = null;

        const showNotification = await undoAction(action);

        expect(serverGroup).toBeNull();
        expect(set).not.toHaveBeenCalled();
        expect(showNotification).toHaveBeenCalledWith('Undo failed');
      });
    });

    it('undoing a delete restores the only comment while the group exists', async () => {
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroupOperations({ ...mockProps, recordAction }));
      await act(async () => {
        await result.current.deleteComment('comment1');
      });
      delete serverGroup.comments;

      await undoAction(recordAction.mock.calls[0][0]);

      expect(serverGroup).toEqual({ name: 'Group', cardIds: ['card-1'], comments: { comment1: existingComment } });
    });
  });

  describe('State Management', () => {
    it('should update new comment text', () => {
      const { result } = renderHook(() => useGroupOperations(mockProps));

      act(() => {
        result.current.setNewComment('New comment text');
      });

      expect(result.current.newComment).toBe('New comment text');
    });

    it('should update emoji picker position', () => {
      const { result } = renderHook(() => useGroupOperations(mockProps));

      const newPosition = { top: 100, left: 200 };

      act(() => {
        result.current.setEmojiPickerPosition(newPosition);
      });

      expect(result.current.emojiPickerPosition).toEqual(newPosition);
    });
  });

  describe('Error Handling', () => {
    it('should handle missing user gracefully', () => {
      const propsWithoutUser = {
        ...mockProps,
        user: null
      };
      const { result } = renderHook(() => useGroupOperations(propsWithoutUser));

      expect(result.current.hasUserReactedWithEmoji('👍')).toBe(false);
      expect(result.current.isCommentAuthor({ createdBy: 'user1' })).toBe(false);
    });

    it('should handle missing group data gracefully', () => {
      const propsWithoutGroupData = {
        ...mockProps,
        groupData: {}
      };
      const { result } = renderHook(() => useGroupOperations(propsWithoutGroupData));

      expect(result.current.hasUserReactedWithEmoji('👍')).toBe(false);
    });
  });
});
