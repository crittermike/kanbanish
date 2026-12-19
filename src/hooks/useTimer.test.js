import { renderHook, act } from '@testing-library/react';
import { set, remove, runTransaction } from 'firebase/database';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { pendingTimerStart, startExclusiveTimer, supersedeTimerStarts } from '../utils/exclusiveTimer';
import { useTimer } from './useTimer';

// Mock Firebase
vi.mock('../utils/firebase', () => ({
  database: {}
}));

const timerGeneration = vi.hoisted(() => ({ value: 0 }));
vi.mock('../utils/exclusiveTimer', () => ({
  startExclusiveTimer: vi.fn(() => Promise.resolve()),
  supersedeTimerStarts: vi.fn(() => { timerGeneration.value += 1; }),
  currentTimerGeneration: vi.fn(() => timerGeneration.value),
  pendingTimerStart: vi.fn(() => undefined)
}));

const serverTime = vi.hoisted(() => ({ setOffset: null }));
vi.mock('firebase/database', () => ({
  onValue: vi.fn((_ref, callback) => {
    serverTime.setOffset = offset => callback({ val: () => offset });
  }),
  ref: vi.fn(() => 'mock-ref'),
  set: vi.fn(() => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve()),
  runTransaction: vi.fn()
}));

// The timer node as the server holds it; runTransaction applies updates to it
let serverTimer = null;
const runTimerTransaction = async (_ref, update) => {
  const next = update(serverTimer === null ? null : { ...serverTimer });
  if (next !== undefined) {
    serverTimer = next;
  }
  return { committed: next !== undefined, snapshot: { exists: () => serverTimer !== null } };
};

// Like the SDK: the update first runs on this client's cached timer; aborting there never reaches
// the server, otherwise the server rejects the stale value and the update reruns on the server timer
const cacheThenServerTransaction = cachedTimer => async (ref, update) => {
  if (update(cachedTimer === null ? null : { ...cachedTimer }) === undefined) {
    return { committed: false, snapshot: { exists: () => cachedTimer !== null } };
  }
  return runTimerTransaction(ref, update);
};

const createMockProps = (overrides = {}) => ({
  boardId: 'board-123',
  user: { uid: 'user1' },
  timerData: null,
  setTimerData: vi.fn(),
  workflowPhase: 'CREATION',
  ...overrides
});

