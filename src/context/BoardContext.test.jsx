import { render, screen, act } from '@testing-library/react';
import { ref, onValue, remove, set } from 'firebase/database';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { auth, get, signInAnonymously } from '../utils/firebase';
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
  let cancelListeners;

  beforeEach(() => {
    vi.clearAllMocks();
    listeners = {};
    cancelListeners = {};
    ref.mockImplementation((_db, path) => path);
    onValue.mockImplementation((path, cb, cancel) => {
      listeners[path] = cb;
      cancelListeners[path] = cancel;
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
    remove.mockImplementation(() => Promise.resolve());
    vi.restoreAllMocks();
  });

  describe('board existence', () => {
    const presenceWrites = () => set.mock.calls.filter(([path]) => path === 'boards/board-1/presence/user-1');

    it('reports a missing board as not found and writes nothing to its ID', async () => {
      await renderBoard(null);
      expect(contextValue.boardStatus).toBe('loading');

      act(() => {
        contextValue.updateBoardTitle('Sprint 13');
      });
      emitBoard(null);

      expect(contextValue.boardStatus).toBe('notFound');
      expect(set.mock.calls.filter(([path]) => path.startsWith('boards/board-1'))).toEqual([]);
    });

    it('treats a board holding only presence entries as not found', async () => {
      await renderBoard({ presence: { 'user-2': { lastSeen: 1 } }, cardCreationActivity: {} });

      expect(contextValue.boardStatus).toBe('notFound');
      expect(presenceWrites()).toEqual([]);
    });

    it('loads an existing board and starts presence once it arrives', async () => {
      await renderBoard(null);
      expect(presenceWrites()).toEqual([]);

      emitBoard({ title: 'Sprint 12', columns: {} });

      expect(contextValue.boardStatus).toBe('ready');
      expect(screen.getByTestId('board-title')).toHaveTextContent('Sprint 12');
      expect(presenceWrites()).toEqual([]);

      await act(async () => {
        listeners['.info/connected']({ val: () => true });
      });
      expect(presenceWrites()).toHaveLength(1);
    });

    it('shows an error when the board listener is cancelled', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      await renderBoard(null);

      act(() => {
        cancelListeners['boards/board-1'](new Error('permission_denied'));
      });

      expect(contextValue.boardStatus).toBe('error');
      expect(showNotification).toHaveBeenCalledWith('Could not load this board');
    });

    it('shows an error when anonymous sign-in fails', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const signInError = new Error('auth/network-request-failed');
      signInAnonymously.mockRejectedValueOnce(signInError);
      auth.onAuthStateChanged.mockImplementation(cb => {
        Promise.resolve().then(() => cb(null));
        return () => {};
      });

      render(
        <BoardProvider initialBoardId="board-1">
          <TitleProbe />
        </BoardProvider>
      );
      await act(async () => {});

      expect(signInAnonymously).toHaveBeenCalledWith(auth);
      expect(contextValue.boardStatus).toBe('error');
      expect(showNotification).toHaveBeenCalledWith('Could not load this board');
      expect(consoleError).toHaveBeenCalledWith('Error signing in:', signInError);
      expect(onValue).not.toHaveBeenCalledWith('boards/board-1', expect.anything(), expect.anything());
    });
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

describe('BoardProvider user preference saves', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    ref.mockImplementation((_db, path) => path);
    onValue.mockImplementation(() => () => {});
    get.mockResolvedValue({ exists: () => true, val: () => ({ darkMode: true }) });
    auth.onAuthStateChanged.mockImplementation(cb => {
      Promise.resolve().then(() => cb({ uid: 'user-1' }));
      return () => {};
    });
  });

  afterEach(() => {
    set.mockImplementation(() => Promise.resolve());
    vi.restoreAllMocks();
  });

  const renderProvider = async () => {
    render(
      <BoardProvider initialBoardId="board-1">
        <TitleProbe />
      </BoardProvider>
    );
    await act(async () => {});
  };

  const failPrefsWrites = () => {
    const write = path => (path.startsWith('users/user-1/preferences')
      ? Promise.reject(new Error('denied'))
      : Promise.resolve());
    set.mockImplementation(write);
    remove.mockImplementation(write);
  };

  // Let the rejected write settle
  const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)));

  it.each([
    ['display name', ctx => ctx.updateDisplayName('Ada'), 'Could not save your name. Please try again.'],
    ['avatar color', ctx => ctx.updateUserColor('#ff0000'), 'Could not save your color. Please try again.'],
    ['cleared display name', ctx => ctx.clearDisplayName(), 'Could not save your name. Please try again.'],
    ['theme', ctx => ctx.updateDarkMode(false), 'Could not save your theme. Please try again.']
  ])('shows an error when saving the %s fails', async (_label, save, message) => {
    await renderProvider();
    failPrefsWrites();

    act(() => {
      save(contextValue);
    });
    await settle();

    expect(showNotification).toHaveBeenCalledWith(message);
  });

  it('leaves the presence entry to usePresence when clearing the name', async () => {
    await renderProvider();

    act(() => {
      contextValue.clearDisplayName();
    });
    await settle();

    expect(set.mock.calls.filter(([path]) => path.startsWith('boards/'))).toEqual([]);
    expect(contextValue.displayName).toBe('');
    expect(contextValue.userColor).toBe('');
  });

  it('keeps every field when name, color and theme are saved together', async () => {
    await renderProvider();
    const stored = { darkMode: true };
    get.mockClear();
    const prefix = 'users/user-1/preferences/';
    set.mockImplementation((path, value) => {
      if (path.startsWith(prefix)) {
        stored[path.slice(prefix.length)] = value;
      }
      return Promise.resolve();
    });

    act(() => {
      contextValue.updateDisplayName('Ada');
      contextValue.updateUserColor('#ff0000');
    });
    await settle();
    expect(stored).toEqual({ darkMode: true, displayName: 'Ada', userColor: '#ff0000' });

    act(() => {
      contextValue.updateDarkMode(false);
    });
    await settle();

    expect(stored).toEqual({ darkMode: false, displayName: 'Ada', userColor: '#ff0000' });
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalledWith('users/user-1/preferences', expect.anything());
    expect(contextValue.darkMode).toBe(false);
    expect(showNotification).not.toHaveBeenCalled();
  });

  it('removes only the name and color when clearing the name', async () => {
    await renderProvider();

    act(() => {
      contextValue.clearDisplayName();
    });
    await settle();

    expect(remove).toHaveBeenCalledWith('users/user-1/preferences/displayName');
    expect(remove).toHaveBeenCalledWith('users/user-1/preferences/userColor');
    expect(set).not.toHaveBeenCalledWith('users/user-1/preferences', expect.anything());
    expect(showNotification).not.toHaveBeenCalled();
  });
});
