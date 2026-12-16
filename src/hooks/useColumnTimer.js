import { ref, remove } from 'firebase/database';
import { useCallback } from 'react';
import { patchExistingNode } from '../utils/cardEdit';
import { database } from '../utils/firebase';

/**
 * Hook for per-column timer functionality (countdown timer synced via Firebase).
 *
 * Provides start, pause, resume, reset, and restart operations scoped to a column.
 * Timer state is stored in Firebase at boards/{boardId}/columns/{columnId}/timer
 * and read by the main onValue listener in BoardContext (automatically available
 * in columns[columnId].timer). Timer and default writes patch the existing column node, so a
 * stale write on a column someone else deleted fails instead of recreating it as a ghost column.
 *
 * @param {Object} params
 * @param {string|null} params.boardId - Current board ID
 * @param {Object|null} params.user - Current Firebase user
 * @param {string|null} params.workflowPhase - Current workflow phase (tags timer)
 * @param {Function} [params.showNotification] - Shows an error toast when a timer write fails
 * @returns {Object} Column timer operations (each takes columnId + optional data)
 */
export const useColumnTimer = ({ boardId, user, workflowPhase, columns, showNotification }) => {
  const clearOtherTimers = useCallback((activeColumnId) => {
    if (!boardId) return;
    // Clear global timer (mutual exclusion)
    const globalTimerRef = ref(database, `boards/${boardId}/timer`);
    remove(globalTimerRef).catch(() => {});
    // Clear other column timers
    if (columns) {
      Object.keys(columns).forEach((colId) => {
        if (colId !== activeColumnId && columns[colId]?.timer) {
          const timerRef = ref(database, `boards/${boardId}/columns/${colId}/timer`);
          remove(timerRef).catch(() => {});
        }
      });
    }
  }, [boardId, columns]);

  const startColumnTimer = useCallback((columnId, duration) => {
    if (!boardId || !user || !columnId) return;
    const timerObj = {
      duration, // total seconds
      originalDuration: duration, // preserved for restart
      startedAt: Date.now(),
      isRunning: true,
      pausedRemaining: null,
      phase: workflowPhase
    };
    patchExistingNode(`boards/${boardId}/columns/${columnId}`, { timer: timerObj })
      .then(() => clearOtherTimers(columnId))
      .catch(error => {
        console.error('Error starting column timer:', error);
        showNotification?.("Couldn't start the timer");
      });
  }, [boardId, user, workflowPhase, clearOtherTimers, showNotification]);

  const pauseColumnTimer = useCallback((columnId, timerData) => {
    if (!boardId || !user || !columnId || !timerData) return;
    const elapsed = (Date.now() - timerData.startedAt) / 1000;
    const remaining = Math.max(0, timerData.duration - elapsed);
    const updatedTimer = {
      ...timerData,
      isRunning: false,
      pausedRemaining: remaining,
      startedAt: null
    };
    patchExistingNode(`boards/${boardId}/columns/${columnId}`, { timer: updatedTimer })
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
      startedAt: Date.now(),
      isRunning: true,
      pausedRemaining: null
    };
    patchExistingNode(`boards/${boardId}/columns/${columnId}`, { timer: updatedTimer })
      .then(() => clearOtherTimers(columnId))
      .catch(error => {
        console.error('Error resuming column timer:', error);
        showNotification?.("Couldn't update the timer");
      });
  }, [boardId, user, clearOtherTimers, showNotification]);

  const resetColumnTimer = useCallback((columnId) => {
    if (!boardId || !user || !columnId) return;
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
      startedAt: Date.now(),
      isRunning: true,
      pausedRemaining: null,
      phase: workflowPhase
    };
    patchExistingNode(`boards/${boardId}/columns/${columnId}`, { timer: timerObj })
      .then(() => clearOtherTimers(columnId))
      .catch(error => {
        console.error('Error restarting column timer:', error);
        showNotification?.("Couldn't update the timer");
      });
  }, [boardId, user, workflowPhase, clearOtherTimers, showNotification]);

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
