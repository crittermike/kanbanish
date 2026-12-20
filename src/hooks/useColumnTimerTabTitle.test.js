import { act, renderHook } from '@testing-library/react';
import { vi } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import { useColumnTimerTabTitle } from './useColumnTimerTabTitle';

vi.mock('../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));

describe('useColumnTimerTabTitle', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
    useBoardContext.mockReturnValue({ boardTitle: 'Planning' });
    document.title = 'Planning - Kanbanish';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const running = () => ({ duration: 180, startedAt: Date.now(), isRunning: true, pausedRemaining: null });

  test('shows the running column timer from board state, follows the countdown and drops it on pause, reset and unmount', () => {
    const timer = running();
    const { rerender, unmount } = renderHook(({ columns }) => useColumnTimerTabTitle(columns), {
      initialProps: { columns: { a_col: { title: 'Idle' }, b_col: { title: 'Ideas', timer } } }
    });
    expect(document.title).toBe('3:00 · Planning - Kanbanish');

    act(() => { vi.advanceTimersByTime(2000); });
    expect(document.title).toBe('2:58 · Planning - Kanbanish');

    rerender({ columns: { b_col: { timer: { duration: 180, startedAt: null, isRunning: false, pausedRemaining: 178 } } } });
    expect(document.title).toBe('Planning - Kanbanish');

    rerender({ columns: { b_col: { timer: running() } } });
    expect(document.title).toBe('3:00 · Planning - Kanbanish');

    rerender({ columns: { b_col: {} } });
    expect(document.title).toBe('Planning - Kanbanish');

    rerender({ columns: { b_col: { timer: running() } } });
    unmount();
    expect(document.title).toBe('Planning - Kanbanish');
  });

  test('leaves the title alone without a running column timer', () => {
    renderHook(() => useColumnTimerTabTitle({ a_col: { title: 'Ideas' } }));
    expect(document.title).toBe('Planning - Kanbanish');
  });
});
