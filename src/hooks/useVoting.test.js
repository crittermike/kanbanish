import { renderHook, act } from '@testing-library/react';
import { runTransaction, set } from 'firebase/database';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { useVoting } from './useVoting';

// Mock Firebase
vi.mock('../utils/firebase', () => ({
  database: {}
}));

vi.mock('firebase/database', () => ({
  ref: vi.fn((_db, path) => path),
  set: vi.fn(() => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve()),
  runTransaction: vi.fn()
}));

const GROUP_PATH = 'boards/board-123/columns/col1/groups/group1';
const CARD_PATH = 'boards/board-123/columns/col1/cards/card1';
// Server-side data for runTransaction, keyed by path; the updater always runs on the latest value
let serverData;
const runServerTransaction = async (path, update) => {
  const current = serverData[path] === undefined ? null : JSON.parse(JSON.stringify(serverData[path]));
  const next = update(current);
  if (next === undefined) {
    return { committed: false };
  }
  if (next === null) {
    delete serverData[path];
  } else {
    serverData[path] = next;
  }
  return { committed: true };
};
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
  user: { uid: 'user1' },
  columns: {},
  activeUsers: 3,
  votesPerUser: 5,
  multipleVotesAllowed: false,
  retrospectiveMode: false,
  ...overrides
});

