import { ref, remove, runTransaction } from 'firebase/database';
import { useCallback } from 'react';
import {
  currentTimerGeneration,
  pendingTimerStart,
  startExclusiveTimer,
  supersedeTimerStarts
} from '../utils/exclusiveTimer';
import { database } from '../utils/firebase';

const MAX_CANCELLED_PAUSE_RETRIES = 3;

// Pauses the running global timer from its current server value, as of when the pause was requested.
// Writes nothing when the timer is gone (reset by someone else, or the board was deleted); commits an
// already-paused timer unchanged, so Firebase checks it against the server timer. Waits for a pending
// start on this board first, so a Start then Pause (e.g. offline) saves the new timer paused rather
// than pausing the old one; is dropped if a later timer action here supersedes it meanwhile.
// Then supersedes pending pauses on this board, and is not retried once a later action supersedes it.
async function pauseRunningTimer(boardId) {
  // Taken now, so waiting for a pending start or a retry doesn't eat into the remaining time
  const pausedAt = Date.now();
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
  const timerRef = ref(database, `boards/${boardId}/timer`);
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
    const elapsed = Math.max(0, (pausedAt - timer.startedAt) / 1000);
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

/**
 * Hook for timer functionality (countdown timer synced via Firebase).
 *
 * Provides start, pause, resume, reset, and restart operations.
 * Timer state is stored in Firebase at boards/{boardId}/timer and
 * read by the main onValue listener in BoardContext.
 *
 * Start, resume and restart go through startExclusiveTimer, which sets the
 * global timer and clears every column timer in one board transaction. Their
 * result reaches timerData through the board listener, not a completion
 * handler, which could restore a timer another start already cleared.
 *
 * Pause computes the remaining time from the current server timer in one transaction on the timer
 * node, so a stale pause never brings back a timer someone else reset or restarted.
 *
 * @param {Object} params
 * @param {string|null} params.boardId - Current board ID
 * @param {Object|null} params.user - Current Firebase user
 * @param {Object|null} params.timerData - Current timer state from Firebase
 * @param {Function} params.setTimerData - Setter for timer state
 * @param {string|null} params.workflowPhase - Current workflow phase (tags timer)
 * @param {Function} [params.showNotification] - Shows an error toast when a timer write fails
 * @returns {Object} Timer operations
 */
export const useTimer = ({ boardId, user, timerData, setTimerData, workflowPhase, showNotification }) => {
  const startTimer = useCallback((duration) => {
    if (!boardId || !user) return;
    const timerObj = {
      duration, // total seconds
      startedAt: Date.now(),
      isRunning: true,
      pausedRemaining: null,
      phase: workflowPhase
    };
    startExclusiveTimer(boardId, null, timerObj)
      .catch(error => {
        console.error('Error starting timer:', error);
        showNotification?.("Couldn't start the timer");
      });
  }, [boardId, user, workflowPhase, showNotification]);

  const pauseTimer = useCallback(() => {
    if (!boardId || !user || !timerData) return;
    pauseRunningTimer(boardId)
      .catch(error => {
        console.error('Error pausing timer:', error);
        showNotification?.("Couldn't update the timer");
      });
  }, [boardId, user, timerData, showNotification]);

  const resumeTimer = useCallback(() => {
    if (!boardId || !user || !timerData || !timerData.pausedRemaining) return;
    const updatedTimer = {
      ...timerData,
      duration: timerData.pausedRemaining,
      startedAt: Date.now(),
      isRunning: true,
      pausedRemaining: null
    };
    startExclusiveTimer(boardId, null, updatedTimer)
      .catch(error => {
        console.error('Error resuming timer:', error);
        showNotification?.("Couldn't update the timer");
      });
  }, [boardId, user, timerData, showNotification]);

  const resetTimer = useCallback(() => {
    if (!boardId || !user) return;
    supersedeTimerStarts(boardId);
    const timerRef = ref(database, `boards/${boardId}/timer`);
    remove(timerRef)
      .then(() => {
        setTimerData(null);
      })
      .catch(error => {
        console.error('Error resetting timer:', error);
        showNotification?.("Couldn't update the timer");
      });
  }, [boardId, user, setTimerData, showNotification]);

  const restartTimer = useCallback(() => {
    if (!boardId || !user || !timerData) return;
    const timerObj = {
      duration: timerData.duration,
      startedAt: Date.now(),
      isRunning: true,
      pausedRemaining: null,
      phase: workflowPhase
    };
    startExclusiveTimer(boardId, null, timerObj)
      .catch(error => {
        console.error('Error restarting timer:', error);
        showNotification?.("Couldn't update the timer");
      });
  }, [boardId, user, timerData, workflowPhase, showNotification]);

  return { startTimer, pauseTimer, resumeTimer, resetTimer, restartTimer };
};
