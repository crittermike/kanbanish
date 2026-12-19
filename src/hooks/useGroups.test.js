import { renderHook, act } from '@testing-library/react';
import { ref, set, remove, runTransaction } from 'firebase/database';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { groupExistingCards, NODE_MISSING_MESSAGE } from '../utils/cardEdit';
import { useGroups } from './useGroups';
import { useUndoRedo } from './useUndoRedo';

// Mock Firebase
vi.mock('../utils/firebase', () => ({
  database: {}
}));

vi.mock('firebase/database', () => ({
  ref: vi.fn((_db, path) => path ?? 'mock-ref'),
  runTransaction: vi.fn(),
  set: vi.fn(() => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve())
}));

vi.mock('../utils/ids', () => ({
  generateId: vi.fn(() => 'mock-group-id')
}));

const snapshotOf = value => ({ exists: () => value !== undefined && value !== null, val: () => value ?? null });

// By default the server holds the same columns the hook was given; a transaction on them (or on a
// node inside them, e.g. one column) commits what the update function returns, and aborts when it
// returns undefined
let serverColumns = {};
const COLUMNS_PATH = 'boards/board-123/columns';
const runServerTransaction = async (path, update) => {
  const keys = path === COLUMNS_PATH ? [] : path.slice(COLUMNS_PATH.length + 1).split('/');
  const current = keys.reduce((node, key) => node?.[key], serverColumns) ?? null;
  const next = update(current);
  if (next === undefined) {
    return { committed: false, snapshot: snapshotOf(current) };
  }
  if (next === current) {
    return { committed: true, snapshot: snapshotOf(current) }; // Committed unchanged
  }
  const put = (node, [key, ...rest]) => ({ ...node, [key]: rest.length ? put(node?.[key], rest) : next });
  serverColumns = keys.length ? put(serverColumns, keys) : next;
  return { committed: true, snapshot: snapshotOf(next) };
};

// A transaction on one column of the server columns, as grouping writes
const columnTransaction = columnId => async (_ref, update) => {
  const current = serverColumns[columnId] ?? null;
  const next = update(current);
  if (next === undefined) {
    return { committed: false, snapshot: snapshotOf(current) };
  }
  if (next === current) {
    return { committed: true, snapshot: snapshotOf(current) };
  }
  serverColumns = { ...serverColumns, [columnId]: next };
  return { committed: true, snapshot: snapshotOf(next) };
};

// Like the SDK: the update first runs on this client's (stale) cache; aborting there never reaches
// the server, otherwise the server rejects the stale value and the update reruns on server state
const staleCacheTransaction = cachedColumns => async (path, update) => {
  const keys = path === COLUMNS_PATH ? [] : path.slice(COLUMNS_PATH.length + 1).split('/');
  const cached = keys.reduce((node, key) => node?.[key], cachedColumns) ?? null;
  if (update(cached) === undefined) {
    return { committed: false, snapshot: snapshotOf(cached) };
  }
  return runServerTransaction(path, update);
};

const createMockProps = (overrides = {}) => {
  const props = { boardId: 'board-123', user: { uid: 'user1' }, columns: {}, ...overrides };
  serverColumns = props.columns;
  return props;
};