describe('useVoting', () => {
  let mockProps;

  beforeEach(() => {
    vi.clearAllMocks();
    serverData = {};
    runTransaction.mockImplementation(runServerTransaction);
    mockProps = createMockProps();
  });

  describe('getTotalVotes', () => {
    it('should return 0 for empty columns', () => {
      const { result } = renderHook(() => useVoting(mockProps));
      expect(result.current.getTotalVotes()).toBe(0);
    });

    it('should sum votes from cards', () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { votes: 3 },
              card2: { votes: 2 }
            }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));
      expect(result.current.getTotalVotes()).toBe(5);
    });

    it('should sum votes from groups', () => {
      const props = createMockProps({
        columns: {
          col1: {
            groups: {
              group1: { votes: 4 },
              group2: { votes: 1 }
            }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));
      expect(result.current.getTotalVotes()).toBe(5);
    });

    it('should sum votes from both cards and groups across columns', () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: { card1: { votes: 2 } },
            groups: { group1: { votes: 3 } }
          },
          col2: {
            cards: { card2: { votes: 1 } },
            groups: { group2: { votes: 4 } }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));
      expect(result.current.getTotalVotes()).toBe(10);
    });

    it('should treat missing votes as 0', () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: { card1: {} },
            groups: { group1: {} }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));
      expect(result.current.getTotalVotes()).toBe(0);
    });

    it('should handle columns with no cards or groups', () => {
      const props = createMockProps({
        columns: {
          col1: {}
        }
      });
      const { result } = renderHook(() => useVoting(props));
      expect(result.current.getTotalVotes()).toBe(0);
    });
  });

  describe('getUserVoteCount', () => {
    it('should return 0 when userId is null', () => {
      const { result } = renderHook(() => useVoting(mockProps));
      expect(result.current.getUserVoteCount(null)).toBe(0);
    });

    it('should return 0 when userId is undefined', () => {
      const { result } = renderHook(() => useVoting(mockProps));
      expect(result.current.getUserVoteCount(undefined)).toBe(0);
    });

    it('should return 0 when no votes exist', () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: { card1: { voters: {} } }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));
      expect(result.current.getUserVoteCount('user1')).toBe(0);
    });

    it('should count votes on cards for a user', () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { voters: { user1: 1 } },
              card2: { voters: { user1: 1 } }
            }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));
      expect(result.current.getUserVoteCount('user1')).toBe(2);
    });

    it('should count votes on groups for a user', () => {
      const props = createMockProps({
        columns: {
          col1: {
            groups: {
              group1: { voters: { user1: 1 } },
              group2: { voters: { user1: 1 } }
            }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));
      expect(result.current.getUserVoteCount('user1')).toBe(2);
    });

    it('should use absolute value for downvotes', () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { voters: { user1: -1 } },
              card2: { voters: { user1: 1 } }
            }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));
      expect(result.current.getUserVoteCount('user1')).toBe(2);
    });

    it('should count votes across cards and groups', () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: { card1: { voters: { user1: 1 } } },
            groups: { group1: { voters: { user1: -1 } } }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));
      expect(result.current.getUserVoteCount('user1')).toBe(2);
    });

    it('should not count other users votes', () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { voters: { user1: 1, user2: 1 } }
            }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));
      expect(result.current.getUserVoteCount('user1')).toBe(1);
    });

    it('should handle cards without voters property', () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: { card1: { votes: 3 } }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));
      expect(result.current.getUserVoteCount('user1')).toBe(0);
    });
  });

  describe('getTotalVotesRemaining', () => {
    it('should return 0 when activeUsers is 0', () => {
      const props = createMockProps({ activeUsers: 0 });
      const { result } = renderHook(() => useVoting(props));
      expect(result.current.getTotalVotesRemaining()).toBe(0);
    });

    it('should return 0 when activeUsers is null', () => {
      const props = createMockProps({ activeUsers: null });
      const { result } = renderHook(() => useVoting(props));
      expect(result.current.getTotalVotesRemaining()).toBe(0);
    });

    it('should calculate remaining votes correctly', () => {
      const props = createMockProps({
        activeUsers: 3,
        votesPerUser: 5,
        columns: {}
      });
      const { result } = renderHook(() => useVoting(props));
      // 3 users * 5 votes = 15 total, 0 cast = 15 remaining
      expect(result.current.getTotalVotesRemaining()).toBe(15);
    });

    it('should subtract cast votes from total', () => {
      const props = createMockProps({
        activeUsers: 2,
        votesPerUser: 5,
        columns: {
          col1: {
            cards: { card1: { votes: 3 } }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));
      // 2 users * 5 votes = 10 total, 3 cast = 7 remaining
      expect(result.current.getTotalVotesRemaining()).toBe(7);
    });

    it('should never return negative remaining votes', () => {
      const props = createMockProps({
        activeUsers: 1,
        votesPerUser: 2,
        columns: {
          col1: {
            cards: { card1: { votes: 10 } }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));
      // 1 * 2 = 2 total, 10 cast => max(0, -8) = 0
      expect(result.current.getTotalVotesRemaining()).toBe(0);
    });
  });

  describe('resetAllVotes', () => {
    it('should return false when boardId is null', () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useVoting(props));

      const returned = result.current.resetAllVotes();
      expect(returned).toBe(false);
      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should return false when user is null', () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useVoting(props));

      const returned = result.current.resetAllVotes();
      expect(returned).toBe(false);
      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should return false when user cancels confirm dialog', () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false);

      const props = createMockProps({
        columns: {
          col1: {
            cards: { card1: { votes: 3, voters: { user1: 3 } } }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));

      const returned = result.current.resetAllVotes();
      expect(returned).toBe(false);
      expect(runTransaction).not.toHaveBeenCalled();

      window.confirm.mockRestore();
    });

    it('should clear card votes and voters while keeping other fields', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      serverData[CARD_PATH] = { content: 'test', votes: 3, voters: { user1: 3 } };

      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { content: 'test', votes: 3, voters: { user1: 3 } }
            }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));

      expect(result.current.resetAllVotes()).toBe(true);
      await vi.waitFor(() => {
        expect(serverData[CARD_PATH]).toEqual({ content: 'test', votes: 0 });
      });
      expect(set).not.toHaveBeenCalled();

      window.confirm.mockRestore();
    });

    it('should clear group votes and voters while keeping other fields', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      serverData[GROUP_PATH] = { name: 'Group 1', cardIds: ['card1'], votes: 5, voters: { user1: 5 } };

      const props = createMockProps({
        columns: {
          col1: {
            groups: {
              group1: { name: 'Group 1', cardIds: ['card1'], votes: 5, voters: { user1: 5 } }
            }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));

      expect(result.current.resetAllVotes()).toBe(true);
      await vi.waitFor(() => {
        expect(serverData[GROUP_PATH]).toEqual({ name: 'Group 1', cardIds: ['card1'], votes: 0 });
      });

      window.confirm.mockRestore();
    });

    it('should reset both card and group votes across all columns', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      const card2Path = 'boards/board-123/columns/col2/cards/card2';
      serverData[CARD_PATH] = { votes: 2, voters: { user1: 2 } };
      serverData[GROUP_PATH] = { votes: 3, voters: { user1: 3 } };
      serverData[card2Path] = { votes: 1, voters: { user2: 1 } };

      const props = createMockProps({
        columns: {
          col1: {
            cards: { card1: { votes: 2, voters: { user1: 2 } } },
            groups: { group1: { votes: 3, voters: { user1: 3 } } }
          },
          col2: {
            cards: { card2: { votes: 1, voters: { user2: 1 } } }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));

      expect(result.current.resetAllVotes()).toBe(true);
      expect(runTransaction).toHaveBeenCalledTimes(3);
      await vi.waitFor(() => {
        expect(serverData).toEqual({
          [CARD_PATH]: { votes: 0 },
          [GROUP_PATH]: { votes: 0 },
          [card2Path]: { votes: 0 }
        });
      });

      window.confirm.mockRestore();
    });

    it('should keep changes made after the render-time snapshot', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      // A comment and a vote landed on the server after this render
      serverData[CARD_PATH] = {
        content: 'edited',
        votes: 4,
        voters: { user1: 3, bob: 1 },
        comments: { c1: { content: 'new comment', createdBy: 'bob' } }
      };

      const props = createMockProps({
        columns: {
          col1: { cards: { card1: { content: 'test', votes: 3, voters: { user1: 3 } } } }
        }
      });
      const { result } = renderHook(() => useVoting(props));

      result.current.resetAllVotes();
      await vi.waitFor(() => {
        expect(serverData[CARD_PATH]).toEqual({
          content: 'edited',
          votes: 0,
          comments: { c1: { content: 'new comment', createdBy: 'bob' } }
        });
      });

      window.confirm.mockRestore();
    });

    it('should not recreate cards or groups deleted or moved after the snapshot', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      // card1 and group1 are in the render-time snapshot but are gone from the server

      const props = createMockProps({
        columns: {
          col1: {
            cards: { card1: { content: 'test', votes: 2, voters: { user1: 2 } } },
            groups: { group1: { name: 'G', cardIds: ['card1'], votes: 3, voters: { user1: 3 } } }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));

      result.current.resetAllVotes();
      await vi.waitFor(() => {
        expect(runTransaction).toHaveBeenCalledTimes(2);
      });
      await new Promise(resolve => setTimeout(resolve, 0));

      expect(serverData).toEqual({});
      expect(set).not.toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();

      window.confirm.mockRestore();
    });

    it('should retry a reset the SDK cancels for an overlapping local write', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      serverData[CARD_PATH] = { votes: 2, voters: { user1: 2 } };
      runTransaction.mockRejectedValueOnce(new Error('set'));

      const props = createMockProps({
        columns: { col1: { cards: { card1: { votes: 2, voters: { user1: 2 } } } } }
      });
      const { result } = renderHook(() => useVoting(props));

      result.current.resetAllVotes();
      await vi.waitFor(() => {
        expect(serverData[CARD_PATH]).toEqual({ votes: 0 });
      });
      expect(runTransaction).toHaveBeenCalledTimes(2);
      expect(mockShowNotification).not.toHaveBeenCalled();

      window.confirm.mockRestore();
    });

    it('should show exactly one notification when a write fails', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      runTransaction
        .mockRejectedValueOnce(new Error('PERMISSION_DENIED'))
        .mockRejectedValueOnce(new Error('PERMISSION_DENIED'));

      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { votes: 2, voters: { user1: 2 } },
              card2: { votes: 1, voters: { user1: 1 } }
            },
            groups: { group1: { votes: 3, voters: { user1: 3 } } }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));

      expect(result.current.resetAllVotes()).toBe(true);

      await vi.waitFor(() => {
        expect(mockShowNotification).toHaveBeenCalledWith('Error resetting votes');
      });
      expect(mockShowNotification).toHaveBeenCalledTimes(1);

      window.confirm.mockRestore();
      console.error.mockRestore();
    });

    it('should not show a notification when every write succeeds', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);

      const props = createMockProps({
        columns: {
          col1: {
            cards: { card1: { votes: 2, voters: { user1: 2 } } },
            groups: { group1: { votes: 3, voters: { user1: 3 } } }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));

      result.current.resetAllVotes();
      await new Promise(resolve => setTimeout(resolve, 0));

      expect(mockShowNotification).not.toHaveBeenCalled();

      window.confirm.mockRestore();
    });

    it('should call window.confirm with the correct message', () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false);

      const { result } = renderHook(() => useVoting(mockProps));
      result.current.resetAllVotes();

      expect(window.confirm).toHaveBeenCalledWith(
        'Are you sure you want to reset all votes to zero? This cannot be undone.'
      );

      window.confirm.mockRestore();
    });

    it('should handle columns with no cards or groups', () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);

      const props = createMockProps({
        columns: { col1: {} }
      });
      const { result } = renderHook(() => useVoting(props));

      const returned = result.current.resetAllVotes();
      expect(returned).toBe(true);
      expect(runTransaction).not.toHaveBeenCalled();

      window.confirm.mockRestore();
    });
  });

  describe('upvoteGroup', () => {
    const groupColumns = group => ({ col1: { groups: { group1: group } } });

    it('should upvote a group in one transaction on the group', async () => {
      serverData[GROUP_PATH] = { name: 'G', votes: 0, voters: {} };
      const props = createMockProps({ columns: groupColumns({ votes: 0, voters: {} }) });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.upvoteGroup('col1', 'group1', 0);
      });

      expect(set).not.toHaveBeenCalled();
      expect(runTransaction).toHaveBeenCalledTimes(1);
      expect(serverData[GROUP_PATH]).toEqual({ name: 'G', votes: 1, voters: { user1: 1 } });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should keep both votes when two people vote from the same stale snapshot', async () => {
      serverData[GROUP_PATH] = { votes: 0, voters: {} };
      const staleColumns = groupColumns({ votes: 0, voters: {} });
      const alice = renderHook(() => useVoting(createMockProps({ user: { uid: 'alice' }, columns: staleColumns })));
      const bob = renderHook(() => useVoting(createMockProps({ user: { uid: 'bob' }, columns: staleColumns })));

      await act(async () => {
        await Promise.all([
          alice.result.current.upvoteGroup('col1', 'group1', 0),
          bob.result.current.upvoteGroup('col1', 'group1', 0)
        ]);
      });

      expect(serverData[GROUP_PATH]).toEqual({ votes: 2, voters: { alice: 1, bob: 1 } });
    });

    it('should not upvote when boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.upvoteGroup('col1', 'group1', 0);
      });

      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should not upvote when user is null', async () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.upvoteGroup('col1', 'group1', 0);
      });

      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should not upvote when group is not found', async () => {
      const props = createMockProps({
        columns: { col1: { groups: {} } }
      });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.upvoteGroup('col1', 'nonexistent', 0);
      });

      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should clear only your own vote, from the latest data, when upvoting again in single-vote mode', async () => {
      // Local copy is stale: it misses bob's vote
      serverData[GROUP_PATH] = { votes: 2, voters: { user1: 1, bob: 1 } };
      const props = createMockProps({
        multipleVotesAllowed: false,
        columns: groupColumns({ votes: 1, voters: { user1: 1 } })
      });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.upvoteGroup('col1', 'group1', 1);
      });

      expect(serverData[GROUP_PATH]).toEqual({ votes: 1, voters: { bob: 1 } });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should add a vote when the latest data shows your earlier vote was already cleared', async () => {
      // Local copy still shows this user's vote, but another view already removed it
      serverData[GROUP_PATH] = { votes: 0, voters: {} };
      const props = createMockProps({
        multipleVotesAllowed: false,
        columns: groupColumns({ votes: 1, voters: { user1: 1 } })
      });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.upvoteGroup('col1', 'group1', 1);
      });

      expect(serverData[GROUP_PATH]).toEqual({ votes: 1, voters: { user1: 1 } });
    });

    it('should enforce vote limit when votesPerUser > 0', async () => {
      const props = createMockProps({
        retrospectiveMode: true,
        votesPerUser: 3,
        multipleVotesAllowed: true,
        columns: {
          col1: {
            cards: {
              card1: { voters: { user1: 1 } },
              card2: { voters: { user1: 1 } },
              card3: { voters: { user1: 1 } }
            },
            groups: {
              group1: { votes: 0, voters: {} }
            }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.upvoteGroup('col1', 'group1', 0);
      });

      expect(mockShowNotification).toHaveBeenCalledWith("You've reached your vote limit (3 votes)");
      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should enforce vote limit when votesPerUser > 0 with single vote', async () => {
      const props = createMockProps({
        retrospectiveMode: true,
        votesPerUser: 2,
        multipleVotesAllowed: false,
        columns: {
          col1: {
            cards: {
              card1: { voters: { user1: 1 } },
              card2: { voters: { user1: 1 } }
            },
            groups: {
              group1: { votes: 0, voters: {} }
            }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.upvoteGroup('col1', 'group1', 0);
      });

      expect(mockShowNotification).toHaveBeenCalledWith("You've reached your vote limit (2 votes)");
      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should recheck the vote limit against the latest entry for this group', async () => {
      // Locally there is room for one more vote, but this user's latest entry already uses it
      serverData[GROUP_PATH] = { votes: 2, voters: { user1: 2 } };
      const props = createMockProps({
        votesPerUser: 2,
        multipleVotesAllowed: true,
        columns: groupColumns({ votes: 1, voters: { user1: 1 } })
      });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.upvoteGroup('col1', 'group1', 1);
      });

      expect(serverData[GROUP_PATH]).toEqual({ votes: 2, voters: { user1: 2 } });
      expect(mockShowNotification).toHaveBeenCalledWith("You've reached your vote limit (2 votes)");
    });

    it('should allow vote when multipleVotesAllowed and under limit', async () => {
      serverData[GROUP_PATH] = { votes: 1, voters: { user1: 1 } };
      const props = createMockProps({
        multipleVotesAllowed: true,
        retrospectiveMode: true,
        votesPerUser: 5,
        columns: groupColumns({ votes: 1, voters: { user1: 1 } })
      });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.upvoteGroup('col1', 'group1', 1);
      });

      expect(serverData[GROUP_PATH]).toEqual({ votes: 2, voters: { user1: 2 } });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should skip vote limit check when votesPerUser is 0', async () => {
      serverData[GROUP_PATH] = { votes: 0, voters: {} };
      const props = createMockProps({
        retrospectiveMode: false,
        multipleVotesAllowed: true,
        votesPerUser: 0,
        columns: {
          col1: {
            cards: { card1: { voters: { user1: 1 } } },
            groups: {
              group1: { votes: 0, voters: {} }
            }
          }
        }
      });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.upvoteGroup('col1', 'group1', 0);
      });

      expect(serverData[GROUP_PATH]).toEqual({ votes: 1, voters: { user1: 1 } });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should not recreate a group that was deleted', async () => {
      const props = createMockProps({ columns: groupColumns({ votes: 0, voters: {} }) });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.upvoteGroup('col1', 'group1', 0);
      });

      expect(serverData[GROUP_PATH]).toBeUndefined();
    });

    it('should retry a transaction the SDK cancels for an overlapping local write', async () => {
      serverData[GROUP_PATH] = { votes: 0, voters: {} };
      runTransaction.mockRejectedValueOnce(new Error('set'));
      const props = createMockProps({ columns: groupColumns({ votes: 0, voters: {} }) });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.upvoteGroup('col1', 'group1', 0);
      });

      expect(runTransaction).toHaveBeenCalledTimes(2);
      expect(serverData[GROUP_PATH]).toEqual({ votes: 1, voters: { user1: 1 } });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should show an error and leave the group unchanged when saving the vote fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      serverData[GROUP_PATH] = { votes: 0, voters: {} };
      runTransaction.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
      const props = createMockProps({ columns: groupColumns({ votes: 0, voters: {} }) });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.upvoteGroup('col1', 'group1', 0);
      });

      expect(mockShowNotification).toHaveBeenCalledWith('Error saving vote');
      expect(serverData[GROUP_PATH]).toEqual({ votes: 0, voters: {} });
      console.error.mockRestore();
    });
  });

  describe('downvoteGroup', () => {
    const groupColumns = group => ({ col1: { groups: { group1: group } } });

    it('should downvote a group', async () => {
      serverData[GROUP_PATH] = { votes: 1, voters: {} };
      const props = createMockProps({ columns: groupColumns({ votes: 1, voters: {} }) });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.downvoteGroup('col1', 'group1', 1);
      });

      expect(set).not.toHaveBeenCalled();
      expect(serverData[GROUP_PATH]).toEqual({ votes: 0, voters: { user1: -1 } });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should not downvote when boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.downvoteGroup('col1', 'group1', 1);
      });

      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should not downvote when user is null', async () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.downvoteGroup('col1', 'group1', 1);
      });

      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should not downvote when group is not found', async () => {
      const props = createMockProps({
        columns: { col1: { groups: {} } }
      });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.downvoteGroup('col1', 'nonexistent', 1);
      });

      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should never take the group total below zero', async () => {
      // Local copy still shows a vote that was already removed
      serverData[GROUP_PATH] = { votes: 0, voters: {} };
      const props = createMockProps({
        multipleVotesAllowed: true,
        columns: groupColumns({ votes: 1, voters: {} })
      });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.downvoteGroup('col1', 'group1', 1);
      });

      expect(serverData[GROUP_PATH]).toEqual({ votes: 0, voters: {} });
      expect(mockShowNotification).toHaveBeenCalledWith("Can't have negative votes");
    });

    it('should remove an existing downvote when downvoting again in single-vote mode', async () => {
      serverData[GROUP_PATH] = { votes: 1, voters: { user1: -1, bob: 1, carol: 1 } };
      const props = createMockProps({
        multipleVotesAllowed: false,
        columns: groupColumns({ votes: 0, voters: { user1: -1, bob: 1 } })
      });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.downvoteGroup('col1', 'group1', 0);
      });

      expect(serverData[GROUP_PATH]).toEqual({ votes: 2, voters: { bob: 1, carol: 1 } });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should allow multiple downvotes when multipleVotesAllowed', async () => {
      serverData[GROUP_PATH] = { votes: 2, voters: { user1: -1, bob: 3 } };
      const props = createMockProps({
        multipleVotesAllowed: true,
        columns: groupColumns({ votes: 2, voters: { user1: -1, bob: 3 } })
      });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.downvoteGroup('col1', 'group1', 2);
      });

      expect(serverData[GROUP_PATH]).toEqual({ votes: 1, voters: { user1: -2, bob: 3 } });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('should show an error and leave the group unchanged when saving the vote fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      serverData[GROUP_PATH] = { votes: 1, voters: {} };
      runTransaction.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
      const props = createMockProps({ columns: groupColumns({ votes: 1, voters: {} }) });
      const { result } = renderHook(() => useVoting(props));

      await act(async () => {
        await result.current.downvoteGroup('col1', 'group1', 1);
      });

      expect(mockShowNotification).toHaveBeenCalledWith('Error saving vote');
      expect(serverData[GROUP_PATH]).toEqual({ votes: 1, voters: {} });
      console.error.mockRestore();
    });
  });
});
