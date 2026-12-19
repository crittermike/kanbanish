import { renderHook, act } from '@testing-library/react';
import { get, set, remove, runTransaction } from 'firebase/database';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { sortColumnEntries } from '../utils/columnOrder';
import { useBoardSeries } from './useBoardSeries';

vi.mock('../utils/firebase', () => ({
  database: {}
}));

vi.mock('firebase/database', () => ({
  ref: vi.fn((_db, path) => path),
  get: vi.fn(),
  set: vi.fn(() => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve()),
  runTransaction: vi.fn(() => Promise.resolve({ committed: true }))
}));

// Pass-through retry so we can assert on the underlying set/remove calls.
vi.mock('../utils/firebaseRetry', () => ({
  withRetry: vi.fn((operation) => operation())
}));

let idCounter = 0;
vi.mock('../utils/ids', () => ({
  generateId: vi.fn(() => `gen-${++idCounter}`)
}));

const snapshot = (value) => ({
  val: () => value,
  exists: () => value !== null && value !== undefined
});

// Mock get() with a map of path → value, since the ref mock returns the path.
const mockGetByPath = (map) => {
  get.mockImplementation((path) => Promise.resolve(snapshot(
    Object.prototype.hasOwnProperty.call(map, path) ? map[path] : null
  )));
};

// Apply runTransaction() updates to a path → value map standing in for the server.
const mockTransactionsOn = (server) => {
  runTransaction.mockImplementation((path, update) => {
    const next = update(server[path] ?? null);
    if (next === undefined) return Promise.resolve({ committed: false });
    server[path] = next;
    return Promise.resolve({ committed: true });
  });
};

const createProps = (overrides = {}) => ({
  boardId: 'board-current',
  user: { uid: 'user-1' },
  ...overrides
});

