import { runTransaction } from 'firebase/database';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import {
  pendingTimerStart,
  startExclusiveTimer,
  supersedeTimerStarts,
  TIMER_TARGET_MISSING_MESSAGE
} from './exclusiveTimer';

vi.mock('./firebase', () => ({
  database: {}
}));

vi.mock('firebase/database', () => ({
  ref: vi.fn((_db, path) => path),
  runTransaction: vi.fn()
}));

// Simulates the server: runs each transaction's update against the current board and commits it
let server;
const useServer = () => {
  vi.mocked(runTransaction).mockImplementation(async (_ref, update) => {
    const next = update(server);
    if (next === undefined) {
      return { committed: false, snapshot: { exists: () => server !== null } };
    }
    server = next;
    return { committed: true, snapshot: { exists: () => next !== null } };
  });
};

const columnTimer = { duration: 60, isRunning: true };
const globalTimer = { duration: 300, isRunning: true };

describe('startExclusiveTimer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    server = {
      title: 'Board',
      timer: { duration: 10, isRunning: true },
      columns: {
        a_one: { title: 'One', cards: { c1: { content: 'hi' } } },
        b_two: { title: 'Two', timer: { duration: 20, isRunning: true } }
      }
    };
    useServer();
  });

  it('sets a column timer and clears the global and other column timers in one transaction', async () => {
    await startExclusiveTimer('board-1', 'a_one', columnTimer);

    expect(runTransaction).toHaveBeenCalledTimes(1);
    expect(runTransaction.mock.calls[0][0]).toBe('boards/board-1');
    expect(server).toEqual({
      title: 'Board',
      columns: {
        a_one: { title: 'One', cards: { c1: { content: 'hi' } }, timer: columnTimer },
        b_two: { title: 'Two' }
      }
    });
  });

  it('sets the global timer and clears every column timer', async () => {
    await startExclusiveTimer('board-1', null, globalTimer);

    expect(server.timer).toEqual(globalTimer);
    expect(server.columns.b_two).toEqual({ title: 'Two' });
    expect(server.columns.a_one.timer).toBeUndefined();
  });

  it('leaves only the later timer when a global and a column start race', async () => {
    await Promise.all([
      startExclusiveTimer('board-1', 'a_one', columnTimer),
      startExclusiveTimer('board-1', null, globalTimer)
    ]);

    expect(server.timer).toEqual(globalTimer);
    expect(Object.values(server.columns).some(column => column.timer)).toBe(false);

    await startExclusiveTimer('board-1', 'b_two', columnTimer);

    expect(server.timer).toBeUndefined();
    expect(server.columns.b_two.timer).toEqual(columnTimer);
    expect(server.columns.a_one.timer).toBeUndefined();
  });

  it('rejects without writing when the column no longer exists', async () => {
    const before = server;

    await expect(startExclusiveTimer('board-1', 'z_gone', columnTimer)).rejects.toThrow(TIMER_TARGET_MISSING_MESSAGE);
    expect(server).toBe(before);
  });

  it('rejects without recreating a deleted board', async () => {
    server = null;

    await expect(startExclusiveTimer('board-1', null, globalTimer)).rejects.toThrow(TIMER_TARGET_MISSING_MESSAGE);
    expect(server).toBeNull();
  });

  it('retries a transaction the SDK cancels for an overlapping local write', async () => {
    vi.mocked(runTransaction).mockRejectedValueOnce(new Error('set'));

    await startExclusiveTimer('board-1', null, globalTimer);

    expect(runTransaction).toHaveBeenCalledTimes(2);
    expect(server.timer).toEqual(globalTimer);
  });

  it('does not replay a start cancelled by a later timer action on this client', async () => {
    let cancel;
    vi.mocked(runTransaction).mockImplementationOnce(() => new Promise((_resolve, reject) => {
      cancel = reject;
    }));

    const start = startExclusiveTimer('board-1', null, globalTimer);
    supersedeTimerStarts('board-1'); // e.g. a pause or reset, whose write cancels the pending start
    cancel(new Error('set'));
    await start;

    expect(runTransaction).toHaveBeenCalledTimes(1);
    expect(server.timer).toEqual({ duration: 10, isRunning: true });
  });

  it('still retries when a timer action on another board happened meanwhile', async () => {
    let cancel;
    vi.mocked(runTransaction).mockImplementationOnce(() => new Promise((_resolve, reject) => {
      cancel = reject;
    }));

    const start = startExclusiveTimer('board-1', null, globalTimer);
    supersedeTimerStarts('board-2');
    cancel(new Error('set'));
    await start;

    expect(runTransaction).toHaveBeenCalledTimes(2);
    expect(server.timer).toEqual(globalTimer);
  });

  it('rejects on other errors without retrying', async () => {
    vi.mocked(runTransaction).mockRejectedValueOnce(new Error('permission_denied'));

    await expect(startExclusiveTimer('board-1', null, globalTimer)).rejects.toThrow('permission_denied');
    expect(runTransaction).toHaveBeenCalledTimes(1);
  });

  it('exposes a pending start until it settles, even when it fails', async () => {
    let fail;
    vi.mocked(runTransaction).mockImplementationOnce(() => new Promise((_resolve, reject) => {
      fail = reject;
    }));
    const start = startExclusiveTimer('board-pending', null, globalTimer);
    const pending = pendingTimerStart('board-pending');
    expect(pending).toBeInstanceOf(Promise);

    fail(new Error('Firebase error'));
    await expect(start).rejects.toThrow('Firebase error');
    await expect(pending).resolves.toBeUndefined();
    expect(pendingTimerStart('board-pending')).toBeUndefined();
  });
});
