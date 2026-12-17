import { renderHook, act } from '@testing-library/react';
import { ref, remove, runTransaction } from 'firebase/database';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { patchExistingNode } from '../utils/cardEdit';
import { startExclusiveTimer } from '../utils/exclusiveTimer';
import { useColumnTimer } from './useColumnTimer';

// Mock Firebase
vi.mock('../utils/firebase', () => ({
  database: {}
}));

vi.mock('../utils/cardEdit', () => ({
  patchExistingNode: vi.fn(() => Promise.resolve())
}));

const timerGeneration = vi.hoisted(() => ({ value: 0 }));
vi.mock('../utils/exclusiveTimer', () => ({
  startExclusiveTimer: vi.fn(() => Promise.resolve()),
  supersedeTimerStarts: vi.fn(() => { timerGeneration.value += 1; }),
  currentTimerGeneration: vi.fn(() => timerGeneration.value),
  pendingTimerStart: vi.fn(() => undefined)
}));

vi.mock('firebase/database', () => ({
  ref: vi.fn(() => 'mock-ref'),
  remove: vi.fn(() => Promise.resolve()),
  runTransaction: vi.fn()
}));

// The column's timer node as the server holds it; runTransaction applies updates to it
let serverTimer = null;
const runTimerTransaction = async (_ref, update) => {
  const next = update(serverTimer === null ? null : { ...serverTimer });
  if (next !== undefined) {
    serverTimer = next;
  }
  return { committed: next !== undefined, snapshot: { exists: () => serverTimer !== null } };
};

const createMockProps = (overrides = {}) => ({
  boardId: 'board-123',
  user: { uid: 'user1' },
  workflowPhase: 'CREATION',
  ...overrides
});

