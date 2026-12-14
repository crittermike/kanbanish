import { renderHook, act } from '@testing-library/react';
import { remove, set } from 'firebase/database';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { areReactionsAllowed } from '../utils/workflowUtils';
import { useGroupOperations } from './useGroupOperations';

// Mock Firebase
vi.mock('../utils/firebase', () => ({
  database: {}
}));

vi.mock('firebase/database', () => ({
  ref: vi.fn(),
  set: vi.fn(),
  remove: vi.fn()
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
  beforeEach(() => {
    vi.clearAllMocks();
    areReactionsAllowed.mockReturnValue(true);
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

    it('allows reactions during review phases', async () => {
      const props = {
        ...mockProps,
        retrospectiveMode: true,
        workflowPhase: 'RESULTS',
        groupData: {}
      };
      const { result } = renderHook(() => useGroupOperations(props));

      await act(async () => {
        await result.current.addReaction({ stopPropagation: vi.fn() }, '👍');
      });

      expect(set).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('removes an existing reaction', async () => {
      const { result } = renderHook(() => useGroupOperations(mockProps));

      await act(async () => {
        await result.current.addReaction({ stopPropagation: vi.fn() }, '👍');
      });

      expect(remove).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });
  });

  describe('when saving a reaction fails', () => {
    const react = async emoji => {
      const { result } = renderHook(() => useGroupOperations(mockProps));
      await act(async () => {
        await result.current.addReaction({ stopPropagation: vi.fn() }, emoji);
      });
    };

    it('shows an error when adding a reaction fails', async () => {
      set.mockRejectedValueOnce(new Error('denied'));
      await react('🎉');
      expect(mockShowNotification).toHaveBeenCalledWith('Error saving reaction');
      expect(remove).not.toHaveBeenCalled();
    });

    it('shows an error when removing a reaction fails', async () => {
      remove.mockRejectedValueOnce(new Error('denied'));
      await react('👍');
      expect(mockShowNotification).toHaveBeenCalledWith('Error saving reaction');
      expect(set).not.toHaveBeenCalled();
    });

    it('reverts the user marker when the count write fails after adding', async () => {
      set.mockResolvedValueOnce().mockRejectedValueOnce(new Error('denied'));
      await react('🎉');
      expect(mockShowNotification).toHaveBeenCalledWith('Error saving reaction');
      expect(remove).toHaveBeenCalledTimes(1);
    });

    it('restores the user marker when the count write fails after removing', async () => {
      set.mockRejectedValueOnce(new Error('denied'));
      await react('👍');
      expect(mockShowNotification).toHaveBeenCalledWith('Error saving reaction');
      expect(set).toHaveBeenCalledTimes(2);
      expect(set.mock.calls[1][1]).toBe(true);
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
    const commentPath = 'boards/board-123/columns/column-456/groups/group-789/comments/comment1';
    const existingComment = mockProps.groupData.comments.comment1;

    it('records an undoable edit that restores the previous comment', async () => {
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroupOperations({ ...mockProps, recordAction }));

      await act(async () => {
        await result.current.editComment('comment1', '  Updated  ');
      });

      const updatedComment = { ...existingComment, content: 'Updated' };
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Comment edited',
        undo: [{ type: 'set', path: commentPath, value: existingComment }],
        redo: [{ type: 'set', path: commentPath, value: updatedComment }]
      });
      expect(set).toHaveBeenCalledWith(undefined, updatedComment);
    });

    it('records an undoable delete that restores the full comment', async () => {
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroupOperations({ ...mockProps, recordAction }));

      await act(async () => {
        await result.current.deleteComment('comment1');
      });

      expect(recordAction).toHaveBeenCalledWith({
        description: 'Comment deleted',
        undo: [{ type: 'set', path: commentPath, value: existingComment }],
        redo: [{ type: 'remove', path: commentPath }]
      });
      expect(remove).toHaveBeenCalled();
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

      const newPath = 'boards/board-123/columns/column-456/groups/group-789/comments/mock-id-123';
      const commentData = set.mock.calls[0][1];
      expect(commentData).toEqual(expect.objectContaining({ content: 'New comment', createdBy: 'user1' }));
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Comment added',
        undo: [{ type: 'remove', path: newPath }],
        redo: [{ type: 'set', path: newPath, value: commentData }]
      });
    });

    it('does not record an add that fails to save', async () => {
      const recordAction = vi.fn();
      set.mockRejectedValueOnce(new Error('denied'));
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
      set.mockRejectedValueOnce(new Error('denied'));
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result } = renderHook(() => useGroupOperations({ ...mockProps, recordAction }));

      await act(async () => {
        await result.current.editComment('comment1', 'Updated');
      });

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
      consoleSpy.mockRestore();
    });

    it('ignores edits and deletes from non-authors', async () => {
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroupOperations({
        ...mockProps,
        user: { uid: 'user2' },
        recordAction
      }));

      await act(async () => {
        await result.current.editComment('comment1', 'Hijacked');
        await result.current.deleteComment('comment1');
      });

      expect(recordAction).not.toHaveBeenCalled();
      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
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
