import { ref, remove } from 'firebase/database';
import { useCallback } from 'react';
import { patchExistingNode } from '../utils/cardEdit';
import { startExclusiveTimer, supersedeTimerStarts } from '../utils/exclusiveTimer';
import { database } from '../utils/firebase';
import { serverNow } from '../utils/serverTime';
import { pauseRunningTimer } from '../utils/timerPause';

/**
 * Hook for per-column timer functionality (countdown timer synced via Firebase).
 *
 * Provides start, pause, resume, reset, and restart operations scoped to a column.
 * Timer state is stored in Firebase at boards/{boardId}/columns/{columnId}/timer
 * and read by the main onValue listener in BoardContext (automatically available
 * in columns[columnId].timer). Timer and default writes patch the existing column node, so a
 * stale write on a column someone else deleted fails instead of recreating it as a ghost column.
 * Start, resume and restart go through startExclusiveTimer, which sets this timer and clears the
 * global and other column timers in one board transaction. Pause computes the remaining time from
 * the current server timer in one transaction on the column's timer node, so a stale pause never
 * brings back a timer someone else reset, restarted or cleared by starting another timer.
 *
 * @param {Object} params
 * @param {string|null} params.boardId - Current board ID
 * @param {Object|null} params.user - Current Firebase user
 * @param {string|null} params.workflowPhase - Current workflow phase (tags timer)
 * @param {Function} [params.showNotification] - Shows an error toast when a timer write fails
 * @returns {Object} Column timer operations (each takes columnId + optional data)
 */
export const useColumnTimer = ({ boardId, user, workflowPhase, showNotification }) => {
  const startColumnTimer = useCallback((columnId, duration) => {
    if (!boardId || !user || !columnId) return;
    const timerObj = {
      duration, // total seconds
      originalDuration: duration, // preserved for restart
      startedAt: serverNow(),
      isRunning: true,
      pausedRemaining: null,
      phase: workflowPhase
    };
    startExclusiveTimer(boardId, columnId, timerObj)
      .catch(error => {
        console.error('Error starting column timer:', error);
        showNotification?.("Couldn't start the timer");
      });
  }, [boardId, user, workflowPhase, showNotification]);

  const pauseColumnTimer = useCallback((columnId, timerData) => {
    if (!boardId || !user || !columnId || !timerData) return;
    pauseRunningTimer(boardId, columnId)
      .catch(error => {
        console.error('Error pausing column timer:', error);
        showNotification?.("Couldn't update the timer");
      });
  }, [boardId, user, showNotification]);

  const resumeColumnTimer = useCallback((columnId, timerData) => {
    if (!boardId || !user || !columnId || !timerData || !timerData.pausedRemaining) return;
    const updatedTimer = {
      ...timerData,
      duration: timerData.pausedRemaining,
      originalDuration: timerData.originalDuration || timerData.duration,
      startedAt: serverNow(),
      isRunning: true,
      pausedRemaining: null
    };
    startExclusiveTimer(boardId, columnId, updatedTimer)
      .catch(error => {
        console.error('Error resuming column timer:', error);
        showNotification?.("Couldn't update the timer");
      });
  }, [boardId, user, showNotification]);

  const resetColumnTimer = useCallback((columnId) => {
    if (!boardId || !user || !columnId) return;
    supersedeTimerStarts(boardId);
    const timerRef = ref(database, `boards/${boardId}/columns/${columnId}/timer`);
    remove(timerRef)
      .catch(error => {
        console.error('Error resetting column timer:', error);
        showNotification?.("Couldn't update the timer");
      });
  }, [boardId, user, showNotification]);

  const restartColumnTimer = useCallback((columnId, timerData) => {
    if (!boardId || !user || !columnId || !timerData) return;
    const originalDuration = timerData.originalDuration || timerData.duration;
    const timerObj = {
      duration: originalDuration,
      originalDuration,
      startedAt: serverNow(),
      isRunning: true,
      pausedRemaining: null,
      phase: workflowPhase
    };
    startExclusiveTimer(boardId, columnId, timerObj)
      .catch(error => {
        console.error('Error restarting column timer:', error);
        showNotification?.("Couldn't update the timer");
      });
  }, [boardId, user, workflowPhase, showNotification]);

  const setColumnDefaultTimer = useCallback((columnId, seconds) => {
    if (!boardId || !columnId) return;
    const defaultRef = ref(database, `boards/${boardId}/columns/${columnId}/defaultTimerSeconds`);
    const write = seconds === null || seconds === undefined
      ? remove(defaultRef)
      : patchExistingNode(`boards/${boardId}/columns/${columnId}`, { defaultTimerSeconds: seconds });
    write.catch(error => {
      console.error('Error setting column default timer:', error);
      showNotification?.("Couldn't save the column's default timer");
    });
  }, [boardId, showNotification]);

  return {
    startColumnTimer,
    pauseColumnTimer,
    resumeColumnTimer,
    resetColumnTimer,
    restartColumnTimer,
    setColumnDefaultTimer
  };
};
