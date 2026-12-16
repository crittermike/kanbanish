import { renderHook, act } from '@testing-library/react';
import { get, ref, set, remove } from 'firebase/database';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useGroups } from './useGroups';

// Mock Firebase
vi.mock('../utils/firebase', () => ({
  database: {}
}));

vi.mock('firebase/database', () => ({
  ref: vi.fn(() => 'mock-ref'),
  get: vi.fn(),
  set: vi.fn(() => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve())
}));

vi.mock('../utils/ids', () => ({
  generateId: vi.fn(() => 'mock-group-id')
}));

const snapshotOf = value => ({ exists: () => value !== undefined && value !== null, val: () => value ?? null });

// By default the server holds the same columns the hook was given; get() reads the last ref() path
let serverColumns = {};
const readServer = () => {
  const path = ref.mock.calls.at(-1)?.[1] || '';
  const [, , , ...rest] = path.split('/');
  return snapshotOf(rest.reduce((node, key) => node?.[key], serverColumns));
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
    get.mockImplementation(() => Promise.resolve(readServer()));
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

    it('should do nothing when card is not found', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const props = createMockProps({
        columns: {
          col1: { cards: {} }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.moveCard('nonexistent', 'col1', 'col1');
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

      // set groupId on card + update group cardIds
      expect(set).toHaveBeenCalledTimes(2);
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

      // remove groupId from card + update source group cardIds
      expect(remove).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledTimes(1);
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

      // remove from source + set in target
      expect(remove).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledTimes(1);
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

      // remove from source + set in target (with groupId) + update group cardIds
      expect(remove).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledTimes(2);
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

      // remove source card + set target card + update source group cardIds
      expect(remove).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledTimes(2);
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

      // The card should be written without groupId
      expect(set).toHaveBeenCalled();
      // Verify the set call for the target card does NOT include groupId
      const setCall = set.mock.calls.find(call => {
        const arg = call[1];
        return typeof arg === 'object' && arg !== null && 'content' in arg;
      });
      expect(setCall).toBeDefined();
      expect(setCall[1]).not.toHaveProperty('groupId');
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

      // Should set groupId on card but NOT update cardIds (already includes card1)
      expect(set).toHaveBeenCalledTimes(1);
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
        expect(action.description).toBe('Card moved');
        expect(action.undo).toEqual(expect.arrayContaining([
          { type: 'remove', path: `${P}/col2/cards/card1` },
          { type: 'set', path: `${P}/col1/cards/card1`, value: card },
          { type: 'set', path: `${P}/col2/groups/g2/cardIds`, value: ['card3'] },
          { type: 'set', path: `${P}/col1/groups/g1/cardIds`, value: ['card1', 'card2'] }
        ]));
        expect(action.undo).toHaveLength(4);
        expect(action.redo).toEqual(expect.arrayContaining([
          { type: 'remove', path: `${P}/col1/cards/card1` },
          { type: 'set', path: `${P}/col2/cards/card1`, value: { content: 'test', votes: 2, groupId: 'g2' } },
          { type: 'set', path: `${P}/col2/groups/g2/cardIds`, value: ['card3', 'card1'] },
          { type: 'set', path: `${P}/col1/groups/g1/cardIds`, value: ['card2'] }
        ]));
        expect(action.redo).toHaveLength(4);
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
          undo: [
            { type: 'remove', path: `${P}/col1/cards/card1/groupId` },
            { type: 'set', path: `${P}/col1/groups/g1/cardIds`, value: ['card2'] }
          ],
          redo: [
            { type: 'set', path: `${P}/col1/cards/card1/groupId`, value: 'g1' },
            { type: 'set', path: `${P}/col1/groups/g1/cardIds`, value: ['card2', 'card1'] }
          ]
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
          undo: [
            { type: 'set', path: `${P}/col1/cards/card1/groupId`, value: 'g1' },
            { type: 'set', path: `${P}/col1/groups/g1/cardIds`, value: ['card1'] }
          ],
          redo: [
            { type: 'remove', path: `${P}/col1/cards/card1/groupId` },
            { type: 'set', path: `${P}/col1/groups/g1/cardIds`, value: [] }
          ]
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
        remove.mockImplementationOnce(() => Promise.reject(new Error('boom')));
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

        expect(ref).toHaveBeenCalledWith({}, `${P}/col1/cards/card1`);
        expect(set).toHaveBeenCalledTimes(1);
        expect(set).toHaveBeenCalledWith('mock-ref', serverCard);
        const action = recordAction.mock.calls[0][0];
        expect(action.redo).toContainEqual({ type: 'set', path: `${P}/col2/cards/card1`, value: serverCard });
        expect(action.undo).toContainEqual({ type: 'set', path: `${P}/col1/cards/card1`, value: serverCard });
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
        serverColumns = { col1: { cards: {} }, col2: { cards: {} } };
        const { result } = renderHook(() => useGroups(props));

        await act(async () => {
          await expect(result.current.moveCard('card1', 'col1', 'col2', 'g2')).rejects.toThrow('This card no longer exists');
        });

        expect(set).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
        expect(recordAction).not.toHaveBeenCalled();
      });

      it('rereads the card on every retry attempt', async () => {
        vi.useFakeTimers();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
          const serverCard = { content: 'test', votes: 3 };
          remove.mockImplementationOnce(() => Promise.reject(Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' })));
          const props = createMockProps({ columns: { col1: { cards: { card1: localCard } }, col2: { cards: {} } } });
          serverColumns = { col1: { cards: { card1: { content: 'test', votes: 2 } } }, col2: { cards: {} } };
          get.mockImplementationOnce(() => Promise.resolve(readServer()))
            .mockImplementationOnce(() => Promise.resolve(snapshotOf(serverCard)));
          const { result } = renderHook(() => useGroups(props));

          let promise;
          act(() => {
            promise = result.current.moveCard('card1', 'col1', 'col2');
          });
          await act(async () => {
            await vi.advanceTimersByTimeAsync(10000);
          });
          await expect(promise).resolves.toBeUndefined();

          expect(get).toHaveBeenCalledTimes(2);
          expect(set).toHaveBeenLastCalledWith('mock-ref', serverCard);
        } finally {
          vi.useRealTimers();
          remove.mockImplementation(() => Promise.resolve());
        }
      });
    });
  });

  describe('createCardGroup', () => {
    it('should create a group with provided cards', async () => {
      const props = createMockProps({
        columns: {
          col1: {
            cards: {
              card1: { content: 'A' },
              card2: { content: 'B' }
            }
          }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.createCardGroup('col1', ['card1', 'card2']);
      });

      // set group data + set groupId on card1 + set groupId on card2
      expect(set).toHaveBeenCalledTimes(3);
    });

    it('should do nothing when boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.createCardGroup('col1', ['card1']);
      });

      expect(set).not.toHaveBeenCalled();
    });

    it('should do nothing when user is null', async () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.createCardGroup('col1', ['card1']);
      });

      expect(set).not.toHaveBeenCalled();
    });

    it('should do nothing when cardIds is empty', async () => {
      const { result } = renderHook(() => useGroups(mockProps));

      await act(async () => {
        result.current.createCardGroup('col1', []);
      });

      expect(set).not.toHaveBeenCalled();
    });

    it('should use custom group name', async () => {
      const { result } = renderHook(() => useGroups(mockProps));

      await act(async () => {
        result.current.createCardGroup('col1', ['card1'], 'Custom Name');
      });

      // Find the group data set call (the one with an object containing 'name')
      const groupDataCall = set.mock.calls.find(call =>
        typeof call[1] === 'object' && call[1] !== null && 'name' in call[1]
      );
      expect(groupDataCall[1]).toMatchObject({
        name: 'Custom Name',
        expanded: true,
        votes: 0,
        voters: {},
        cardIds: ['card1']
      });
    });

    it('should use default group name when none provided', async () => {
      const { result } = renderHook(() => useGroups(mockProps));

      await act(async () => {
        result.current.createCardGroup('col1', ['card1']);
      });

      const groupDataCall = set.mock.calls.find(call =>
        typeof call[1] === 'object' && call[1] !== null && 'name' in call[1]
      );
      expect(groupDataCall[1]).toMatchObject({
        name: 'New Group'
      });
    });

    it('should use targetCreatedTime when provided', async () => {
      const { result } = renderHook(() => useGroups(mockProps));
      const customTime = 999999;

      await act(async () => {
        result.current.createCardGroup('col1', ['card1'], 'Group', customTime);
      });

      const groupDataCall = set.mock.calls.find(call =>
        typeof call[1] === 'object' && call[1] !== null && 'created' in call[1]
      );
      expect(groupDataCall[1]).toMatchObject({
        created: customTime
      });
    });

    it('should set groupId on each card', async () => {
      const { result } = renderHook(() => useGroups(mockProps));

      await act(async () => {
        result.current.createCardGroup('col1', ['card1', 'card2', 'card3']);
      });

      // 1 for group data + 3 for card groupIds
      expect(set).toHaveBeenCalledTimes(4);
      // Card groupId calls should set 'mock-group-id'
      expect(set).toHaveBeenCalledWith('mock-ref', 'mock-group-id');
    });
  });

  describe('ungroupCards', () => {
    it('should ungroup cards and remove the group', async () => {
      const props = createMockProps({
        columns: {
          col1: {
            groups: {
              group1: { name: 'G1', cardIds: ['card1', 'card2'] }
            }
          }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.ungroupCards('col1', 'group1');
      });

      // remove groupId from card1 + remove groupId from card2 + remove group
      expect(remove).toHaveBeenCalledTimes(3);
    });

    it('should do nothing when boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.ungroupCards('col1', 'group1');
      });

      expect(remove).not.toHaveBeenCalled();
    });

    it('should do nothing when user is null', async () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.ungroupCards('col1', 'group1');
      });

      expect(remove).not.toHaveBeenCalled();
    });

    it('should do nothing when group is not found', async () => {
      const props = createMockProps({
        columns: {
          col1: { groups: {} }
        }
      });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.ungroupCards('col1', 'nonexistent');
      });

      expect(remove).not.toHaveBeenCalled();
    });

    it('should do nothing when group has no cardIds', async () => {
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
        result.current.ungroupCards('col1', 'group1');
      });

      expect(remove).not.toHaveBeenCalled();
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
      set.mockImplementation(() => Promise.reject(permissionDenied()));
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
      remove.mockImplementation(() => Promise.reject(permissionDenied()));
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
      set.mockImplementation(() => Promise.reject(permissionDenied()));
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
        columns: groupedColumns, showNotification, recordAction
      })));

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
      failFirstCall(remove);
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({ columns: groupedColumns, recordAction })));

      let promise;
      act(() => {
        promise = result.current.moveCard('card1', 'col1', 'col2');
      });
      await expect(settle(promise)).resolves.toBeUndefined();

      expect(remove).toHaveBeenCalledTimes(2);
      expect(recordAction).toHaveBeenCalledWith(expect.objectContaining({ description: 'Card moved' }));
    });

    it('re-sends every grouping write and records undo', async () => {
      failFirstCall(set);
      const showNotification = vi.fn();
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({ showNotification, recordAction })));

      act(() => {
        result.current.createCardGroup('col1', ['card1', 'card2']);
      });
      await settle();

      // Group + two card groupIds, sent on both attempts
      expect(set).toHaveBeenCalledTimes(6);
      expect(showNotification).not.toHaveBeenCalled();
      expect(recordAction).toHaveBeenCalledWith(expect.objectContaining({ description: 'Cards grouped' }));
    });

    it('re-sends every ungrouping write and records undo', async () => {
      failFirstCall(remove);
      const showNotification = vi.fn();
      const recordAction = vi.fn();
      const { result } = renderHook(() => useGroups(createMockProps({
        columns: groupedColumns, showNotification, recordAction
      })));

      act(() => {
        result.current.ungroupCards('col1', 'group1');
      });
      await settle();

      expect(remove).toHaveBeenCalledTimes(6);
      expect(showNotification).not.toHaveBeenCalled();
      expect(recordAction).toHaveBeenCalledWith(expect.objectContaining({ description: 'Cards ungrouped' }));
    });

    it('re-sends every remove-all-grouping write', async () => {
      failFirstCall(remove);
      const { result } = renderHook(() => useGroups(createMockProps({ columns: groupedColumns })));

      let promise;
      act(() => {
        promise = result.current.removeAllGrouping();
      });
      await expect(settle(promise)).resolves.toBeDefined();

      expect(remove).toHaveBeenCalledTimes(6);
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

      // card1 groupId + card2 groupId + group1 + card3 groupId + group2
      expect(remove).toHaveBeenCalledTimes(5);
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

      // Only group removal, no card updates
      expect(remove).toHaveBeenCalledTimes(1);
    });
  });

  describe('updateGroupName', () => {
    it('should update the group name via Firebase set()', async () => {
      const { result } = renderHook(() => useGroups(mockProps));

      await act(async () => {
        result.current.updateGroupName('col1', 'group1', 'Renamed Group');
      });

      expect(ref).toHaveBeenCalled();
      expect(set).toHaveBeenCalledWith('mock-ref', 'Renamed Group');
    });

    it('should do nothing when boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.updateGroupName('col1', 'group1', 'New Name');
      });

      expect(set).not.toHaveBeenCalled();
    });

    it('should do nothing when user is null', async () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.updateGroupName('col1', 'group1', 'New Name');
      });

      expect(set).not.toHaveBeenCalled();
    });

    describe('undo recording', () => {
      const path = 'boards/board-123/columns/col1/groups/group1/name';
      const columns = { col1: { groups: { group1: { name: 'Old Name' } } } };

      it('records the old and new names', async () => {
        const recordAction = vi.fn();
        const { result } = renderHook(() => useGroups(createMockProps({ columns, recordAction })));

        await act(async () => {
          result.current.updateGroupName('col1', 'group1', 'New Name');
        });

        expect(recordAction).toHaveBeenCalledWith({
          description: 'Group renamed',
          undo: [{ type: 'set', path, value: 'Old Name' }],
          redo: [{ type: 'set', path, value: 'New Name' }]
        });
      });

      it('removes the name on undo when the group had none', async () => {
        const recordAction = vi.fn();
        const unnamed = { col1: { groups: { group1: {} } } };
        const { result } = renderHook(() => useGroups(createMockProps({ columns: unnamed, recordAction })));

        await act(async () => {
          result.current.updateGroupName('col1', 'group1', 'New Name');
        });

        expect(recordAction.mock.calls[0][0].undo).toEqual([{ type: 'remove', path }]);
      });

      it('skips the write and records nothing for an unchanged name', async () => {
        const recordAction = vi.fn();
        const { result } = renderHook(() => useGroups(createMockProps({ columns, recordAction })));

        await act(async () => {
          result.current.updateGroupName('col1', 'group1', 'Old Name');
        });

        expect(set).not.toHaveBeenCalled();
        expect(recordAction).not.toHaveBeenCalled();
      });
    });
  });

  describe('toggleGroupExpanded', () => {
    it('should set expanded to true via Firebase set()', async () => {
      const { result } = renderHook(() => useGroups(mockProps));

      await act(async () => {
        result.current.toggleGroupExpanded('col1', 'group1', true);
      });

      expect(ref).toHaveBeenCalled();
      expect(set).toHaveBeenCalledWith('mock-ref', true);
    });

    it('should set expanded to false via Firebase set()', async () => {
      const { result } = renderHook(() => useGroups(mockProps));

      await act(async () => {
        result.current.toggleGroupExpanded('col1', 'group1', false);
      });

      expect(set).toHaveBeenCalledWith('mock-ref', false);
    });

    it('should do nothing when boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.toggleGroupExpanded('col1', 'group1', true);
      });

      expect(set).not.toHaveBeenCalled();
    });

    it('should do nothing when user is null', async () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useGroups(props));

      await act(async () => {
        result.current.toggleGroupExpanded('col1', 'group1', true);
      });

      expect(set).not.toHaveBeenCalled();
    });
  });
});
