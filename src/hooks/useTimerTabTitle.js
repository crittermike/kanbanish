import { useEffect } from 'react';
import { useBoardContext } from '../context/BoardContext';
import { getBoardDocumentTitle } from '../utils/documentTitle';
import { formatTime } from '../utils/formatTime';

// Prefixes the tab title with the time left while this timer runs; restores the plain title when it stops or unmounts.
// `refresh` recomputes `remaining` once a second too, since animation frames pause while the tab is in the background.
export const useTimerTabTitle = (remaining, isRunning, refresh) => {
  const { boardTitle } = useBoardContext();
  const baseTitle = getBoardDocumentTitle(boardTitle);
  const timeLeft = isRunning && remaining > 0 ? formatTime(remaining) : null;

  useEffect(() => {
    if (!isRunning || !refresh) return undefined;
    const id = setInterval(refresh, 1000);
    return () => clearInterval(id);
  }, [isRunning, refresh]);

  useEffect(() => {
    if (!timeLeft) return undefined;
    document.title = `${timeLeft} · ${baseTitle}`;
    return () => {
      document.title = baseTitle;
    };
  }, [timeLeft, baseTitle]);
};