describe('useColumnTimer', () => {
  let mockProps;

  beforeEach(() => {
    vi.clearAllMocks();
    serverTimer = null;
    vi.mocked(runTransaction).mockImplementation(runTimerTransaction);
    mockProps = createMockProps();
  });

  describe('startColumnTimer', () => {
    it('should start the timer exclusively on the column', async () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.startColumnTimer('col-1', 300);
      });

      expect(startExclusiveTimer).toHaveBeenCalledTimes(1);
      expect(startExclusiveTimer).toHaveBeenCalledWith('board-123', 'col-1', expect.any(Object));
      expect(patchExistingNode).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      const callArgs = startExclusiveTimer.mock.calls[0][2];
      expect(callArgs.duration).toBe(300);
      expect(callArgs.isRunning).toBe(true);
      expect(callArgs.pausedRemaining).toBe(null);
      expect(callArgs.phase).toBe('CREATION');
      expect(typeof callArgs.startedAt).toBe('number');
    });

    it('should return early if boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useColumnTimer(props));

      await act(async () => {
        result.current.startColumnTimer('col-1', 300);
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
    });

    it('should return early if user is null', async () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useColumnTimer(props));

      await act(async () => {
        result.current.startColumnTimer('col-1', 300);
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
    });

    it('should return early if columnId is falsy', async () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.startColumnTimer(null, 300);
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
    });

    it('should include workflowPhase in timer data', async () => {
      const props = createMockProps({ workflowPhase: 'INTERACTIONS' });
      const { result } = renderHook(() => useColumnTimer(props));

      await act(async () => {
        result.current.startColumnTimer('col-1', 600);
      });

      const callArgs = startExclusiveTimer.mock.calls[0][2];
      expect(callArgs.phase).toBe('INTERACTIONS');
    });

    it('should handle Firebase write errors', async () => {
      vi.mocked(startExclusiveTimer).mockRejectedValueOnce(new Error('Firebase error'));
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.startColumnTimer('col-1', 300);
      });

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error starting column timer:', expect.any(Error));
      consoleErrorSpy.mockRestore();
    });

    it('should use Date.now() for startedAt timestamp', async () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));
      const beforeTime = Date.now();

      await act(async () => {
        result.current.startColumnTimer('col-1', 300);
      });

      const callArgs = startExclusiveTimer.mock.calls[0][2];
      expect(callArgs.startedAt).toBeGreaterThanOrEqual(beforeTime);
      expect(callArgs.startedAt).toBeLessThanOrEqual(Date.now());
    });
  });

  describe('pauseColumnTimer', () => {
    const runningTimer = (secondsAgo, duration = 300) => ({
      duration,
      originalDuration: duration,
      startedAt: Date.now() - secondsAgo * 1000,
      isRunning: true,
      pausedRemaining: null,
      phase: 'CREATION'
    });

    const pause = async (timerData, props = mockProps) => {
      const { result } = renderHook(() => useColumnTimer(props));
      await act(async () => {
        result.current.pauseColumnTimer('col-1', timerData);
      });
    };

    it('pauses the column timer in one transaction on its timer node', async () => {
      const timer = runningTimer(100);
      serverTimer = timer;
      await pause(timer);

      expect(ref).toHaveBeenCalledWith({}, 'boards/board-123/columns/col-1/timer');
      expect(runTransaction).toHaveBeenCalledTimes(1);
      expect(patchExistingNode).not.toHaveBeenCalled();
      expect(serverTimer.isRunning).toBe(false);
      expect(serverTimer.startedAt).toBe(null);
      expect(serverTimer.originalDuration).toBe(300);
      expect(serverTimer.phase).toBe('CREATION');
      expect(serverTimer.pausedRemaining).toBeGreaterThan(199);
      expect(serverTimer.pausedRemaining).toBeLessThanOrEqual(200); // 300 - 100
    });

    it('should set pausedRemaining to 0 if timer expired', async () => {
      const timer = runningTimer(200, 100);
      serverTimer = timer;
      await pause(timer);

      expect(serverTimer.pausedRemaining).toBe(0);
    });

    it('does not bring back a timer someone else reset', async () => {
      const showNotification = vi.fn();
      await pause(runningTimer(50), createMockProps({ showNotification }));

      expect(runTransaction).toHaveBeenCalledTimes(1);
      expect(serverTimer).toBe(null);
      expect(patchExistingNode).not.toHaveBeenCalled();
      expect(showNotification).not.toHaveBeenCalled();
    });

    it('does not bring back a timer cleared by starting another timer', async () => {
      const stale = runningTimer(50);
      serverTimer = stale;
      const { result } = renderHook(() => useColumnTimer(mockProps));
      // Someone starts the header timer, whose board transaction clears this column's timer
      serverTimer = null;

      await act(async () => {
        result.current.pauseColumnTimer('col-1', stale);
      });

      expect(serverTimer).toBe(null);
      expect(patchExistingNode).not.toHaveBeenCalled();
    });

    it('pauses the timer someone else restarted, keeping its new duration', async () => {
      const stale = runningTimer(250);
      serverTimer = runningTimer(10, 600);
      await pause(stale);

      expect(serverTimer.duration).toBe(600);
      expect(serverTimer.originalDuration).toBe(600);
      expect(serverTimer.isRunning).toBe(false);
      expect(serverTimer.pausedRemaining).toBeGreaterThan(589);
      expect(serverTimer.pausedRemaining).toBeLessThanOrEqual(590);
    });

    it('leaves the timer unchanged when it is already paused', async () => {
      const paused = { duration: 300, originalDuration: 300, startedAt: null, isRunning: false, pausedRemaining: 120 };
      serverTimer = { ...paused };
      await pause(runningTimer(50));

      expect(serverTimer).toEqual(paused);
    });

    it('can be resumed after pausing', async () => {
      const timer = runningTimer(100);
      serverTimer = timer;
      await pause(timer);
      const paused = serverTimer;
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.resumeColumnTimer('col-1', paused);
      });

      const resumed = startExclusiveTimer.mock.calls[0][2];
      expect(resumed.isRunning).toBe(true);
      expect(resumed.duration).toBe(paused.pausedRemaining);
      expect(resumed.originalDuration).toBe(300);
    });

    it('retries a transaction the SDK cancelled for a local write', async () => {
      const timer = runningTimer(50);
      serverTimer = timer;
      vi.mocked(runTransaction).mockRejectedValueOnce(new Error('set'));
      await pause(timer);

      expect(runTransaction).toHaveBeenCalledTimes(2);
      expect(serverTimer.isRunning).toBe(false);
    });

    it('does not retry a pause cancelled by a later local reset and start', async () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));
      vi.mocked(runTransaction).mockImplementationOnce(async () => {
        result.current.resetColumnTimer('col-1');
        result.current.startColumnTimer('col-1', 300);
        serverTimer = runningTimer(0, 300);
        throw new Error('set');
      });

      await act(async () => {
        result.current.pauseColumnTimer('col-1', runningTimer(50));
      });

      expect(runTransaction).toHaveBeenCalledTimes(1);
      expect(serverTimer.isRunning).toBe(true);
    });

    it('should return early if timerData is null', async () => {
      await pause(null);

      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should return early if boardId is null', async () => {
      await pause(runningTimer(50), createMockProps({ boardId: null }));

      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should handle Firebase write errors', async () => {
      vi.mocked(runTransaction).mockRejectedValueOnce(new Error('Firebase error'));
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      await pause(runningTimer(50));

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error pausing column timer:', expect.any(Error));
      consoleErrorSpy.mockRestore();
    });
  });

  describe('resumeColumnTimer', () => {
    it('should resume timer using pausedRemaining as new duration', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 150,
        phase: 'CREATION'
      };
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.resumeColumnTimer('col-1', timerData);
      });

      const callArgs = startExclusiveTimer.mock.calls[0][2];
      expect(callArgs.duration).toBe(150);
      expect(callArgs.isRunning).toBe(true);
      expect(callArgs.pausedRemaining).toBe(null);
      expect(typeof callArgs.startedAt).toBe('number');
    });

    it('should return early if pausedRemaining is null', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: null,
        phase: 'CREATION'
      };
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.resumeColumnTimer('col-1', timerData);
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
    });

    it('should return early if timerData is null', async () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.resumeColumnTimer('col-1', null);
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
    });

    it('should handle Firebase write errors', async () => {
      vi.mocked(startExclusiveTimer).mockRejectedValueOnce(new Error('Firebase error'));
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 150,
        phase: 'CREATION'
      };
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.resumeColumnTimer('col-1', timerData);
      });

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error resuming column timer:', expect.any(Error));
      consoleErrorSpy.mockRestore();
    });
  });

  describe('resetColumnTimer', () => {
    it('should call remove() to reset timer', async () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.resetColumnTimer('col-1');
      });

      expect(remove).toHaveBeenCalledWith('mock-ref');
      expect(patchExistingNode).not.toHaveBeenCalled();
    });

    it('should return early if boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useColumnTimer(props));

      await act(async () => {
        result.current.resetColumnTimer('col-1');
      });

      expect(remove).not.toHaveBeenCalled();
    });

    it('should return early if user is null', async () => {
      const props = createMockProps({ user: null });
      const { result } = renderHook(() => useColumnTimer(props));

      await act(async () => {
        result.current.resetColumnTimer('col-1');
      });

      expect(remove).not.toHaveBeenCalled();
    });

    it('should return early if columnId is falsy', async () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.resetColumnTimer(null);
      });

      expect(remove).not.toHaveBeenCalled();
    });

    it('should handle Firebase remove() errors', async () => {
      vi.mocked(remove).mockRejectedValueOnce(new Error('Firebase error'));
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.resetColumnTimer('col-1');
      });

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error resetting column timer:', expect.any(Error));
      consoleErrorSpy.mockRestore();
    });
  });

  describe('restartColumnTimer', () => {
    it('should restart timer preserving original duration', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 100,
        phase: 'CREATION'
      };
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.restartColumnTimer('col-1', timerData);
      });

      const callArgs = startExclusiveTimer.mock.calls[0][2];
      expect(callArgs.duration).toBe(300); // Original duration, not pausedRemaining
      expect(callArgs.isRunning).toBe(true);
      expect(callArgs.pausedRemaining).toBe(null);
      expect(typeof callArgs.startedAt).toBe('number');
    });

    it('should include workflowPhase in restarted timer', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 100,
        phase: 'CREATION'
      };
      const props = createMockProps({ workflowPhase: 'INTERACTIONS' });
      const { result } = renderHook(() => useColumnTimer(props));

      await act(async () => {
        result.current.restartColumnTimer('col-1', timerData);
      });

      const callArgs = startExclusiveTimer.mock.calls[0][2];
      expect(callArgs.phase).toBe('INTERACTIONS');
    });

    it('should return early if timerData is null', async () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.restartColumnTimer('col-1', null);
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
    });

    it('should return early if boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 100,
        phase: 'CREATION'
      };
      const { result } = renderHook(() => useColumnTimer(props));

      await act(async () => {
        result.current.restartColumnTimer('col-1', timerData);
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
    });

    it('should handle Firebase write errors', async () => {
      vi.mocked(startExclusiveTimer).mockRejectedValueOnce(new Error('Firebase error'));
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 100,
        phase: 'CREATION'
      };
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.restartColumnTimer('col-1', timerData);
      });

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error restarting column timer:', expect.any(Error));
      consoleErrorSpy.mockRestore();
    });
  });

  describe('hook return value', () => {
    it('should return all 6 timer operations', () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));

      expect(result.current).toHaveProperty('startColumnTimer');
      expect(result.current).toHaveProperty('pauseColumnTimer');
      expect(result.current).toHaveProperty('resumeColumnTimer');
      expect(result.current).toHaveProperty('resetColumnTimer');
      expect(result.current).toHaveProperty('restartColumnTimer');
      expect(result.current).toHaveProperty('setColumnDefaultTimer');
    });

    it('should return all operations as functions', () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));

      expect(typeof result.current.startColumnTimer).toBe('function');
      expect(typeof result.current.pauseColumnTimer).toBe('function');
      expect(typeof result.current.resumeColumnTimer).toBe('function');
      expect(typeof result.current.resetColumnTimer).toBe('function');
      expect(typeof result.current.restartColumnTimer).toBe('function');
      expect(typeof result.current.setColumnDefaultTimer).toBe('function');
    });

    it('should return stable function references', () => {
      const { result, rerender } = renderHook(() => useColumnTimer(mockProps));
      const firstStart = result.current.startColumnTimer;
      const firstPause = result.current.pauseColumnTimer;

      rerender();

      expect(result.current.startColumnTimer).toBe(firstStart);
      expect(result.current.pauseColumnTimer).toBe(firstPause);
    });
  });

  describe('timer operations integration', () => {
    it('should support full timer lifecycle: start -> pause -> resume -> restart -> reset', async () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));
      const colId = 'col-1';

      // Start timer
      await act(async () => {
        result.current.startColumnTimer(colId, 300);
      });
      expect(startExclusiveTimer).toHaveBeenCalledTimes(1);

      // Pause timer
      const timerData = {
        duration: 300,
        startedAt: Date.now() - 50 * 1000,
        isRunning: true,
        pausedRemaining: null,
        phase: 'CREATION'
      };
      vi.clearAllMocks();
      await act(async () => {
        result.current.pauseColumnTimer(colId, timerData);
      });
      expect(runTransaction).toHaveBeenCalledTimes(1);

      // Resume timer
      const pausedTimerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 150,
        phase: 'CREATION'
      };
      vi.clearAllMocks();
      await act(async () => {
        result.current.resumeColumnTimer(colId, pausedTimerData);
      });
      expect(startExclusiveTimer).toHaveBeenCalledTimes(1);

      // Restart timer
      vi.clearAllMocks();
      await act(async () => {
        result.current.restartColumnTimer(colId, pausedTimerData);
      });
      expect(startExclusiveTimer).toHaveBeenCalledTimes(1);

      // Reset timer
      vi.clearAllMocks();
      await act(async () => {
        result.current.resetColumnTimer(colId);
      });
      expect(remove).toHaveBeenCalledTimes(1);
    });
  });

  describe('setColumnDefaultTimer', () => {
    it('should patch the default into the existing column', async () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.setColumnDefaultTimer('col-1', 600);
      });

      expect(patchExistingNode).toHaveBeenCalledWith('boards/board-123/columns/col-1', { defaultTimerSeconds: 600 });
    });

    it('should call remove() when seconds is null (clear default)', async () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.setColumnDefaultTimer('col-1', null);
      });

      expect(remove).toHaveBeenCalledWith('mock-ref');
      expect(patchExistingNode).not.toHaveBeenCalled();
    });

    it('should call remove() when seconds is undefined (clear default)', async () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.setColumnDefaultTimer('col-1', undefined);
      });

      expect(remove).toHaveBeenCalledWith('mock-ref');
    });

    it('should return early if boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const { result } = renderHook(() => useColumnTimer(props));

      await act(async () => {
        result.current.setColumnDefaultTimer('col-1', 600);
      });

      expect(patchExistingNode).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });

    it('should return early if columnId is falsy', async () => {
      const { result } = renderHook(() => useColumnTimer(mockProps));

      await act(async () => {
        result.current.setColumnDefaultTimer(null, 600);
      });

      expect(patchExistingNode).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });
  });

  describe('missing column', () => {
    const missing = () => Promise.reject(new Error('This timer’s column or board no longer exists'));
    const paused = { duration: 300, originalDuration: 300, startedAt: null, isRunning: false, pausedRemaining: 120 };
    const cases = [
      ['startColumnTimer', startExclusiveTimer, (r) => r.startColumnTimer('col-1', 300), "Couldn't start the timer"],
      ['resumeColumnTimer', startExclusiveTimer, (r) => r.resumeColumnTimer('col-1', paused), "Couldn't update the timer"],
      ['restartColumnTimer', startExclusiveTimer, (r) => r.restartColumnTimer('col-1', paused), "Couldn't update the timer"],
      ['setColumnDefaultTimer', patchExistingNode, (r) => r.setColumnDefaultTimer('col-1', 600), "Couldn't save the column's default timer"]
    ];

    it.each(cases)('%s shows a toast and removes nothing', async (_name, writeFn, run, message) => {
      vi.mocked(writeFn).mockImplementationOnce(missing);
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const showNotification = vi.fn();
      const { result } = renderHook(() => useColumnTimer(createMockProps({ showNotification })));

      await act(async () => {
        run(result.current);
      });

      expect(remove).not.toHaveBeenCalled();
      expect(showNotification).toHaveBeenCalledWith(message);
      consoleErrorSpy.mockRestore();
    });
  });

  describe('error notifications', () => {
    const running = { duration: 300, originalDuration: 300, startedAt: Date.now(), isRunning: true, pausedRemaining: null };
    const paused = { duration: 300, originalDuration: 300, startedAt: null, isRunning: false, pausedRemaining: 120 };
    const cases = [
      ['startColumnTimer', startExclusiveTimer, (r) => r.startColumnTimer('col-1', 300), "Couldn't start the timer"],
      ['pauseColumnTimer', runTransaction, (r) => r.pauseColumnTimer('col-1', running), "Couldn't update the timer"],
      ['resumeColumnTimer', startExclusiveTimer, (r) => r.resumeColumnTimer('col-1', paused), "Couldn't update the timer"],
      ['resetColumnTimer', remove, (r) => r.resetColumnTimer('col-1'), "Couldn't update the timer"],
      ['restartColumnTimer', startExclusiveTimer, (r) => r.restartColumnTimer('col-1', running), "Couldn't update the timer"],
      ['setColumnDefaultTimer (set)', patchExistingNode, (r) => r.setColumnDefaultTimer('col-1', 600), "Couldn't save the column's default timer"],
      ['setColumnDefaultTimer (clear)', remove, (r) => r.setColumnDefaultTimer('col-1', null), "Couldn't save the column's default timer"]
    ];

    it.each(cases)('%s shows a toast when the write fails', async (_name, writeFn, run, message) => {
      vi.mocked(writeFn).mockRejectedValueOnce(new Error('Firebase error'));
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const showNotification = vi.fn();
      const { result } = renderHook(() => useColumnTimer(createMockProps({ showNotification })));

      await act(async () => {
        run(result.current);
      });

      expect(showNotification).toHaveBeenCalledWith(message);
      consoleErrorSpy.mockRestore();
    });

    it.each(cases)('%s shows no toast when the write succeeds', async (_name, _writeFn, run) => {
      const showNotification = vi.fn();
      const { result } = renderHook(() => useColumnTimer(createMockProps({ showNotification })));

      await act(async () => {
        run(result.current);
      });

      expect(showNotification).not.toHaveBeenCalled();
    });
  });
});