describe('useTimer', () => {
  let mockProps;

  beforeEach(() => {
    vi.clearAllMocks();
    serverTimer = null;
    vi.mocked(runTransaction).mockImplementation(runTimerTransaction);
    mockProps = createMockProps();
  });

  describe('startTimer', () => {
    it('should start the global timer exclusively', async () => {
      const { result } = renderHook(() => useTimer(mockProps));

      await act(async () => {
        result.current.startTimer(300);
      });

      expect(startExclusiveTimer).toHaveBeenCalledTimes(1);
      expect(startExclusiveTimer).toHaveBeenCalledWith('board-123', null, expect.any(Object));
      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      const callArgs = startExclusiveTimer.mock.calls[0][2];
      expect(callArgs.duration).toBe(300);
      expect(callArgs.isRunning).toBe(true);
      expect(callArgs.pausedRemaining).toBe(null);
      expect(callArgs.phase).toBe('CREATION');
      expect(typeof callArgs.startedAt).toBe('number');
    });

    it('should leave timerData to the board listener', async () => {
      const setTimerDataMock = vi.fn();
      const props = createMockProps({ setTimerData: setTimerDataMock });
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.startTimer(300);
      });

      expect(startExclusiveTimer).toHaveBeenCalledTimes(1);
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('should return early if boardId is null', async () => {
      const props = createMockProps({ boardId: null });
      const setTimerDataMock = vi.fn();
      props.setTimerData = setTimerDataMock;
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.startTimer(300);
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('should return early if user is null', async () => {
      const props = createMockProps({ user: null });
      const setTimerDataMock = vi.fn();
      props.setTimerData = setTimerDataMock;
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.startTimer(300);
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('should include workflowPhase in timer data', async () => {
      const props = createMockProps({ workflowPhase: 'INTERACTIONS' });
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.startTimer(600);
      });

      const callArgs = startExclusiveTimer.mock.calls[0][2];
      expect(callArgs.phase).toBe('INTERACTIONS');
    });

    it('should handle Firebase set() errors', async () => {
      vi.mocked(startExclusiveTimer).mockRejectedValueOnce(new Error('Firebase error'));
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result } = renderHook(() => useTimer(mockProps));

      await act(async () => {
        result.current.startTimer(300);
      });

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error starting timer:', expect.any(Error));
      consoleErrorSpy.mockRestore();
    });

    it('should write startedAt in server-aligned time', async () => {
      serverTime.setOffset(60_000);
      try {
        const { result } = renderHook(() => useTimer(mockProps));
        const beforeTime = Date.now();
        await act(async () => {
          result.current.startTimer(300);
        });
        const { startedAt } = vi.mocked(startExclusiveTimer).mock.calls[0][2];
        expect(startedAt).toBeGreaterThanOrEqual(beforeTime + 60_000);
        expect(startedAt).toBeLessThanOrEqual(Date.now() + 60_000);
      } finally {
        serverTime.setOffset(0);
      }
    });

    it('should use Date.now() for startedAt timestamp', async () => {
      const { result } = renderHook(() => useTimer(mockProps));
      const beforeTime = Date.now();

      await act(async () => {
        result.current.startTimer(300);
      });

      const callArgs = startExclusiveTimer.mock.calls[0][2];
      expect(callArgs.startedAt).toBeGreaterThanOrEqual(beforeTime);
      expect(callArgs.startedAt).toBeLessThanOrEqual(Date.now());
    });
  });

  describe('pauseTimer', () => {
    const runningTimer = (secondsAgo, duration = 300) => ({
      duration,
      startedAt: Date.now() - secondsAgo * 1000,
      isRunning: true,
      pausedRemaining: null,
      phase: 'CREATION'
    });

    const pause = async (timerData, overrides = {}) => {
      const props = createMockProps({ timerData, ...overrides });
      const { result } = renderHook(() => useTimer(props));
      await act(async () => {
        result.current.pauseTimer();
      });
      return props;
    };

    it('should pause timer and calculate remaining time correctly', async () => {
      const timer = runningTimer(100);
      serverTimer = timer;
      await pause(timer);

      expect(runTransaction).toHaveBeenCalledTimes(1);
      expect(set).not.toHaveBeenCalled();
      expect(serverTimer.isRunning).toBe(false);
      expect(serverTimer.startedAt).toBe(null);
      expect(serverTimer.phase).toBe('CREATION');
      expect(serverTimer.pausedRemaining).toBeGreaterThan(199);
      expect(serverTimer.pausedRemaining).toBeLessThanOrEqual(200); // 300 - 100
    });

    it('should save the server-aligned remaining time when this clock is off', async () => {
      // This device's clock is 2 minutes fast; the timer started 100 s ago in server time
      serverTime.setOffset(-120_000);
      try {
        const timer = { ...runningTimer(0), startedAt: Date.now() - 120_000 - 100_000 };
        serverTimer = timer;
        await pause(timer);
      } finally {
        serverTime.setOffset(0);
      }

      expect(serverTimer.pausedRemaining).toBeGreaterThan(199);
      expect(serverTimer.pausedRemaining).toBeLessThanOrEqual(200);
    });

    it('should save at most the duration for a timer started by a fast clock', async () => {
      const timer = { ...runningTimer(0), startedAt: Date.now() + 120_000 };
      serverTimer = timer;
      await pause(timer);

      expect(serverTimer.pausedRemaining).toBe(300);
    });

    it('should set pausedRemaining to 0 if timer expired', async () => {
      const timer = runningTimer(200, 100);
      serverTimer = timer;
      await pause(timer);

      expect(serverTimer.pausedRemaining).toBe(0);
    });

    it('should leave timerData to the board listener', async () => {
      const timer = runningTimer(50);
      serverTimer = timer;
      const setTimerDataMock = vi.fn();
      await pause(timer, { setTimerData: setTimerDataMock });

      expect(serverTimer.isRunning).toBe(false);
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('does not recreate a timer someone else reset', async () => {
      const showNotification = vi.fn();
      await pause(runningTimer(50), { showNotification });

      expect(runTransaction).toHaveBeenCalledTimes(1);
      expect(serverTimer).toBe(null);
      expect(set).not.toHaveBeenCalled();
      expect(showNotification).not.toHaveBeenCalled();
    });

    it('pauses the timer someone else restarted, not the stale cached one', async () => {
      const stale = runningTimer(250);
      serverTimer = runningTimer(10, 600);
      await pause(stale);

      expect(serverTimer.duration).toBe(600);
      expect(serverTimer.isRunning).toBe(false);
      expect(serverTimer.pausedRemaining).toBeGreaterThan(589);
      expect(serverTimer.pausedRemaining).toBeLessThanOrEqual(590);
    });

    it('leaves the timer unchanged when it is already paused', async () => {
      const paused = { duration: 300, startedAt: null, isRunning: false, pausedRemaining: 120 };
      serverTimer = { ...paused };
      await pause(runningTimer(50));

      expect(serverTimer).toEqual(paused);
    });

    describe('when the cached timer differs from the server', () => {
      const cachedInputs = {
        'missing': null,
        'stale and running': { duration: 300, startedAt: Date.now() - 250 * 1000, isRunning: true, pausedRemaining: null },
        'already paused': { duration: 300, startedAt: null, isRunning: false, pausedRemaining: 120 }
      };

      Object.entries(cachedInputs).forEach(([label, cached]) => {
        it(`pauses the timer someone else restarted when the cache is ${label}`, async () => {
          serverTimer = runningTimer(10, 600);
          vi.mocked(runTransaction).mockImplementation(cacheThenServerTransaction(cached));
          await pause(runningTimer(50));

          expect(serverTimer.duration).toBe(600);
          expect(serverTimer.isRunning).toBe(false);
          expect(serverTimer.pausedRemaining).toBeGreaterThan(589);
          expect(serverTimer.pausedRemaining).toBeLessThanOrEqual(590);
        });

        it(`does not recreate a timer someone else reset when the cache is ${label}`, async () => {
          serverTimer = null;
          vi.mocked(runTransaction).mockImplementation(cacheThenServerTransaction(cached));
          await pause(runningTimer(50));

          expect(serverTimer).toBe(null);
        });
      });
    });

    it('does not retry a pause cancelled by a later local stop and start', async () => {
      const props = createMockProps({ timerData: runningTimer(50) });
      const { result } = renderHook(() => useTimer(props));
      // The stop and a new start happen before the cancellation of the pending pause arrives
      vi.mocked(runTransaction).mockImplementationOnce(async () => {
        result.current.resetTimer();
        result.current.startTimer(300);
        serverTimer = runningTimer(0, 300);
        throw new Error('set');
      });

      await act(async () => {
        result.current.pauseTimer();
      });

      expect(runTransaction).toHaveBeenCalledTimes(1);
      expect(serverTimer.isRunning).toBe(true);
    });

    it('waits for a pending local start and saves the new timer paused', async () => {
      const oldTimer = runningTimer(250);
      serverTimer = oldTimer;
      let commitStart;
      vi.mocked(pendingTimerStart).mockReturnValueOnce(new Promise(resolve => {
        commitStart = resolve;
      }));
      const props = createMockProps({ timerData: runningTimer(0, 600) });
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.pauseTimer();
      });
      expect(runTransaction).not.toHaveBeenCalled();

      await act(async () => {
        serverTimer = runningTimer(0, 600);
        commitStart();
      });

      expect(runTransaction).toHaveBeenCalledTimes(1);
      expect(serverTimer.duration).toBe(600);
      expect(serverTimer.isRunning).toBe(false);
      expect(serverTimer.pausedRemaining).toBeGreaterThan(599);
    });

    it('counts the remaining time from the pause request, not a delayed start acknowledgement', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        vi.setSystemTime(1_000_000);
        const startedAt = Date.now() - 10_000;
        let commitStart;
        vi.mocked(pendingTimerStart).mockReturnValueOnce(new Promise(resolve => {
          commitStart = resolve;
        }));
        const props = createMockProps({ timerData: { ...runningTimer(0, 300), startedAt } });
        const { result } = renderHook(() => useTimer(props));

        await act(async () => {
          result.current.pauseTimer();
        });
        vi.setSystemTime(1_000_000 + 360_000);
        await act(async () => {
          serverTimer = { ...runningTimer(0, 300), startedAt };
          commitStart();
        });

        expect(serverTimer.isRunning).toBe(false);
        expect(serverTimer.duration).toBe(300);
        expect(serverTimer.pausedRemaining).toBe(290);
      } finally {
        vi.useRealTimers();
      }
    });

    it('drops a pause waiting on a pending start once a later local reset supersedes it', async () => {
      let commitStart;
      vi.mocked(pendingTimerStart).mockReturnValueOnce(new Promise(resolve => {
        commitStart = resolve;
      }));
      const props = createMockProps({ timerData: runningTimer(0, 600) });
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.pauseTimer();
        result.current.resetTimer();
      });
      await act(async () => {
        serverTimer = runningTimer(0, 300);
        commitStart();
      });

      expect(runTransaction).not.toHaveBeenCalled();
      expect(serverTimer.isRunning).toBe(true);
    });

    it('retries a transaction the SDK cancelled for a local write', async () => {
      const timer = runningTimer(100);
      serverTimer = timer;
      vi.mocked(runTransaction).mockRejectedValueOnce(new Error('set'));
      const showNotification = vi.fn();
      await pause(timer, { showNotification });

      expect(runTransaction).toHaveBeenCalledTimes(2);
      expect(serverTimer.isRunning).toBe(false);
      expect(showNotification).not.toHaveBeenCalled();
    });

    it('should return early if timerData is null', async () => {
      await pause(null);
      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should return early if boardId is null', async () => {
      await pause(runningTimer(50), { boardId: null });
      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should return early if user is null', async () => {
      await pause(runningTimer(50), { user: null });
      expect(runTransaction).not.toHaveBeenCalled();
    });

    it('should handle Firebase transaction errors', async () => {
      vi.mocked(runTransaction).mockRejectedValueOnce(new Error('Firebase error'));
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      await pause(runningTimer(50));

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error pausing timer:', expect.any(Error));
      consoleErrorSpy.mockRestore();
    });
  });

  describe('resumeTimer', () => {
    it('should resume timer using pausedRemaining as new duration', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 150,
        phase: 'CREATION'
      };
      const props = createMockProps({ timerData });
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.resumeTimer();
      });

      const callArgs = startExclusiveTimer.mock.calls[0][2];
      expect(callArgs.duration).toBe(150);
      expect(callArgs.isRunning).toBe(true);
      expect(callArgs.pausedRemaining).toBe(null);
      expect(typeof callArgs.startedAt).toBe('number');
    });

    it('should call setTimerData with updated timer', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 150,
        phase: 'CREATION'
      };
      const setTimerDataMock = vi.fn();
      const props = createMockProps({ timerData, setTimerData: setTimerDataMock });
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.resumeTimer();
      });

      expect(startExclusiveTimer).toHaveBeenCalledTimes(1);
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('should return early if pausedRemaining is null', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: null,
        phase: 'CREATION'
      };
      const props = createMockProps({ timerData });
      const setTimerDataMock = vi.fn();
      props.setTimerData = setTimerDataMock;
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.resumeTimer();
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('should return early if timerData is null', async () => {
      const props = createMockProps({ timerData: null });
      const setTimerDataMock = vi.fn();
      props.setTimerData = setTimerDataMock;
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.resumeTimer();
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('should return early if boardId is null', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 150,
        phase: 'CREATION'
      };
      const props = createMockProps({ boardId: null, timerData });
      const setTimerDataMock = vi.fn();
      props.setTimerData = setTimerDataMock;
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.resumeTimer();
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('should return early if user is null', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 150,
        phase: 'CREATION'
      };
      const props = createMockProps({ user: null, timerData });
      const setTimerDataMock = vi.fn();
      props.setTimerData = setTimerDataMock;
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.resumeTimer();
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('should handle Firebase set() errors', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 150,
        phase: 'CREATION'
      };
      vi.mocked(startExclusiveTimer).mockRejectedValueOnce(new Error('Firebase error'));
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const props = createMockProps({ timerData });
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.resumeTimer();
      });

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error resuming timer:', expect.any(Error));
      consoleErrorSpy.mockRestore();
    });
  });

  describe('resetTimer', () => {
    it('should call remove() to reset timer', async () => {
      const timerData = {
        duration: 300,
        startedAt: Date.now(),
        isRunning: true,
        pausedRemaining: null,
        phase: 'CREATION'
      };
      const props = createMockProps({ timerData });
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.resetTimer();
      });

      expect(remove).toHaveBeenCalledWith('mock-ref');
      expect(set).not.toHaveBeenCalled();
    });

    it('should call setTimerData(null) after reset', async () => {
      const timerData = {
        duration: 300,
        startedAt: Date.now(),
        isRunning: true,
        pausedRemaining: null,
        phase: 'CREATION'
      };
      const setTimerDataMock = vi.fn();
      const props = createMockProps({ timerData, setTimerData: setTimerDataMock });
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.resetTimer();
      });

      expect(setTimerDataMock).toHaveBeenCalledWith(null);
    });

    it('should return early if boardId is null', async () => {
      const timerData = {
        duration: 300,
        startedAt: Date.now(),
        isRunning: true,
        pausedRemaining: null,
        phase: 'CREATION'
      };
      const props = createMockProps({ boardId: null, timerData });
      const setTimerDataMock = vi.fn();
      props.setTimerData = setTimerDataMock;
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.resetTimer();
      });

      expect(remove).not.toHaveBeenCalled();
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('should return early if user is null', async () => {
      const timerData = {
        duration: 300,
        startedAt: Date.now(),
        isRunning: true,
        pausedRemaining: null,
        phase: 'CREATION'
      };
      const props = createMockProps({ user: null, timerData });
      const setTimerDataMock = vi.fn();
      props.setTimerData = setTimerDataMock;
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.resetTimer();
      });

      expect(remove).not.toHaveBeenCalled();
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('should handle Firebase remove() errors', async () => {
      const timerData = {
        duration: 300,
        startedAt: Date.now(),
        isRunning: true,
        pausedRemaining: null,
        phase: 'CREATION'
      };
      vi.mocked(remove).mockRejectedValueOnce(new Error('Firebase error'));
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const props = createMockProps({ timerData });
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.resetTimer();
      });

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error resetting timer:', expect.any(Error));
      consoleErrorSpy.mockRestore();
    });
  });

  describe('restartTimer', () => {
    it('should restart timer preserving original duration', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 100,
        phase: 'CREATION'
      };
      const props = createMockProps({ timerData });
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.restartTimer();
      });

      const callArgs = startExclusiveTimer.mock.calls[0][2];
      expect(callArgs.duration).toBe(300); // Original duration, not pausedRemaining
      expect(callArgs.isRunning).toBe(true);
      expect(callArgs.pausedRemaining).toBe(null);
      expect(typeof callArgs.startedAt).toBe('number');
    });

    it('should leave timerData to the board listener', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 100,
        phase: 'CREATION'
      };
      const setTimerDataMock = vi.fn();
      const props = createMockProps({ timerData, setTimerData: setTimerDataMock });
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.restartTimer();
      });

      expect(startExclusiveTimer).toHaveBeenCalledTimes(1);
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('should include workflowPhase in restarted timer', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 100,
        phase: 'CREATION'
      };
      const props = createMockProps({ timerData, workflowPhase: 'INTERACTIONS' });
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.restartTimer();
      });

      const callArgs = startExclusiveTimer.mock.calls[0][2];
      expect(callArgs.phase).toBe('INTERACTIONS');
    });

    it('should use Date.now() for new startedAt', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 100,
        phase: 'CREATION'
      };
      const props = createMockProps({ timerData });
      const { result } = renderHook(() => useTimer(props));
      const beforeTime = Date.now();

      await act(async () => {
        result.current.restartTimer();
      });

      const callArgs = startExclusiveTimer.mock.calls[0][2];
      expect(callArgs.startedAt).toBeGreaterThanOrEqual(beforeTime);
      expect(callArgs.startedAt).toBeLessThanOrEqual(Date.now());
    });

    it('should return early if timerData is null', async () => {
      const props = createMockProps({ timerData: null });
      const setTimerDataMock = vi.fn();
      props.setTimerData = setTimerDataMock;
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.restartTimer();
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('should return early if boardId is null', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 100,
        phase: 'CREATION'
      };
      const props = createMockProps({ boardId: null, timerData });
      const setTimerDataMock = vi.fn();
      props.setTimerData = setTimerDataMock;
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.restartTimer();
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('should return early if user is null', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 100,
        phase: 'CREATION'
      };
      const props = createMockProps({ user: null, timerData });
      const setTimerDataMock = vi.fn();
      props.setTimerData = setTimerDataMock;
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.restartTimer();
      });

      expect(startExclusiveTimer).not.toHaveBeenCalled();
      expect(setTimerDataMock).not.toHaveBeenCalled();
    });

    it('should handle Firebase set() errors', async () => {
      const timerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 100,
        phase: 'CREATION'
      };
      vi.mocked(startExclusiveTimer).mockRejectedValueOnce(new Error('Firebase error'));
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const props = createMockProps({ timerData });
      const { result } = renderHook(() => useTimer(props));

      await act(async () => {
        result.current.restartTimer();
      });

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error restarting timer:', expect.any(Error));
      consoleErrorSpy.mockRestore();
    });
  });

  describe('superseding pending starts', () => {
    it('marks pending starts superseded before pausing or resetting', async () => {
      const timerData = { duration: 300, startedAt: Date.now(), isRunning: true, pausedRemaining: null };
      const { result } = renderHook(() => useTimer(createMockProps({ timerData })));

      await act(async () => {
        result.current.pauseTimer();
      });
      expect(supersedeTimerStarts).toHaveBeenCalledWith('board-123');
      expect(supersedeTimerStarts.mock.invocationCallOrder[0]).toBeLessThan(runTransaction.mock.invocationCallOrder[0]);

      await act(async () => {
        result.current.resetTimer();
      });
      expect(supersedeTimerStarts).toHaveBeenCalledTimes(2);
      expect(supersedeTimerStarts.mock.invocationCallOrder[1]).toBeLessThan(remove.mock.invocationCallOrder[0]);
    });
  });

  describe('hook return value', () => {
    it('should return all 5 timer operations', () => {
      const { result } = renderHook(() => useTimer(mockProps));

      expect(result.current).toHaveProperty('startTimer');
      expect(result.current).toHaveProperty('pauseTimer');
      expect(result.current).toHaveProperty('resumeTimer');
      expect(result.current).toHaveProperty('resetTimer');
      expect(result.current).toHaveProperty('restartTimer');
    });

    it('should return all operations as functions', () => {
      const { result } = renderHook(() => useTimer(mockProps));

      expect(typeof result.current.startTimer).toBe('function');
      expect(typeof result.current.pauseTimer).toBe('function');
      expect(typeof result.current.resumeTimer).toBe('function');
      expect(typeof result.current.resetTimer).toBe('function');
      expect(typeof result.current.restartTimer).toBe('function');
    });

    it('should return stable function references', () => {
      const { result, rerender } = renderHook(() => useTimer(mockProps));
      const firstStartTimer = result.current.startTimer;
      const firstPauseTimer = result.current.pauseTimer;

      rerender();

      expect(result.current.startTimer).toBe(firstStartTimer);
      expect(result.current.pauseTimer).toBe(firstPauseTimer);
    });
  });

  describe('timer operations integration', () => {
    it('should support full timer lifecycle: start -> pause -> resume -> restart -> reset', async () => {
      const setTimerDataMock = vi.fn();
      let props = createMockProps({ setTimerData: setTimerDataMock, timerData: null });
      const { result, rerender } = renderHook(() => useTimer(props));

      // Start timer
      await act(async () => {
        result.current.startTimer(300);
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
      props = createMockProps({ setTimerData: setTimerDataMock, timerData });
      rerender();

      vi.clearAllMocks();
      serverTimer = timerData;
      await act(async () => {
        result.current.pauseTimer();
      });
      expect(runTransaction).toHaveBeenCalledTimes(1);
      expect(serverTimer.isRunning).toBe(false);

      // Resume timer
      const pausedTimerData = {
        duration: 300,
        startedAt: null,
        isRunning: false,
        pausedRemaining: 150,
        phase: 'CREATION'
      };
      props = createMockProps({ setTimerData: setTimerDataMock, timerData: pausedTimerData });
      rerender();

      vi.clearAllMocks();
      await act(async () => {
        result.current.resumeTimer();
      });
      expect(startExclusiveTimer).toHaveBeenCalledTimes(1);

      // Restart timer
      vi.clearAllMocks();
      await act(async () => {
        result.current.restartTimer();
      });
      expect(startExclusiveTimer).toHaveBeenCalledTimes(1);

      // Reset timer
      vi.clearAllMocks();
      await act(async () => {
        result.current.resetTimer();
      });
      expect(remove).toHaveBeenCalledTimes(1);
    });
  });

  describe('error notifications', () => {
    const running = { duration: 300, startedAt: Date.now(), isRunning: true, pausedRemaining: null };
    const paused = { duration: 300, startedAt: null, isRunning: false, pausedRemaining: 120 };
    const cases = [
      ['startTimer', startExclusiveTimer, null, (r) => r.startTimer(300), "Couldn't start the timer"],
      ['pauseTimer', runTransaction, running, (r) => r.pauseTimer(), "Couldn't update the timer"],
      ['resumeTimer', startExclusiveTimer, paused, (r) => r.resumeTimer(), "Couldn't update the timer"],
      ['resetTimer', remove, running, (r) => r.resetTimer(), "Couldn't update the timer"],
      ['restartTimer', startExclusiveTimer, running, (r) => r.restartTimer(), "Couldn't update the timer"]
    ];

    it.each(cases)('%s shows a toast when the write fails', async (_name, writeFn, timerData, run, message) => {
      vi.mocked(writeFn).mockRejectedValueOnce(new Error('Firebase error'));
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const showNotification = vi.fn();
      const { result } = renderHook(() => useTimer(createMockProps({ timerData, showNotification })));

      await act(async () => {
        run(result.current);
      });

      expect(showNotification).toHaveBeenCalledWith(message);
      consoleErrorSpy.mockRestore();
    });

    it.each(cases)('%s shows no toast when the write succeeds', async (_name, _writeFn, timerData, run) => {
      const showNotification = vi.fn();
      const { result } = renderHook(() => useTimer(createMockProps({ timerData, showNotification })));

      await act(async () => {
        run(result.current);
      });

      expect(showNotification).not.toHaveBeenCalled();
    });
  });
});
