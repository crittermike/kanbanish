import { render, screen, act } from '@testing-library/react';
import { ref, onValue } from 'firebase/database';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { auth, get } from '../utils/firebase';
import { BoardProvider, useBoardContext } from './BoardContext';

vi.mock('./NotificationContext', () => ({
  useNotification: () => ({ showNotification: vi.fn() })
}));

const TitleProbe = () => {
  const { boardTitle } = useBoardContext();
  return <div data-testid="board-title">{boardTitle}</div>;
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
});
