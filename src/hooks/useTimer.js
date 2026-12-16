import { ref, set, remove } from 'firebase/database';
import { useCallback } from 'react';
import { startExclusiveTimer, supersedeTimerStarts } from '../utils/exclusiveTimer';
import { database } from '../utils/firebase';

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
    supersedeTimerStarts(boardId);
    const timerRef = ref(database, `boards/${boardId}/timer`);
    const elapsed = (Date.now() - timerData.startedAt) / 1000;
    const remaining = Math.max(0, timerData.duration - elapsed);
    const updatedTimer = {
      ...timerData,
      isRunning: false,
      pausedRemaining: remaining,
      startedAt: null
    };
    set(timerRef, updatedTimer)
      .then(() => {
        setTimerData(updatedTimer);
      })
      .catch(error => {
        console.error('Error pausing timer:', error);
        showNotification?.("Couldn't update the timer");
      });
  }, [boardId, user, timerData, setTimerData, showNotification]);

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
