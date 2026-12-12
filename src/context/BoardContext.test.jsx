import { render, screen, act } from '@testing-library/react';
import { ref, onValue, set } from 'firebase/database';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { auth, get } from '../utils/firebase';
import { BoardProvider, useBoardContext } from './BoardContext';

const { showNotification, recordAction, discardAction } = vi.hoisted(() => ({
  showNotification: vi.fn(),
  recordAction: vi.fn(),
  discardAction: vi.fn()
}));

vi.mock('./NotificationContext', () => ({
  useNotification: () => ({ showNotification })
}));

vi.mock('../hooks/useUndoRedo', () => ({
  useUndoRedo: () => ({
    recordAction,
    discardAction,
    undo: vi.fn(),
    redo: vi.fn(),
    canUndo: false,
    canRedo: false,
    pastCount: 0,
    futureCount: 0
  })
}));

let contextValue;
const TitleProbe = () => {
  contextValue = useBoardContext();
  return <div data-testid="board-title">{contextValue.boardTitle}</div>;
};

describe('BoardProvider board listener', () => {
  let listeners;

  beforeEach(() => {
    vi.clearAllMocks();
    listeners = {};
    ref.mockImplementation((_db, path) => path);
    onValue.mockImplementation((path, cb) => {
      listeners[path] = cb;
      return () => {};
    });
    get.mockResolvedValue({ exists: () => false });
    auth.onAuthStateChanged.mockImplementation(cb => {
      Promise.resolve().then(() => cb({ uid: 'user-1' }));
      return () => {};
    });
  });

  const emitBoard = data => act(() => {
    listeners['boards/board-1']({ val: () => data });
  });

  it('applies an empty title from another client', async () => {
    render(
      <BoardProvider initialBoardId="board-1">
        <TitleProbe />
      </BoardProvider>
    );
    await act(async () => {});

    emitBoard({ title: 'Sprint 12' });
    expect(screen.getByTestId('board-title')).toHaveTextContent('Sprint 12');

    emitBoard({ title: '' });
    expect(screen.getByTestId('board-title')).toHaveTextContent(/^$/);
  });

  it('keeps the current title when the snapshot has no title', async () => {
    render(
      <BoardProvider initialBoardId="board-1">
        <TitleProbe />
      </BoardProvider>
    );
    await act(async () => {});

    emitBoard({ title: 'Sprint 12' });
    emitBoard({ columns: {} });
    expect(screen.getByTestId('board-title')).toHaveTextContent('Sprint 12');
  });

  const renderBoard = async (initialBoard = { title: 'Sprint 12' }) => {
    render(
      <BoardProvider initialBoardId="board-1">
        <TitleProbe />
      </BoardProvider>
    );
    await act(async () => {});
    if (initialBoard) {
      emitBoard(initialBoard);
    }
  };

  const titleOps = value => ({
    description: 'Board renamed',
    undo: [{ type: 'set', path: 'boards/board-1/title', value }],
    redo: expect.any(Array)
  });

  const titleWrites = () => set.mock.calls
    .filter(([path]) => path === 'boards/board-1/title')
    .map(([, value]) => value);

  // Title saves stay pending until the test settles them
  const deferTitleSaves = () => {
    const pending = [];
    set.mockImplementation(path => {
      if (path !== 'boards/board-1/title') {
        return Promise.resolve();
      }
      return new Promise((resolve, reject) => pending.push({ resolve, reject }));
    });
    return pending;
  };

  afterEach(() => {
    set.mockImplementation(() => Promise.resolve());
    vi.restoreAllMocks();
  });

  it('records an undoable action when the board is renamed', async () => {
    await renderBoard();

    await act(async () => {
      contextValue.updateBoardTitle('Sprint 13');
    });

    expect(set).toHaveBeenCalledWith('boards/board-1/title', 'Sprint 13');
    expect(recordAction).toHaveBeenCalledTimes(1);
    expect(recordAction).toHaveBeenCalledWith({
      description: 'Board renamed',
      undo: [{ type: 'set', path: 'boards/board-1/title', value: 'Sprint 12' }],
      redo: [{ type: 'set', path: 'boards/board-1/title', value: 'Sprint 13' }]
    });
    expect(discardAction).not.toHaveBeenCalled();
  });

  it('records the rename before the save settles, keeping its place in history', async () => {
    await renderBoard();
    deferTitleSaves();

    act(() => {
      contextValue.updateBoardTitle('Sprint 13');
    });

    expect(recordAction).toHaveBeenCalledWith(titleOps('Sprint 12'));
  });

  it('does not write or record anything when the title is unchanged', async () => {
    await renderBoard();

    await act(async () => {
      contextValue.updateBoardTitle('Sprint 12');
    });

    expect(set).not.toHaveBeenCalledWith('boards/board-1/title', expect.anything());
    expect(recordAction).not.toHaveBeenCalled();
  });

  it('shows an error, drops the undo entry and restores the saved title when the rename fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await renderBoard();
    const pending = deferTitleSaves();

    act(() => {
      contextValue.updateBoardTitle('Sprint 13');
    });
    // Firebase emits the rollback snapshot before rejecting
    emitBoard({ title: 'Sprint 12' });
    await act(async () => {
      pending[0].reject(new Error('denied'));
    });

    expect(showNotification).toHaveBeenCalledWith('Error renaming board');
    expect(screen.getByTestId('board-title')).toHaveTextContent('Sprint 12');
    expect(discardAction).toHaveBeenCalledWith(recordAction.mock.calls[0][0]);
  });

  it('uses a remote rename as the baseline for the next save', async () => {
    await renderBoard();
    emitBoard({ title: 'Renamed elsewhere' });

    await act(async () => {
      contextValue.updateBoardTitle('Renamed elsewhere');
    });
    expect(set).not.toHaveBeenCalledWith('boards/board-1/title', expect.anything());
    expect(recordAction).not.toHaveBeenCalled();

    await act(async () => {
      contextValue.updateBoardTitle('Sprint 13');
    });
    expect(recordAction).toHaveBeenCalledWith(titleOps('Renamed elsewhere'));
  });

  it('lets a later snapshot, such as an undo, win over an earlier save', async () => {
    await renderBoard();
    const pending = deferTitleSaves();

    act(() => {
      contextValue.updateBoardTitle('C');
    });
    // An undo lands while the save is pending
    emitBoard({ title: 'Sprint 12' });
    await act(async () => {
      pending[0].resolve();
    });

    set.mockImplementation(() => Promise.resolve());
    await act(async () => {
      contextValue.updateBoardTitle('C');
    });
    expect(titleWrites()).toEqual(['C', 'C']);
    expect(recordAction).toHaveBeenLastCalledWith(titleOps('Sprint 12'));
  });

  it('saves a rename made before the board loads once its title is known', async () => {
    await renderBoard(null);

    act(() => {
      contextValue.updateBoardTitle('Sprint 13');
    });
    expect(set).not.toHaveBeenCalledWith('boards/board-1/title', expect.anything());

    emitBoard({ title: 'Sprint 12' });
    expect(set).toHaveBeenCalledWith('boards/board-1/title', 'Sprint 13');
    expect(recordAction).toHaveBeenCalledWith(titleOps('Sprint 12'));
    expect(screen.getByTestId('board-title')).toHaveTextContent('Sprint 13');
  });

  describe('a board without a title', () => {
    it('undoes a rename back to the default title', async () => {
      await renderBoard({ columns: {} });

      await act(async () => {
        contextValue.updateBoardTitle('Sprint 13');
      });

      expect(recordAction).toHaveBeenCalledWith(titleOps('Untitled Board'));
    });

    it('shows the default title again when the rename fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      await renderBoard({ columns: {} });
      const pending = deferTitleSaves();

      act(() => {
        contextValue.updateBoardTitle('Sprint 13');
      });
      emitBoard({ columns: {} });
      await act(async () => {
        pending[0].reject(new Error('denied'));
      });

      expect(screen.getByTestId('board-title')).toHaveTextContent('Untitled Board');

      set.mockImplementation(() => Promise.resolve());
      await act(async () => {
        contextValue.updateBoardTitle('Sprint 13');
      });
      expect(titleWrites()).toEqual(['Sprint 13', 'Sprint 13']);
    });
  });

  describe('overlapping title saves', () => {
    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('keeps the newer title and undoes past a failed earlier save', async () => {
      await renderBoard();
      const pending = deferTitleSaves();

      act(() => {
        contextValue.updateBoardTitle('B');
        contextValue.updateBoardTitle('C');
      });
      const [first, second] = recordAction.mock.calls.map(([action]) => action);
      expect(second.undo[0].value).toBe('B');

      // Rolling back B leaves C on top
      emitBoard({ title: 'C' });
      await act(async () => {
        pending[0].reject(new Error('denied'));
        pending[1].resolve();
      });

      expect(showNotification).toHaveBeenCalledWith('Error renaming board');
      expect(screen.getByTestId('board-title')).toHaveTextContent('C');
      expect(discardAction).toHaveBeenCalledTimes(1);
      expect(discardAction).toHaveBeenCalledWith(first);
      expect(second.undo).toEqual([{ type: 'set', path: 'boards/board-1/title', value: 'Sprint 12' }]);
    });

    it('restores the saved title when every overlapping save fails', async () => {
      await renderBoard();
      const pending = deferTitleSaves();

      act(() => {
        contextValue.updateBoardTitle('B');
        contextValue.updateBoardTitle('C');
      });
      emitBoard({ title: 'C' });
      await act(async () => {
        pending[0].reject(new Error('denied'));
      });
      emitBoard({ title: 'Sprint 12' });
      await act(async () => {
        pending[1].reject(new Error('denied'));
      });

      expect(screen.getByTestId('board-title')).toHaveTextContent('Sprint 12');
      expect(discardAction).toHaveBeenCalledTimes(2);
    });

    it('restores a remote rename seen while a failed save was pending', async () => {
      await renderBoard();
      const pending = deferTitleSaves();

      act(() => {
        contextValue.updateBoardTitle('B');
      });
      emitBoard({ title: 'Renamed elsewhere' });
      await act(async () => {
        pending[0].reject(new Error('denied'));
      });

      expect(screen.getByTestId('board-title')).toHaveTextContent('Renamed elsewhere');

      set.mockImplementation(() => Promise.resolve());
      await act(async () => {
        contextValue.updateBoardTitle('D');
      });
      expect(recordAction).toHaveBeenLastCalledWith(titleOps('Renamed elsewhere'));
    });
  });
});
