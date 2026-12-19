import { ref, runTransaction } from 'firebase/database';
import {
  currentTimerGeneration,
  pendingTimerStart,
  supersedeTimerStarts
} from './exclusiveTimer';
import { database } from './firebase';
import { elapsedSecondsSince, serverNow } from './serverTime';

const MAX_CANCELLED_PAUSE_RETRIES = 3;

// Pauses the running global timer (columnId null) or a column's timer from its current server
// value, as of when the pause was requested. Writes nothing when the timer is gone (reset, cleared
// by another timer's start, or its column or board deleted), so it never recreates a missing
// column; commits an already-paused timer unchanged, so Firebase checks it against the server
// timer. Waits for a pending start on this board first, so a Start then Pause (e.g. offline) saves
// the new timer paused rather than pausing the old one; is dropped if a later timer action here
// supersedes it meanwhile. Then supersedes pending pauses on this board, and is not retried once a
// later action supersedes it.
export async function pauseRunningTimer(boardId, columnId) {
  // Taken now, so waiting for a pending start or a retry doesn't eat into the remaining time
  const pausedAt = serverNow();
  const pendingStart = pendingTimerStart(boardId);
  if (pendingStart) {
    const requested = currentTimerGeneration(boardId);
    await pendingStart;
    if (currentTimerGeneration(boardId) !== requested) {
      return;
    }
  }
  supersedeTimerStarts(boardId);
  const generation = currentTimerGeneration(boardId);
  const timerRef = ref(database, columnId
    ? `boards/${boardId}/columns/${columnId}/timer`
    : `boards/${boardId}/timer`);
  const applyPause = timer => {
    if (timer === null) {
      // Committing null on a missing timer is a no-op; if the server has one, it reruns with it
      return null;
    }
    if (!timer.isRunning || typeof timer.startedAt !== 'number') {
      // Already paused here: commit it unchanged rather than abort, since the SDK runs this on the
      // local cache first and an abort there never reaches a server timer someone restarted
      return timer;
    }
    const duration = timer.duration || 0;
    const elapsed = elapsedSecondsSince(timer.startedAt, pausedAt);
    return {
      ...timer,
      isRunning: false,
      pausedRemaining: Math.max(0, duration - elapsed),
      startedAt: null
    };
  };
  // The SDK cancels a pending transaction with Error('set') when this client writes the timer path
  // or an ancestor; retry those, which then see the current timer, unless a later timer action here
  // (a reset, start or pause) superseded this pause
  for (let attempt = 0; ; attempt++) {
    try {
      await runTransaction(timerRef, applyPause);
      return;
    } catch (error) {
      if (error?.message !== 'set' || attempt >= MAX_CANCELLED_PAUSE_RETRIES) {
        throw error;
      }
      if (currentTimerGeneration(boardId) !== generation) {
        return;
      }
    }
  }
}
