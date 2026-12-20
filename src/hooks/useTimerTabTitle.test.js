import { act, renderHook } from '@testing-library/react';
import { vi } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import { useTimerTabTitle } from './useTimerTabTitle';

vi.mock('../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));

describe('useTimerTabTitle', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
    useBoardContext.mockReturnValue({ boardTitle: 'Planning' });
    document.title = 'Planning - Kanbanish';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const running = (duration = 180) => ({ duration, startedAt: Date.now(), isRunning: true, pausedRemaining: null });
  const renderTitle = initialProps => renderHook(
    ({ timerData, columns }) => useTimerTabTitle(timerData, columns),
    { initialProps }
  );

  test('follows the global timer and drops the prefix on pause, reset and unmount', () => {
    const { rerender, unmount } = renderTitle({ timerData: running(300), columns: {} });
    expect(document.title).toBe('5:00 · Planning - Kanbanish');

    act(() => { vi.advanceTimersByTime(2000); });
    expect(document.title).toBe('4:58 · Planning - Kanbanish');

    rerender({ timerData: { duration: 300, startedAt: null, isRunning: false, pausedRemaining: 120 }, columns: {} });
    expect(document.title).toBe('Planning - Kanbanish');

    rerender({ timerData: running(300), columns: {} });
    expect(document.title).toBe('5:00 · Planning - Kanbanish');

    rerender({ timerData: null, columns: {} });
    expect(document.title).toBe('Planning - Kanbanish');

    rerender({ timerData: running(300), columns: {} });
    unmount();
    expect(document.title).toBe('Planning - Kanbanish');
  });

  test('follows a running column timer without its column mounted, and drops it on pause and reset', () => {
    const { rerender } = renderTitle({ timerData: null, columns: { a_col: { title: 'Idle' }, b_col: { title: 'Ideas', timer: running() } } });
    expect(document.title).toBe('3:00 · Planning - Kanbanish');

    act(() => { vi.advanceTimersByTime(2000); });
    expect(document.title).toBe('2:58 · Planning - Kanbanish');

    rerender({ timerData: null, columns: { b_col: { timer: { duration: 180, startedAt: null, isRunning: false, pausedRemaining: 178 } } } });
    expect(document.title).toBe('Planning - Kanbanish');

    rerender({ timerData: null, columns: { b_col: { timer: running() } } });
    expect(document.title).toBe('3:00 · Planning - Kanbanish');

    rerender({ timerData: null, columns: { b_col: {} } });
    expect(document.title).toBe('Planning - Kanbanish');
  });

  test('follows a board rename', () => {
    const { rerender } = renderTitle({ timerData: running(300), columns: {} });
    useBoardContext.mockReturnValue({ boardTitle: 'Renamed' });
    rerender({ timerData: running(300), columns: {} });
    expect(document.title).toBe('5:00 · Renamed - Kanbanish');
  });

  test('does not prefix an expired timer and uses the default title for an untitled board', () => {
    useBoardContext.mockReturnValue({ boardTitle: 'Untitled Board' });
    document.title = 'Kanbanish | Real-time anonymous kanban board';
    renderTitle({ timerData: { duration: 60, startedAt: Date.now() - 61_000, isRunning: true, pausedRemaining: null }, columns: {} });
    expect(document.title).toBe('Kanbanish | Real-time anonymous kanban board');
  });
});