describe('useGroups', () => {
  let mockProps;

  beforeEach(() => {
    vi.clearAllMocks();
    runTransaction.mockImplementation(runServerTransaction);
    mockProps = createMockProps();
  });

  afterEach(() => vi.restoreAllMocks());

  describe('moveCard', () => {
    it('should do nothing when boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.moveCard('card1', 'col1', 'col2');
      });

      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });

    it('should do nothing when user is null', async () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.moveCard('card1', 'col1', 'col2');
      });

      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });

    it('should write nothing and reject when card is not found', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const props = createMockProps({
        columns: {
          col1: { cards: {} }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await expect(result.current.moveCard('nonexistent', 'col1', 'col1')).rejects.toThrow(NODE_MISSING_MESSAGE);
      });

      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      expect(consoleError).toHaveBeenCalledWith('Card not found');
    });

    it('should do nothing when moving to same group state within same column', async () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { content: 'test', groupId: 'group1' }
            },
            groups: {
              group1: { cardIds: ['card1'] }
            }
          }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.moveCard('card1', 'col1', 'col1', 'group1');
      });

      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });

    it('should add card to group within same column', async () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { content: 'test' }
            },
            groups: {
              group1: { cardIds: [] }
            }
          }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.moveCard('card1', 'col1', 'col1', 'group1');
      });

      expect(serverColumns.col1).toEqual({
        cards: { card1: { content: 'test', groupId: 'group1' } },
        groups: { group1: { cardIds: ['card1'] } }
      });
    });

    it('should remove card from group within same column', async () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { content: 'test', groupId: 'group1' }
            },
            groups: {
              group1: { cardIds: ['card1'] }
            }
          }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.moveCard('card1', 'col1', 'col1', null);
      });

      expect(serverColumns.col1).toEqual({
        cards: { card1: { content: 'test' } },
        groups: { group1: { cardIds: [] } }
      });
    });

    it('should move card between columns without group', async () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { content: 'test', votes: 2 }
            }
          },
          col2: {
            cards: {}
          }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.moveCard('card1', 'col1', 'col2');
      });

      expect(runTransaction).toHaveBeenCalledWith('boards/board-123/columns', expect.any(Function));
      expect(ref).toHaveBeenCalledWith({}, 'boards/board-123/columns');
      expect(serverColumns).toEqual({ col1: { cards: {} }, col2: { cards: { card1: { content: 'test', votes: 2 } } } });
      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });

    it('should move card between columns into a group', async () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { content: 'test' }
            }
          },
          col2: {
            cards: {},
            groups: {
              group1: { cardIds: ['card2'] }
            }
          }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.moveCard('card1', 'col1', 'col2', 'group1');
      });

      expect(serverColumns).toEqual({
        col1: { cards: {} },
        col2: { cards: { card1: { content: 'test', groupId: 'group1' } }, groups: { group1: { cardIds: ['card2', 'card1'] } } }
      });
    });

    it('should move card between columns and remove from source group', async () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { content: 'test', groupId: 'group1' }
            },
            groups: {
              group1: { cardIds: ['card1', 'card2'] }
            }
          },
          col2: {
            cards: {}
          }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.moveCard('card1', 'col1', 'col2');
      });

      expect(serverColumns).toEqual({
        col1: { cards: {}, groups: { group1: { cardIds: ['card2'] } } },
        col2: { cards: { card1: { content: 'test' } } }
      });
    });

    it('should strip groupId when moving between columns without target group', async () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { content: 'test', groupId: 'group1' }
            },
            groups: {
              group1: { cardIds: ['card1'] }
            }
          },
          col2: { cards: {} }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.moveCard('card1', 'col1', 'col2', null);
      });

      expect(serverColumns.col2.cards.card1).toEqual({ content: 'test' });
    });

    it('should not duplicate cardId when adding to group that already has it', async () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { content: 'test' }
            },
            groups: {
              group1: { cardIds: ['card1'] }
            }
          }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.moveCard('card1', 'col1', 'col1', 'group1');
      });

      // Sets groupId on the card but does not duplicate card1 in cardIds
      expect(serverColumns.col1).toEqual({
        cards: { card1: { content: 'test', groupId: 'group1' } },
        groups: { group1: { cardIds: ['card1'] } }
      });
    });

    describe('undo recording', () => {
      const P = 'boards/board-123/columns';

      it('records a cross-column move out of a group into another group', async () => {
        const recordAction = vi.fn();
        const card = { content: 'test', votes: 2, groupId: 'g1' };
        const props = createMockProps({
          recordAction,
          columns: {
            col1: { cards: { card1: card }, groups: { g1: { cardIds: ['card1', 'card2'] } } },
            col2: { cards: {}, groups: { g2: { cardIds: ['card3'] } } }
          }
        });
        const { result } = renderHook(() => useGroups(props));

        await act(async () => {
          await result.current.moveCard('card1', 'col1', 'col2', 'g2');
        });

        expect(recordAction).toHaveBeenCalledTimes(1);
        const action = recordAction.mock.calls[0][0];
        expect(action).toEqual({
          description: 'Card moved',
          undo: [{ type: 'move', path: P, cardId: 'card1', fromColumnId: 'col2', toColumnId: 'col1', groupId: 'g1', beforeCardId: 'card2' }],
          redo: [{ type: 'move', path: P, cardId: 'card1', fromColumnId: 'col1', toColumnId: 'col2', groupId: 'g2' }]
        });
      });

      it('records a same-column move into a group', async () => {
        const recordAction = vi.fn();
        const props = createMockProps({
          recordAction,
          columns: {
            col1: { cards: { card1: { content: 'test' } }, groups: { g1: { cardIds: ['card2'] } } }
          }
        });
        const { result } = renderHook(() => useGroups(props));

        await act(async () => {
          await result.current.moveCard('card1', 'col1', 'col1', 'g1');
        });

        expect(recordAction).toHaveBeenCalledWith({
          description: 'Card moved',
          undo: [{ type: 'move', path: P, cardId: 'card1', fromColumnId: 'col1', toColumnId: 'col1', groupId: null, beforeCardId: null }],
          redo: [{ type: 'move', path: P, cardId: 'card1', fromColumnId: 'col1', toColumnId: 'col1', groupId: 'g1' }]
        });
      });

      it('records a same-column move out of a group', async () => {
        const recordAction = vi.fn();
        const props = createMockProps({
          recordAction,
          columns: {
            col1: { cards: { card1: { content: 'test', groupId: 'g1' } }, groups: { g1: { cardIds: ['card1'] } } }
          }
        });
        const { result } = renderHook(() => useGroups(props));

        await act(async () => {
          await result.current.moveCard('card1', 'col1', 'col1', null);
        });

        expect(recordAction).toHaveBeenCalledWith({
          description: 'Card moved',
          undo: [{ type: 'move', path: P, cardId: 'card1', fromColumnId: 'col1', toColumnId: 'col1', groupId: 'g1', beforeCardId: null }],
          redo: [{ type: 'move', path: P, cardId: 'card1', fromColumnId: 'col1', toColumnId: 'col1', groupId: null }]
        });
      });

      it('records nothing and writes nothing for a no-op move', async () => {
        const recordAction = vi.fn();
        const props = createMockProps({
          recordAction,
          columns: { col1: { cards: { card1: { content: 'test' } } } }
        });
        const { result } = renderHook(() => useGroups(props));

        await act(async () => {
          await result.current.moveCard('card1', 'col1', 'col1', null);
        });

        expect(recordAction).not.toHaveBeenCalled();
        expect(set).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
      });

      it('records nothing when the move fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        runTransaction.mockImplementationOnce(() => Promise.reject(new Error('boom')));
        const recordAction = vi.fn();
        const props = createMockProps({
          recordAction,
          columns: { col1: { cards: { card1: { content: 'test' } } }, col2: { cards: {} } }
        });
        const { result } = renderHook(() => useGroups(props));

        await act(async () => {
          await expect(result.current.moveCard('card1', 'col1', 'col2')).rejects.toThrow('boom');
        });

        expect(recordAction).not.toHaveBeenCalled();
      });
    });
    describe('cross-column move uses the current server card', () => {
      const P = 'boards/board-123/columns';
      const localCard = { content: 'test', votes: 1, voters: { user1: 1 } };

      it('preserves votes and comments on the server that the local snapshot lacks', async () => {
        const recordAction = vi.fn();
        const serverCard = {
          content: 'test', votes: 2, voters: { user1: 1, user2: 1 }, comments: { c1: { content: 'hi' } }
        };
        const props = createMockProps({
          recordAction,
          columns: { col1: { cards: { card1: localCard } }, col2: { cards: {} } }
        });
        serverColumns = { col1: { cards: { card1: serverCard } }, col2: { cards: {} } };
        const { result } = renderHook(() => useGroups(props));

        await act(async () => {
          await result.current.moveCard('card1', 'col1', 'col2');
        });

        expect(serverColumns).toEqual({ col1: { cards: {} }, col2: { cards: { card1: serverCard } } });
        expect(recordAction).toHaveBeenCalledTimes(1);
      });

      it('writes nothing and records no undo when the card was deleted on the server', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const recordAction = vi.fn();
        const props = createMockProps({
          recordAction,
          columns: {
            col1: { cards: { card1: { ...localCard, groupId: 'g1' } }, groups: { g1: { cardIds: ['card1', 'card2'] } } },
            col2: { cards: {}, groups: { g2: { cardIds: ['card3'] } } }
          }
        });
        const server = { col1: { cards: {} }, col2: { cards: {} } };
        serverColumns = server;
        const { result } = renderHook(() => useGroups(props));

        await act(async () => {
          await expect(result.current.moveCard('card1', 'col1', 'col2', 'g2')).rejects.toThrow('This card no longer exists');
        });

        expect(serverColumns).toBe(server);
        expect(set).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
        expect(recordAction).not.toHaveBeenCalled();
      });

      it('updates groups and undo from the same server state as the card', async () => {
        const recordAction = vi.fn();
        const props = createMockProps({
          recordAction,
          columns: {
            col1: { cards: { card1: { ...localCard, groupId: 'g1' } }, groups: { g1: { cardIds: ['card1', 'card2'] } } },
            col2: { cards: {} }
          }
        });
        // Someone else already ungrouped the card on the server
        serverColumns = {
          col1: { cards: { card1: localCard }, groups: { g1: { cardIds: ['card2'] } } },
          col2: { cards: {} }
        };
        const { result } = renderHook(() => useGroups(props));

        await act(async () => {
          await result.current.moveCard('card1', 'col1', 'col2');
        });

        expect(serverColumns.col1.groups.g1.cardIds).toEqual(['card2']);
        // Undo returns the card to no group, as on the server, not the cached g1
        expect(recordAction.mock.calls[0][0].undo).toEqual([
          { type: 'move', path: P, cardId: 'card1', fromColumnId: 'col2', toColumnId: 'col1', groupId: null, beforeCardId: null }
        ]);
      });

      it('reruns the whole move after a transient failure without losing the card', async () => {
        vi.useFakeTimers();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
          const recordAction = vi.fn();
          runTransaction.mockImplementationOnce(() => Promise.reject(Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' })));
          const props = createMockProps({ recordAction, columns: { col1: { cards: { card1: localCard } }, col2: { cards: {} } } });
          const { result } = renderHook(() => useGroups(props));

          let promise;
          act(() => {
            promise = result.current.moveCard('card1', 'col1', 'col2');
          });
          await act(async () => {
            await vi.advanceTimersByTimeAsync(10000);
          });
          await expect(promise).resolves.toBeUndefined();

          expect(runTransaction).toHaveBeenCalledTimes(2);
          expect(serverColumns).toEqual({ col1: { cards: {} }, col2: { cards: { card1: localCard } } });
          expect(recordAction).toHaveBeenCalledTimes(1);
        } finally {
          vi.useRealTimers();
        }
      });

      it('retries a transaction the SDK cancelled for an overlapping local write', async () => {
        runTransaction.mockImplementationOnce(() => Promise.reject(new Error('set')));
        const props = createMockProps({ columns: { col1: { cards: { card1: localCard } }, col2: { cards: {} } } });
        const { result } = renderHook(() => useGroups(props));

        await act(async () => {
          await result.current.moveCard('card1', 'col1', 'col2');
        });

        expect(runTransaction).toHaveBeenCalledTimes(2);
        expect(serverColumns.col2.cards.card1).toEqual(localCard);
      });
    });
  });

  describe('undo/redo of a move replays it against the current state', () => {
    // Moves card1 through useGroups wired to a real undo history
    const setup = (columns, ...moveArgs) => {
      const showNotification = vi.fn();
      const { result: history } = renderHook(() => useUndoRedo({ boardId: 'board-123', showNotification }));
      const props = createMockProps({ columns, recordAction: action => history.current.recordAction(action) });
      const { result } = renderHook(() => useGroups(props));
      return {
        history,
        showNotification,
        move: () => act(async () => {
          await result.current.moveCard('card1', ...moveArgs);
        })
      };
    };

    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('undoing a same-column move keeps a card someone else added to the group', async () => {
      const { history, move } = setup({
        col1: { cards: { card1: { content: 'a' }, card2: { content: 'b' } }, groups: { g1: { cardIds: [] } } }
      }, 'col1', 'col1', 'g1');
      await move();
      // card2 joins g1 after our move
      serverColumns = {
        col1: {
          cards: { card1: { content: 'a', groupId: 'g1' }, card2: { content: 'b', groupId: 'g1' } },
          groups: { g1: { cardIds: ['card1', 'card2'] } }
        }
      };

      await act(async () => {
        await history.current.undo();
      });

      expect(serverColumns.col1).toEqual({
        cards: { card1: { content: 'a' }, card2: { content: 'b', groupId: 'g1' } },
        groups: { g1: { cardIds: ['card2'] } }
      });
      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });

    it('undoing a cross-column move keeps cards others added and the card\'s new votes', async () => {
      const { history, move } = setup({
        col1: { cards: { card1: { content: 'a', groupId: 'g1' } }, groups: { g1: { cardIds: ['card1'] } } },
        col2: { cards: {} }
      }, 'col1', 'col2', null);
      await move();
      serverColumns = {
        col1: { cards: { card3: { content: 'c', groupId: 'g1' } }, groups: { g1: { cardIds: ['card3'] } } },
        col2: { cards: { card1: { content: 'a', votes: 1 } } }
      };

      await act(async () => {
        await history.current.undo();
      });

      expect(serverColumns).toEqual({
        col1: {
          cards: { card1: { content: 'a', votes: 1, groupId: 'g1' }, card3: { content: 'c', groupId: 'g1' } },
          groups: { g1: { cardIds: ['card3', 'card1'] } }
        },
        col2: { cards: {} }
      });
    });

    it('undo puts the card back in its place in the group', async () => {
      const { history, move } = setup({
        col1: {
          cards: { a: { content: 'a', groupId: 'g1' }, card1: { content: 'b', groupId: 'g1' }, c: { content: 'c', groupId: 'g1' } },
          groups: { g1: { cardIds: ['a', 'card1', 'c'] } }
        }
      }, 'col1', 'col1', null);
      await move();
      expect(serverColumns.col1.groups.g1.cardIds).toEqual(['a', 'c']);

      await act(async () => {
        await history.current.undo();
      });

      expect(serverColumns.col1.groups.g1.cardIds).toEqual(['a', 'card1', 'c']);
    });

    it('undo appends the card when the card after it has left the group', async () => {
      const { history, move } = setup({
        col1: {
          cards: { a: { content: 'a', groupId: 'g1' }, card1: { content: 'b', groupId: 'g1' }, c: { content: 'c', groupId: 'g1' } },
          groups: { g1: { cardIds: ['a', 'card1', 'c'] } }
        }
      }, 'col1', 'col1', null);
      await move();
      serverColumns = {
        col1: {
          cards: { a: { content: 'a', groupId: 'g1' }, card1: { content: 'b' }, c: { content: 'c' }, d: { content: 'd', groupId: 'g1' } },
          groups: { g1: { cardIds: ['a', 'd'] } }
        }
      };

      await act(async () => {
        await history.current.undo();
      });

      expect(serverColumns.col1.groups.g1.cardIds).toEqual(['a', 'd', 'card1']);
    });

    it('undo is checked on the server when the stale cache thinks it is a no-op', async () => {
      const { history, move } = setup({
        col1: { cards: { card1: { content: 'a' } }, groups: { g1: { cardIds: [] } } }
      }, 'col1', 'col1', 'g1');
      await move();
      // The cache still shows card1 ungrouped (our move not yet echoed), the server has it in g1
      runTransaction.mockImplementation(staleCacheTransaction({
        col1: { cards: { card1: { content: 'a' } }, groups: { g1: { cardIds: [] } } }
      }));

      await act(async () => {
        await history.current.undo();
      });

      expect(serverColumns.col1).toEqual({
        cards: { card1: { content: 'a' } },
        groups: { g1: { cardIds: [] } }
      });
    });

    it('undo fails without recreating a card someone else deleted', async () => {
      const { history, move, showNotification } = setup({
        col1: { cards: { card1: { content: 'a' } } },
        col2: { cards: {} }
      }, 'col1', 'col2', null);
      await move();
      const server = { col1: { cards: {} }, col2: { cards: {} } };
      serverColumns = server;

      await act(async () => {
        await history.current.undo();
      });

      expect(serverColumns).toBe(server);
      expect(showNotification).toHaveBeenCalledWith('Undo failed');
      expect(history.current.canUndo).toBe(true);
    });

    it('undo fails without recreating a column someone else deleted', async () => {
      const { history, move, showNotification } = setup({
        col1: { cards: { card1: { content: 'a' } } },
        col2: { cards: {} }
      }, 'col1', 'col2', null);
      await move();
      const server = { col2: { cards: { card1: { content: 'a' } } } };
      serverColumns = server;

      await act(async () => {
        await history.current.undo();
      });

      expect(serverColumns).toBe(server);
      expect(showNotification).toHaveBeenCalledWith('Undo failed');
    });

    it('redo fails without recreating a group someone else ungrouped', async () => {
      const { history, move, showNotification } = setup({
        col1: { cards: { card1: { content: 'a' } }, groups: { g1: { cardIds: [] } } }
      }, 'col1', 'col1', 'g1');
      await move();
      await act(async () => {
        await history.current.undo();
      });
      const server = { col1: { cards: { card1: { content: 'a' } } } };
      serverColumns = server;

      await act(async () => {
        await history.current.redo();
      });

      expect(serverColumns).toBe(server);
      expect(showNotification).toHaveBeenCalledWith('Redo failed');
    });
  });

  describe('same-column move uses the current server column', () => {
    const P = 'boards/board-123/columns/col1';
    const localColumns = () => ({
      col1: { cards: { card1: { content: 'a' }, card2: { content: 'b' } }, groups: { g1: { cardIds: [] } } }
    });

    it('keeps a card someone else grouped at the same time', async () => {
      const recordAction = vi.fn();
      const props = createMockProps({ recordAction, columns: localColumns() });
      // card2 was dropped into g1 by someone else after our snapshot
      serverColumns = {
        col1: { cards: { card1: { content: 'a' }, card2: { content: 'b', groupId: 'g1' } }, groups: { g1: { cardIds: ['card2'] } } }
      };
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await result.current.moveCard('card1', 'col1', 'col1', 'g1');
      });

      expect(runTransaction).toHaveBeenCalledWith(P, expect.any(Function));
      expect(serverColumns.col1.groups.g1.cardIds).toEqual(['card2', 'card1']);
      expect(serverColumns.col1.cards.card1.groupId).toBe('g1');
      expect(set).not.toHaveBeenCalled();
      expect(recordAction).toHaveBeenCalledWith(expect.objectContaining({ description: 'Card moved' }));
    });

    it('writes nothing, records no undo and rejects when the card was deleted', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const recordAction = vi.fn();
      const props = createMockProps({ recordAction, columns: localColumns() });
      const server = { col1: { cards: { card2: { content: 'b' } }, groups: { g1: { cardIds: [] } } } };
      serverColumns = server;
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await expect(result.current.moveCard('card1', 'col1', 'col1', 'g1')).rejects.toThrow('This card no longer exists');
      });

      expect(serverColumns).toBe(server);
      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      expect(recordAction).not.toHaveBeenCalled();
    });

    it('writes nothing, records no undo and rejects when the target group was ungrouped', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const recordAction = vi.fn();
      const props = createMockProps({ recordAction, columns: localColumns() });
      const server = { col1: { cards: { card1: { content: 'a' }, card2: { content: 'b' } } } };
      serverColumns = server;
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await expect(result.current.moveCard('card1', 'col1', 'col1', 'g1')).rejects.toThrow();
      });

      expect(serverColumns).toBe(server);
      expect(set).not.toHaveBeenCalled();
      expect(recordAction).not.toHaveBeenCalled();
    });

    it('applies a move the cached snapshot thinks is a no-op when the server card was grouped', async () => {
      const recordAction = vi.fn();
      const props = createMockProps({ recordAction, columns: localColumns() });
      // Someone else grouped card1 after our snapshot; we move it back out
      serverColumns = {
        col1: { cards: { card1: { content: 'a', groupId: 'g1' }, card2: { content: 'b' } }, groups: { g1: { cardIds: ['card1'] } } }
      };
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await result.current.moveCard('card1', 'col1', 'col1', null);
      });

      expect(serverColumns.col1.cards.card1.groupId).toBeUndefined();
      expect(serverColumns.col1.groups.g1.cardIds).toEqual([]);
      expect(recordAction).toHaveBeenCalledTimes(1);
    });

    it('rejects a move the cached snapshot thinks is a no-op when the card was deleted', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const recordAction = vi.fn();
      const props = createMockProps({ recordAction, columns: localColumns() });
      const server = { col1: { cards: { card2: { content: 'b' } }, groups: { g1: { cardIds: [] } } } };
      serverColumns = server;
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await expect(result.current.moveCard('card1', 'col1', 'col1', null)).rejects.toThrow('This card no longer exists');
      });

      expect(serverColumns).toBe(server);
      expect(recordAction).not.toHaveBeenCalled();
    });

    it('retries a transaction the SDK cancelled for an overlapping local write', async () => {
      runTransaction.mockImplementationOnce(() => Promise.reject(new Error('set')));
      const props = createMockProps({ columns: localColumns() });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await result.current.moveCard('card1', 'col1', 'col1', 'g1');
      });

      expect(runTransaction).toHaveBeenCalledTimes(2);
      expect(serverColumns.col1.groups.g1.cardIds).toEqual(['card1']);
    });

    it('rebuilds a group-to-group move and its undo from the rerun after concurrent drops', async () => {
      const recordAction = vi.fn();
      const cached = {
        cards: { card1: { content: 'a', groupId: 'g1' } },
        groups: { g1: { cardIds: ['card1'] }, g2: { cardIds: [] } }
      };
      const props = createMockProps({ recordAction, columns: { col1: cached } });
      // Others dropped card3 into g1 and card4 into g2 before our write reached the server
      const server = {
        cards: {
          card1: { content: 'a', groupId: 'g1' },
          card3: { content: 'c', groupId: 'g1' },
          card4: { content: 'd', groupId: 'g2' }
        },
        groups: { g1: { cardIds: ['card1', 'card3'] }, g2: { cardIds: ['card4'] } }
      };
      // Like Firebase, run the updater on the cached value first, then rerun it on the server value
      runTransaction.mockImplementationOnce(async (_ref, update) => {
        update(cached);
        const next = update(server);
        serverColumns = { col1: next };
        return { committed: true, snapshot: snapshotOf(next) };
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await result.current.moveCard('card1', 'col1', 'col1', 'g2');
      });

      expect(runTransaction).toHaveBeenCalledTimes(1);
      expect(serverColumns.col1.groups.g1.cardIds).toEqual(['card3']);
      expect(serverColumns.col1.groups.g2.cardIds).toEqual(['card4', 'card1']);
      expect(serverColumns.col1.cards.card1.groupId).toBe('g2');
      expect(serverColumns.col1.cards.card3.groupId).toBe('g1');
      expect(serverColumns.col1.cards.card4.groupId).toBe('g2');
      expect(recordAction).toHaveBeenCalledTimes(1);
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card moved',
        undo: [{ type: 'move', path: 'boards/board-123/columns', cardId: 'card1', fromColumnId: 'col1', toColumnId: 'col1', groupId: 'g1', beforeCardId: 'card3' }],
        redo: [{ type: 'move', path: 'boards/board-123/columns', cardId: 'card1', fromColumnId: 'col1', toColumnId: 'col1', groupId: 'g2' }]
      });
    });
  });

  describe('a stale local cache is checked on the server instead of aborting', () => {
    it('applies a same-column move the cache thinks is a no-op', async () => {
      const recordAction = vi.fn();
      const cached = { col1: { cards: { card1: { content: 'a' } }, groups: { g1: { cardIds: [] } } } };
      const props = createMockProps({ recordAction, columns: cached });
      serverColumns = { col1: { cards: { card1: { content: 'a', groupId: 'g1' } }, groups: { g1: { cardIds: ['card1'] } } } };
      runTransaction.mockImplementation(staleCacheTransaction(cached));
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await result.current.moveCard('card1', 'col1', 'col1', null);
      });

      expect(serverColumns.col1.cards.card1.groupId).toBeUndefined();
      expect(serverColumns.col1.groups.g1.cardIds).toEqual([]);
      expect(recordAction).toHaveBeenCalledTimes(1);
    });

    it('applies a cross-column move when the cache lacks the target group', async () => {
      const cached = { col1: { cards: { card1: { content: 'a' } } }, col2: { cards: {} } };
      const props = createMockProps({ columns: cached });
      serverColumns = { col1: { cards: { card1: { content: 'a' } } }, col2: { cards: {}, groups: { g2: { cardIds: [] } } } };
      runTransaction.mockImplementation(staleCacheTransaction(cached));
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await result.current.moveCard('card1', 'col1', 'col2', 'g2');
      });

      expect(serverColumns.col1.cards.card1).toBeUndefined();
      expect(serverColumns.col2.cards.card1).toEqual({ content: 'a', groupId: 'g2' });
      expect(serverColumns.col2.groups.g2.cardIds).toEqual(['card1']);
    });

    it('rejects a move the cache thinks is a no-op when the server card was deleted', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const recordAction = vi.fn();
      const cached = { col1: { cards: { card1: { content: 'a' } } } };
      const props = createMockProps({ recordAction, columns: cached });
      serverColumns = { col1: { cards: {} } };
      runTransaction.mockImplementation(staleCacheTransaction(cached));
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await expect(result.current.moveCard('card1', 'col1', 'col1', null)).rejects.toThrow(NODE_MISSING_MESSAGE);
      });

      expect(recordAction).not.toHaveBeenCalled();
    });

    it('groups cards the cache does not have yet', async () => {
      const cached = { col1: { cards: {} } };
      serverColumns = { col1: { cards: { card1: { content: 'a' } } } };
      runTransaction.mockImplementation(staleCacheTransaction(cached));

      await expect(groupExistingCards('boards/board-123/columns/col1', 'g1', { name: 'G', cardIds: ['card1'] }))
        .resolves.toEqual(['card1']);

      expect(serverColumns.col1.cards.card1.groupId).toBe('g1');
      expect(serverColumns.col1.groups.g1.cardIds).toEqual(['card1']);
    });

    it('removes groups the cache does not have yet', async () => {
      const cached = { col1: { cards: { card1: { content: 'a' } } } };
      const props = createMockProps({ columns: cached });
      serverColumns = { col1: { cards: { card1: { content: 'a', groupId: 'g1' } }, groups: { g1: { cardIds: ['card1'] } } } };
      runTransaction.mockImplementation(staleCacheTransaction(cached));
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await result.current.removeAllGrouping();
      });

      expect(serverColumns.col1.cards.card1).toEqual({ content: 'a' });
      expect(serverColumns.col1.groups).toEqual({});
    });
  });

  describe('grouping only touches cards that still exist', () => {
    const base = 'boards/board-123/columns/col1';
    const twoCards = () => ({
      col1: { cards: { card1: { content: 'a', votes: 2 }, card2: { content: 'b' } } }
    });
    const runGroupOps = ops => Promise.all(ops.map(op => {
      expect(op.type).toBe('group');
      return groupExistingCards(op.path, op.groupId, op.value);
    }));

    beforeEach(() => {
      runTransaction.mockImplementation(columnTransaction('col1'));
    });

    it('groups the cards with their current data, as before', async () => {
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({ columns: twoCards(), recordAction })));

      await act(async () => {
        result.current.createCardGroup('col1', ['card1', 'card2'], 'G');
      });

      expect(serverColumns.col1.cards).toEqual({
        card1: { content: 'a', votes: 2, groupId: 'mock-group-id' },
        card2: { content: 'b', groupId: 'mock-group-id' }
      });
      expect(serverColumns.col1.groups['mock-group-id']).toEqual(expect.objectContaining({ name: 'G', cardIds: ['card1', 'card2'] }));
      expect(recordAction).toHaveBeenCalledWith(expect.objectContaining({ description: 'Cards grouped' }));
    });

    it('skips a card deleted before the group is written', async () => {
      const { result } = renderHook(() => useGroups(createMockProps({ columns: twoCards() })));
      delete serverColumns.col1.cards.card2;

      await act(async () => {
        result.current.createCardGroup('col1', ['card1', 'card2']);
      });

      expect(Object.keys(serverColumns.col1.cards)).toEqual(['card1']);
      expect(serverColumns.col1.groups['mock-group-id'].cardIds).toEqual(['card1']);
    });

    it('shows an error and creates no group when none of the cards exist', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const showNotification = vi.fn();
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({ columns: twoCards(), showNotification, recordAction })));
      serverColumns = { col1: { cards: {} } };

      await act(async () => {
        result.current.createCardGroup('col1', ['card1', 'card2']);
      });

      expect(serverColumns.col1).toEqual({ cards: {} });
      expect(showNotification).toHaveBeenCalledWith('Error grouping cards');
      expect(recordAction).not.toHaveBeenCalled();
    });

    it('redo of "Cards grouped" does not recreate a deleted card', async () => {
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({ columns: twoCards(), recordAction })));
      await act(async () => {
        result.current.createCardGroup('col1', ['card1', 'card2']);
      });
      const { redo } = recordAction.mock.calls[0][0];

      // Undo the grouping, then someone deletes card2
      serverColumns = twoCards();
      delete serverColumns.col1.cards.card2;
      await runGroupOps(redo);

      expect(serverColumns.col1.cards).toEqual({ card1: { content: 'a', votes: 2, groupId: 'mock-group-id' } });
      expect(serverColumns.col1.groups['mock-group-id'].cardIds).toEqual(['card1']);
    });

    it('undo of "Cards ungrouped" does not recreate a deleted card and keeps the group data', async () => {
      const group = { name: 'G1', votes: 3, voters: { u1: 3 }, cardIds: ['card1', 'card2'] };
      const columns = {
        col1: {
          cards: { card1: { content: 'a', groupId: 'group1' }, card2: { content: 'b', groupId: 'group1' } },
          groups: { group1: group }
        }
      };
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({ columns, recordAction })));
      await act(async () => {
        result.current.ungroupCards('col1', 'group1');
      });
      const { undo } = recordAction.mock.calls[0][0];

      serverColumns = { col1: { cards: { card1: { content: 'a' } } } };
      await runGroupOps(undo);

      expect(serverColumns.col1.cards).toEqual({ card1: { content: 'a', groupId: 'group1' } });
      expect(serverColumns.col1.groups.group1).toEqual({ ...group, cardIds: ['card1'] });
      expect(undo[0].path).toBe(base);
    });

    it('undo of "Cards ungrouped" fails without recreating the group when no card is left', async () => {
      const columns = {
        col1: {
          cards: { card1: { content: 'a', groupId: 'group1' } },
          groups: { group1: { name: 'G1', cardIds: ['card1'] } }
        }
      };
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({ columns, recordAction })));
      await act(async () => {
        result.current.ungroupCards('col1', 'group1');
      });
      const { undo } = recordAction.mock.calls[0][0];

      serverColumns = { col1: { cards: {} } };
      await expect(runGroupOps(undo)).rejects.toThrow('None of these cards exist anymore');
      expect(serverColumns.col1).toEqual({ cards: {} });
    });
  });

  describe('undo of "Cards grouped" and redo of "Cards ungrouped" ungroup from current state', () => {
    const G = 'mock-group-id';
    const setup = columns => {
      const showNotification = vi.fn();
      const { result: history } = renderHook(() => useUndoRedo({ boardId: 'board-123', showNotification }));
      const props = createMockProps({ columns, recordAction: action => history.current.recordAction(action) });
      const { result } = renderHook(() => useGroups(props));
      return { history, result, showNotification };
    };
    const threeCards = () => ({
      col1: { cards: { cardA: { content: 'a' }, cardB: { content: 'b' }, cardC: { content: 'c' } } }
    });
    const undo = history => act(async () => {
      await history.current.undo();
    });
    const redo = history => act(async () => {
      await history.current.redo();
    });

    beforeEach(() => {
      runTransaction.mockImplementation(runServerTransaction);
    });

    it('undo also ungroups a card someone else moved into the group', async () => {
      const { history, result } = setup(threeCards());
      await act(async () => {
        result.current.createCardGroup('col1', ['cardA', 'cardB']);
      });
      // Someone drags cardC into the group
      serverColumns.col1.cards.cardC = { content: 'c', groupId: G };
      serverColumns.col1.groups[G] = { ...serverColumns.col1.groups[G], cardIds: ['cardA', 'cardB', 'cardC'] };

      await undo(history);

      expect(serverColumns.col1.cards).toEqual({
        cardA: { content: 'a' }, cardB: { content: 'b' }, cardC: { content: 'c' }
      });
      expect(serverColumns.col1.groups).toEqual({});
      expect(remove).not.toHaveBeenCalled();
    });

    it('undo leaves a card someone moved into another group there', async () => {
      const { history, result } = setup(threeCards());
      await act(async () => {
        result.current.createCardGroup('col1', ['cardA', 'cardB']);
      });
      // Someone drags cardB from the group into group H
      serverColumns.col1.cards.cardB = { content: 'b', groupId: 'H' };
      serverColumns.col1.groups[G] = { ...serverColumns.col1.groups[G], cardIds: ['cardA'] };
      serverColumns.col1.groups.H = { name: 'H', cardIds: ['cardB'] };

      await undo(history);

      expect(serverColumns.col1.cards.cardA).toEqual({ content: 'a' });
      expect(serverColumns.col1.cards.cardB).toEqual({ content: 'b', groupId: 'H' });
      expect(serverColumns.col1.groups).toEqual({ H: { name: 'H', cardIds: ['cardB'] } });
    });

    it('redo of "Cards ungrouped" ungroups from current state too', async () => {
      const { history, result } = setup({
        col1: {
          cards: { cardA: { content: 'a', groupId: 'g1' }, cardB: { content: 'b', groupId: 'g1' }, cardC: { content: 'c' } },
          groups: { g1: { name: 'G1', cardIds: ['cardA', 'cardB'] } }
        }
      });
      await act(async () => {
        result.current.ungroupCards('col1', 'g1');
      });
      await undo(history);
      // Someone drags cardC into g1 and cardB into group H
      serverColumns.col1.cards.cardC = { content: 'c', groupId: 'g1' };
      serverColumns.col1.cards.cardB = { content: 'b', groupId: 'H' };
      serverColumns.col1.groups = { g1: { name: 'G1', cardIds: ['cardA', 'cardC'] }, H: { name: 'H', cardIds: ['cardB'] } };

      await redo(history);

      expect(serverColumns.col1.cards).toEqual({
        cardA: { content: 'a' }, cardB: { content: 'b', groupId: 'H' }, cardC: { content: 'c' }
      });
      expect(serverColumns.col1.groups).toEqual({ H: { name: 'H', cardIds: ['cardB'] } });
      expect(remove).not.toHaveBeenCalled();
    });

    it('undo of a group someone already removed changes nothing', async () => {
      const { history, result, showNotification } = setup(threeCards());
      await act(async () => {
        result.current.createCardGroup('col1', ['cardA', 'cardB']);
      });
      serverColumns = threeCards();

      await undo(history);

      expect(serverColumns).toEqual(threeCards());
      expect(showNotification).toHaveBeenCalledWith('Undid: Cards grouped');
    });
  });

  describe('save failures', () => {
    const permissionDenied = () => Object.assign(new Error('denied'), { code: 'PERMISSION_DENIED' });
    const groupedColumns = {
      col1: { groups: { group1: { name: 'G1', cardIds: ['card1', 'card2'] } } }
    };

    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
      set.mockImplementation(() => Promise.resolve());
      remove.mockImplementation(() => Promise.resolve());
    });

    it('shows an error and records no undo when grouping fails', async () => {
      runTransaction.mockImplementation(() => Promise.reject(permissionDenied()));
      const showNotification = vi.fn();
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({ showNotification, recordAction })));

      await act(async () => {
        result.current.createCardGroup('col1', ['card1', 'card2']);
      });

      expect(showNotification).toHaveBeenCalledWith('Error grouping cards');
      expect(recordAction).not.toHaveBeenCalled();
    });

    it('shows an error and records no undo when ungrouping fails', async () => {
      runTransaction.mockImplementation(() => Promise.reject(permissionDenied()));
      const showNotification = vi.fn();
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({
        columns: groupedColumns, showNotification, recordAction
      })));

      await act(async () => {
        result.current.ungroupCards('col1', 'group1');
      });

      expect(showNotification).toHaveBeenCalledWith('Error ungrouping cards');
      expect(recordAction).not.toHaveBeenCalled();
    });

    it('shows an error and records no undo when renaming a group fails', async () => {
      runTransaction.mockImplementation(() => Promise.reject(permissionDenied()));
      const showNotification = vi.fn();
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({
        columns: groupedColumns, showNotification, recordAction
      })));

      await act(async () => {
        result.current.updateGroupName('col1', 'group1', 'Renamed Group');
      });

      expect(showNotification).toHaveBeenCalledWith('Error renaming group');
      expect(recordAction).not.toHaveBeenCalled();
    });

    it('shows no notification and records undo when renaming a group succeeds', async () => {
      const showNotification = vi.fn();
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({
        columns: groupedColumns, showNotification, recordAction
      })));

      await act(async () => {
        result.current.updateGroupName('col1', 'group1', 'Renamed Group');
      });

      expect(recordAction).toHaveBeenCalledTimes(1);
      expect(showNotification).not.toHaveBeenCalled();
    });

    it('shows no notification when grouping and ungrouping succeed', async () => {
      const showNotification = vi.fn();
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({
        columns: { col1: { ...groupedColumns.col1, cards: { card1: { content: 'a' }, card2: { content: 'b' } } } },
        showNotification,
        recordAction
      })));
      runTransaction.mockImplementation(columnTransaction('col1'));

      await act(async () => {
        result.current.createCardGroup('col1', ['card1']);
        result.current.ungroupCards('col1', 'group1');
      });

      expect(recordAction).toHaveBeenCalledTimes(2);
      expect(showNotification).not.toHaveBeenCalled();
    });
  });

  describe('retry after a transient failure', () => {
    const networkError = () => Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' });
    const failFirstCall = mockFn => mockFn.mockImplementationOnce(() => Promise.reject(networkError()));
    const groupedColumns = {
      col1: {
        cards: { card1: { content: 'a', groupId: 'group1' }, card2: { content: 'b', groupId: 'group1' } },
        groups: { group1: { name: 'G1', cardIds: ['card1', 'card2'] } }
      },
      col2: { cards: {} }
    };

    // Lets withRetry's backoff timers fire while the operation is pending
    const settle = async promise => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10000);
      });
      return promise;
    };

    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
      vi.useRealTimers();
      set.mockImplementation(() => Promise.resolve());
      remove.mockImplementation(() => Promise.resolve());
    });

    it('re-sends the move writes and records undo', async () => {
      failFirstCall(runTransaction);
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({ columns: groupedColumns, recordAction })));

      let promise;
      act(() => {
        promise = result.current.moveCard('card1', 'col1', 'col2');
      });
      await expect(settle(promise)).resolves.toBeUndefined();

      expect(runTransaction).toHaveBeenCalledTimes(2);
      expect(recordAction).toHaveBeenCalledWith(expect.objectContaining({ description: 'Card moved' }));
    });

    it('re-sends every grouping write and records undo', async () => {
      const showNotification = vi.fn();
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({
        columns: { col1: { cards: { card1: { content: 'a' }, card2: { content: 'b' } } } },
        showNotification,
        recordAction
      })));
      runTransaction.mockImplementation(columnTransaction('col1'));
      failFirstCall(runTransaction);

      act(() => {
        result.current.createCardGroup('col1', ['card1', 'card2']);
      });
      await settle();

      // The group and both card groupIds are written in one transaction, sent on both attempts
      expect(runTransaction).toHaveBeenCalledTimes(2);
      expect(serverColumns.col1.cards.card1.groupId).toBe('mock-group-id');
      expect(showNotification).not.toHaveBeenCalled();
      expect(recordAction).toHaveBeenCalledWith(expect.objectContaining({ description: 'Cards grouped' }));
    });

    it('re-sends every ungrouping write and records undo', async () => {
      failFirstCall(runTransaction);
      const showNotification = vi.fn();
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({
        columns: groupedColumns, showNotification, recordAction
      })));

      act(() => {
        result.current.ungroupCards('col1', 'group1');
      });
      await settle();

      // The group and both card groupIds are removed in one transaction, sent on both attempts
      expect(runTransaction).toHaveBeenCalledTimes(2);
      expect(serverColumns.col1.groups).toEqual({});
      expect(serverColumns.col1.cards.card1.groupId).toBeUndefined();
      expect(showNotification).not.toHaveBeenCalled();
      expect(recordAction).toHaveBeenCalledWith(expect.objectContaining({ description: 'Cards ungrouped' }));
    });

    it('re-sends every remove-all-grouping write', async () => {
      failFirstCall(runTransaction);
      const { result } = renderHook(() => useGroups(createMockProps({ columns: groupedColumns })));

      let promise;
      act(() => {
        promise = result.current.removeAllGrouping();
      });
      await expect(settle(promise)).resolves.toBeDefined();

      // One transaction per column, sent on both attempts
      expect(runTransaction).toHaveBeenCalledTimes(4);
      expect(serverColumns.col1.groups).toEqual({});
      expect(serverColumns.col1.cards.card2.groupId).toBeUndefined();
    });
  });

  describe('removeAllGrouping', () => {
    it('should remove all groups and card groupIds across columns', async () => {
      const props = createMockProps({
        columns: {
          col1: {
            groups: {
              group1: { cardIds: ['card1', 'card2'] }
            }
          },
          col2: {
            groups: {
              group2: { cardIds: ['card3'] }
            }
          }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await result.current.removeAllGrouping();
      });

      expect(serverColumns.col1.groups).toEqual({});
      expect(serverColumns.col2.groups).toEqual({});
      expect(remove).not.toHaveBeenCalled();
    });

    it('should do nothing when boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await result.current.removeAllGrouping();
      });

      expect(remove).not.toHaveBeenCalled();
    });

    it('should do nothing when user is null', async () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await result.current.removeAllGrouping();
      });

      expect(remove).not.toHaveBeenCalled();
    });

    it('should handle columns without groups', async () => {
      const props = createMockProps({
        columns: {
          col1: { cards: { card1: { content: 'test' } } },
          col2: {}
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await result.current.removeAllGrouping();
      });

      expect(remove).not.toHaveBeenCalled();
    });

    it('should handle groups without cardIds', async () => {
      const props = createMockProps({
        columns: {
          col1: {
            groups: {
              group1: { name: 'G1' }
            }
          }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        await result.current.removeAllGrouping();
      });

      expect(serverColumns.col1.groups).toEqual({});
    });
  });

  describe('ungrouping leaves no card pointing at a missing group', () => {
    // card3 was dragged into group1 by someone else; this client's snapshot doesn't have it yet
    const cachedColumns = {
      col1: {
        cards: { card1: { content: 'a', groupId: 'group1' }, card2: { content: 'b', groupId: 'group1' } },
        groups: { group1: { name: 'G1', cardIds: ['card1', 'card2'] } }
      }
    };
    const serverWithDraggedCard = {
      col1: {
        cards: {
          card1: { content: 'a', groupId: 'group1' },
          card2: { content: 'b', groupId: 'group1' },
          card3: { content: 'c', groupId: 'group1', votes: 2 },
          card4: { content: 'd', groupId: 'group2' }
        },
        groups: {
          group1: { name: 'G1', cardIds: ['card1', 'card2', 'card3'] },
          group2: { name: 'G2', cardIds: ['card4'] }
        }
      }
    };

    it('ungroup clears groupId on every card currently in the group, in one transaction', async () => {
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({ columns: cachedColumns, recordAction })));
      serverColumns = serverWithDraggedCard;

      await act(async () => {
        result.current.ungroupCards('col1', 'group1');
      });

      expect(runTransaction).toHaveBeenCalledTimes(1);
      expect(ref).toHaveBeenCalledWith({}, 'boards/board-123/columns/col1');
      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      const { cards, groups } = serverColumns.col1;
      expect(cards.card1).toEqual({ content: 'a' });
      expect(cards.card3).toEqual({ content: 'c', votes: 2 });
      expect(cards.card4.groupId).toBe('group2');
      expect(Object.keys(groups)).toEqual(['group2']);
      expect(recordAction).toHaveBeenCalledWith(expect.objectContaining({
        description: 'Cards ungrouped',
        undo: [{ type: 'group', path: 'boards/board-123/columns/col1', groupId: 'group1', value: cachedColumns.col1.groups.group1 }]
      }));
    });

    it('remove all grouping clears every card in each group from the current server state', async () => {
      const { result } = renderHook(() => useGroups(createMockProps({ columns: cachedColumns })));
      serverColumns = serverWithDraggedCard;

      await act(async () => {
        await result.current.removeAllGrouping();
      });

      const { cards, groups } = serverColumns.col1;
      expect(groups).toEqual({});
      Object.values(cards).forEach(card => expect(card.groupId).toBeUndefined());
      expect(cards.card3.votes).toBe(2);
    });

    it('remove all grouping with since only removes groups holding a card from this run', async () => {
      const columns = {
        col1: {
          cards: {
            old1: { content: 'a', created: 100, groupId: 'oldGroup' },
            old2: { content: 'b', created: 100, groupId: 'newGroup' },
            // Dragged in by someone else, not yet in newGroup's cardIds
            new1: { content: 'c', created: 500, groupId: 'newGroup' }
          },
          groups: {
            oldGroup: { name: 'Old', cardIds: ['old1'] },
            newGroup: { name: 'New', cardIds: ['old2'] }
          }
        }
      };
      const { result } = renderHook(() => useGroups(createMockProps({ columns })));

      await act(async () => {
        await result.current.removeAllGrouping(300);
      });

      const { cards, groups } = serverColumns.col1;
      expect(Object.keys(groups)).toEqual(['oldGroup']);
      expect(cards.old1.groupId).toBe('oldGroup');
      expect(cards.old2.groupId).toBeUndefined();
      expect(cards.new1.groupId).toBeUndefined();
    });

    it('a move into another column\'s group that was just ungrouped writes nothing and rejects', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({
        columns: {
          col1: { cards: { card1: { content: 'a' } } },
          col2: { cards: { card2: { content: 'b', groupId: 'group2' } }, groups: { group2: { cardIds: ['card2'] } } }
        },
        recordAction
      })));
      serverColumns = {
        col1: { cards: { card1: { content: 'a' } } },
        col2: { cards: { card2: { content: 'b' } } }
      };
      const before = serverColumns;

      let promise;
      act(() => {
        promise = result.current.moveCard('card1', 'col1', 'col2', 'group2');
      });

      await expect(promise).rejects.toThrow();
      expect(serverColumns).toBe(before);
      expect(recordAction).not.toHaveBeenCalled();
    });
  });

  describe('updateGroupName', () => {
    const groupPath = 'boards/board-123/columns/col1/groups/group1';
    const columns = { col1: { groups: { group1: { name: 'Old Name', cardIds: ['c1'] } } } };

    // Server state for transactions on the group node: `group` is what the server holds
    const serveGroup = group => {
      let current = group;
      runTransaction.mockImplementation(async (_ref, update) => {
        const next = update(current ?? null);
        current = next ?? undefined;
        return { committed: true, snapshot: snapshotOf(current) };
      });
      return () => current;
    };

    it('patches only the name of the existing group', async () => {
      const server = serveGroup({ name: 'Old Name', cardIds: ['c1'] });
      const { result } = renderHook(() => useGroups(createMockProps({ columns })));

      await act(async () => {
        result.current.updateGroupName('col1', 'group1', 'Renamed Group');
      });

      expect(ref).toHaveBeenCalledWith({}, groupPath);
      expect(set).not.toHaveBeenCalled();
      expect(server()).toEqual({ name: 'Renamed Group', cardIds: ['c1'] });
    });

    it('retries a rename the SDK cancelled for an overlapping local write', async () => {
      const server = serveGroup({ name: 'Old Name', cardIds: ['c1'] });
      runTransaction.mockRejectedValueOnce(new Error('set'));
      const showNotification = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({ columns, showNotification })));

      await act(async () => {
        result.current.updateGroupName('col1', 'group1', 'Renamed Group');
      });

      expect(server()).toEqual({ name: 'Renamed Group', cardIds: ['c1'] });
      expect(showNotification).not.toHaveBeenCalled();
    });

    it('does not recreate a removed group and shows an error', async () => {
      const server = serveGroup(undefined);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const showNotification = vi.fn();
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({ columns, recordAction, showNotification })));

      await act(async () => {
        result.current.updateGroupName('col1', 'group1', 'New Name');
      });

      expect(server()).toBeUndefined();
      expect(set).not.toHaveBeenCalled();
      expect(showNotification).toHaveBeenCalledWith('Error renaming group');
      expect(recordAction).not.toHaveBeenCalled();
    });

    it('should do nothing when boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.updateGroupName('col1', 'group1', 'New Name');
      });

      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should do nothing when user is null', async () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.updateGroupName('col1', 'group1', 'New Name');
      });

      expect(runTransaction).not.toHaveBeenCalled();
    });

    describe('undo recording', () => {
      it('records patches of the old and new names', async () => {
        serveGroup({ name: 'Old Name' });
        const recordAction = vi.fn();
        const { result } = renderHook(() => useGroups(createMockProps({ columns, recordAction })));

        await act(async () => {
          result.current.updateGroupName('col1', 'group1', 'New Name');
        });

        expect(recordAction).toHaveBeenCalledWith({
          description: 'Group renamed',
          undo: [{ type: 'patch', path: groupPath, values: { name: 'Old Name' } }],
          redo: [{ type: 'patch', path: groupPath, values: { name: 'New Name' } }]
        });
      });

      it('removes the name on undo when the group had none', async () => {
        serveGroup({});
        const recordAction = vi.fn();
        const unnamed = { col1: { groups: { group1: {} } } };
        const { result } = renderHook(() => useGroups(createMockProps({ columns: unnamed, recordAction })));

        await act(async () => {
          result.current.updateGroupName('col1', 'group1', 'New Name');
        });

        expect(recordAction.mock.calls[0][0].undo).toEqual([{ type: 'patch', path: groupPath, values: { name: null } }]);
      });

      it('undo after the group was removed does not recreate it', async () => {
        const server = serveGroup({ name: 'Old Name' });
        const recordAction = vi.fn();
        const { result } = renderHook(() => useGroups(createMockProps({ columns, recordAction })));

        await act(async () => {
          result.current.updateGroupName('col1', 'group1', 'New Name');
        });
        const [undo] = recordAction.mock.calls[0][0].undo;
        serveGroup(undefined);
        const { patchExistingNode } = await import('../utils/cardEdit');

        await expect(patchExistingNode(undo.path, undo.values)).rejects.toThrow();
        expect(server()).toEqual({ name: 'New Name' });
        expect(set).not.toHaveBeenCalled();
      });

      it('skips the write and records nothing for an unchanged name', async () => {
        const recordAction = vi.fn();
        const { result } = renderHook(() => useGroups(createMockProps({ columns, recordAction })));

        await act(async () => {
          result.current.updateGroupName('col1', 'group1', 'Old Name');
        });

        expect(runTransaction).not.toHaveBeenCalled();
        expect(recordAction).not.toHaveBeenCalled();
      });
    });
  });

  describe('toggleGroupExpanded', () => {
    const groupOnServer = group => {
      let current = group;
      runTransaction.mockImplementation(async (_ref, update) => {
        current = update(current ?? null) ?? undefined;
        return { committed: true, snapshot: snapshotOf(current) };
      });
      return () => current;
    };

    it.each([true, false])('patches expanded to %s on the existing group', async expanded => {
      const server = groupOnServer({ name: 'G', expanded: !expanded });
      const { result } = renderHook(() => useGroups(mockProps));

      await act(async () => {
        result.current.toggleGroupExpanded('col1', 'group1', expanded);
      });

      expect(ref).toHaveBeenCalledWith({}, 'boards/board-123/columns/col1/groups/group1');
      expect(set).not.toHaveBeenCalled();
      expect(server()).toEqual({ name: 'G', expanded });
    });

    it('ignores a group that was removed without recreating it', async () => {
      const server = groupOnServer(undefined);
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result } = renderHook(() => useGroups(mockProps));

      await act(async () => {
        result.current.toggleGroupExpanded('col1', 'group1', true);
      });

      expect(server()).toBeUndefined();
      expect(set).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it('should do nothing when boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.toggleGroupExpanded('col1', 'group1', true);
      });

      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should do nothing when user is null', async () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.toggleGroupExpanded('col1', 'group1', true);
      });

      expect(runTransaction).not.toHaveBeenCalled();
    });
  });
});
