import { useCallback, useEffect, useState } from 'react';
import { useBoardContext } from '../context/BoardContext';
import { getBoardDocumentTitle } from '../utils/documentTitle';
import { formatTime } from '../utils/formatTime';
import { elapsedSecondsSince } from '../utils/serverTime';

const isRunningTimer = timer => Boolean(timer?.isRunning && timer.startedAt);

// Prefixes the tab title with the running timer's time left (the global timer, else a column timer),
// from board state so it stays while that column is collapsed or a step hides the columns.
// Restores the plain title when the timer stops or the board unmounts.
export const useTimerTabTitle = (timerData, columns) => {
  const { boardTitle } = useBoardContext();
  const baseTitle = getBoardDocumentTitle(boardTitle);
  const isGlobal = isRunningTimer(timerData);
  const running = isGlobal
    ? timerData
    : Object.values(columns || {}).map(column => column?.timer).find(isRunningTimer);
  const startedAt = running?.startedAt ?? null;
  const duration = running?.duration ?? 0;
  const [remaining, setRemaining] = useState(0);

  // Rounds like the timer's own display: Timer uses exact elapsed time, ColumnTimer whole seconds.
  const refresh = useCallback(() => {
    if (!startedAt) {
      setRemaining(0);
      return;
    }
    const elapsed = elapsedSecondsSince(startedAt);
    setRemaining(Math.max(0, duration - (isGlobal ? elapsed : Math.floor(elapsed))));
  }, [startedAt, duration, isGlobal]);

  useEffect(() => {
    refresh();
    if (!startedAt) return undefined;
    const id = setInterval(refresh, 1000);
    return () => clearInterval(id);
  }, [startedAt, refresh]);

  const timeLeft = startedAt && remaining > 0 ? formatTime(remaining) : null;

  useEffect(() => {
    if (!timeLeft) return undefined;
    document.title = `${timeLeft} · ${baseTitle}`;
    return () => {
      document.title = baseTitle;
    };
  }, [timeLeft, baseTitle]);
};
