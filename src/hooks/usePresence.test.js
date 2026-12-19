import { renderHook, act } from '@testing-library/react';
import { ref, set, remove, onValue, off, onDisconnect } from 'firebase/database';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { usePresence } from './usePresence';

vi.mock('../utils/firebase', () => ({
  database: {}
}));

const mockRefFor = path => {
  if (path === '.info/serverTimeOffset') {
    return 'offset-ref';
  }
  return path === '.info/connected' ? 'connected-ref' : 'mock-ref';
};

vi.mock('firebase/database', () => ({
  ref: vi.fn((_db, path) => mockRefFor(path)),
  set: vi.fn(() => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve()),
  onValue: vi.fn(),
  off: vi.fn(),
  onDisconnect: vi.fn(() => ({ remove: vi.fn(() => Promise.resolve()) }))
}));

// Fire `.info/connected` = true and let the onDisconnect registration resolve
const connect = async () => {
  const connectedCall = onValue.mock.calls.findLast(([refArg]) => refArg === 'connected-ref');
  await act(async () => {
    connectedCall[1]({ val: () => true });
  });
};

const createMockProps = (overrides = {}) => ({
  boardId: 'board-123',
  user: { uid: 'user1' },
  ...overrides
});

describe('usePresence', () => {
  let mockProps;

  beforeEach(() => {
    vi.clearAllMocks();
    // Default onValue to not call back (no-op)
    onValue.mockImplementation(() => {});
  });

  describe('startCardCreation', () => {
    it('should call Firebase set with columnId and user data', () => {
      mockProps = createMockProps();
      const { result } = renderHook(() => usePresence(mockProps));

      act(() => {
        result.current.startCardCreation('column-456');
      });

      expect(ref).toHaveBeenCalled();
      expect(set).toHaveBeenCalledWith('mock-ref', expect.objectContaining({
        columnId: 'column-456',
        uid: 'user1'
      }));
    });

    it('should register server-side removal on disconnect', () => {
      mockProps = createMockProps();
      const { result } = renderHook(() => usePresence(mockProps));
      onDisconnect.mockClear();

      act(() => {
        result.current.startCardCreation('column-456');
      });

      expect(onDisconnect).toHaveBeenCalledWith('mock-ref');
      expect(onDisconnect.mock.results[0].value.remove).toHaveBeenCalled();
    });

    it('should do nothing when boardId is null', () => {
      mockProps = createMockProps({ boardId: null });
      const { result } = renderHook(() => usePresence(mockProps));

      // Clear mocks from initial render
      set.mockClear();

      act(() => {
        result.current.startCardCreation('column-456');
      });

      expect(set).not.toHaveBeenCalled();
    });

    it('should do nothing when user is null', () => {
      mockProps = createMockProps({ user: null });
      const { result } = renderHook(() => usePresence(mockProps));

      // Clear mocks from initial render
      set.mockClear();

      act(() => {
        result.current.startCardCreation('column-456');
      });

      expect(set).not.toHaveBeenCalled();
    });
  });

  describe('stopCardCreation', () => {
    it('should call Firebase remove', () => {
      mockProps = createMockProps();
      const { result } = renderHook(() => usePresence(mockProps));

      // Clear mocks from initial render
      remove.mockClear();

      act(() => {
        result.current.stopCardCreation();
      });

      expect(remove).toHaveBeenCalledWith('mock-ref');
    });

    it('should do nothing when boardId is null', () => {
      mockProps = createMockProps({ boardId: null });
      const { result } = renderHook(() => usePresence(mockProps));

      // Clear mocks from initial render
      remove.mockClear();

      act(() => {
        result.current.stopCardCreation();
      });

      expect(remove).not.toHaveBeenCalled();
    });

    it('should do nothing when user is null', () => {
      mockProps = createMockProps({ user: null });
      const { result } = renderHook(() => usePresence(mockProps));

      // Clear mocks from initial render
      remove.mockClear();

      act(() => {
        result.current.stopCardCreation();
      });

      expect(remove).not.toHaveBeenCalled();
    });
  });

  describe('failed cleanup removals', () => {
    let consoleErrorSpy;

    beforeEach(() => {
      consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
      consoleErrorSpy.mockRestore();
    });

    it('logs rejected presence and activity removals on unmount', async () => {
      const { unmount } = renderHook(() => usePresence(createMockProps()));
      const error = new Error('PERMISSION_DENIED');
      remove.mockClear();
      remove.mockImplementation(() => Promise.reject(error));

      await act(async () => {
        unmount();
      });

      expect(remove).toHaveBeenCalledTimes(2);
      expect(consoleErrorSpy).toHaveBeenCalledWith('Error removing presence:', error);
      expect(consoleErrorSpy).toHaveBeenCalledWith('Error removing card creation activity:', error);
      remove.mockImplementation(() => Promise.resolve());
    });

    it('logs a rejected activity removal on beforeunload', async () => {
      const { unmount } = renderHook(() => usePresence(createMockProps()));
      const error = new Error('offline');
      remove.mockClear();
      remove.mockImplementation(() => Promise.reject(error));

      await act(async () => {
        window.dispatchEvent(new Event('beforeunload'));
      });

      expect(remove).toHaveBeenCalledTimes(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith('Error removing card creation activity:', error);
      remove.mockImplementation(() => Promise.resolve());
      unmount();
    });
  });

  describe('getUsersAddingCardsInColumn', () => {
    it('should filter users by columnId', () => {
      mockProps = createMockProps();

      // Capture the onValue callback for cardCreationActivity and invoke it
      let cardCreationCallback;
      onValue.mockImplementation((refArg, callback) => {
        // The second onValue call is for cardCreationActivity
        cardCreationCallback = callback;
      });

      const { result } = renderHook(() => usePresence(mockProps));

      // Simulate Firebase callback with card creation data
      act(() => {
        cardCreationCallback({
          exists: () => true,
          val: () => ({
            user2: { columnId: 'col-a', uid: 'user2', lastUpdated: Date.now() },
            user3: { columnId: 'col-b', uid: 'user3', lastUpdated: Date.now() },
            user4: { columnId: 'col-a', uid: 'user4', lastUpdated: Date.now() }
          })
        });
      });

      const usersInColA = result.current.getUsersAddingCardsInColumn('col-a');
      expect(usersInColA).toHaveLength(2);
      expect(usersInColA.map(u => u.userId)).toEqual(['user2', 'user4']);
    });

    it('should return empty array when no users are adding cards', () => {
      mockProps = createMockProps();
      const { result } = renderHook(() => usePresence(mockProps));

      const users = result.current.getUsersAddingCardsInColumn('col-a');
      expect(users).toEqual([]);
    });
  });

  describe('stale card creation activity', () => {
    it('hides stale entries from users not in presence and keeps active ones', () => {
      mockProps = createMockProps();

      const callbacks = [];
      onValue.mockImplementation((refArg, callback) => {
        if (refArg !== 'offset-ref' && refArg !== 'connected-ref') {
          callbacks.push(callback);
        }
      });

      const { result } = renderHook(() => usePresence(mockProps));
      const [presenceCallback, cardCreationCallback] = callbacks;

      const now = Date.now();
      act(() => {
        presenceCallback({
          exists: () => true,
          val: () => ({
            user1: { lastSeen: now, uid: 'user1' },
            active: { lastSeen: now, uid: 'active' },
            gone: { lastSeen: now - 120000, uid: 'gone' }
          })
        });
        cardCreationCallback({
          exists: () => true,
          val: () => ({
            // Form opened long ago but user still present: still shown
            active: { columnId: 'col-a', uid: 'active', lastUpdated: now - 600000 },
            // Left without a clean unload: hidden
            gone: { columnId: 'col-a', uid: 'gone', lastUpdated: now - 120000 },
            // Never seen in presence and stale: hidden
            ghost: { columnId: 'col-b', uid: 'ghost', lastUpdated: now - 60000 },
            // Just opened, presence not synced yet: shown
            fresh: { columnId: 'col-b', uid: 'fresh', lastUpdated: now }
          })
        });
      });

      expect(result.current.getAllUsersAddingCards().map(u => u.userId)).toEqual(['active', 'fresh']);
      expect(result.current.getUsersAddingCardsInColumn('col-a').map(u => u.userId)).toEqual(['active']);
      expect(Object.keys(result.current.usersAddingCards)).toEqual(['active', 'fresh']);
    });
  });

  describe('getAllUsersAddingCards', () => {
    it('should return all users adding cards', () => {
      mockProps = createMockProps();

      let cardCreationCallback;
      onValue.mockImplementation((refArg, callback) => {
        cardCreationCallback = callback;
      });

      const { result } = renderHook(() => usePresence(mockProps));

      act(() => {
        cardCreationCallback({
          exists: () => true,
          val: () => ({
            user2: { columnId: 'col-a', uid: 'user2', lastUpdated: Date.now() },
            user3: { columnId: 'col-b', uid: 'user3', lastUpdated: Date.now() }
          })
        });
      });

      const allUsers = result.current.getAllUsersAddingCards();
      expect(allUsers).toHaveLength(2);
      expect(allUsers.map(u => u.userId)).toEqual(['user2', 'user3']);
    });

    it('should return empty array when no users are adding cards', () => {
      mockProps = createMockProps();
      const { result } = renderHook(() => usePresence(mockProps));

      const allUsers = result.current.getAllUsersAddingCards();
      expect(allUsers).toEqual([]);
    });
  });

  describe('useEffect cleanup', () => {
    it('should remove presence and card creation activity on unmount', () => {
      mockProps = createMockProps();
      const { unmount } = renderHook(() => usePresence(mockProps));

      // Clear mocks from setup calls
      remove.mockClear();
      off.mockClear();

      unmount();

      // Should call remove for presence ref and card creation activity ref
      expect(remove).toHaveBeenCalled();
      // Should call off to unsubscribe from Firebase listeners
      expect(off).toHaveBeenCalled();
    });

    it('re-registers server-side removal of the presence entry on every (re)connect', async () => {
      const presenceRef = { path: 'presence' };
      ref.mockImplementation((_db, path) => (
        path === 'boards/board-123/presence/user1' ? presenceRef : mockRefFor(path)
      ));

      try {
        const { unmount } = renderHook(() => usePresence(createMockProps()));
        const connectedCall = onValue.mock.calls.find(([refArg]) => refArg === 'connected-ref');
        expect(connectedCall).toBeDefined();
        const handleConnected = connectedCall[1];
        const presenceRegistrations = () => onDisconnect.mock.calls
          .map(([refArg], index) => ({ refArg, index }))
          .filter(({ refArg }) => refArg === presenceRef);

        expect(presenceRegistrations()).toHaveLength(0);

        act(() => {
          handleConnected({ val: () => true });
        });
        expect(presenceRegistrations()).toHaveLength(1);

        act(() => {
          handleConnected({ val: () => false });
        });
        expect(presenceRegistrations()).toHaveLength(1);

        set.mockClear();
        await act(async () => {
          handleConnected({ val: () => true });
        });
        const registrations = presenceRegistrations();
        expect(registrations).toHaveLength(2);
        registrations.forEach(({ index }) => {
          expect(onDisconnect.mock.results[index].value.remove).toHaveBeenCalled();
        });
        expect(set).toHaveBeenCalledWith(presenceRef, expect.objectContaining({ uid: 'user1' }));

        off.mockClear();
        unmount();
        expect(off).toHaveBeenCalledWith('connected-ref', 'value', handleConnected);
      } finally {
        ref.mockImplementation((_db, path) => mockRefFor(path));
      }
    });

    it('rewrites its own entry when another tab with the same uid removes it', async () => {
      const props = createMockProps();
      const { unmount } = renderHook(() => usePresence(props));
      await connect();
      const presenceCall = onValue.mock.calls.find(([refArg]) => refArg === 'mock-ref');
      const handlePresenceChange = presenceCall[1];
      const presenceSnapshot = value => ({ exists: () => value !== null, val: () => value });

      set.mockClear();
      act(() => {
        handlePresenceChange(presenceSnapshot({ user1: { uid: 'user1', lastSeen: Date.now() } }));
      });
      expect(set).not.toHaveBeenCalled();

      act(() => {
        handlePresenceChange(presenceSnapshot({ user2: { uid: 'user2', lastSeen: Date.now() } }));
      });
      expect(set).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledWith('mock-ref', expect.objectContaining({ uid: 'user1' }));
      await act(async () => {});

      set.mockClear();
      act(() => {
        handlePresenceChange(presenceSnapshot(null));
      });
      expect(set).toHaveBeenCalledTimes(1);

      unmount();
    });

    it('does not rewrite its entry from the revert of a write that is still pending', async () => {
      let rejectWrite;
      const props = createMockProps();
      const { unmount } = renderHook(() => usePresence(props));
      const presenceCall = onValue.mock.calls.find(([refArg]) => refArg === 'mock-ref');
      const handlePresenceChange = presenceCall[1];
      const emptySnapshot = { exists: () => false, val: () => null };
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      await connect();

      set.mockClear();
      set.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectWrite = reject; }));
      act(() => {
        handlePresenceChange(emptySnapshot);
      });
      expect(set).toHaveBeenCalledTimes(1);

      act(() => {
        handlePresenceChange(emptySnapshot);
      });
      expect(set).toHaveBeenCalledTimes(1);

      await act(async () => {
        rejectWrite(new Error('permission_denied'));
      });
      act(() => {
        handlePresenceChange(emptySnapshot);
      });
      expect(set).toHaveBeenCalledTimes(2);

      consoleError.mockRestore();
      unmount();
    });

    describe('waiting for the disconnect removal to be registered', () => {
      const deferredRegistration = () => {
        const registration = {};
        const promise = new Promise((resolve, reject) => {
          registration.resolve = resolve;
          registration.reject = reject;
        });
        onDisconnect.mockImplementation(() => ({ remove: vi.fn(() => promise) }));
        return registration;
      };
      const handleConnected = () => onValue.mock.calls.find(([refArg]) => refArg === 'connected-ref')[1];

      afterEach(() => {
        onDisconnect.mockImplementation(() => ({ remove: vi.fn(() => Promise.resolve()) }));
      });

      it('writes presence only after the registration resolves', async () => {
        vi.useFakeTimers();
        try {
          const registration = deferredRegistration();
          const props = createMockProps();
          const { unmount } = renderHook(() => usePresence(props));

          act(() => {
            handleConnected()({ val: () => true });
            vi.advanceTimersByTime(10000);
            onValue.mock.calls.find(([refArg]) => refArg === 'mock-ref')[1]({ exists: () => false, val: () => null });
          });
          expect(onDisconnect).toHaveBeenCalled();
          expect(set).not.toHaveBeenCalled();

          await act(async () => {
            registration.resolve();
          });
          expect(set).toHaveBeenCalledTimes(1);
          expect(set).toHaveBeenCalledWith('mock-ref', expect.objectContaining({ uid: 'user1' }));

          unmount();
        } finally {
          vi.useRealTimers();
        }
      });

      it('logs a failed registration and still writes presence', async () => {
        const registration = deferredRegistration();
        const props = createMockProps();
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { unmount } = renderHook(() => usePresence(props));

        act(() => {
          handleConnected()({ val: () => true });
        });
        await act(async () => {
          registration.reject(new Error('permission_denied'));
        });

        expect(consoleError).toHaveBeenCalledWith('Error registering presence disconnect cleanup:', expect.any(Error));
        expect(set).toHaveBeenCalledTimes(1);

        consoleError.mockRestore();
        unmount();
      });

      it('ignores a registration that resolves after the connection dropped', async () => {
        vi.useFakeTimers();
        try {
          const registration = deferredRegistration();
          const props = createMockProps();
          const { unmount } = renderHook(() => usePresence(props));

          act(() => {
            handleConnected()({ val: () => true });
            handleConnected()({ val: () => false });
          });
          await act(async () => {
            registration.resolve();
          });
          act(() => {
            vi.advanceTimersByTime(10000);
          });
          expect(set).not.toHaveBeenCalled();

          unmount();
        } finally {
          vi.useRealTimers();
        }
      });
    });

    it('does not register presence disconnect cleanup until the board is ready', () => {
      renderHook(() => usePresence(createMockProps({ enabled: false })));

      expect(onDisconnect).not.toHaveBeenCalled();
    });

    it('removes the presence and card creation value listeners on unmount', () => {
      mockProps = createMockProps();
      onValue.mockClear();
      const { unmount } = renderHook(() => usePresence(mockProps));
      const boardListeners = onValue.mock.calls
        .filter(([refArg]) => refArg === 'mock-ref')
        .map(([, callback]) => callback);
      expect(boardListeners).toHaveLength(2);

      off.mockClear();
      unmount();

      boardListeners.forEach(callback => {
        expect(off).toHaveBeenCalledWith('mock-ref', 'value', callback);
      });
    });

    it('should not set up presence listeners when boardId is null', () => {
      mockProps = createMockProps({ boardId: null });

      // Clear any previous calls
      set.mockClear();
      onValue.mockClear();

      renderHook(() => usePresence(mockProps));

      // onValue should not have been called since boardId is null
      expect(onValue).not.toHaveBeenCalled();
      // set should not have been called for presence
      expect(set).not.toHaveBeenCalled();
    });

    it('should not set up presence listeners when user is null', () => {
      mockProps = createMockProps({ user: null });

      // Clear any previous calls
      set.mockClear();
      onValue.mockClear();

      renderHook(() => usePresence(mockProps));

      expect(onValue).not.toHaveBeenCalled();
      expect(set).not.toHaveBeenCalled();
    });
  });

  describe('activeUsers', () => {
    it('should update activeUsers when presence data changes', () => {
      mockProps = createMockProps();

      let presenceCallback;
      onValue.mockImplementation((refArg, callback) => {
        // First onValue call is for presence
        if (!presenceCallback) {
          presenceCallback = callback;
        }
      });

      const { result } = renderHook(() => usePresence(mockProps));

      act(() => {
        presenceCallback({
          exists: () => true,
          val: () => ({
            user1: { lastSeen: Date.now(), uid: 'user1' },
            user2: { lastSeen: Date.now(), uid: 'user2' },
            user3: { lastSeen: Date.now(), uid: 'user3' }
          })
        });
      });

      expect(result.current.activeUsers).toBe(3);
    });

    it('should set activeUsers to 0 when no presence data exists', () => {
      mockProps = createMockProps();

      let presenceCallback;
      onValue.mockImplementation((refArg, callback) => {
        if (!presenceCallback) {
          presenceCallback = callback;
        }
      });

      const { result } = renderHook(() => usePresence(mockProps));

      act(() => {
        presenceCallback({
          exists: () => false,
          val: () => null
        });
      });

      expect(result.current.activeUsers).toBe(0);
    });

    it('should not count users with stale lastSeen timestamps', () => {
      mockProps = createMockProps();

      let presenceCallback;
      onValue.mockImplementation((refArg, callback) => {
        if (!presenceCallback) {
          presenceCallback = callback;
        }
      });

      const { result } = renderHook(() => usePresence(mockProps));

      const now = Date.now();
      act(() => {
        presenceCallback({
          exists: () => true,
          val: () => ({
            user1: { lastSeen: now, uid: 'user1' },
            user2: { lastSeen: now - 60000, uid: 'user2' } // 60 seconds ago, stale
          })
        });
      });

      expect(result.current.activeUsers).toBe(1);
    });
  });

  describe('clock skew', () => {
    const renderWithCallbacks = () => {
      const callbacks = {};
      onValue.mockImplementation((refArg, callback) => {
        if (refArg === 'offset-ref') {
          callbacks.offset = callback;
        } else if (!callbacks.presence) {
          callbacks.presence = callback;
        }
      });
      const props = createMockProps();
      const hook = renderHook(() => usePresence(props));
      return { ...hook, callbacks };
    };

    const presenceSnapshot = data => ({ exists: () => true, val: () => data });
    const offsetSnapshot = value => ({ val: () => value });

    it('writes lastSeen in server-aligned time when the local clock is behind', async () => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(1_000_000);
        const { callbacks } = renderWithCallbacks();
        await connect();
        set.mockClear();

        // Local clock is 2 minutes behind the server
        act(() => {
          callbacks.offset(offsetSnapshot(120000));
        });
        expect(set).toHaveBeenLastCalledWith('mock-ref', expect.objectContaining({ lastSeen: 1_120_000 }));

        act(() => {
          vi.advanceTimersByTime(10000);
        });
        expect(set).toHaveBeenLastCalledWith('mock-ref', expect.objectContaining({ lastSeen: 1_130_000 }));
      } finally {
        vi.useRealTimers();
      }
    });

    it('counts a skewed writer as present and drops it ~30 s after its last heartbeat on a skewed reader', () => {
      vi.useFakeTimers();
      try {
        // Reader's clock is 5 minutes ahead of the server
        const serverTime = 10_000_000;
        vi.setSystemTime(serverTime + 300000);
        const { result, callbacks } = renderWithCallbacks();

        act(() => {
          callbacks.offset(offsetSnapshot(-300000));
          // Writer whose own clock was minutes off wrote server-aligned lastSeen
          callbacks.presence(presenceSnapshot({
            user1: { lastSeen: serverTime, uid: 'user1' },
            slowClock: { lastSeen: serverTime - 5000, uid: 'slowClock' }
          }));
        });
        expect(result.current.activeUsers).toBe(2);
        expect(Object.keys(result.current.presenceData)).toEqual(['user1', 'slowClock']);

        // 30 s after its last heartbeat the writer is gone, whatever the reader's clock says
        vi.setSystemTime(serverTime + 300000 + 26000);
        act(() => {
          callbacks.presence(presenceSnapshot({
            user1: { lastSeen: serverTime + 26000, uid: 'user1' },
            slowClock: { lastSeen: serverTime - 5000, uid: 'slowClock' }
          }));
        });
        expect(result.current.activeUsers).toBe(1);
        expect(Object.keys(result.current.presenceData)).toEqual(['user1']);
      } finally {
        vi.useRealTimers();
      }
    });

    it('rechecks the last presence snapshot when the offset arrives', () => {
      vi.useFakeTimers();
      try {
        const serverTime = 10_000_000;
        // Reader's clock is 2 minutes behind; the snapshot arrives before the offset
        vi.setSystemTime(serverTime - 120000);
        const { result, callbacks } = renderWithCallbacks();

        act(() => {
          callbacks.presence(presenceSnapshot({
            user1: { lastSeen: serverTime, uid: 'user1' },
            gone: { lastSeen: serverTime - 60000, uid: 'gone' }
          }));
        });
        // Local-clock comparison wrongly keeps the gone user
        expect(result.current.activeUsers).toBe(2);

        act(() => {
          callbacks.offset(offsetSnapshot(120000));
        });
        expect(result.current.activeUsers).toBe(1);
        expect(Object.keys(result.current.presenceData)).toEqual(['user1']);
      } finally {
        vi.useRealTimers();
      }
    });

    it('unsubscribes from the server time offset on unmount', () => {
      const { unmount } = renderWithCallbacks();
      unmount();
      expect(off).toHaveBeenCalledWith('offset-ref', 'value', expect.any(Function));
    });
  });
});
