import { act, render, screen, fireEvent } from '@testing-library/react';
import { vi } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import Timer from './Timer';

const serverTime = vi.hoisted(() => ({ setOffset: null }));
vi.mock('firebase/database', () => ({
  ref: vi.fn(),
  onValue: vi.fn((_ref, callback) => {
    serverTime.setOffset = offset => callback({ val: () => offset });
  })
}));

// Mock the BoardContext
vi.mock('../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));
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


describe('Timer Component', () => {
  const mockStartTimer = vi.fn();
  const mockPauseTimer = vi.fn();
  const mockResumeTimer = vi.fn();
  const mockResetTimer = vi.fn();
  const mockRestartTimer = vi.fn();

  const defaultMockContext = {
    timerData: null,
    startTimer: mockStartTimer,
    pauseTimer: mockPauseTimer,
    resumeTimer: mockResumeTimer,
    restartTimer: mockRestartTimer,
    resetTimer: mockResetTimer,
    isOwner: false // kept for backward compatibility in mock but no longer used for access control
  };
  beforeEach(() => {
    vi.clearAllMocks();
    useBoardContext.mockReturnValue(defaultMockContext);
  });

  describe('when no timer is active', () => {
    test('renders Set Timer button for any user', () => {
      render(<Timer />);
      expect(screen.getByTitle('Set timer')).toBeInTheDocument();
    });
  });

  describe('when user is owner and no timer is active', () => {
    beforeEach(() => {
      useBoardContext.mockReturnValue({
        ...defaultMockContext
      });
    });

    test('renders Set Timer button', () => {
      render(<Timer />);
      expect(screen.getByTitle('Set timer')).toBeInTheDocument();
    });

    test('shows timer setup when Set Timer is clicked', () => {
      render(<Timer />);
      fireEvent.click(screen.getByTitle('Set timer'));

      expect(screen.getByText('1m')).toBeInTheDocument();
      expect(screen.getByText('3m')).toBeInTheDocument();
      expect(screen.getByText('5m')).toBeInTheDocument();
      expect(screen.getByText('10m')).toBeInTheDocument();
    });

    test('shows custom input in setup', () => {
      render(<Timer />);
      fireEvent.click(screen.getByTitle('Set timer'));

      expect(screen.getByLabelText('Custom timer duration in minutes')).toBeInTheDocument();
    });

    test('starts timer with preset duration when preset button is clicked', () => {
      render(<Timer />);
      fireEvent.click(screen.getByTitle('Set timer'));
      fireEvent.click(screen.getByText('5m'));

      expect(mockStartTimer).toHaveBeenCalledWith(300);
    });

    test('starts timer with 1 minute preset', () => {
      render(<Timer />);
      fireEvent.click(screen.getByTitle('Set timer'));
      fireEvent.click(screen.getByText('1m'));

      expect(mockStartTimer).toHaveBeenCalledWith(60);
    });

    test('starts timer with custom duration', () => {
      render(<Timer />);
      fireEvent.click(screen.getByTitle('Set timer'));

      const input = screen.getByLabelText('Custom timer duration in minutes');
      fireEvent.change(input, { target: { value: '7' } });

      fireEvent.click(screen.getByRole('button', { name: /start custom timer/i }));

      expect(mockStartTimer).toHaveBeenCalledWith(420);
    });

    test('starts timer with custom duration on Enter key', () => {
      render(<Timer />);
      fireEvent.click(screen.getByTitle('Set timer'));

      const input = screen.getByLabelText('Custom timer duration in minutes');
      fireEvent.change(input, { target: { value: '2' } });
      fireEvent.keyDown(input, { key: 'Enter' });

      expect(mockStartTimer).toHaveBeenCalledWith(120);
    });

    test('does not start timer with invalid custom duration', () => {
      render(<Timer />);
      fireEvent.click(screen.getByTitle('Set timer'));

      const input = screen.getByLabelText('Custom timer duration in minutes');
      fireEvent.change(input, { target: { value: '0' } });
      fireEvent.keyDown(input, { key: 'Enter' });

      expect(mockStartTimer).not.toHaveBeenCalled();
    });

    test.each(['90', '61', '0.004', '0.4', '0'])('disables Start and ignores Enter for %s minutes', (value) => {
      render(<Timer />);
      fireEvent.click(screen.getByTitle('Set timer'));

      const input = screen.getByLabelText('Custom timer duration in minutes');
      fireEvent.change(input, { target: { value } });

      expect(screen.getByRole('button', { name: /start custom timer/i })).toBeDisabled();
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(mockStartTimer).not.toHaveBeenCalled();
      expect(input).toBeInTheDocument();
    });

    test.each([['60', 3600], ['0.5', 30]])('starts a timer for the %s-minute boundary', (value, seconds) => {
      render(<Timer />);
      fireEvent.click(screen.getByTitle('Set timer'));

      const input = screen.getByLabelText('Custom timer duration in minutes');
      fireEvent.change(input, { target: { value } });

      expect(screen.getByRole('button', { name: /start custom timer/i })).toBeEnabled();
      fireEvent.click(screen.getByRole('button', { name: /start custom timer/i }));
      expect(mockStartTimer).toHaveBeenCalledWith(seconds);
    });

    test('Set timer reports whether the setup popover is open', () => {
      render(<Timer />);
      const btn = screen.getByTitle('Set timer');
      expect(btn).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(btn);
      expect(btn).toHaveAttribute('aria-expanded', 'true');
    });

    test('closes setup when Escape is pressed', () => {
      render(<Timer />);
      fireEvent.click(screen.getByTitle('Set timer'));

      expect(screen.getByText('1m')).toBeInTheDocument();

      fireEvent.keyDown(document, { key: 'Escape' });

      // Setup should be hidden, back to Set Timer button
      expect(screen.getByTitle('Set timer')).toBeInTheDocument();
      expect(screen.queryByText('1m')).not.toBeInTheDocument();
    });

    test('returns focus to the Set timer button when Escape closes setup', () => {
      render(<Timer />);
      fireEvent.click(screen.getByTitle('Set timer'));
      const preset = screen.getByText('1m');
      preset.focus();
      expect(preset).toHaveFocus();

      fireEvent.keyDown(preset, { key: 'Escape' });

      expect(screen.queryByText('1m')).not.toBeInTheDocument();
      expect(screen.getByTitle('Set timer')).toHaveFocus();
    });

    test('keeps setup open on Escape during IME composition', () => {
      render(<Timer />);
      fireEvent.click(screen.getByTitle('Set timer'));
      const input = screen.getByLabelText('Custom timer duration in minutes');

      fireEvent.keyDown(input, { key: 'Escape', isComposing: true });

      expect(screen.getByLabelText('Custom timer duration in minutes')).toBeInTheDocument();
      expect(screen.getByTitle('Set timer')).toHaveAttribute('aria-expanded', 'true');
    });
  });

  describe('when timer is running (owner view)', () => {
    beforeEach(() => {
      useBoardContext.mockReturnValue({
        ...defaultMockContext,
        timerData: {
          duration: 300,
          startedAt: Date.now(),
          isRunning: true,
          pausedRemaining: null,
          phase: 'CREATION'
        }
      });
    });

    test('renders active timer with time display', () => {
      render(<Timer />);
      expect(screen.getByRole('timer')).toBeInTheDocument();
    });

    test('renders SVG progress ring', () => {
      render(<Timer />);
      const svg = document.querySelector('.timer-svg');
      expect(svg).toBeInTheDocument();
    });

    test('renders pause button for owner', () => {
      render(<Timer />);
      expect(screen.getByLabelText('Pause timer')).toBeInTheDocument();
    });

    test('renders restart button for owner', () => {
      render(<Timer />);
      expect(screen.getByLabelText('Restart timer')).toBeInTheDocument();
    });

    test('renders stop button for owner', () => {
      render(<Timer />);
      expect(screen.getByLabelText('Stop timer')).toBeInTheDocument();
    });

    test('calls pauseTimer when pause button is clicked', () => {
      render(<Timer />);
      fireEvent.click(screen.getByLabelText('Pause timer'));
      expect(mockPauseTimer).toHaveBeenCalled();
    });

    test('calls restartTimer when restart button is clicked', () => {
      render(<Timer />);
      fireEvent.click(screen.getByLabelText('Restart timer'));
      expect(mockRestartTimer).toHaveBeenCalled();
    });

    test('calls resetTimer when stop button is clicked', () => {
      render(<Timer />);
      fireEvent.click(screen.getByLabelText('Stop timer'));
      expect(mockResetTimer).toHaveBeenCalled();
    });
  });

  describe('when timer is paused (owner view)', () => {
    beforeEach(() => {
      useBoardContext.mockReturnValue({
        ...defaultMockContext,
        timerData: {
          duration: 300,
          startedAt: null,
          isRunning: false,
          pausedRemaining: 180,
          phase: 'CREATION'
        }
      });
    });

    test('renders resume button', () => {
      render(<Timer />);
      expect(screen.getByLabelText('Resume timer')).toBeInTheDocument();
    });

    test('calls resumeTimer when resume button is clicked', () => {
      render(<Timer />);
      fireEvent.click(screen.getByLabelText('Resume timer'));
      expect(mockResumeTimer).toHaveBeenCalled();
    });

    test('displays paused time', () => {
      render(<Timer />);
      // 180 seconds = 3:00
      expect(screen.getByText('3:00')).toBeInTheDocument();
    });
  });

  describe('when timer is running (non-owner view)', () => {
    beforeEach(() => {
      useBoardContext.mockReturnValue({
        ...defaultMockContext,
        isOwner: false,
        timerData: {
          duration: 300,
          startedAt: Date.now(),
          isRunning: true,
          pausedRemaining: null,
          phase: 'CREATION'
        }
      });
    });

    test('renders active timer display', () => {
      render(<Timer />);
      expect(screen.getByRole('timer')).toBeInTheDocument();
    });

    test('renders control buttons for all users', () => {
      render(<Timer />);
      expect(screen.getByLabelText('Pause timer')).toBeInTheDocument();
      expect(screen.getByLabelText('Restart timer')).toBeInTheDocument();
      expect(screen.getByLabelText('Stop timer')).toBeInTheDocument();
    });
  });

  describe('urgency states', () => {
    test('applies normal class when more than 50% time remaining', () => {
      useBoardContext.mockReturnValue({
        ...defaultMockContext,
        isOwner: false,
        timerData: {
          duration: 300,
          startedAt: Date.now(),
          isRunning: true,
          pausedRemaining: null,
          phase: 'CREATION'
        }
      });

      render(<Timer />);
      const timer = screen.getByRole('timer');
      expect(timer.classList.contains('normal')).toBe(true);
    });

    test('applies warning class when 20-50% time remaining', () => {
      useBoardContext.mockReturnValue({
        ...defaultMockContext,
        isOwner: false,
        timerData: {
          duration: 300,
          startedAt: Date.now() - 210 * 1000, // 210 seconds ago, 90 remaining (30%)
          isRunning: true,
          pausedRemaining: null,
          phase: 'CREATION'
        }
      });

      render(<Timer />);
      const timer = screen.getByRole('timer');
      expect(timer.classList.contains('warning')).toBe(true);
    });

    test('applies critical class when less than 20% time remaining', () => {
      useBoardContext.mockReturnValue({
        ...defaultMockContext,
        isOwner: false,
        timerData: {
          duration: 300,
          startedAt: Date.now() - 270 * 1000, // 270 seconds ago, 30 remaining (10%)
          isRunning: true,
          pausedRemaining: null,
          phase: 'CREATION'
        }
      });

      render(<Timer />);
      const timer = screen.getByRole('timer');
      expect(timer.classList.contains('critical')).toBe(true);
    });
  });

  describe('accessibility', () => {
    test('timer element has role="timer"', () => {
      useBoardContext.mockReturnValue({
        ...defaultMockContext,
        isOwner: false,
        timerData: {
          duration: 300,
          startedAt: Date.now(),
          isRunning: true,
          pausedRemaining: null,
          phase: 'CREATION'
        }
      });

      render(<Timer />);
      expect(screen.getByRole('timer')).toBeInTheDocument();
    });

    test('countdown is not a live region, so ticks are not announced', () => {
      useBoardContext.mockReturnValue({
        ...defaultMockContext,
        isOwner: false,
        timerData: {
          duration: 300,
          startedAt: Date.now(),
          isRunning: true,
          pausedRemaining: null,
          phase: 'CREATION'
        }
      });

      render(<Timer />);
      const timer = screen.getByRole('timer');
      expect(timer).not.toHaveAttribute('aria-live');
      expect(timer.getAttribute('aria-label')).toMatch(/^\d+:\d{2} remaining$/);
    });

    test('announces "Time\'s up" exactly once when the timer reaches 0', async () => {
      useBoardContext.mockReturnValue({
        ...defaultMockContext,
        timerData: {
          duration: 60,
          startedAt: Date.now() - 120 * 1000,
          isRunning: true,
          pausedRemaining: null,
          phase: 'CREATION'
        }
      });

      render(<Timer />);
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(mockShowNotification).toHaveBeenCalledTimes(1);
      expect(mockShowNotification).toHaveBeenCalledWith('⏰ Time\'s up!');
    });

    test('SVG is hidden from assistive technology', () => {
      useBoardContext.mockReturnValue({
        ...defaultMockContext,
        isOwner: false,
        timerData: {
          duration: 300,
          startedAt: Date.now(),
          isRunning: true,
          pausedRemaining: null,
          phase: 'CREATION'
        }
      });

      render(<Timer />);
      const svg = document.querySelector('.timer-svg');
      expect(svg).toHaveAttribute('aria-hidden', 'true');
    });

    test('custom input has aria-label', () => {
      useBoardContext.mockReturnValue({
        ...defaultMockContext
      });
      render(<Timer />);
      fireEvent.click(screen.getByTitle('Set timer'));
      expect(screen.getByLabelText('Custom timer duration in minutes')).toBeInTheDocument();
    });
  });

  describe('formatTime helper', () => {
    test('formats various durations correctly', () => {
      // We test formatTime indirectly via the paused timer display
      const testCases = [
        { pausedRemaining: 0, expected: '0:00' },
        { pausedRemaining: 59, expected: '0:59' },
        { pausedRemaining: 60, expected: '1:00' },
        { pausedRemaining: 125, expected: '2:05' },
        { pausedRemaining: 600, expected: '10:00' },
      ];

      testCases.forEach(({ pausedRemaining, expected }) => {
        useBoardContext.mockReturnValue({
          ...defaultMockContext,
          isOwner: false,
          timerData: {
            duration: 600,
            startedAt: null,
            isRunning: false,
            pausedRemaining,
            phase: 'CREATION'
          }
        });

        const { unmount } = render(<Timer />);
        expect(screen.getByText(expected)).toBeInTheDocument();
        unmount();
      });
    });
  });

  describe('clock skew', () => {
    afterEach(() => serverTime.setOffset(0));

    const renderRunning = startedAt => {
      useBoardContext.mockReturnValue({
        ...defaultMockContext,
        timerData: { duration: 300, startedAt, isRunning: true, pausedRemaining: null, phase: 'CREATION' }
      });
      render(<Timer />);
    };

    test('counts down from server-aligned time when the local clock is off', () => {
      // This device's clock is 2 minutes slow; the timer started 59.5 s ago in server time
      serverTime.setOffset(120_000);
      renderRunning(Date.now() + 120_000 - 59_500);
      expect(screen.getByRole('timer')).toHaveAttribute('aria-label', '4:00 remaining');
    });

    test('never shows more than the duration for a timer started by a fast clock', () => {
      renderRunning(Date.now() + 120_000);
      expect(screen.getByRole('timer')).toHaveAttribute('aria-label', '5:00 remaining');
    });
  });

  describe('browser tab title', () => {
    const renderWith = timerData => {
      useBoardContext.mockReturnValue({ ...defaultMockContext, boardTitle: 'Sprint 12 Retro', timerData });
      return render(<Timer />);
    };

    beforeEach(() => {
      vi.useFakeTimers({ now: 1_000_000 });
      document.title = 'Sprint 12 Retro - Kanbanish';
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    test('shows the time left while running and follows the countdown', () => {
      renderWith({ duration: 300, startedAt: Date.now(), isRunning: true, pausedRemaining: null });
      expect(document.title).toBe('5:00 · Sprint 12 Retro - Kanbanish');

      act(() => { vi.advanceTimersByTime(1500); });
      expect(document.title).toBe('4:58 · Sprint 12 Retro - Kanbanish');
    });

    test('keeps counting down while animation frames are paused in a background tab', () => {
      vi.stubGlobal('requestAnimationFrame', () => 0);
      try {
        renderWith({ duration: 300, startedAt: Date.now(), isRunning: true, pausedRemaining: null });
        act(() => { vi.advanceTimersByTime(3000); });
        expect(document.title).toBe('4:57 · Sprint 12 Retro - Kanbanish');
      } finally {
        vi.unstubAllGlobals();
      }
    });

    test('follows a board rename', () => {
      const { rerender } = renderWith({ duration: 300, startedAt: Date.now(), isRunning: true, pausedRemaining: null });
      useBoardContext.mockReturnValue({
        ...defaultMockContext,
        boardTitle: 'Renamed',
        timerData: { duration: 300, startedAt: Date.now(), isRunning: true, pausedRemaining: null }
      });
      rerender(<Timer />);
      expect(document.title).toBe('5:00 · Renamed - Kanbanish');
    });

    test('drops the prefix on pause, reset and unmount', () => {
      const { rerender, unmount } = renderWith({ duration: 300, startedAt: Date.now(), isRunning: true, pausedRemaining: null });
      expect(document.title).toBe('5:00 · Sprint 12 Retro - Kanbanish');

      useBoardContext.mockReturnValue({ ...defaultMockContext, boardTitle: 'Sprint 12 Retro', timerData: { duration: 300, startedAt: null, isRunning: false, pausedRemaining: 120 } });
      rerender(<Timer />);
      expect(document.title).toBe('Sprint 12 Retro - Kanbanish');

      useBoardContext.mockReturnValue({ ...defaultMockContext, boardTitle: 'Sprint 12 Retro', timerData: { duration: 300, startedAt: Date.now(), isRunning: true, pausedRemaining: null } });
      rerender(<Timer />);
      expect(document.title).toBe('5:00 · Sprint 12 Retro - Kanbanish');

      useBoardContext.mockReturnValue({ ...defaultMockContext, boardTitle: 'Sprint 12 Retro', timerData: null });
      rerender(<Timer />);
      expect(document.title).toBe('Sprint 12 Retro - Kanbanish');

      useBoardContext.mockReturnValue({ ...defaultMockContext, boardTitle: 'Sprint 12 Retro', timerData: { duration: 300, startedAt: Date.now(), isRunning: true, pausedRemaining: null } });
      rerender(<Timer />);
      unmount();
      expect(document.title).toBe('Sprint 12 Retro - Kanbanish');
    });

    test('does not prefix an expired timer and uses the default title for an untitled board', () => {
      useBoardContext.mockReturnValue({
        ...defaultMockContext,
        boardTitle: 'Untitled Board',
        timerData: { duration: 60, startedAt: Date.now() - 61_000, isRunning: true, pausedRemaining: null }
      });
      document.title = 'Kanbanish | Real-time anonymous kanban board';
      render(<Timer />);
      expect(document.title).toBe('Kanbanish | Real-time anonymous kanban board');
    });
  });
});
