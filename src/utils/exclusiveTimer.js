import { ref, runTransaction } from 'firebase/database';
import { database } from './firebase';

export const TIMER_TARGET_MISSING_MESSAGE = 'This timer’s column or board no longer exists';

const MAX_CANCELLED_TIMER_RETRIES = 3;

// Bumped by every timer action on a board, so a start cancelled by a later local pause, reset or
// start isn't retried over it
const timerGenerations = new Map();

// Marks pending starts on this board as superseded; call before any other timer write
export const supersedeTimerStarts = boardId => {
  timerGenerations.set(boardId, (timerGenerations.get(boardId) || 0) + 1);
};

// The board's current timer-action generation; a pending action whose generation is no longer
// current was superseded by a later local timer action and must not be retried
export const currentTimerGeneration = boardId => timerGenerations.get(boardId) || 0;

// The latest timer start on each board that hasn't settled yet, so a pause can wait for it
const pendingStarts = new Map();

// Settles (never rejects) once the latest pending timer start on this board settles; undefined
// when none is pending
export const pendingTimerStart = boardId => pendingStarts.get(boardId);

// Sets a running timer and clears every other timer in one transaction on the board node, built
// from current server state, so concurrent global and column timer starts can't interleave their
// cleanups and erase each other: whichever commits last wins and the other is cleared. Pass a
// columnId for a column timer, or null for the global timer. Rejects without writing anything when
// the board or the target column no longer exists, so a stale start never recreates either.
export function startExclusiveTimer(boardId, columnId, timer) {
  const start = runExclusiveStart(boardId, columnId, timer);
  const settled = start.then(() => {}, () => {});
  pendingStarts.set(boardId, settled);
  settled.then(() => {
    if (pendingStarts.get(boardId) === settled) {
      pendingStarts.delete(boardId);
    }
  });
  return start;
}

async function runExclusiveStart(boardId, columnId, timer) {
  supersedeTimerStarts(boardId);
  const generation = currentTimerGeneration(boardId);
  const applyStart = board => {
    if (board === null) {
      // Committing null on a missing board is a no-op; if the server has it, it reruns with it
      return null;
    }
    const columns = board.columns || {};
    if (columnId && !columns[columnId]) {
      return undefined;
    }
    const nextColumns = {};
    Object.entries(columns).forEach(([colId, column]) => {
      if (colId === columnId) {
        nextColumns[colId] = { ...column, timer };
      } else if (column && typeof column === 'object' && 'timer' in column) {
        const { timer: _cleared, ...rest } = column;
        nextColumns[colId] = rest;
      } else {
        nextColumns[colId] = column;
      }
    });
    const next = { ...board };
    if (columnId) {
      delete next.timer;
    } else {
      next.timer = timer;
    }
    if (board.columns !== undefined) {
      next.columns = nextColumns;
    }
    return next;
  };

  // The SDK cancels a pending transaction with Error('set') when this client writes a path inside
  // the board (e.g. a card edit); retry those instead of failing the start, unless the write was a
  // later timer action that supersedes it
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await runTransaction(ref(database, `boards/${boardId}`), applyStart);
      if (!result.committed || !result.snapshot.exists()) {
        throw new Error(TIMER_TARGET_MISSING_MESSAGE);
      }
      return;
    } catch (error) {
      if (error?.message !== 'set' || attempt >= MAX_CANCELLED_TIMER_RETRIES) {
        throw error;
      }
      if (currentTimerGeneration(boardId) !== generation) {
        return; // A later timer action on this client replaced this start; don't replay it
      }
    }
  }
}
