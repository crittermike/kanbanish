import { render, screen, act } from '@testing-library/react';
import { ref, onValue, set } from 'firebase/database';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { auth, get } from '../utils/firebase';
import { BoardProvider, useBoardContext } from './BoardContext';

const { showNotification, recordAction } = vi.hoisted(() => ({
  showNotification: vi.fn(),
  recordAction: vi.fn()
}));

vi.mock('./NotificationContext', () => ({
  useNotification: () => ({ showNotification })
}));

vi.mock('../hooks/useUndoRedo', () => ({
  useUndoRedo: () => ({
    recordAction,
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

  const renderBoard = async () => {
    render(
      <BoardProvider initialBoardId="board-1">
        <TitleProbe />
      </BoardProvider>
    );
    await act(async () => {});
    emitBoard({ title: 'Sprint 12' });
  };

  it('records an undoable action when the board is renamed', async () => {
    await renderBoard();

    await act(async () => {
      contextValue.updateBoardTitle('Sprint 13', 'Sprint 12');
    });

    expect(set).toHaveBeenCalledWith('boards/board-1/title', 'Sprint 13');
    expect(recordAction).toHaveBeenCalledTimes(1);
    expect(recordAction).toHaveBeenCalledWith({
      description: 'Board renamed',
      undo: [{ type: 'set', path: 'boards/board-1/title', value: 'Sprint 12' }],
      redo: [{ type: 'set', path: 'boards/board-1/title', value: 'Sprint 13' }]
    });
  });

  it('does not write or record anything when the title is unchanged', async () => {
    await renderBoard();

    await act(async () => {
      contextValue.updateBoardTitle('Sprint 12', 'Sprint 12');
    });

    expect(set).not.toHaveBeenCalledWith('boards/board-1/title', expect.anything());
    expect(recordAction).not.toHaveBeenCalled();
  });

  it('shows an error and restores the saved title when the rename fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await renderBoard();
    set.mockImplementation(path => (
      path === 'boards/board-1/title' ? Promise.reject(new Error('denied')) : Promise.resolve()
    ));

    await act(async () => {
      contextValue.updateBoardTitle('Sprint 13', 'Sprint 12');
    });

    expect(showNotification).toHaveBeenCalledWith('Error renaming board');
    expect(screen.getByTestId('board-title')).toHaveTextContent('Sprint 12');
    expect(recordAction).not.toHaveBeenCalled();
    set.mockImplementation(() => Promise.resolve());
    console.error.mockRestore();
  });
});
