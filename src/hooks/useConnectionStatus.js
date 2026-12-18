import { ref, onValue } from 'firebase/database';
import { useEffect, useRef, useState } from 'react';
import { database } from '../utils/firebase';

// How long the app may stay disconnected at startup, before ever connecting,
// before it is treated as offline.
export const INITIAL_CONNECTION_GRACE_MS = 5000;

/**
 * Hook that monitors Firebase Realtime Database connection state.
 *
 * Uses the special `.info/connected` path that Firebase provides.
 * Returns `true` when connected, `false` when disconnected.
 * Starts as `true` and ignores the initial `false` from Firebase's
 * `.info/connected` handshake to avoid flashing the offline banner on load.
 * If no connection is made within `INITIAL_CONNECTION_GRACE_MS`, it reports
 * offline until the first connection arrives.
 *
 * @returns {{ isOnline: boolean }}
 */
export const useConnectionStatus = () => {
  const [isOnline, setIsOnline] = useState(true);
  const hasConnected = useRef(false);

  useEffect(() => {
    const connectedRef = ref(database, '.info/connected');

    let graceTimer = setTimeout(() => {
      graceTimer = null;
      if (!hasConnected.current) {
        setIsOnline(false);
      }
    }, INITIAL_CONNECTION_GRACE_MS);

    const unsubscribe = onValue(connectedRef, (snapshot) => {
      const connected = snapshot.val() === true;

      if (connected) {
        hasConnected.current = true;
        if (graceTimer) {
          clearTimeout(graceTimer);
          graceTimer = null;
        }
        setIsOnline(true);
      } else if (hasConnected.current) {
        // Only show offline right away after a real connection; before that
        // the grace timer decides, so the load handshake doesn't flash the banner
        setIsOnline(false);
      }
    });

    return () => {
      if (graceTimer) {
        clearTimeout(graceTimer);
      }
      unsubscribe();
    };
  }, []);

  return { isOnline };
};
