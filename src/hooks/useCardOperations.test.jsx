import { renderHook, act, waitFor } from '@testing-library/react';
import { ref, set, remove, runTransaction } from 'firebase/database';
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
import { useUndoRedo } from './useUndoRedo';

// Mock Firebase
vi.mock('../utils/firebase', () => ({
  database: {}
}));

vi.mock('firebase/database', () => ({
  ref: vi.fn(() => 'mock-ref'),
  set: vi.fn(() => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve()),
  runTransaction: vi.fn()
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
  // Simulated server copy of the card; each transaction runs against its latest value in order,
  // the way the Firebase SDK queues transactions on one location
  let serverCard;

  beforeEach(() => {
    vi.clearAllMocks();
    mockProps = createMockProps();
    serverCard = { ...mockProps.cardData };
    runTransaction.mockImplementation(async (_ref, update) => {
      const next = update(serverCard === null ? null : JSON.parse(JSON.stringify(serverCard)));
      if (next === undefined) {
        return { committed: false, snapshot: { exists: () => serverCard !== null } };
      }
      serverCard = next;
      return { committed: true, snapshot: { exists: () => serverCard !== null } };
    });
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

    it('records an undo that restores the card into its existing column', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      const recordAction = vi.fn();
      const { result } = renderHook(() => useCardOperations({ ...mockProps, recordAction }));

      await act(async () => {
        await result.current.deleteCard();
      });

      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card deleted',
        undo: [{ type: 'restoreCard', path: 'boards/board-123/columns/column-456', cardId: 'card-789', value: mockProps.cardData }],
        redo: [{ type: 'remove', path: 'boards/board-123/columns/column-456/cards/card-789' }]
      });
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
    const cardPath = 'boards/board-123/columns/column-456/cards/card-789';
    const saveEdit = async (props, content) => {
      const { result } = renderHook(() => useCardOperations(props));
      act(() => {
        result.current.setEditedContent(content);
      });
      await act(async () => {
        await result.current.saveCardChanges();
      });
      return result;
    };

    it('should merge the trimmed content into the current card', async () => {
      const recordAction = vi.fn();
      // Someone else voted since this view rendered; the edit must keep their vote
      serverCard = { ...mockProps.cardData, votes: 1, voters: { other: 1 } };

      const result = await saveEdit({ ...mockProps, recordAction }, '  Updated content  ');

      expect(set).not.toHaveBeenCalled();
      expect(serverCard).toMatchObject({ content: 'Updated content', votes: 1, voters: { other: 1 }, createdBy: 'user1' });
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card edited',
        undo: [{ type: 'patch', path: cardPath, values: { content: 'Test card content' } }],
        redo: [{ type: 'patch', path: cardPath, values: { content: 'Updated content' } }]
      });
      expect(mockShowNotification).not.toHaveBeenCalled();
      expect(result.current.isEditing).toBe(false);
    });

    it('records changed author metadata, undoing a previously absent field with null', async () => {
      const recordAction = vi.fn();
      const props = { ...mockProps, recordAction, displayName: 'Ann', userColor: '#123456' };

      await saveEdit(props, 'Updated content');

      expect(serverCard).toMatchObject({ content: 'Updated content', displayName: 'Ann', userColor: '#123456' });
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card edited',
        undo: [{ type: 'patch', path: cardPath, values: { content: 'Test card content', displayName: null, userColor: null } }],
        redo: [{ type: 'patch', path: cardPath, values: { content: 'Updated content', displayName: 'Ann', userColor: '#123456' } }]
      });
    });

    it('writes and records nothing when the edit changes nothing', async () => {
      const recordAction = vi.fn();

      const result = await saveEdit({ ...mockProps, recordAction }, 'Test card content');

      expect(runTransaction).not.toHaveBeenCalled();
      expect(set).not.toHaveBeenCalled();
      expect(recordAction).not.toHaveBeenCalled();
      expect(result.current.isEditing).toBe(false);
    });

    it('does not recreate a card another participant deleted or moved', async () => {
      const recordAction = vi.fn();
      serverCard = null;

      await saveEdit({ ...mockProps, recordAction }, 'Updated content');

      expect(serverCard).toBeNull();
      expect(recordAction).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Error saving card');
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
    const vote = async (result, direction = 'up') => {
      await act(async () => {
        await result.current[direction === 'up' ? 'upvoteCard' : 'downvoteCard']({ stopPropagation: vi.fn() });
      });
    };

    it('commits the total and voter entry together when upvoting', async () => {
      const mockEvent = { stopPropagation: vi.fn() };
      const { result } = renderHook(() => useCardOperations(mockProps));

      await act(async () => {
        await result.current.upvoteCard(mockEvent);
      });

      expect(mockEvent.stopPropagation).toHaveBeenCalled();
      expect(runTransaction).toHaveBeenCalledWith('mock-ref', expect.any(Function));
      expect(serverCard).toMatchObject({ votes: 1, voters: { user1: 1 }, content: 'Test card content' });
      expect(set).not.toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should not go below 0 votes when downvoting', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      await vote(result, 'down');

      // cardData.votes is 0, so downvote should be rejected
      expect(mockShowNotification).toHaveBeenCalledWith("Can't have negative votes");
      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should remove the vote when upvoting again in single-vote mode', async () => {
      const cardData = { ...mockProps.cardData, votes: 1, voters: { user1: 1 } };
      serverCard = cardData;
      const { result } = renderHook(() => useCardOperations(createMockProps({ cardData })));

      await vote(result);

      expect(serverCard.votes).toBe(0);
      expect(serverCard.voters).toEqual({});
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should show notification when interactions are disabled', async () => {
      areInteractionsDisabled.mockReturnValue(true);
      const { result } = renderHook(() => useCardOperations(mockProps));

      await vote(result);

      expect(mockShowNotification).toHaveBeenCalledWith('Voting is disabled until cards are revealed');
      expect(runTransaction).not.toHaveBeenCalled();
      areInteractionsDisabled.mockReturnValue(false);
    });

    it('should show frozen message when interactions are revealed', async () => {
      areInteractionsDisabled.mockReturnValue(true);
      areInteractionsRevealed.mockReturnValue(true);
      const { result } = renderHook(() => useCardOperations(mockProps));

      await vote(result);

      expect(mockShowNotification).toHaveBeenCalledWith('Voting is now frozen - no more changes allowed');
      areInteractionsDisabled.mockReturnValue(false);
      areInteractionsRevealed.mockReturnValue(false);
    });

    it('should not vote when user is null', async () => {
      const { result } = renderHook(() => useCardOperations(createMockProps({ user: null })));

      await vote(result);

      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should not vote when boardId is null', async () => {
      const { result } = renderHook(() => useCardOperations(createMockProps({ boardId: null })));

      await vote(result);

      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should enforce vote limit in retrospective mode', async () => {
      const props = createMockProps({
        retrospectiveMode: true,
        votesPerUser: 3,
        getUserVoteCount: vi.fn(() => 3)
      });
      const { result } = renderHook(() => useCardOperations(props));

      await vote(result);

      expect(mockShowNotification).toHaveBeenCalledWith("You've reached your vote limit (3 votes)");
      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should remove vote when voting opposite direction in single-vote mode', async () => {
      const cardData = { ...mockProps.cardData, votes: 1, voters: { user1: 1 } };
      serverCard = cardData;
      const { result } = renderHook(() => useCardOperations(createMockProps({ cardData })));

      await vote(result, 'down');

      expect(serverCard).toMatchObject({ votes: 0, voters: {} });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should allow multiple votes when multipleVotesAllowed is true', async () => {
      const cardData = { ...mockProps.cardData, votes: 1, voters: { user1: 1 } };
      serverCard = cardData;
      const { result } = renderHook(() => useCardOperations(createMockProps({ multipleVotesAllowed: true, cardData })));

      await vote(result);

      expect(serverCard).toMatchObject({ votes: 2, voters: { user1: 2 } });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('shows an error and leaves the card unchanged when saving the vote fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      runTransaction.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
      const { result } = renderHook(() => useCardOperations(mockProps));

      await vote(result);

      expect(mockShowNotification).toHaveBeenCalledWith('Error saving vote');
      expect(serverCard).toMatchObject({ votes: 0, voters: {} });
      // Nothing was written, so there is no compensating write to race a reset
      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      console.error.mockRestore();
    });

    it('keeps the total and voter entry in step across two open views of the card', async () => {
      // Card and CardDetailModal each use their own instance of this hook
      const props = createMockProps({ multipleVotesAllowed: true });
      const inline = renderHook(() => useCardOperations(props));
      const modal = renderHook(() => useCardOperations(props));

      await act(async () => {
        await Promise.all([
          modal.result.current.upvoteCard({ stopPropagation: vi.fn() }),
          inline.result.current.upvoteCard({ stopPropagation: vi.fn() }),
          inline.result.current.upvoteCard({ stopPropagation: vi.fn() })
        ]);
      });

      expect(serverCard).toMatchObject({ votes: 3, voters: { user1: 3 } });
    });

    it('rejects a downvote that another participant already took to zero', async () => {
      // Both participants still see 1 vote; the first downvote lands before the second
      const cardData = { ...mockProps.cardData, votes: 1, voters: {} };
      serverCard = cardData;
      const props = { multipleVotesAllowed: true, cardData };
      const alice = renderHook(() => useCardOperations(createMockProps({ ...props, user: { uid: 'alice' } })));
      const bob = renderHook(() => useCardOperations(createMockProps({ ...props, user: { uid: 'bob' } })));

      await act(async () => {
        await Promise.all([
          alice.result.current.downvoteCard({ stopPropagation: vi.fn() }),
          bob.result.current.downvoteCard({ stopPropagation: vi.fn() })
        ]);
      });

      expect(serverCard).toMatchObject({ votes: 0, voters: { alice: -1 } });
      expect(serverCard.voters).not.toHaveProperty('bob');
      expect(mockShowNotification).toHaveBeenCalledWith("Can't have negative votes");
    });

    it('applies a vote to the reset card rather than the stale view', async () => {
      // The view still shows this user's vote, but Reset all votes already cleared it
      const props = createMockProps({
        multipleVotesAllowed: true,
        cardData: { ...mockProps.cardData, votes: 2, voters: { user1: 2 } }
      });
      serverCard = { ...mockProps.cardData, votes: 0, voters: {} };
      const { result } = renderHook(() => useCardOperations(props));

      await vote(result);

      expect(serverCard).toMatchObject({ votes: 1, voters: { user1: 1 } });
    });

    it('does not record a downvote when two stale "Remove vote" clicks outrun the upvote', async () => {
      // Downvotes are off, so the down arrow only removes this user's upvote; both clicks see it
      const cardData = { ...mockProps.cardData, votes: 2, voters: { user1: 1, other: 1 } };
      serverCard = cardData;
      const props = createMockProps({ multipleVotesAllowed: true, downvotingEnabled: false, cardData });
      const { result } = renderHook(() => useCardOperations(props));

      await act(async () => {
        await Promise.all([
          result.current.downvoteCard({ stopPropagation: vi.fn() }),
          result.current.downvoteCard({ stopPropagation: vi.fn() })
        ]);
      });

      expect(serverCard).toMatchObject({ votes: 1, voters: { other: 1 } });
      expect(serverCard.voters).not.toHaveProperty('user1');
    });

    it('rechecks the vote limit against the latest entry when two views spend the last vote', async () => {
      // 2 of 3 votes are on other items; both views still see room for one more
      const props = createMockProps({ multipleVotesAllowed: true, getUserVoteCount: vi.fn(() => 2) });
      const inline = renderHook(() => useCardOperations(props));
      const modal = renderHook(() => useCardOperations(props));

      await act(async () => {
        await Promise.all([
          inline.result.current.upvoteCard({ stopPropagation: vi.fn() }),
          modal.result.current.upvoteCard({ stopPropagation: vi.fn() })
        ]);
      });

      expect(serverCard).toMatchObject({ votes: 1, voters: { user1: 1 } });
      expect(mockShowNotification).toHaveBeenCalledWith("You've reached your vote limit (3 votes)");
    });

    it('retries a vote the SDK cancelled because this client wrote the card meanwhile', async () => {
      // e.g. a reaction or comment from this client overlaps the pending transaction
      const applyToServer = runTransaction.getMockImplementation();
      runTransaction.mockImplementationOnce(async (ref, update) => {
        update(JSON.parse(JSON.stringify(serverCard)));
        serverCard = { ...serverCard, reactions: { '👍': { count: 1, users: { user1: true } } } };
        throw new Error('set');
      });
      runTransaction.mockImplementationOnce(applyToServer);
      const { result } = renderHook(() => useCardOperations(mockProps));

      await vote(result);

      expect(runTransaction).toHaveBeenCalledTimes(2);
      expect(serverCard).toMatchObject({ votes: 1, voters: { user1: 1 }, reactions: { '👍': { count: 1 } } });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('does not persist queued optimistic votes when the card is edited meanwhile', async () => {
      // Two upvotes are pending; the cache already shows their optimistic values
      const optimisticCard = { ...mockProps.cardData, votes: 2, voters: { user1: 2 } };
      const props = { ...mockProps, cardData: optimisticCard, multipleVotesAllowed: true };
      const { result } = renderHook(() => useCardOperations(props));
      const applyToServer = runTransaction.getMockImplementation();
      const queued = [];
      runTransaction.mockImplementation((r, update) => new Promise((resolve, reject) => {
        queued.push({ update, resolve, reject });
      }));
      let votes;
      act(() => {
        votes = Promise.all([
          result.current.upvoteCard({ stopPropagation: vi.fn() }),
          result.current.upvoteCard({ stopPropagation: vi.fn() })
        ]);
      });
      await waitFor(() => expect(queued).toHaveLength(2));
      act(() => {
        result.current.setEditedContent('Edited');
      });

      await act(async () => {
        // The edit is its own transaction on the server card, so it never writes the cached votes
        runTransaction.mockImplementation(applyToServer);
        await result.current.saveCardChanges();
        queued.forEach(({ update, resolve }) => resolve(applyToServer(null, update)));
        await votes;
      });

      expect(set).not.toHaveBeenCalled();
      expect(serverCard).toMatchObject({ content: 'Edited', votes: 2, voters: { user1: 2 } });
    });

    it('does not recreate a card that was deleted', async () => {
      serverCard = null;
      const { result } = renderHook(() => useCardOperations(mockProps));

      await vote(result);

      expect(serverCard).toBeNull();
      expect(mockShowNotification).not.toHaveBeenCalled();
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

    describe('saving a reaction', () => {
      // Simulated server copy of the reaction node, so each transaction sees the latest reactors
      let serverReaction;
      const reactAs = async (uid, cardData = mockProps.cardData) => {
        const { result } = renderHook(() => useCardOperations({ ...mockProps, cardData, user: { uid } }));
        await act(async () => {
          await result.current.addReaction({ stopPropagation: vi.fn() }, '👍');
        });
      };

      beforeEach(() => {
        serverReaction = null;
        runTransaction.mockImplementation(async (_ref, update) => {
          serverReaction = update(serverReaction === null ? null : JSON.parse(JSON.stringify(serverReaction)));
          return { committed: true };
        });
      });

      it('allows reactions even when voting is frozen for review', async () => {
        areInteractionsDisabled.mockReturnValue(true);
        areInteractionsRevealed.mockReturnValue(true);

        await reactAs('user1');

        expect(serverReaction).toEqual({ count: 1, users: { user1: true } });
        expect(mockShowNotification).not.toHaveBeenCalled();

        areInteractionsDisabled.mockReturnValue(false);
        areInteractionsRevealed.mockReturnValue(false);
      });

      it('saves the marker and count together in one transaction on the reaction node', async () => {
        await reactAs('user1');

        expect(ref).toHaveBeenCalledWith(expect.anything(), 'boards/board-123/columns/column-456/cards/card-789/reactions/👍');
        expect(runTransaction).toHaveBeenCalledTimes(1);
        expect(set).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
        expect(serverReaction).toEqual({ count: 1, users: { user1: true } });
      });

      it('counts both people when two react at once from the same stale snapshot', async () => {
        // Both clients still show no reactions when they click
        await reactAs('alice');
        await reactAs('bob');
        expect(serverReaction).toEqual({ count: 2, users: { alice: true, bob: true } });

        const staleWithBoth = { ...mockProps.cardData, reactions: { '👍': { count: 1, users: { alice: true } } } };
        await reactAs('alice', staleWithBoth);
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
        expect(mockShowNotification).not.toHaveBeenCalled();
      });

      it('shows an error and leaves the reaction unchanged when the save fails', async () => {
        serverReaction = { count: 1, users: { user1: true } };
        runTransaction.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
        await reactAs('user1');
        expect(mockShowNotification).toHaveBeenCalledWith('Error saving reaction');
        expect(serverReaction).toEqual({ count: 1, users: { user1: true } });
        expect(set).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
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

    it('should add a comment to the existing card', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      act(() => {
        result.current.setNewComment('A test comment');
      });

      await act(async () => {
        await result.current.addComment();
      });

      expect(Object.values(serverCard.comments)).toEqual([expect.objectContaining({ content: 'A test comment' })]);
      expect(mockShowNotification).not.toHaveBeenCalled();
      expect(result.current.newComment).toBe('');
    });

    it('writes two comments added in the same millisecond to different paths', async () => {
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
      const { result } = renderHook(() => useCardOperations(mockProps));

      for (const text of ['First comment', 'Second comment']) {
        act(() => {
          result.current.setNewComment(text);
        });
        await act(async () => {
          await result.current.addComment();
        });
      }

      nowSpy.mockRestore();
      expect(Object.keys(serverCard.comments)).toHaveLength(2);
      expect(Object.values(serverCard.comments).map(c => c.content).sort()).toEqual(['First comment', 'Second comment']);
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
      const [commentId] = Object.keys(serverCard.comments);
      const commentData = serverCard.comments[commentId];
      const cardPath = 'boards/board-123/columns/column-456/cards/card-789';
      expect(action.description).toBe('Comment added');
      expect(action.undo).toEqual([{ type: 'remove', path: `${cardPath}/comments/${commentId}` }]);
      expect(action.redo).toEqual([{ type: 'setChild', path: cardPath, child: `comments/${commentId}`, value: commentData }]);
      expect(commentData).toEqual(expect.objectContaining({ content: 'A test comment', createdBy: 'user1' }));
    });

    it('shows an error and keeps the draft when adding a comment fails', async () => {
      const recordAction = vi.fn();
      runTransaction.mockRejectedValueOnce(new Error('denied'));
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

      expect(Object.values(serverCard.comments)).toEqual([expect.objectContaining({ content: 'looks like code' })]);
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

      let saved;
      await act(async () => {
        saved = await result.current.editComment('comment1', 'Updated comment');
      });

      expect(saved).toBe(true);
      expect(runTransaction).toHaveBeenCalled();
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

      let saved;
      await act(async () => {
        saved = await result.current.editComment('comment1', 'Updated comment');
      });

      expect(set).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Only the author can edit this comment');
      expect(saved).toBeUndefined();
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

      let saved;
      await act(async () => {
        saved = await result.current.editComment('comment1', 'Updated');
      });

      expect(mockShowNotification).toHaveBeenCalledWith('Comment editing is disabled until cards are revealed');
      expect(saved).toBe(false);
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

      let saved;
      await act(async () => {
        saved = await result.current.editComment('nonexistent', 'Updated');
      });

      expect(set).not.toHaveBeenCalled();
      expect(saved).toBeUndefined();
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

      expect(serverCard).toMatchObject({ content: 'Test card content', color: '#58a6ff' });
      expect(mockShowNotification).not.toHaveBeenCalledWith('Card labels and colors are unavailable until cards are revealed');
    });

    it('should block card color updates before cards are revealed', async () => {
      isCardMetadataEditingAllowed.mockReturnValue(false);
      const { result } = renderHook(() => useCardOperations(mockProps));

      await act(async () => {
        await result.current.setCardColor('#58a6ff');
      });

      expect(runTransaction).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Card labels and colors are unavailable until cards are revealed');
    });

    it('should update card tags when metadata editing is allowed', async () => {
      const { result } = renderHook(() => useCardOperations(mockProps));

      await act(async () => {
        await result.current.setCardTags(['bug', 'retro']);
      });

      expect(serverCard).toMatchObject({ content: 'Test card content', tags: ['bug', 'retro'] });
      expect(mockShowNotification).not.toHaveBeenCalledWith('Card labels and colors are unavailable until cards are revealed');
    });

    it('should block card tag updates before cards are revealed', async () => {
      isCardMetadataEditingAllowed.mockReturnValue(false);
      const { result } = renderHook(() => useCardOperations(mockProps));

      await act(async () => {
        await result.current.setCardTags(['bug', 'retro']);
      });

      expect(runTransaction).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Card labels and colors are unavailable until cards are revealed');
    });
  });

  describe('Metadata undo recording', () => {
    const cardPath = 'boards/board-123/columns/column-456/cards/card-789';
    const patch = values => ({ type: 'patch', path: cardPath, values });

    const renderWithCard = cardOverrides => {
      const recordAction = vi.fn();
      const props = createMockProps({ recordAction });
      props.cardData = { ...props.cardData, ...cardOverrides };
      serverCard = { ...props.cardData };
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
        undo: [patch({ color: null })],
        redo: [patch({ color: '#58a6ff' })]
      });
    });

    it('records color undo/redo from a color to no color', async () => {
      const { result, recordAction } = renderWithCard({ color: '#58a6ff' });
      await act(async () => {
        await result.current.setCardColor(null);
      });
      expect(serverCard).not.toHaveProperty('color');
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card color changed',
        undo: [patch({ color: '#58a6ff' })],
        redo: [patch({ color: null })]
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
      runTransaction.mockImplementationOnce(() => Promise.reject(new Error('fail')));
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
      runTransaction.mockImplementationOnce(() => Promise.reject(new Error('fail')));
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result, recordAction } = renderWithCard({});
      await act(async () => {
        await result.current.setCardTags(['bug']);
      });
      expect(recordAction).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Could not change the card labels. Please try again.');
      consoleSpy.mockRestore();
    });

    it.each([
      ['color', result => result.current.setCardColor('#58a6ff'), 'Could not change the card color. Please try again.'],
      ['color clear', result => result.current.setCardColor(null), 'Could not change the card color. Please try again.'],
      ['labels', result => result.current.setCardTags(['bug']), 'Could not change the card labels. Please try again.'],
      ['labels clear', result => result.current.setCardTags([]), 'Could not change the card labels. Please try again.']
    ])('does not recreate a deleted or moved card when changing its %s', async (_name, change, message) => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result, recordAction } = renderWithCard({ color: '#ff0000', tags: ['old'] });
      serverCard = null;
      await act(async () => {
        await change(result);
      });
      expect(serverCard).toBeNull();
      expect(recordAction).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith(message);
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
        undo: [patch({ tags: null })],
        redo: [patch({ tags: ['bug'] })]
      });
    });

    it('records label undo/redo from labels to no labels', async () => {
      const { result, recordAction } = renderWithCard({ tags: ['bug'] });
      await act(async () => {
        await result.current.setCardTags([]);
      });
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card labels changed',
        undo: [patch({ tags: ['bug'] })],
        redo: [patch({ tags: null })]
      });
    });

    it('records label undo/redo when labels change', async () => {
      const { result, recordAction } = renderWithCard({ tags: ['bug'] });
      await act(async () => {
        await result.current.setCardTags(['bug', 'retro']);
      });
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card labels changed',
        undo: [patch({ tags: ['bug'] })],
        redo: [patch({ tags: ['bug', 'retro'] })]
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
        runTransaction.mockRejectedValueOnce(new Error('denied'));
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
        runTransaction.mockRejectedValueOnce(new Error('denied'));
        const { result } = renderHook(() => useCardOperations(commentProps(recordAction)));

        let saved;
        await act(async () => {
          saved = await result.current.editComment('c1', 'New comment');
        });

        expect(saved).toBe(false);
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

    describe('when the card no longer exists', () => {
      const comment = { content: 'Old comment', timestamp: 1, createdBy: 'user1' };
      const commentProps = recordAction => createMockProps({
        recordAction,
        cardData: { ...createMockProps().cardData, comments: { c1: comment } }
      });

      const recordWith = async operation => {
        const recordAction = vi.fn();
        const { result } = renderHook(() => useCardOperations(commentProps(recordAction)));
        await act(async () => {
          await operation(result.current);
        });
        return recordAction.mock.calls[0][0];
      };

      const undoAction = async action => {
        const showNotification = vi.fn();
        const { result } = renderHook(() => useUndoRedo({ boardId: 'board-123', showNotification }));
        act(() => {
          result.current.recordAction(action);
        });
        await act(async () => {
          await result.current.undo();
        });
        return { showNotification, undoRedo: result.current };
      };

      beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
      });

      afterEach(() => {
        console.error.mockRestore();
      });

      it('does not recreate the card when adding a comment', async () => {
        serverCard = null;
        const recordAction = vi.fn();
        const { result } = renderHook(() => useCardOperations(createMockProps({ recordAction })));
        act(() => {
          result.current.setNewComment('Late comment');
        });
        await act(async () => {
          await result.current.addComment();
        });

        expect(serverCard).toBeNull();
        expect(set).not.toHaveBeenCalled();
        expect(recordAction).not.toHaveBeenCalled();
        expect(mockShowNotification).toHaveBeenCalledWith('Error adding comment');
      });

      it('does not recreate the card when undoing a comment edit', async () => {
        const action = await recordWith(ops => ops.editComment('c1', 'New comment'));
        serverCard = null;

        const { showNotification } = await undoAction(action);

        expect(serverCard).toBeNull();
        expect(set).not.toHaveBeenCalled();
        expect(showNotification).toHaveBeenCalledWith('Undo failed');
      });

      it('does not recreate the card when undoing a comment delete', async () => {
        const action = await recordWith(ops => ops.deleteComment('c1'));
        serverCard = null;

        const { showNotification } = await undoAction(action);

        expect(serverCard).toBeNull();
        expect(set).not.toHaveBeenCalled();
        expect(showNotification).toHaveBeenCalledWith('Undo failed');
      });

      it('still restores a deleted only comment while the card exists', async () => {
        const action = await recordWith(ops => ops.deleteComment('c1'));
        serverCard = { ...mockProps.cardData };
        delete serverCard.comments;

        await undoAction(action);

        expect(serverCard).toEqual({ ...mockProps.cardData, comments: { c1: comment } });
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
      act(() => {
        result.current.setEditedContent('Changed');
      });

      await act(async () => {
        result.current.handleKeyPress({
          key: 'Enter',
          shiftKey: false,
          preventDefault: vi.fn()
        });
      });

      // saveCardChanges is called, which saves the edit in a transaction
      expect(runTransaction).toHaveBeenCalled();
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
