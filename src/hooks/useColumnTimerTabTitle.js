import { useCallback, useEffect, useState } from 'react';
import { elapsedSecondsSince } from '../utils/serverTime';
import { useTimerTabTitle } from './useTimerTabTitle';

// Tab title countdown for the running column timer, from board state, so it stays while
// that column is collapsed or a step hides the columns (ColumnTimer unmounts then).
export const useColumnTimerTabTitle = (columns) => {
  const running = Object.values(columns || {})
    .map(column => column?.timer)
    .find(timer => timer?.isRunning && timer.startedAt);
  const startedAt = running?.startedAt ?? null;
  const duration = running?.duration ?? 0;
  const [remaining, setRemaining] = useState(0);

  const refresh = useCallback(() => {
    setRemaining(startedAt ? Math.max(0, duration - Math.floor(elapsedSecondsSince(startedAt))) : 0);
  }, [startedAt, duration]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useTimerTabTitle(remaining, Boolean(startedAt), refresh);
};
