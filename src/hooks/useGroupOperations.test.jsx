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

    it('closes the emoji picker on a click outside it, but not inside it or on the Add reaction button', () => {
      const picker = document.createElement('div');
      picker.className = 'emoji-picker';
      const pickerOption = document.createElement('button');
      picker.appendChild(pickerOption);
      const reactionButton = document.createElement('button');
      reactionButton.className = 'card-hover-action emoji-action';
      const outside = document.createElement('div');
      document.body.append(picker, reactionButton, outside);

      try {
        const { result } = renderHook(() => useGroupOperations(mockProps));
        act(() => {
          result.current.setShowEmojiPicker(true);
        });

        act(() => {
          pickerOption.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
          reactionButton.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        });
        expect(result.current.showEmojiPicker).toBe(true);

        act(() => {
          outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        });
        expect(result.current.showEmojiPicker).toBe(false);
      } finally {
        picker.remove();
        reactionButton.remove();
        outside.remove();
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
