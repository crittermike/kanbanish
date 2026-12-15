import { renderHook, act } from '@testing-library/react';
import { ref, set, remove } from 'firebase/database';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { areInteractionsDisabled } from '../utils/retrospectiveModeUtils';
import {
  areCommentsAllowed,
  areReactionsAllowed,
  areInteractionsRevealed,
  isCardEditingAllowed,
  isCardMetadataEditingAllowed
} from '../utils/workflowUtils';
import { useCardOperations } from './useCardOperations';

// Mock Firebase
vi.mock('../utils/firebase', () => ({
  database: {}
}));

vi.mock('firebase/database', () => ({
  ref: vi.fn(() => 'mock-ref'),
  set: vi.fn(() => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve()),
  increment: vi.fn(delta => ({ increment: delta }))
}));

// Mock utilities
vi.mock('../utils/linkify', () => ({
  linkifyText: vi.fn(text => text)
}));

vi.mock('../utils/retrospectiveModeUtils', () => ({
  areInteractionsDisabled: vi.fn(() => false)
}));

vi.mock('../utils/workflowUtils', () => ({
  areInteractionsRevealed: vi.fn(() => false),
  isCardEditingAllowed: vi.fn(() => true),
  areCommentsAllowed: vi.fn(() => true),
  areReactionsAllowed: vi.fn(() => true),
  isCardMetadataEditingAllowed: vi.fn(() => true)
}));
// Mock the NotificationContext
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


const createMockProps = (overrides = {}) => ({
  boardId: 'board-123',
  columnId: 'column-456',
  cardId: 'card-789',
  cardData: {
    content: 'Test card content',
    votes: 0,
    created: 123456,
    createdBy: 'user1',
    voters: {},
    reactions: {},
    comments: {}
  },
  user: { uid: 'user1' },
  multipleVotesAllowed: false,
  retrospectiveMode: false,
  workflowPhase: 'CREATION',
  votesPerUser: 3,
  getUserVoteCount: vi.fn(() => 0),
  ...overrides
});