describe('useBoardSeries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    set.mockImplementation(() => Promise.resolve());
    remove.mockImplementation(() => Promise.resolve());
    runTransaction.mockImplementation(() => Promise.resolve({ committed: true }));
    idCounter = 0;
  });

  describe('startNextBoard', () => {
    it('returns null and writes nothing when boardId is missing', async () => {
      const { result } = renderHook(() => useBoardSeries(createProps({ boardId: null })));
      let returned;
      await act(async () => {
        returned = await result.current.startNextBoard();
      });
      expect(returned).toBeNull();
      expect(set).not.toHaveBeenCalled();
    });

    it('returns null and writes nothing when user is missing', async () => {
      const { result } = renderHook(() => useBoardSeries(createProps({ user: null })));
      let returned;
      await act(async () => {
        returned = await result.current.startNextBoard();
      });
      expect(returned).toBeNull();
      expect(set).not.toHaveBeenCalled();
    });

    it('clones columns + settings, links pointers, and returns the new board id', async () => {
      get.mockResolvedValueOnce(
        snapshot({
          title: 'Sprint Retro',
          settings: {
            retrospectiveMode: true,
            votingEnabled: true,
            workflowPhase: 'RESULTS',
            resultsViewIndex: 3
          },
          columns: {
            b_two: { title: 'Stop', cards: { c1: {} }, defaultTimerSeconds: 60 },
            a_one: { title: 'Start', cards: { c2: {} } }
          },
          nextBoardId: 'should-be-overwritten'
        })
      );

      const { result } = renderHook(() => useBoardSeries(createProps()));
      let newId;
      await act(async () => {
        newId = await result.current.startNextBoard();
      });

      // First set() creates the new board.
      const [newBoardPath, newBoardData] = set.mock.calls[0];
      expect(newBoardPath).toBe(`boards/${newId}`);
      expect(newBoardData.title).toBe('Sprint Retro');
      expect(newBoardData.owner).toBe('user-1');
      expect(newBoardData.previousBoardId).toBe('board-current');
      // Settings cloned but workflow position reset.
      expect(newBoardData.settings.retrospectiveMode).toBe(true);
      expect(newBoardData.settings.workflowPhase).toBe('CREATION');
      expect(newBoardData.settings.resultsViewIndex).toBe(0);

      // Columns cloned: order preserved (a_ before b_), empty cards, no stray next pointer.
      const columnTitles = Object.values(newBoardData.columns).map(c => c.title);
      expect(columnTitles).toEqual(['Start', 'Stop']);
      Object.values(newBoardData.columns).forEach(c => {
        expect(c.cards).toEqual({});
      });
      expect(newBoardData.nextBoardId).toBeUndefined();

      // Second set() links the current board forward to the new one.
      const [currentNextPath, nextValue] = set.mock.calls[1];
      expect(currentNextPath).toBe('boards/board-current/nextBoardId');
      expect(nextValue).toBe(newId);

      // The replaced successor's back-pointer is detached so it no longer
      // claims the current board as its predecessor.
      expect(remove).toHaveBeenCalledWith('boards/should-be-overwritten/previousBoardId');
    });

    describe('copying cards', () => {
      const sourceBoard = () => ({
        title: 'Sprint Retro',
        columns: {
          a_went: { title: 'Went well', cards: { w1: { content: 'Nice', votes: 2, created: 1 } } },
          b_actions: {
            title: 'Action Items',
            cards: {
              second: { content: 'Second', created: 20, createdBy: 'other', votes: 0 },
              first: {
                content: 'First',
                color: 'blue',
                tags: ['ops'],
                description: 'Details',
                votes: 3,
                voters: { u1: 1, u2: 1, u3: 1 },
                reactions: { '👍': { count: 1, users: { u1: true } } },
                comments: { m1: { content: 'hi', timestamp: 5, createdBy: 'u1' } },
                groupId: 'g1',
                created: 10,
                createdBy: 'other',
                displayName: 'Other',
                userColor: '#fff'
              }
            },
            groups: { g1: { name: 'Group', cardIds: ['first'] } }
          }
        }
      });

      const startWith = async (options) => {
        get.mockResolvedValueOnce(snapshot(sourceBoard()));
        const { result } = renderHook(() => useBoardSeries(createProps()));
        await act(async () => {
          await result.current.startNextBoard(options);
        });
        return Object.values(set.mock.calls[0][1].columns);
      };

      it('starts every column empty when no columns are chosen', async () => {
        const columns = await startWith();
        expect(columns.map(c => c.cards)).toEqual([{}, {}]);
        expect(columns.some(c => c.groups)).toBe(false);
      });

      it("copies the chosen column's cards with only text, color, labels and description kept", async () => {
        const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1000);
        let wentWell, actions;
        try {
          [wentWell, actions] = await startWith({ copyColumnIds: ['b_actions'] });
        } finally {
          nowSpy.mockRestore();
        }

        expect(wentWell.cards).toEqual({});
        expect(actions.groups).toBeUndefined();
        // Times count down from now (never in the future); the top card is newest
        expect(Object.values(actions.cards).sort((a, b) => a.created - b.created)).toEqual([
          {
            content: 'First',
            color: 'blue',
            tags: ['ops'],
            description: 'Details',
            votes: 0,
            created: 999,
            createdBy: 'user-1',
            displayName: '',
            userColor: '',
            carriedOver: true
          },
          {
            content: 'Second',
            votes: 0,
            created: 1000,
            createdBy: 'user-1',
            displayName: '',
            userColor: '',
            carriedOver: true
          }
        ]);
        // Copies get new IDs
        expect(Object.keys(actions.cards)).not.toContain('first');
      });

      const copiedContents = async (board) => {
        get.mockResolvedValueOnce(snapshot(board));
        const { result } = renderHook(() => useBoardSeries(createProps()));
        await act(async () => {
          await result.current.startNextBoard({ copyColumnIds: ['a_col'] });
        });
        const [column] = Object.values(set.mock.calls[0][1].columns);
        // The new column shows its (ungrouped) cards newest first
        return Object.values(column.cards).sort((a, b) => b.created - a.created).map(c => c.content);
      };

      it('keeps the order the source column shows, including cards inside groups', async () => {
        const contents = await copiedContents({
          columns: {
            a_col: {
              title: 'Actions',
              cards: {
                top: { content: 'Newest loose', created: 50 },
                g1: { content: 'Group first', created: 10, groupId: 'grp' },
                g2: { content: 'Group second', created: 20, groupId: 'grp' },
                bottom: { content: 'Oldest loose', created: 5 }
              },
              groups: { grp: { name: 'G', created: 30, cardIds: ['g1', 'g2'] } }
            }
          }
        });
        expect(contents).toEqual(['Newest loose', 'Group first', 'Group second', 'Oldest loose']);
      });

      it("keeps a group's shown order for cards created at the same time", async () => {
        const contents = await copiedContents({
          columns: {
            a_col: {
              title: 'Actions',
              cards: {
                a: { content: 'A', created: 10, groupId: 'grp' },
                b: { content: 'B', created: 10, groupId: 'grp' }
              },
              groups: { grp: { name: 'G', created: 30, cardIds: ['b', 'a'] } }
            }
          }
        });
        expect(contents).toEqual(['B', 'A']);
      });

      describe('when the board sorts by votes', () => {
        const votedColumn = {
          title: 'Actions',
          cards: {
            newest: { content: 'Newest, no votes', created: 50, votes: 0 },
            theirs: { content: 'Their vote', created: 40, votes: 3, voters: { other: 3 } },
            g1: { content: 'Group older', created: 10, groupId: 'grp', votes: 0 },
            g2: { content: 'Group voted', created: 20, groupId: 'grp', votes: 1, voters: { 'user-1': 1 } },
            mine: { content: 'My vote', created: 5, votes: 1, voters: { 'user-1': 1 } }
          },
          groups: { grp: { name: 'G', created: 30, votes: 2, voters: { 'user-1': 1, other: 1 }, cardIds: ['g1', 'g2'] } }
        };

        it('keeps the vote-sorted order the source column shows', async () => {
          const contents = await copiedContents({
            settings: { sortByVotes: true },
            columns: { a_col: votedColumn }
          });
          expect(contents).toEqual(['Their vote', 'Group voted', 'Group older', 'My vote', 'Newest, no votes']);
        });

        it("orders by the starter's own votes while teammates' votes are hidden", async () => {
          const contents = await copiedContents({
            settings: { sortByVotes: true, retrospectiveMode: true, workflowPhase: 'INTERACTIONS' },
            columns: { a_col: votedColumn }
          });
          expect(contents).toEqual(['Group voted', 'Group older', 'My vote', 'Newest, no votes', 'Their vote']);
        });
      });

      it("saves the starter's current display name and color on the copies", async () => {
        get.mockResolvedValueOnce(snapshot(sourceBoard()));
        const { result } = renderHook(() => useBoardSeries({ ...createProps(), displayName: 'Me', userColor: '#123' }));
        await act(async () => {
          await result.current.startNextBoard({ copyColumnIds: ['b_actions'] });
        });
        const [, actions] = Object.values(set.mock.calls[0][1].columns);
        Object.values(actions.cards).forEach(card => {
          expect(card).toMatchObject({ createdBy: 'user-1', displayName: 'Me', userColor: '#123' });
        });
      });

      it("leaves out teammates' hidden cards when the board is in the Add step", async () => {
        const contents = await copiedContents({
          settings: { retrospectiveMode: true, workflowPhase: 'CREATION' },
          columns: {
            a_col: {
              title: 'Actions',
              cards: {
                mine: { content: 'Mine', created: 3, createdBy: 'user-1' },
                theirs: { content: 'Theirs', created: 2, createdBy: 'other' },
                carried: { content: 'Carried', created: 1, createdBy: 'other', carriedOver: true }
              }
            }
          }
        });
        expect(contents).toEqual(['Mine', 'Carried']);
      });
    });

    it("keeps the current board's reordered column order on the next board", async () => {
      get.mockResolvedValueOnce(
        snapshot({
          title: 'Sprint Retro',
          columns: {
            a_one: { title: 'Start', cards: {} },
            b_two: { title: 'Stop', cards: {} },
            c_three: { title: 'Continue', cards: {} }
          },
          columnOrder: { a_one: 2, b_two: 1, c_three: 0 }
        })
      );

      const { result } = renderHook(() => useBoardSeries(createProps()));
      await act(async () => {
        await result.current.startNextBoard();
      });

      const [, newBoardData] = set.mock.calls[0];
      const displayedTitles = sortColumnEntries(newBoardData.columns, newBoardData.columnOrder)
        .map(([, column]) => column.title);
      expect(displayedTitles).toEqual(['Continue', 'Stop', 'Start']);
    });

    it('keeps the column order of a board with more than 26 columns', async () => {
      const titles = Array.from({ length: 28 }, (_, i) => `Column ${i}`);
      get.mockResolvedValueOnce(
        snapshot({
          title: 'Wide Board',
          columns: Object.fromEntries(titles.map((title, i) => [`col_${String(i).padStart(2, '0')}`, { title, cards: {} }]))
        })
      );

      const { result } = renderHook(() => useBoardSeries(createProps()));
      await act(async () => {
        await result.current.startNextBoard();
      });

      const [, newBoardData] = set.mock.calls[0];
      const displayedTitles = sortColumnEntries(newBoardData.columns, newBoardData.columnOrder)
        .map(([, column]) => column.title);
      expect(displayedTitles).toEqual(titles);
    });

    describe('rollback when linking fails', () => {
      const linkError = new Error('link failed');

      afterEach(() => {
        set.mockImplementation(() => Promise.resolve());
        remove.mockImplementation(() => Promise.resolve());
        runTransaction.mockImplementation(() => Promise.resolve({ committed: true }));
      });

      // Simulated server values of boards/board-current/nextBoardId and of the
      // new board, kept in step with set() and runTransaction() on those paths.
      let currentNext;
      let newBoard;
      const trackCurrentNext = ({ failDetach = false, beforeDetach, failForwardLink = false, beforeForwardLinkFails } = {}) => {
        set.mockImplementation((path, value) => {
          if (path === 'boards/board-current/nextBoardId') {
            if (failForwardLink) {
              beforeForwardLinkFails?.();
              return Promise.reject(linkError);
            }
            currentNext = value;
          }
          // Stored as Firebase stores it, without empty objects (e.g. `cards: {}`)
          if (path === 'boards/gen-1') {
            newBoard = JSON.parse(JSON.stringify(value, (_key, v) =>
              (v && typeof v === 'object' && !Object.keys(v).length ? undefined : v)));
          }
          return Promise.resolve();
        });
        remove.mockImplementation((path) => {
          if (path === 'boards/board-old-next/previousBoardId') {
            beforeDetach?.();
            if (failDetach) return Promise.reject(linkError);
          }
          if (path === 'boards/gen-1') newBoard = null;
          return Promise.resolve();
        });
        runTransaction.mockImplementation((path, update) => {
          const isNewBoard = path === 'boards/gen-1';
          const next = update(isNewBoard ? newBoard : currentNext);
          if (next === undefined) return Promise.resolve({ committed: false });
          if (isNewBoard) newBoard = next;
          else currentNext = next;
          return Promise.resolve({ committed: true });
        });
      };

      beforeEach(() => {
        currentNext = 'board-old-next';
        newBoard = null;
      });

      it('removes the new board without touching the old successor when the forward link fails', async () => {
        get.mockResolvedValueOnce(snapshot({
          title: 'Retro', columns: { a_1: { title: 'Went well' } }, nextBoardId: 'board-old-next'
        }));
        trackCurrentNext({ failForwardLink: true });

        const { result } = renderHook(() => useBoardSeries(createProps()));
        let caught;
        await act(async () => {
          await result.current.startNextBoard().catch((e) => { caught = e; });
        });

        expect(caught).toBe(linkError);
        expect(newBoard).toBeNull();
        expect(currentNext).toBe('board-old-next');
        expect(remove).not.toHaveBeenCalledWith('boards/board-old-next/previousBoardId');
      });

      it('keeps the new board when this user followed the pending forward link and used it before it failed', async () => {
        get.mockResolvedValueOnce(snapshot({
          title: 'Retro', columns: { a_1: { title: 'Went well' } }, nextBoardId: 'board-old-next'
        }));
        // Firebase shows the pending nextBoardId locally, so Next opens the new
        // board and a card is added before the server rejects the link.
        trackCurrentNext({
          failForwardLink: true,
          beforeForwardLinkFails: () => {
            const [columnId] = Object.keys(newBoard.columns);
            newBoard.columns[columnId].cards = { c1: { content: 'Keep me' } };
          }
        });

        const { result } = renderHook(() => useBoardSeries(createProps()));
        let caught;
        await act(async () => {
          await result.current.startNextBoard().catch((e) => { caught = e; });
        });

        expect(caught).toBe(linkError);
        expect(Object.values(newBoard.columns)[0]).toMatchObject({ cards: { c1: { content: 'Keep me' } } });
        expect(remove).not.toHaveBeenCalledWith('boards/gen-1');
        expect(currentNext).toBe('board-old-next');
      });

      it('removes the new board and links the old successor again when the detach fails', async () => {
        get.mockResolvedValueOnce(snapshot({
          title: 'Retro', columns: { a_1: { title: 'Went well' } }, nextBoardId: 'board-old-next'
        }));
        trackCurrentNext({ failDetach: true });

        const { result } = renderHook(() => useBoardSeries(createProps()));
        let caught;
        await act(async () => {
          await result.current.startNextBoard().catch((e) => { caught = e; });
        });

        expect(caught).toBe(linkError);
        expect(newBoard).toBeNull();
        expect(currentNext).toBe('board-old-next');
      });

      it.each([
        ['a collaborator added a card', (board) => {
          const [columnId] = Object.keys(board.columns);
          board.columns[columnId].cards = { c1: { content: 'Keep me' } };
        }],
        ['a collaborator started its successor', (board) => { board.nextBoardId = 'board-successor'; }],
        ['a collaborator opened it', (board) => { board.presence = { 'user-2': { lastSeen: 1 } }; }]
      ])('keeps the new board and the link to it when %s before the detach failed', async (_label, changeBoard) => {
        get.mockResolvedValueOnce(snapshot({
          title: 'Retro', columns: { a_1: { title: 'Went well' } }, nextBoardId: 'board-old-next'
        }));
        trackCurrentNext({ failDetach: true, beforeDetach: () => changeBoard(newBoard) });

        const { result } = renderHook(() => useBoardSeries(createProps()));
        let caught;
        await act(async () => {
          await result.current.startNextBoard().catch((e) => { caught = e; });
        });

        expect(caught).toBe(linkError);
        expect(newBoard).not.toBeNull();
        expect(newBoard.previousBoardId).toBe('board-current');
        expect(currentNext).toBe('gen-1');
      });

      it("keeps a collaborator's next board that was linked while this one was failing", async () => {
        get.mockResolvedValueOnce(snapshot({ title: 'Retro', columns: {}, nextBoardId: 'board-old-next' }));
        // Another collaborator successfully starts board-other after our
        // forward link, before our detach fails.
        trackCurrentNext({ failDetach: true, beforeDetach: () => { currentNext = 'board-other'; } });

        const { result } = renderHook(() => useBoardSeries(createProps()));
        let caught;
        await act(async () => {
          await result.current.startNextBoard().catch((e) => { caught = e; });
        });

        expect(caught).toBe(linkError);
        expect(currentNext).toBe('board-other');
        // Nothing restores board-old-next's back-pointer to the current board.
        expect(set).not.toHaveBeenCalledWith('boards/board-old-next/previousBoardId', 'board-current');
        expect(newBoard).toBeNull();
      });

      it('rethrows the original error even if the rollback fails', async () => {
        get.mockResolvedValueOnce(snapshot({ title: 'Retro', columns: {} }));
        set.mockImplementation((path) =>
          path === 'boards/board-current/nextBoardId' ? Promise.reject(linkError) : Promise.resolve()
        );
        runTransaction.mockRejectedValue(new Error('rollback failed'));

        const { result } = renderHook(() => useBoardSeries(createProps()));
        let caught;
        await act(async () => {
          await result.current.startNextBoard().catch((e) => { caught = e; });
        });

        expect(runTransaction).toHaveBeenCalledWith('boards/gen-1', expect.any(Function));
        expect(caught).toBe(linkError);
      });

      it('writes nothing else when creating the new board fails', async () => {
        get.mockResolvedValueOnce(snapshot({ title: 'Retro', columns: {}, nextBoardId: 'board-old-next' }));
        set.mockRejectedValueOnce(linkError);

        const { result } = renderHook(() => useBoardSeries(createProps()));
        let caught;
        await act(async () => {
          await result.current.startNextBoard().catch((e) => { caught = e; });
        });

        expect(caught).toBe(linkError);
        expect(set).toHaveBeenCalledTimes(1);
        expect(remove).not.toHaveBeenCalled();
      });
    });

    describe('title date', () => {
      const formatDate = (date) => date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const today = new Date(2026, 11, 16, 12);

      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(today);
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      const startFrom = async (title) => {
        get.mockResolvedValueOnce(snapshot({ title, columns: {} }));
        const { result } = renderHook(() => useBoardSeries(createProps()));
        await act(async () => {
          await result.current.startNextBoard();
        });
        return set.mock.calls[0][1].title;
      };

      it('replaces a template date suffix with today\'s date', async () => {
        const oldTitle = `Retro – ${formatDate(new Date(2026, 11, 2))}`;
        expect(await startFrom(oldTitle)).toBe(`Retro – ${formatDate(today)}`);
      });

      it('copies a title whose suffix is not a date unchanged', async () => {
        expect(await startFrom('Retro – Team A')).toBe('Retro – Team A');
      });

      it('falls back to Untitled Board for a blank title', async () => {
        expect(await startFrom('')).toBe('Untitled Board');
      });
    });

    it('does not detach anything when the current board has no successor', async () => {
      get.mockResolvedValueOnce(
        snapshot({
          title: 'Standalone',
          columns: { a_one: { title: 'Start', cards: {} } }
        })
      );

      const { result } = renderHook(() => useBoardSeries(createProps()));
      await act(async () => {
        await result.current.startNextBoard();
      });

      expect(remove).not.toHaveBeenCalled();
    });
  });

  describe('linkToPreviousBoard', () => {
    it('returns false for empty input', async () => {
      const { result } = renderHook(() => useBoardSeries(createProps()));
      let ok;
      await act(async () => {
        ok = await result.current.linkToPreviousBoard('   ');
      });
      expect(ok).toBe(false);
      expect(set).not.toHaveBeenCalled();
    });

    it.each(['board-x/columns', 'a.b'])('returns false without reading or writing for invalid id %s', async (id) => {
      const { result } = renderHook(() => useBoardSeries(createProps()));
      let ok;
      await act(async () => {
        ok = await result.current.linkToPreviousBoard(id);
      });
      expect(ok).toBe(false);
      expect(get).not.toHaveBeenCalled();
      expect(set).not.toHaveBeenCalled();
    });

    it('returns false when trying to link a board to itself', async () => {
      const { result } = renderHook(() => useBoardSeries(createProps()));
      let ok;
      await act(async () => {
        ok = await result.current.linkToPreviousBoard('board-current');
      });
      expect(ok).toBe(false);
      expect(set).not.toHaveBeenCalled();
    });

    it('returns false when the target board does not exist', async () => {
      get.mockResolvedValueOnce(snapshot(null));
      const { result } = renderHook(() => useBoardSeries(createProps()));
      let ok;
      await act(async () => {
        ok = await result.current.linkToPreviousBoard('board-missing');
      });
      expect(ok).toBe(false);
      expect(set).not.toHaveBeenCalled();
    });

    it('sets both reciprocal pointers when the target exists', async () => {
      mockGetByPath({ 'boards/board-older': { title: 'Older board' } });
      const { result } = renderHook(() => useBoardSeries(createProps()));
      let ok;
      await act(async () => {
        ok = await result.current.linkToPreviousBoard('board-older');
      });
      expect(ok).toBe(true);
      expect(set).toHaveBeenCalledWith('boards/board-current/previousBoardId', 'board-older');
      expect(set).toHaveBeenCalledWith('boards/board-older/nextBoardId', 'board-current');
      expect(remove).not.toHaveBeenCalled();
    });

    it("detaches the current board's replaced predecessor", async () => {
      mockGetByPath({
        'boards/board-older': { title: 'Older board' },
        'boards/board-current/previousBoardId': 'board-old-prev'
      });
      const { result } = renderHook(() => useBoardSeries(createProps()));
      let ok;
      await act(async () => {
        ok = await result.current.linkToPreviousBoard('board-older');
      });
      expect(ok).toBe(true);
      expect(remove).toHaveBeenCalledWith('boards/board-old-prev/nextBoardId');
      expect(set).toHaveBeenCalledWith('boards/board-current/previousBoardId', 'board-older');
    });

    it("detaches the target's replaced successor", async () => {
      mockGetByPath({
        'boards/board-older': { title: 'Older board', nextBoardId: 'board-target-next' }
      });
      const { result } = renderHook(() => useBoardSeries(createProps()));
      let ok;
      await act(async () => {
        ok = await result.current.linkToPreviousBoard('board-older');
      });
      expect(ok).toBe(true);
      expect(remove).toHaveBeenCalledWith('boards/board-target-next/previousBoardId');
      expect(set).toHaveBeenCalledWith('boards/board-older/nextBoardId', 'board-current');
    });

    it('re-linking the same pair detaches nothing', async () => {
      mockGetByPath({
        'boards/board-older': { title: 'Older board', nextBoardId: 'board-current' },
        'boards/board-current/previousBoardId': 'board-older'
      });
      const { result } = renderHook(() => useBoardSeries(createProps()));
      let ok;
      await act(async () => {
        ok = await result.current.linkToPreviousBoard('board-older');
      });
      expect(ok).toBe(true);
      expect(remove).not.toHaveBeenCalled();
    });

    it('refuses a link that would create a direct cycle', async () => {
      // board-b already lists the current board as its predecessor.
      mockGetByPath({
        'boards/board-b': { title: 'B', previousBoardId: 'board-current' }
      });
      const { result } = renderHook(() => useBoardSeries(createProps()));
      let ok;
      await act(async () => {
        ok = await result.current.linkToPreviousBoard('board-b');
      });
      expect(ok).toBe(false);
      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });

    it('refuses a link that would create a deeper cycle', async () => {
      // Chain: board-current → … → board-b → board-c; linking board-c as
      // current's predecessor would loop.
      mockGetByPath({
        'boards/board-c': { title: 'C', previousBoardId: 'board-b' },
        'boards/board-b/previousBoardId': 'board-current'
      });
      const { result } = renderHook(() => useBoardSeries(createProps()));
      let ok;
      await act(async () => {
        ok = await result.current.linkToPreviousBoard('board-c');
      });
      expect(ok).toBe(false);
      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });

    describe('rollback on failure', () => {
      const replacingLinks = {
        'boards/board-older': { title: 'Older board', nextBoardId: 'board-target-next' },
        'boards/board-current/previousBoardId': 'board-old-prev'
      };
      const failSetAt = (failingPath, error) => {
        set.mockImplementation((path) =>
          path === failingPath ? Promise.reject(error) : Promise.resolve()
        );
      };

      afterEach(() => {
        set.mockImplementation(() => Promise.resolve());
        remove.mockImplementation(() => Promise.resolve());
      });

      it("restores every pointer when saving the target's forward pointer fails", async () => {
        mockGetByPath(replacingLinks);
        const error = new Error('write failed');
        failSetAt('boards/board-older/nextBoardId', error);
        const { result } = renderHook(() => useBoardSeries(createProps()));
        await act(async () => {
          await expect(result.current.linkToPreviousBoard('board-older')).rejects.toBe(error);
        });
        const lastSets = set.mock.calls.slice(-3);
        expect(lastSets).toEqual([
          ['boards/board-current/previousBoardId', 'board-old-prev'],
          ['boards/board-target-next/previousBoardId', 'board-older'],
          ['boards/board-old-prev/nextBoardId', 'board-current']
        ]);
      });

      it('removes the new back-pointer when the board had no predecessor', async () => {
        mockGetByPath({ 'boards/board-older': { title: 'Older board' } });
        const error = new Error('write failed');
        failSetAt('boards/board-older/nextBoardId', error);
        const { result } = renderHook(() => useBoardSeries(createProps()));
        await act(async () => {
          await expect(result.current.linkToPreviousBoard('board-older')).rejects.toBe(error);
        });
        expect(remove).toHaveBeenCalledWith('boards/board-current/previousBoardId');
      });

      it("restores detached pointers when saving this board's back-pointer fails", async () => {
        mockGetByPath(replacingLinks);
        const error = new Error('write failed');
        failSetAt('boards/board-current/previousBoardId', error);
        const { result } = renderHook(() => useBoardSeries(createProps()));
        await act(async () => {
          await expect(result.current.linkToPreviousBoard('board-older')).rejects.toBe(error);
        });
        expect(set).toHaveBeenCalledWith('boards/board-target-next/previousBoardId', 'board-older');
        expect(set).toHaveBeenCalledWith('boards/board-old-prev/nextBoardId', 'board-current');
        expect(set).not.toHaveBeenCalledWith('boards/board-older/nextBoardId', 'board-current');
      });

      it('rethrows the original error when the rollback also fails', async () => {
        mockGetByPath(replacingLinks);
        const error = new Error('write failed');
        set.mockImplementation((path, value) => {
          if (path === 'boards/board-older/nextBoardId') return Promise.reject(error);
          if (value !== 'board-older') return Promise.reject(new Error('rollback failed'));
          return Promise.resolve();
        });
        const { result } = renderHook(() => useBoardSeries(createProps()));
        await act(async () => {
          await expect(result.current.linkToPreviousBoard('board-older')).rejects.toBe(error);
        });
        expect(set).toHaveBeenCalledWith('boards/board-old-prev/nextBoardId', 'board-current');
      });
    });
  });

  describe('unlinkFromSeries', () => {
    it('splices the neighbours together when unlinking a middle board', async () => {
      mockGetByPath({
        'boards/board-current': { previousBoardId: 'board-prev', nextBoardId: 'board-next' }
      });
      const { result } = renderHook(() => useBoardSeries(createProps()));
      await act(async () => {
        await result.current.unlinkFromSeries();
      });
      // Neighbours now point at each other, keeping the rest of the series intact.
      expect(set).toHaveBeenCalledWith('boards/board-prev/nextBoardId', 'board-next');
      expect(set).toHaveBeenCalledWith('boards/board-next/previousBoardId', 'board-prev');
      // Own pointers are removed.
      expect(remove).toHaveBeenCalledWith('boards/board-current/previousBoardId');
      expect(remove).toHaveBeenCalledWith('boards/board-current/nextBoardId');
      // Neighbour pointers are spliced, not removed.
      expect(remove).not.toHaveBeenCalledWith('boards/board-prev/nextBoardId');
      expect(remove).not.toHaveBeenCalledWith('boards/board-next/previousBoardId');
    });

    it('removes the lone neighbour pointer when unlinking the last board', async () => {
      mockGetByPath({
        'boards/board-current': { previousBoardId: 'board-prev' }
      });
      const { result } = renderHook(() => useBoardSeries(createProps()));
      await act(async () => {
        await result.current.unlinkFromSeries();
      });
      expect(remove).toHaveBeenCalledWith('boards/board-prev/nextBoardId');
      expect(remove).toHaveBeenCalledWith('boards/board-current/previousBoardId');
      expect(set).not.toHaveBeenCalled();
    });

    it('removes the lone neighbour pointer when unlinking the first board', async () => {
      mockGetByPath({
        'boards/board-current': { nextBoardId: 'board-next' }
      });
      const { result } = renderHook(() => useBoardSeries(createProps()));
      await act(async () => {
        await result.current.unlinkFromSeries();
      });
      expect(remove).toHaveBeenCalledWith('boards/board-next/previousBoardId');
      expect(remove).toHaveBeenCalledWith('boards/board-current/nextBoardId');
      expect(set).not.toHaveBeenCalled();
    });

    it('reverts the splice and rethrows when the next neighbour update fails', async () => {
      mockGetByPath({
        'boards/board-current': { previousBoardId: 'board-prev', nextBoardId: 'board-next' },
        'boards/board-prev/nextBoardId': 'board-current',
        'boards/board-next/previousBoardId': 'board-current'
      });
      const failure = new Error('write failed');
      set.mockImplementation((path) =>
        path === 'boards/board-next/previousBoardId' ? Promise.reject(failure) : Promise.resolve()
      );
      const server = { 'boards/board-prev/nextBoardId': 'board-next' };
      mockTransactionsOn(server);
      const { result } = renderHook(() => useBoardSeries(createProps()));
      await act(async () => {
        await expect(result.current.unlinkFromSeries()).rejects.toBe(failure);
      });
      // The previous neighbour points back at this board again.
      expect(server['boards/board-prev/nextBoardId']).toBe('board-current');
      expect(runTransaction).toHaveBeenCalledTimes(1);
      // This board's own pointers were never touched.
      expect(remove).not.toHaveBeenCalled();
    });

    it('restores own and neighbour pointers when removing an own pointer fails', async () => {
      mockGetByPath({
        'boards/board-current': { previousBoardId: 'board-prev', nextBoardId: 'board-next' },
        'boards/board-prev/nextBoardId': 'board-current',
        'boards/board-next/previousBoardId': 'board-current'
      });
      const failure = new Error('remove failed');
      remove.mockImplementation((path) =>
        path === 'boards/board-current/nextBoardId' ? Promise.reject(failure) : Promise.resolve()
      );
      const server = {
        'boards/board-prev/nextBoardId': 'board-next',
        'boards/board-next/previousBoardId': 'board-prev'
      };
      mockTransactionsOn(server);
      const { result } = renderHook(() => useBoardSeries(createProps()));
      await act(async () => {
        await expect(result.current.unlinkFromSeries()).rejects.toBe(failure);
      });
      expect(server).toEqual({
        'boards/board-current/previousBoardId': 'board-prev',
        'boards/board-next/previousBoardId': 'board-current',
        'boards/board-prev/nextBoardId': 'board-current'
      });
      expect(runTransaction.mock.calls.map(([path]) => path)).toEqual([
        'boards/board-current/previousBoardId',
        'boards/board-next/previousBoardId',
        'boards/board-prev/nextBoardId'
      ]);
    });

    it("keeps a collaborator's relink made before the rollback", async () => {
      mockGetByPath({
        'boards/board-current': { previousBoardId: 'board-prev' },
        'boards/board-prev/nextBoardId': 'board-current'
      });
      const failure = new Error('remove failed');
      remove.mockImplementation((path) =>
        path === 'boards/board-current/previousBoardId' ? Promise.reject(failure) : Promise.resolve()
      );
      // Between our unlink of board-prev and the failure, another collaborator
      // links board-d after board-prev.
      const server = { 'boards/board-prev/nextBoardId': 'board-d' };
      mockTransactionsOn(server);
      const { result } = renderHook(() => useBoardSeries(createProps()));
      await act(async () => {
        await expect(result.current.unlinkFromSeries()).rejects.toBe(failure);
      });
      expect(runTransaction).toHaveBeenCalledWith('boards/board-prev/nextBoardId', expect.any(Function));
      expect(server['boards/board-prev/nextBoardId']).toBe('board-d');
    });

    it('rethrows the original error even when the rollback also fails', async () => {
      mockGetByPath({
        'boards/board-current': { previousBoardId: 'board-prev', nextBoardId: 'board-next' },
        'boards/board-prev/nextBoardId': 'board-current'
      });
      const failure = new Error('write failed');
      set.mockImplementation((path) =>
        path === 'boards/board-next/previousBoardId' ? Promise.reject(failure) : Promise.resolve()
      );
      runTransaction.mockRejectedValue(new Error('rollback failed'));
      const { result } = renderHook(() => useBoardSeries(createProps()));
      await act(async () => {
        await expect(result.current.unlinkFromSeries()).rejects.toBe(failure);
      });
      expect(runTransaction).toHaveBeenCalledWith('boards/board-prev/nextBoardId', expect.any(Function));
    });
  });
});
