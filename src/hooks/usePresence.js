import { ref, onValue, off, set, remove, onDisconnect } from 'firebase/database';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { database } from '../utils/firebase';

// Consider users active if seen within this window (refreshed by a 10-second heartbeat)
const ACTIVE_THRESHOLD_MS = 30000;

/**
 * Hook for user presence tracking and card creation activity.
 *
 * Manages:
 * - Active user count via Firebase presence heartbeats
 * - Display names and colors for each user
 * - Card creation activity indicators (who's typing where)
 * - Cleanup on unmount and page unload
 *
 * @param {Object} params
 * @param {string|null} params.boardId - Current board ID
 * @param {Object|null} params.user - Current Firebase user
 * @param {string} params.displayName - Current user's display name
 * @param {string} params.userColor - Current user's color
 * @param {boolean} [params.enabled=true] - Whether the board exists; no presence is written until it does
 * @returns {Object} Presence state and card creation tracking functions
 */
export const usePresence = ({ boardId, user, displayName, userColor, enabled = true }) => {
  const [activeUsers, setActiveUsers] = useState(0);
  const [presenceData, setPresenceData] = useState({});
  const [cardCreationActivity, setCardCreationActivity] = useState({});

  // Track user presence on the board
  useEffect(() => {
    if (boardId && user && enabled) {
      const presenceRef = ref(database, `boards/${boardId}/presence/${user.uid}`);
      const presenceCountRef = ref(database, `boards/${boardId}/presence`);

      // Firebase's estimate of (server clock - local clock). Writing and checking
      // lastSeen in server-aligned time keeps presence working when people's
      // computer clocks disagree.
      const serverTimeOffsetRef = ref(database, '.info/serverTimeOffset');
      let serverTimeOffset = 0;
      let latestPresence = null;
      const serverNow = () => Date.now() + serverTimeOffset;
      let pendingWrites = 0;
      // Presence is written only once the server has armed this connection's
      // onDisconnect removal, so a drop right after a write can't leave the
      // entry behind. Each (re)connect gets a new generation so a late answer
      // from an earlier connection's registration is ignored.
      let disconnectArmed = false;
      let connectionGeneration = 0;
      let unmounted = false;

      const writePresence = () => {
        if (!disconnectArmed) {
          return;
        }
        pendingWrites++;
        Promise.resolve(set(presenceRef, {
          lastSeen: serverNow(),
          uid: user.uid,
          displayName: displayName || '',
          color: userColor || ''
        }))
          .catch(error => {
            console.error('Error writing presence:', error);
          })
          .finally(() => {
            pendingWrites--;
          });
      };

      const applyPresence = () => {
        if (!latestPresence) {
          setActiveUsers(0);
          setPresenceData({});
          return;
        }
        const now = serverNow();

        // Build presence data map for active users
        const activePresence = {};
        let activeUserCount = 0;
        Object.entries(latestPresence).forEach(([uid, userData]) => {
          if (userData.lastSeen && (now - userData.lastSeen < ACTIVE_THRESHOLD_MS)) {
            activeUserCount++;
            activePresence[uid] = {
              uid,
              displayName: userData.displayName || '',
              color: userData.color || '',
              lastSeen: userData.lastSeen
            };
          }
        });

        setActiveUsers(activeUserCount);
        setPresenceData(activePresence);
      };

      // Listen to all active users
      const handlePresenceChange = snapshot => {
        latestPresence = snapshot.exists() ? snapshot.val() : null;
        // Tabs share one uid, so another tab closing or leaving removes this
        // tab's entry too; put it back right away instead of at the next heartbeat.
        // Skip while a write is pending: a rejected write reverts with an event
        // missing our entry before it settles, and rewriting then would loop.
        if (!latestPresence?.[user.uid] && pendingWrites === 0) {
          writePresence();
        }
        applyPresence();
      };

      onValue(presenceCountRef, handlePresenceChange);

      // Once the offset is known (or changes), rewrite lastSeen and recheck
      // everyone against server-aligned time
      const handleServerTimeOffset = snapshot => {
        const value = snapshot.val();
        const nextOffset = typeof value === 'number' && Number.isFinite(value) ? value : 0;
        if (nextOffset === serverTimeOffset) {
          return;
        }
        serverTimeOffset = nextOffset;
        writePresence();
        applyPresence();
      };

      onValue(serverTimeOffsetRef, handleServerTimeOffset);

      // Let the server remove the entry if this client disconnects without
      // running the cleanup below (tab closed, crash, network lost). The server
      // runs an onDisconnect op only once, so re-arm it on every (re)connect.
      const connectedRef = ref(database, '.info/connected');
      const handleConnected = snapshot => {
        connectionGeneration++;
        disconnectArmed = false;
        if (snapshot.val() !== true) {
          return;
        }
        const generation = connectionGeneration;
        const armed = () => !unmounted && generation === connectionGeneration;
        Promise.resolve(onDisconnect(presenceRef).remove())
          .then(() => {
            if (armed()) {
              disconnectArmed = true;
              writePresence();
            }
          }, error => {
            // Still show this user as present; the entry then ages out of the
            // 30 s window if the client drops instead of being removed
            console.error('Error registering presence disconnect cleanup:', error);
            if (armed()) {
              disconnectArmed = true;
              writePresence();
            }
          });
      };

      onValue(connectedRef, handleConnected);

      // Update presence every 10 seconds while user is active
      const presenceInterval = setInterval(writePresence, 10000);

      // Clean up when user leaves
      return () => {
        unmounted = true;
        disconnectArmed = false;
        off(presenceCountRef, 'value', handlePresenceChange);
        off(serverTimeOffsetRef, 'value', handleServerTimeOffset);
        off(connectedRef, 'value', handleConnected);
        clearInterval(presenceInterval);
        // Remove user from presence when they leave
        remove(presenceRef).catch(error => {
          console.error('Error removing presence:', error);
        });
        // Also remove any card creation activity
        if (user?.uid) {
          const cardCreationRef = ref(database, `boards/${boardId}/cardCreationActivity/${user.uid}`);
          remove(cardCreationRef).catch(error => {
            console.error('Error removing card creation activity:', error);
          });
        }
      };
    }
  }, [boardId, user, displayName, userColor, enabled]);

  // Track users adding cards
  useEffect(() => {
    if (boardId && user) {
      const cardCreationRef = ref(database, `boards/${boardId}/cardCreationActivity`);

      // Listen for changes to card creation activity
      const handleCardCreationChange = snapshot => {
        if (snapshot.exists()) {
          setCardCreationActivity(snapshot.val());
        } else {
          setCardCreationActivity({});
        }
      };

      onValue(cardCreationRef, handleCardCreationChange);

      return () => {
        off(cardCreationRef, 'value', handleCardCreationChange);
      };
    }
  }, [boardId, user]);

  // Hide entries left behind by people who went away without a clean unload:
  // keep an entry only while its user is present or it was just written
  // (covers the moment before the presence snapshot arrives).
  const usersAddingCards = useMemo(() => {
    const now = Date.now();
    return Object.fromEntries(
      Object.entries(cardCreationActivity).filter(([userId, activity]) =>
        presenceData[userId] ||
        (activity?.lastUpdated && now - activity.lastUpdated < ACTIVE_THRESHOLD_MS)
      )
    );
  }, [cardCreationActivity, presenceData]);

  // Cleanup card creation activity on page unload
  useEffect(() => {
    if (boardId && user) {
      const handleBeforeUnload = () => {
        // Remove card creation activity when user leaves the page
        const cardCreationRef = ref(database, `boards/${boardId}/cardCreationActivity/${user.uid}`);
        remove(cardCreationRef).catch(error => {
          console.error('Error removing card creation activity:', error);
        });
      };

      window.addEventListener('beforeunload', handleBeforeUnload);

      return () => {
        window.removeEventListener('beforeunload', handleBeforeUnload);
      };
    }
  }, [boardId, user]);

  // Start tracking card creation activity for current user
  const startCardCreation = useCallback((columnId) => {
    if (!boardId || !user) {
      return;
    }

    const activityRef = ref(database, `boards/${boardId}/cardCreationActivity/${user.uid}`);
    // Let the server remove the entry if this client disconnects without cleaning up
    onDisconnect(activityRef).remove().catch(error => {
      console.error('Error registering card creation disconnect cleanup:', error);
    });
    set(activityRef, {
      columnId,
      lastUpdated: Date.now(),
      uid: user.uid,
      displayName: displayName || '',
      color: userColor || ''
    }).catch(error => {
      console.error('Error starting card creation tracking:', error);
    });
  }, [boardId, user, displayName, userColor]);

  // Stop tracking card creation activity for current user
  const stopCardCreation = useCallback(() => {
    if (!boardId || !user) {
      return;
    }

    const activityRef = ref(database, `boards/${boardId}/cardCreationActivity/${user.uid}`);
    remove(activityRef).catch(error => {
      console.error('Error stopping card creation tracking:', error);
    });
  }, [boardId, user]);

  // Get users currently adding cards for a specific column
  const getUsersAddingCardsInColumn = useCallback((columnId) => {
    return Object.entries(usersAddingCards)
      .filter(([_userId, activity]) => activity.columnId === columnId)
      .map(([userId, activity]) => ({ userId, ...activity }));
  }, [usersAddingCards]);

  // Get all users currently adding cards (across all columns)
  const getAllUsersAddingCards = useCallback(() => {
    return Object.entries(usersAddingCards)
      .map(([userId, activity]) => ({ userId, ...activity }));
  }, [usersAddingCards]);

  return {
    activeUsers,
    presenceData,
    usersAddingCards,
    startCardCreation,
    stopCardCreation,
    getUsersAddingCardsInColumn,
    getAllUsersAddingCards
  };
};
