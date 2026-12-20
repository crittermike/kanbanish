import { useEffect } from 'react';
import { useBoardContext } from '../context/BoardContext';
import { getBoardDocumentTitle } from '../utils/documentTitle';
import { formatTime } from '../utils/formatTime';

// Prefixes the tab title with the time left while this timer runs; restores the plain title when it stops or unmounts
export const useTimerTabTitle = (remaining, isRunning) => {
  const { boardTitle } = useBoardContext();
  const baseTitle = getBoardDocumentTitle(boardTitle);
  const timeLeft = isRunning && remaining > 0 ? formatTime(remaining) : null;

  useEffect(() => {
    if (!timeLeft) return undefined;
    document.title = `${timeLeft} · ${baseTitle}`;
    return () => {
      document.title = baseTitle;
    };
  }, [timeLeft, baseTitle]);
};