describe('useCardOperations', () => {
  let mockProps;

  beforeEach(() => {
    vi.clearAllMocks();
    mockProps = createMockProps();
    areCommentsAllowed.mockReturnValue(true);
    areReactionsAllowed.mockReturnValue(true);
    isCardMetadataEditingAllowed.mockReturnValue(true);
  });

  describe('Initial State', () => {
    it('should initialize isEditing to false', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      expect(result.current.isEditing).toBe(false);
    });

    it('should initialize showEmojiPicker to false', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      expect(result.current.showEmojiPicker).toBe(false);
    });

    it('should initialize showComments to false', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      expect(result.current.showComments).toBe(false);
    });

    it('should initialize newComment to empty string', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      expect(result.current.newComment).toBe('');
    });

    it('should initialize editedContent from cardData.content', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      expect(result.current.editedContent).toBe('Test card content');
    });

    it('should initialize editedContent to empty string when cardData.content is null', () => {
      const props = createMockProps({
        cardData: { ...mockProps.cardData, content: null }
      });
      const { result } = renderHook(() => useCardOperations(props));
      expect(result.current.editedContent).toBe('');
    });
  });

  describe('Authorship', () => {
    it('should return true when user.uid matches cardData.createdBy', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      expect(result.current.isCardAuthor()).toBe(true);
    });

    it('should return false when user.uid differs from cardData.createdBy', () => {
      const props = createMockProps({
        user: { uid: 'user2' }
      });
      const { result } = renderHook(() => useCardOperations(props));
      expect(result.current.isCardAuthor()).toBe(false);
    });

    it('should return true when cardData.createdBy is null (backward compat)', () => {
      const props = createMockProps({
        cardData: { ...mockProps.cardData, createdBy: null }
      });
      const { result } = renderHook(() => useCardOperations(props));
      expect(result.current.isCardAuthor()).toBe(true);
    });

    it('should return true when cardData.createdBy is undefined (backward compat)', () => {
      const props = createMockProps({
        cardData: { ...mockProps.cardData, createdBy: undefined }
      });
      const { result } = renderHook(() => useCardOperations(props));
      expect(result.current.isCardAuthor()).toBe(true);
    });

    it('should return true for isCommentAuthor when comment.createdBy matches user', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      expect(result.current.isCommentAuthor({ createdBy: 'user1' })).toBe(true);
    });

    it('should return false for isCommentAuthor when comment.createdBy differs', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      expect(result.current.isCommentAuthor({ createdBy: 'user2' })).toBe(false);
    });

    it('should return true for isCommentAuthor when comment.createdBy is null (backward compat)', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      expect(result.current.isCommentAuthor({ createdBy: null })).toBe(true);
    });

    it('should return true for isCommentAuthor when comment.createdBy is undefined', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      expect(result.current.isCommentAuthor({ createdBy: undefined })).toBe(true);
    });
  });

  describe('Toggle Edit Mode', () => {
    it('should set isEditing to true for card author', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      const mockEvent = { stopPropagation: vi.fn() };

      act(() => {
        result.current.toggleEditMode(mockEvent);
      });

      expect(result.current.isEditing).toBe(true);
      expect(mockEvent.stopPropagation).toHaveBeenCalled();
    });

    it('should show notification for non-author', () => {
      const props = createMockProps({ user: { uid: 'user2' } });
      const { result } = renderHook(() => useCardOperations(props));
      const mockEvent = { stopPropagation: vi.fn() };

      act(() => {
        result.current.toggleEditMode(mockEvent);
      });

      expect(result.current.isEditing).toBe(false);
      expect(mockShowNotification).toHaveBeenCalledWith('Only the author can edit this card');
    });

    it('should reset editedContent to cardData.content when toggling', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      const mockEvent = { stopPropagation: vi.fn() };

      // Modify editedContent first
      act(() => {
        result.current.setEditedContent('Modified content');
      });
      expect(result.current.editedContent).toBe('Modified content');

      // Toggle edit mode should reset it
      act(() => {
        result.current.toggleEditMode(mockEvent);
      });

      expect(result.current.editedContent).toBe('Test card content');
    });

    it('should not enter edit mode when workflow phase disallows it', () => {
      isCardEditingAllowed.mockReturnValue(false);

      const props = createMockProps({ retrospectiveMode: true });
      const { result } = renderHook(() => useCardOperations(props));
      const mockEvent = { stopPropagation: vi.fn() };

      act(() => {
        result.current.toggleEditMode(mockEvent);
      });

      expect(result.current.isEditing).toBe(false);
      // Should NOT show notification for workflow restrictions (silent)
      expect(mockShowNotification).not.toHaveBeenCalled();

      // Reset mock
      isCardEditingAllowed.mockReturnValue(true);
    });

    it('should toggle isEditing back to false when called while editing', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      const mockEvent = { stopPropagation: vi.fn() };

      act(() => {
        result.current.toggleEditMode(mockEvent);
      });
      expect(result.current.isEditing).toBe(true);

      act(() => {
        result.current.toggleEditMode(mockEvent);
      });
      expect(result.current.isEditing).toBe(false);
    });

    it('should handle being called without an event object', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      act(() => {
        result.current.toggleEditMode();
      });

      expect(result.current.isEditing).toBe(true);
    });
  });

  describe('Delete Card', () => {
    afterEach(() => {
      window.confirm.mockRestore();
    });

    it('deletes after confirming when called without an event', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      const { result } = renderHook(() => useCardOperations(mockProps));

      let deleted;
      await act(async () => {
        deleted = await result.current.deleteCard();
      });

      expect(window.confirm).toHaveBeenCalledWith('Are you sure you want to delete this card?');
      expect(remove).toHaveBeenCalledWith('mock-ref');
      expect(mockShowNotification).toHaveBeenCalledWith('Card deleted', expect.objectContaining({ actionLabel: 'Undo' }));
      expect(deleted).toBe(true);
    });

    it('keeps the card when the confirm is cancelled', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      const { result } = renderHook(() => useCardOperations(mockProps));

      let deleted;
      await act(async () => {
        deleted = await result.current.deleteCard({ stopPropagation: vi.fn() });
      });

      expect(remove).not.toHaveBeenCalled();
      expect(deleted).toBe(false);
    });

    it('calls onConfirm before the write so callers do not wait on it', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      remove.mockReturnValueOnce(new Promise(() => {}));
      const onConfirm = vi.fn();
      const { result } = renderHook(() => useCardOperations(mockProps));

      act(() => {
        result.current.deleteCard(undefined, { onConfirm });
      });

      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledWith('mock-ref');
    });

    it('does not call onConfirm when the confirm is cancelled', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      const onConfirm = vi.fn();
      const { result } = renderHook(() => useCardOperations(mockProps));

      await act(async () => {
        await result.current.deleteCard(undefined, { onConfirm });
      });

      expect(onConfirm).not.toHaveBeenCalled();
    });
  });

  describe('Save Card Changes', () => {
    it('should save trimmed content via Firebase set()', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      const mockEvent = { stopPropagation: vi.fn() };

      // Enter edit mode and change content
      act(() => {
        result.current.toggleEditMode(mockEvent);
      });
      act(() => {
        result.current.setEditedContent('Updated content');
      });

      await act(async () => {
        await result.current.saveCardChanges();
      });

      expect(set).toHaveBeenCalledWith('mock-ref', {
        ...mockProps.cardData,
        content: 'Updated content',
        displayName: '',
        userColor: ''
      });
      expect(mockShowNotification).not.toHaveBeenCalled();
      expect(result.current.isEditing).toBe(false);
    });

    it('should delete card when content is empty', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      act(() => {
        result.current.setEditedContent('   ');
      });

      await act(async () => {
        await result.current.saveCardChanges();
      });

      expect(remove).toHaveBeenCalledWith('mock-ref');
      expect(mockShowNotification).toHaveBeenCalledWith('Card deleted', expect.objectContaining({ actionLabel: 'Undo', timeoutMs: 6000 }));
    });

    it('should not save when boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useCardOperations(props));

      await act(async () => {
        await result.current.saveCardChanges();
      });

      expect(set).not.toHaveBeenCalled();
    });
  });

  describe('Voting', () => {
    it('should call set() on votes and voters refs when upvoting', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.upvoteCard(mockEvent);
      });

      expect(mockEvent.stopPropagation).toHaveBeenCalled();
      // ref is called for: cardRef (useMemo) + votesRef + voterRef
      expect(ref).toHaveBeenCalled();
      expect(set).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should not go below 0 votes when downvoting', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.downvoteCard(mockEvent);
      });

      // cardData.votes is 0, so downvote should be rejected
      expect(mockShowNotification).toHaveBeenCalledWith("Can't have negative votes");
      expect(set).not.toHaveBeenCalled();
    });

    it('should remove the vote when upvoting again in single-vote mode', async () => {
      const props = createMockProps({
        cardData: {
          ...createMockProps().cardData,
          votes: 1,
          voters: { user1: 1 }
        }
      });
      const { result } = renderHook(() => useCardOperations(props));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.upvoteCard(mockEvent);
      });

      expect(set).toHaveBeenCalledWith(expect.anything(), { increment: -1 });
      expect(remove).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should show notification when interactions are disabled', async () => {
      areInteractionsDisabled.mockReturnValue(true);

      const { result } = renderHook(() => useCardOperations(mockProps));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.upvoteCard(mockEvent);
      });

      expect(mockShowNotification).toHaveBeenCalledWith('Voting is disabled until cards are revealed');

      // Reset mock
      areInteractionsDisabled.mockReturnValue(false);
    });

    it('should show frozen message when interactions are revealed', async () => {
      areInteractionsDisabled.mockReturnValue(true);
      areInteractionsRevealed.mockReturnValue(true);

      const { result } = renderHook(() => useCardOperations(mockProps));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.upvoteCard(mockEvent);
      });

      expect(mockShowNotification).toHaveBeenCalledWith('Voting is now frozen - no more changes allowed');

      // Reset mocks
      areInteractionsDisabled.mockReturnValue(false);
      areInteractionsRevealed.mockReturnValue(false);
    });

    it('should not vote when user is null', async () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useCardOperations(props));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.upvoteCard(mockEvent);
      });

      expect(set).not.toHaveBeenCalled();
    });

    it('should not vote when boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useCardOperations(props));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.upvoteCard(mockEvent);
      });

      expect(set).not.toHaveBeenCalled();
    });

    it('should enforce vote limit in retrospective mode', async () => {
      const props = createMockProps({
        retrospectiveMode: true,
        votesPerUser: 3,
        getUserVoteCount: vi.fn(() => 3)
      });
      const { result } = renderHook(() => useCardOperations(props));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.upvoteCard(mockEvent);
      });

      expect(mockShowNotification).toHaveBeenCalledWith("You've reached your vote limit (3 votes)");
    });

    it('should remove vote when voting opposite direction in single-vote mode', async () => {
      const props = createMockProps({
        cardData: {
          ...createMockProps().cardData,
          votes: 1,
          voters: { user1: 1 }
        }
      });
      const { result } = renderHook(() => useCardOperations(props));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.downvoteCard(mockEvent);
      });

      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should allow multiple votes when multipleVotesAllowed is true', async () => {
      const props = createMockProps({
        multipleVotesAllowed: true,
        cardData: {
          ...createMockProps().cardData,
          votes: 1,
          voters: { user1: 1 }
        }
      });
      const { result } = renderHook(() => useCardOperations(props));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.upvoteCard(mockEvent);
      });

      expect(set).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should show an error when saving the vote fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      set.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
      const { result } = renderHook(() => useCardOperations(mockProps));

      await act(async () => {
        await result.current.upvoteCard({ stopPropagation: vi.fn() });
      });

      expect(mockShowNotification).toHaveBeenCalledWith('Error saving vote');
      expect(set).toHaveBeenCalledTimes(1);
      expect(remove).not.toHaveBeenCalled();
      console.error.mockRestore();
    });

    it('should ignore rapid repeat votes until the voter entry refreshes', async () => {
      const props = createMockProps({ multipleVotesAllowed: true });
      const { result, rerender } = renderHook(p => useCardOperations(p), { initialProps: props });

      await act(async () => {
        await Promise.all([
          result.current.upvoteCard({ stopPropagation: vi.fn() }),
          result.current.upvoteCard({ stopPropagation: vi.fn() })
        ]);
      });
      await act(async () => {
        await result.current.upvoteCard({ stopPropagation: vi.fn() });
      });

      expect(set.mock.calls.map(call => call[1])).toEqual([{ increment: 1 }, 1]);

      rerender({ ...props, cardData: { ...props.cardData, votes: 1, voters: { user1: 1 } } });
      await act(async () => {
        await result.current.upvoteCard({ stopPropagation: vi.fn() });
      });

      expect(set.mock.calls.map(call => call[1])).toEqual([{ increment: 1 }, 1, { increment: 1 }, 2]);
    });

    it('should not block voting on another card after paging the same hook', async () => {
      const props = createMockProps({ multipleVotesAllowed: true });
      const { result, rerender } = renderHook(p => useCardOperations(p), { initialProps: props });

      await act(async () => {
        await result.current.upvoteCard({ stopPropagation: vi.fn() });
      });

      // Page to card B before card A's voter entry refreshes
      rerender({ ...props, cardId: 'card-B' });
      await act(async () => {
        await result.current.upvoteCard({ stopPropagation: vi.fn() });
      });
      expect(set.mock.calls.map(call => call[1])).toEqual([{ increment: 1 }, 1, { increment: 1 }, 1]);

      // Back on card A, its unrefreshed vote is still guarded
      rerender(props);
      await act(async () => {
        await result.current.upvoteCard({ stopPropagation: vi.fn() });
      });
      expect(set).toHaveBeenCalledTimes(4);
    });

    it('should accept votes after a refreshed vote is reset back to zero', async () => {
      const props = createMockProps({ multipleVotesAllowed: true });
      const { result, rerender } = renderHook(p => useCardOperations(p), { initialProps: props });

      await act(async () => {
        await result.current.upvoteCard({ stopPropagation: vi.fn() });
      });
      rerender({ ...props, cardData: { ...props.cardData, votes: 1, voters: { user1: 1 } } });
      // Reset all votes clears the voter entry back to the vote's starting value
      rerender(props);
      await act(async () => {
        await result.current.upvoteCard({ stopPropagation: vi.fn() });
      });

      expect(set.mock.calls.map(call => call[1])).toEqual([{ increment: 1 }, 1, { increment: 1 }, 1]);
    });

    it('should accept a vote when the voter entry refreshes before the save resolves', async () => {
      const props = createMockProps({ multipleVotesAllowed: true });
      let finishVoterWrite;
      set.mockImplementationOnce(() => Promise.resolve())
        .mockImplementationOnce(() => new Promise(resolve => { finishVoterWrite = resolve; }));
      const { result, rerender } = renderHook(p => useCardOperations(p), { initialProps: props });

      let firstVote;
      await act(async () => {
        firstVote = result.current.upvoteCard({ stopPropagation: vi.fn() });
      });
      rerender({ ...props, cardData: { ...props.cardData, votes: 1, voters: { user1: 1 } } });
      rerender(props);
      await act(async () => {
        finishVoterWrite();
        await firstVote;
      });
      await act(async () => {
        await result.current.upvoteCard({ stopPropagation: vi.fn() });
      });

      expect(set.mock.calls.map(call => call[1])).toEqual([{ increment: 1 }, 1, { increment: 1 }, 1]);
    });

    it('should accept a new vote after a failed save', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      set.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
      const { result } = renderHook(() => useCardOperations(createMockProps()));

      await act(async () => {
        await result.current.upvoteCard({ stopPropagation: vi.fn() });
      });
      await act(async () => {
        await result.current.upvoteCard({ stopPropagation: vi.fn() });
      });

      expect(set.mock.calls.map(call => call[1])).toEqual([{ increment: 1 }, { increment: 1 }, 1]);
      console.error.mockRestore();
    });

    it('should restore the total when saving the voter entry fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      set.mockResolvedValueOnce().mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
      const props = createMockProps({
        cardData: { ...createMockProps().cardData, votes: 2 }
      });
      const { result } = renderHook(() => useCardOperations(props));

      await act(async () => {
        await result.current.upvoteCard({ stopPropagation: vi.fn() });
      });

      // The rollback is a relative decrement, so votes others saved meanwhile are kept
      expect(set.mock.calls.map(call => call[1])).toEqual([{ increment: 1 }, 1, { increment: -1 }]);
      expect(mockShowNotification).toHaveBeenCalledWith('Error saving vote');
      console.error.mockRestore();
    });

    it('should keep another participant\'s vote saved before the rollback', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      let serverTotal = 2;
      let call = 0;
      set.mockImplementation((_ref, value) => {
        call += 1;
        if (value && typeof value.increment === 'number') {
          serverTotal += value.increment;
          // Another participant's vote lands right after ours (total 3 -> 4)
          if (call === 1) serverTotal += 1;
          return Promise.resolve();
        }
        return Promise.reject(new Error('PERMISSION_DENIED'));
      });
      const props = createMockProps({
        cardData: { ...createMockProps().cardData, votes: 2 }
      });
      const { result } = renderHook(() => useCardOperations(props));

      await act(async () => {
        await result.current.upvoteCard({ stopPropagation: vi.fn() });
      });

      expect(serverTotal).toBe(3);
      set.mockImplementation(() => Promise.resolve());
      console.error.mockRestore();
    });

    it('should restore the total when clearing the voter entry fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      remove.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
      const props = createMockProps({
        cardData: { ...createMockProps().cardData, votes: 1, voters: { user1: 1 } }
      });
      const { result } = renderHook(() => useCardOperations(props));

      await act(async () => {
        await result.current.upvoteCard({ stopPropagation: vi.fn() });
      });

      expect(set.mock.calls.map(call => call[1])).toEqual([{ increment: -1 }, { increment: 1 }]);
      expect(mockShowNotification).toHaveBeenCalledWith('Error saving vote');
      console.error.mockRestore();
    });
  });

  describe('Reactions', () => {
    it('should return true for hasUserReactedWithEmoji when user has reacted', () => {
      const props = createMockProps({
        cardData: {
          ...createMockProps().cardData,
          reactions: {
            '👍': { count: 1, users: { user1: true } }
          }
        }
      });
      const { result } = renderHook(() => useCardOperations(props));
      expect(result.current.hasUserReactedWithEmoji('👍')).toBe(true);
    });

    it('should return false for hasUserReactedWithEmoji when user has not reacted', () => {
      const props = createMockProps({
        cardData: {
          ...createMockProps().cardData,
          reactions: {
            '👍': { count: 1, users: { user2: true } }
          }
        }
      });
      const { result } = renderHook(() => useCardOperations(props));
      expect(result.current.hasUserReactedWithEmoji('👍')).toBe(false);
    });

    it('should return false for hasUserReactedWithEmoji with missing reactions data', () => {
      const props = createMockProps({
        cardData: { ...createMockProps().cardData, reactions: {} }
      });
      const { result } = renderHook(() => useCardOperations(props));
      expect(result.current.hasUserReactedWithEmoji('👍')).toBe(false);
    });

    it('should return false for hasUserReactedWithEmoji with null reactions', () => {
      const props = createMockProps({
        cardData: { ...createMockProps().cardData, reactions: null }
      });
      const { result } = renderHook(() => useCardOperations(props));
      expect(result.current.hasUserReactedWithEmoji('👍')).toBe(false);
    });

    it('should show notification when adding reaction with interactions disabled', async () => {
      areReactionsAllowed.mockReturnValue(false);

      const { result } = renderHook(() => useCardOperations(mockProps));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.addReaction(mockEvent, '👍');
      });

      expect(mockShowNotification).toHaveBeenCalledWith('Reactions are disabled until cards are revealed');

      areReactionsAllowed.mockReturnValue(true);
    });

    it('allows reactions even when voting is frozen for review', async () => {
      areInteractionsDisabled.mockReturnValue(true);
      areInteractionsRevealed.mockReturnValue(true);

      const { result } = renderHook(() => useCardOperations(mockProps));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.addReaction(mockEvent, '👍');
      });

      expect(set).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();

      areInteractionsDisabled.mockReturnValue(false);
      areInteractionsRevealed.mockReturnValue(false);
    });

    it('should add a new reaction via Firebase set()', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.addReaction(mockEvent, '👍');
      });

      expect(set).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should remove an existing reaction', async () => {
      const props = createMockProps({
        cardData: {
          ...createMockProps().cardData,
          reactions: {
            '👍': { count: 1, users: { user1: true } }
          }
        }
      });
      const { result } = renderHook(() => useCardOperations(props));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.addReaction(mockEvent, '👍');
      });

      expect(remove).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    describe('when saving a reaction fails', () => {
      const reactedProps = () => createMockProps({
        cardData: {
          ...createMockProps().cardData,
          reactions: { '👍': { count: 1, users: { user1: true } } }
        }
      });
      const react = async props => {
        const { result } = renderHook(() => useCardOperations(props));
        await act(async () => {
          await result.current.addReaction({ stopPropagation: vi.fn() }, '👍');
        });
      };

      it('shows an error when adding a reaction fails', async () => {
        set.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
        await react(mockProps);
        expect(mockShowNotification).toHaveBeenCalledWith('Error saving reaction');
        expect(remove).not.toHaveBeenCalled();
      });

      it('shows an error when removing a reaction fails', async () => {
        remove.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
        await react(reactedProps());
        expect(mockShowNotification).toHaveBeenCalledWith('Error saving reaction');
        expect(set).not.toHaveBeenCalled();
      });

      it('reverts the user marker when the count write fails after adding', async () => {
        set.mockResolvedValueOnce().mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
        await react(mockProps);
        expect(mockShowNotification).toHaveBeenCalledWith('Error saving reaction');
        expect(remove).toHaveBeenCalledTimes(1);
      });

      it('restores the user marker when the count write fails after removing', async () => {
        set.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
        await react(reactedProps());
        expect(mockShowNotification).toHaveBeenCalledWith('Error saving reaction');
        expect(set).toHaveBeenCalledTimes(2);
        expect(set).toHaveBeenLastCalledWith('mock-ref', true);
      });
    });

    it('should not add reaction when user is null', async () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useCardOperations(props));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.addReaction(mockEvent, '👍');
      });

      expect(set).not.toHaveBeenCalled();
    });

    it('should not add reaction when boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useCardOperations(props));
      const mockEvent = { stopPropagation: vi.fn() };

      await act(async () => {
        await result.current.addReaction(mockEvent, '👍');
      });

      expect(set).not.toHaveBeenCalled();
    });
  });

  describe('Comments', () => {
    it('should toggle showComments and close emoji picker', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      // Open emoji picker first
      act(() => {
        result.current.setShowEmojiPicker(true);
      });
      expect(result.current.showEmojiPicker).toBe(true);

      // Toggle comments
      act(() => {
        result.current.toggleComments();
      });

      expect(result.current.showComments).toBe(true);
      expect(result.current.showEmojiPicker).toBe(false);
    });

    it('should toggle showComments back to false', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      act(() => {
        result.current.toggleComments();
      });
      expect(result.current.showComments).toBe(true);

      act(() => {
        result.current.toggleComments();
      });
      expect(result.current.showComments).toBe(false);
    });

    it('should show notification when adding comment with interactions disabled', async () => {
      areCommentsAllowed.mockReturnValue(false);

      const { result } = renderHook(() => useCardOperations(mockProps));

      act(() => {
        result.current.setNewComment('A test comment');
      });

      await act(async () => {
        await result.current.addComment();
      });

      expect(mockShowNotification).toHaveBeenCalledWith('Comments are disabled until cards are revealed');
    });

    it('should add a comment via Firebase set()', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      act(() => {
        result.current.setNewComment('A test comment');
      });

      await act(async () => {
        await result.current.addComment();
      });

      expect(set).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
      expect(result.current.newComment).toBe('');
    });

    it('records an undoable add that removes the new comment', async () => {
      const recordAction = vi.fn();
      const { result } = renderHook(() => useCardOperations({ ...mockProps, recordAction }));

      act(() => {
        result.current.setNewComment('A test comment');
      });
      await act(async () => {
        await result.current.addComment();
      });

      expect(recordAction).toHaveBeenCalledTimes(1);
      const action = recordAction.mock.calls[0][0];
      const commentData = set.mock.calls[0][1];
      expect(action.description).toBe('Comment added');
      expect(action.undo).toEqual([{ type: 'remove', path: expect.stringMatching(/^boards\/board-123\/columns\/column-456\/cards\/card-789\/comments\/comment_\d+$/) }]);
      expect(action.redo).toEqual([{ type: 'set', path: action.undo[0].path, value: commentData }]);
      expect(commentData).toEqual(expect.objectContaining({ content: 'A test comment', createdBy: 'user1' }));
    });

    it('shows an error and keeps the draft when adding a comment fails', async () => {
      const recordAction = vi.fn();
      set.mockRejectedValueOnce(new Error('denied'));
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result } = renderHook(() => useCardOperations({ ...mockProps, recordAction }));

      act(() => {
        result.current.setNewComment('A test comment');
      });
      await act(async () => {
        await result.current.addComment();
      });

      expect(mockShowNotification).toHaveBeenCalledWith('Error adding comment');
      expect(recordAction).not.toHaveBeenCalled();
      expect(result.current.newComment).toBe('A test comment');
      consoleSpy.mockRestore();
    });

    it('stores a new comment trimmed so leading spaces do not render as code', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      act(() => {
        result.current.setNewComment('    looks like code  \n');
      });

      await act(async () => {
        await result.current.addComment();
      });

      expect(set).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ content: 'looks like code' })
      );
    });

    it('should not add empty comment', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      await act(async () => {
        await result.current.addComment();
      });

      expect(set).not.toHaveBeenCalled();
    });

    it('should not add comment when boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useCardOperations(props));

      act(() => {
        result.current.setNewComment('A test comment');
      });

      await act(async () => {
        await result.current.addComment();
      });

      expect(set).not.toHaveBeenCalled();
    });

    it('should edit a comment the user authored', async () => {
      const props = createMockProps({
        cardData: {
          ...createMockProps().cardData,
          comments: {
            comment1: { content: 'Original', createdBy: 'user1', timestamp: 123 }
          }
        }
      });
      const { result } = renderHook(() => useCardOperations(props));

      await act(async () => {
        await result.current.editComment('comment1', 'Updated comment');
      });

      expect(set).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should not allow editing a comment by another user', async () => {
      const props = createMockProps({
        cardData: {
          ...createMockProps().cardData,
          comments: {
            comment1: { content: 'Original', createdBy: 'user2', timestamp: 123 }
          }
        }
      });
      const { result } = renderHook(() => useCardOperations(props));

      await act(async () => {
        await result.current.editComment('comment1', 'Updated comment');
      });

      expect(set).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Only the author can edit this comment');
    });

    it('should delete a comment the user authored', async () => {
      const props = createMockProps({
        cardData: {
          ...createMockProps().cardData,
          comments: {
            comment1: { content: 'Original', createdBy: 'user1', timestamp: 123 }
          }
        }
      });
      const { result } = renderHook(() => useCardOperations(props));

      await act(async () => {
        await result.current.deleteComment('comment1');
      });

      expect(remove).toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Comment deleted', expect.objectContaining({ actionLabel: 'Undo', timeoutMs: 6000 }));
    });

    it('should not allow deleting a comment by another user', async () => {
      const props = createMockProps({
        cardData: {
          ...createMockProps().cardData,
          comments: {
            comment1: { content: 'Original', createdBy: 'user2', timestamp: 123 }
          }
        }
      });
      const { result } = renderHook(() => useCardOperations(props));

      await act(async () => {
        await result.current.deleteComment('comment1');
      });

      expect(remove).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Only the author can delete this comment');
    });

    it('should not edit comment when interactions are disabled', async () => {
      areCommentsAllowed.mockReturnValue(false);

      const props = createMockProps({
        cardData: {
          ...createMockProps().cardData,
          comments: {
            comment1: { content: 'Original', createdBy: 'user1', timestamp: 123 }
          }
        }
      });
      const { result } = renderHook(() => useCardOperations(props));

      await act(async () => {
        await result.current.editComment('comment1', 'Updated');
      });

      expect(mockShowNotification).toHaveBeenCalledWith('Comment editing is disabled until cards are revealed');
    });

    it('should not delete comment when interactions are disabled', async () => {
      areCommentsAllowed.mockReturnValue(false);

      const props = createMockProps({
        cardData: {
          ...createMockProps().cardData,
          comments: {
            comment1: { content: 'Original', createdBy: 'user1', timestamp: 123 }
          }
        }
      });
      const { result } = renderHook(() => useCardOperations(props));

      await act(async () => {
        await result.current.deleteComment('comment1');
      });

      expect(mockShowNotification).toHaveBeenCalledWith('Comment deletion is disabled until cards are revealed');
    });

    it('should not edit nonexistent comment', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      await act(async () => {
        await result.current.editComment('nonexistent', 'Updated');
      });

      expect(set).not.toHaveBeenCalled();
    });

    it('should not delete nonexistent comment', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      await act(async () => {
        await result.current.deleteComment('nonexistent');
      });

      expect(remove).not.toHaveBeenCalled();
    });
  });

  describe('Metadata editing', () => {
    it('should update card color when metadata editing is allowed', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      await act(async () => {
        await result.current.setCardColor('#58a6ff');
      });

      expect(set).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalledWith('Card labels and colors are unavailable until cards are revealed');
    });

    it('should block card color updates before cards are revealed', async () => {
      isCardMetadataEditingAllowed.mockReturnValue(false);
      const { result } = renderHook(() => useCardOperations(mockProps));

      await act(async () => {
        await result.current.setCardColor('#58a6ff');
      });

      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Card labels and colors are unavailable until cards are revealed');
    });

    it('should update card tags when metadata editing is allowed', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      await act(async () => {
        await result.current.setCardTags(['bug', 'retro']);
      });

      expect(set).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalledWith('Card labels and colors are unavailable until cards are revealed');
    });

    it('should block card tag updates before cards are revealed', async () => {
      isCardMetadataEditingAllowed.mockReturnValue(false);
      const { result } = renderHook(() => useCardOperations(mockProps));

      await act(async () => {
        await result.current.setCardTags(['bug', 'retro']);
      });

      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Card labels and colors are unavailable until cards are revealed');
    });
  });

  describe('Metadata undo recording', () => {
    const colorPath = 'boards/board-123/columns/column-456/cards/card-789/color';
    const tagsPath = 'boards/board-123/columns/column-456/cards/card-789/tags';

    const renderWithCard = cardOverrides => {
      const recordAction = vi.fn();
      const props = createMockProps({ recordAction });
      props.cardData = { ...props.cardData, ...cardOverrides };
      const { result } = renderHook(() => useCardOperations(props));
      return { result, recordAction };
    };

    it('records color undo/redo from no color to a color', async () => {
      const { result, recordAction } = renderWithCard({});
      await act(async () => {
        await result.current.setCardColor('#58a6ff');
      });
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card color changed',
        undo: [{ type: 'remove', path: colorPath }],
        redo: [{ type: 'set', path: colorPath, value: '#58a6ff' }]
      });
    });

    it('records color undo/redo from a color to no color', async () => {
      const { result, recordAction } = renderWithCard({ color: '#58a6ff' });
      await act(async () => {
        await result.current.setCardColor(null);
      });
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card color changed',
        undo: [{ type: 'set', path: colorPath, value: '#58a6ff' }],
        redo: [{ type: 'remove', path: colorPath }]
      });
    });

    it('records nothing when the color is unchanged', async () => {
      const { result, recordAction } = renderWithCard({ color: '#58a6ff' });
      await act(async () => {
        await result.current.setCardColor('#58a6ff');
      });
      expect(recordAction).not.toHaveBeenCalled();
    });

    it('records nothing when the color write fails', async () => {
      set.mockImplementationOnce(() => Promise.reject(new Error('fail')));
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result, recordAction } = renderWithCard({});
      await act(async () => {
        await result.current.setCardColor('#58a6ff');
      });
      expect(recordAction).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Could not change the card color. Please try again.');
      consoleSpy.mockRestore();
    });

    it('shows an error and records nothing when the label write fails', async () => {
      set.mockImplementationOnce(() => Promise.reject(new Error('fail')));
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result, recordAction } = renderWithCard({});
      await act(async () => {
        await result.current.setCardTags(['bug']);
      });
      expect(recordAction).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Could not change the card labels. Please try again.');
      consoleSpy.mockRestore();
    });

    it('shows no error when the color and labels save', async () => {
      const { result } = renderWithCard({});
      await act(async () => {
        await result.current.setCardColor('#58a6ff');
        await result.current.setCardTags(['bug']);
      });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('records label undo/redo from no labels to labels', async () => {
      const { result, recordAction } = renderWithCard({});
      await act(async () => {
        await result.current.setCardTags(['bug']);
      });
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card labels changed',
        undo: [{ type: 'remove', path: tagsPath }],
        redo: [{ type: 'set', path: tagsPath, value: ['bug'] }]
      });
    });

    it('records label undo/redo from labels to no labels', async () => {
      const { result, recordAction } = renderWithCard({ tags: ['bug'] });
      await act(async () => {
        await result.current.setCardTags([]);
      });
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card labels changed',
        undo: [{ type: 'set', path: tagsPath, value: ['bug'] }],
        redo: [{ type: 'remove', path: tagsPath }]
      });
    });

    it('records label undo/redo when labels change', async () => {
      const { result, recordAction } = renderWithCard({ tags: ['bug'] });
      await act(async () => {
        await result.current.setCardTags(['bug', 'retro']);
      });
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card labels changed',
        undo: [{ type: 'set', path: tagsPath, value: ['bug'] }],
        redo: [{ type: 'set', path: tagsPath, value: ['bug', 'retro'] }]
      });
    });

    it('records nothing when labels are unchanged', async () => {
      const { result, recordAction } = renderWithCard({ tags: ['bug'] });
      await act(async () => {
        await result.current.setCardTags(['bug']);
      });
      expect(recordAction).not.toHaveBeenCalled();
    });
  });

  describe('Error Handling', () => {
    it('should handle null user gracefully for reactions', () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useCardOperations(props));

      expect(result.current.hasUserReactedWithEmoji('👍')).toBe(false);
    });

    it('should handle null user gracefully for comment authorship', () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useCardOperations(props));

      // The && chain returns undefined when user is null, which is falsy
      expect(result.current.isCommentAuthor({ createdBy: 'user1' })).toBeFalsy();
    });

    it('should handle null user gracefully for card authorship', () => {
      const props = createMockProps({
        user: null,
        cardData: { ...createMockProps().cardData, createdBy: 'user1' }
      });
      const { result } = renderHook(() => useCardOperations(props));

      // The && chain returns undefined when user is null, which is falsy
      expect(result.current.isCardAuthor()).toBeFalsy();
    });

    it('should handle null boardId gracefully for save', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useCardOperations(props));

      await act(async () => {
        await result.current.saveCardChanges();
      });

      expect(set).not.toHaveBeenCalled();
    });

    describe('failed writes', () => {
      const comment = { content: 'Old comment', timestamp: 1, createdBy: 'user1' };
      const commentProps = recordAction => createMockProps({
        recordAction,
        cardData: { ...createMockProps().cardData, comments: { c1: comment } }
      });

      afterEach(() => {
        window.confirm.mockRestore?.();
      });

      it('shows an error and records no undo when saving an edit fails', async () => {
        const recordAction = vi.fn();
        set.mockRejectedValueOnce(new Error('denied'));
        const { result } = renderHook(() => useCardOperations(createMockProps({ recordAction })));

        act(() => {
          result.current.setEditedContent('Changed');
        });
        await act(async () => {
          await result.current.saveCardChanges();
        });

        expect(mockShowNotification).toHaveBeenCalledWith('Error saving card');
        expect(recordAction).not.toHaveBeenCalled();
      });

      it('shows an error and records no undo when clearing a card fails to delete it', async () => {
        const recordAction = vi.fn();
        remove.mockRejectedValueOnce(new Error('denied'));
        const { result } = renderHook(() => useCardOperations(createMockProps({ recordAction })));

        act(() => {
          result.current.setEditedContent('   ');
        });
        await act(async () => {
          await result.current.saveCardChanges();
        });

        expect(mockShowNotification).toHaveBeenCalledWith('Error deleting card');
        expect(mockShowNotification).not.toHaveBeenCalledWith('Card deleted', expect.anything());
        expect(recordAction).not.toHaveBeenCalled();
      });

      it('shows an error and records no undo when deleting a card fails', async () => {
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        const recordAction = vi.fn();
        remove.mockRejectedValueOnce(new Error('denied'));
        const { result } = renderHook(() => useCardOperations(createMockProps({ recordAction })));

        let deleted;
        await act(async () => {
          deleted = await result.current.deleteCard();
        });

        expect(deleted).toBe(false);
        expect(mockShowNotification).toHaveBeenCalledWith('Error deleting card');
        expect(mockShowNotification).not.toHaveBeenCalledWith('Card deleted', expect.anything());
        expect(recordAction).not.toHaveBeenCalled();
      });

      it('shows an error and records no undo when editing a comment fails', async () => {
        const recordAction = vi.fn();
        set.mockRejectedValueOnce(new Error('denied'));
        const { result } = renderHook(() => useCardOperations(commentProps(recordAction)));

        await act(async () => {
          await result.current.editComment('c1', 'New comment');
        });

        expect(mockShowNotification).toHaveBeenCalledWith('Error updating comment');
        expect(recordAction).not.toHaveBeenCalled();
      });

      it('shows an error and records no undo when deleting a comment fails', async () => {
        const recordAction = vi.fn();
        remove.mockRejectedValueOnce(new Error('denied'));
        const { result } = renderHook(() => useCardOperations(commentProps(recordAction)));

        await act(async () => {
          await result.current.deleteComment('c1');
        });

        expect(mockShowNotification).toHaveBeenCalledWith('Error deleting comment');
        expect(mockShowNotification).not.toHaveBeenCalledWith('Comment deleted', expect.anything());
        expect(recordAction).not.toHaveBeenCalled();
      });

      it('still records undo after a successful edit and delete', async () => {
        const recordAction = vi.fn();
        const { result } = renderHook(() => useCardOperations(commentProps(recordAction)));

        await act(async () => {
          await result.current.editComment('c1', 'New comment');
          await result.current.deleteComment('c1');
        });

        expect(recordAction.mock.calls.map(([a]) => a.description)).toEqual(['Comment edited', 'Comment deleted']);
      });
    });

    it('should handle null boardId gracefully for comment operations', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useCardOperations(props));

      act(() => {
        result.current.setNewComment('Test comment');
      });

      await act(async () => {
        await result.current.addComment();
      });

      expect(set).not.toHaveBeenCalled();
    });
  });

  describe('Key Press Handling', () => {
    it('should call saveCardChanges on Enter key', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      await act(async () => {
        result.current.handleKeyPress({
          key: 'Enter',
          shiftKey: false,
          preventDefault: vi.fn()
        });
      });

      // saveCardChanges is called, which triggers set()
      expect(set).toHaveBeenCalled();
    });

    it('should not save on Shift+Enter', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      act(() => {
        result.current.handleKeyPress({
          key: 'Enter',
          shiftKey: true,
          preventDefault: vi.fn()
        });
      });

      expect(set).not.toHaveBeenCalled();
    });

    it.each([
      ['isComposing', { nativeEvent: { isComposing: true } }],
      ['keyCode 229', { keyCode: 229 }]
    ])('should not save on an IME composition Enter (%s)', (_label, composition) => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      const preventDefault = vi.fn();

      act(() => {
        result.current.handleKeyPress({ key: 'Enter', shiftKey: false, preventDefault, ...composition });
      });

      expect(set).not.toHaveBeenCalled();
      expect(preventDefault).not.toHaveBeenCalled();
    });

    it.each([
      ['isComposing', { nativeEvent: { isComposing: true } }],
      ['keyCode 229', { keyCode: 229 }]
    ])('should keep editing on an IME composition Escape (%s)', (_label, composition) => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      act(() => {
        result.current.toggleEditMode({ stopPropagation: vi.fn() });
      });
      act(() => {
        result.current.setEditedContent('かんじ');
      });
      act(() => {
        result.current.handleKeyPress({ key: 'Escape', shiftKey: false, preventDefault: vi.fn(), ...composition });
      });

      expect(result.current.isEditing).toBe(true);
      expect(result.current.editedContent).toBe('かんじ');
    });

    it('should cancel editing on Escape key', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));
      const mockEvent = { stopPropagation: vi.fn() };

      // Enter edit mode
      act(() => {
        result.current.toggleEditMode(mockEvent);
      });
      expect(result.current.isEditing).toBe(true);

      // Change content
      act(() => {
        result.current.setEditedContent('Modified');
      });

      // Press Escape
      act(() => {
        result.current.handleKeyPress({
          key: 'Escape',
          shiftKey: false,
          preventDefault: vi.fn()
        });
      });

      expect(result.current.isEditing).toBe(false);
      expect(result.current.editedContent).toBe('Test card content');
    });
  });

  describe('State Management', () => {
    it('should update newComment text', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      act(() => {
        result.current.setNewComment('New comment text');
      });

      expect(result.current.newComment).toBe('New comment text');
    });

    it('should update emoji picker position', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      act(() => {
        result.current.setEmojiPickerPosition({ top: 100, left: 200 });
      });

      expect(result.current.emojiPickerPosition).toEqual({ top: 100, left: 200 });
    });

    it('should toggle showEmojiPicker', () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      act(() => {
        result.current.setShowEmojiPicker(true);
      });
      expect(result.current.showEmojiPicker).toBe(true);

      act(() => {
        result.current.setShowEmojiPicker(false);
      });
      expect(result.current.showEmojiPicker).toBe(false);
    });
  });
});
