import { onValue, ref } from 'firebase/database';
import { database } from './firebase';

let serverTimeOffset = 0;
let subscribed = false;

const subscribe = () => {
  if (subscribed) {
    return;
  }
  try {
    onValue(ref(database, '.info/serverTimeOffset'), snapshot => {
      const offset = snapshot.val();
      serverTimeOffset = typeof offset === 'number' && Number.isFinite(offset) ? offset : 0;
    });
    subscribed = true;
  } catch {
    // Without a database listener (e.g. a mocked one) fall back to the local clock
  }
};

// Server-aligned now (local clock plus Firebase's .info/serverTimeOffset, 0 until known), so
// times written by one device and read on another agree even when their clocks differ
export function serverNow() {
  subscribe();
  return Date.now() + serverTimeOffset;
}

// Elapsed seconds since a server-aligned startedAt, never negative, so a timer started by a
// device with a fast clock never shows more than its duration
export function elapsedSecondsSince(startedAt, now = serverNow()) {
  return Math.max(0, (now - startedAt) / 1000);
}

subscribe();
