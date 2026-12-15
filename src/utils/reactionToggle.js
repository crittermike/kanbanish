import { runTransaction } from 'firebase/database';

const MAX_CANCELLED_REACTION_RETRIES = 3;

/**
 * Applies one user's reaction toggle to the latest reaction node: flips their marker and derives
 * the count from the recorded reactors, so concurrent reactions never leave the count out of step.
 */
export const applyReactionToggle = (reaction, uid) => {
  const users = { ...(reaction?.users || {}) };
  if (users[uid]) {
    delete users[uid];
  } else {
    users[uid] = true;
  }
  return { ...(reaction || {}), users, count: Object.keys(users).length };
};

/**
 * Toggles `uid`'s reaction in one transaction on `reactionRef` (…/reactions/{emoji}).
 * Rejects when the save fails; the reaction node is left unchanged.
 */
export const toggleReaction = async (reactionRef, uid) => {
  // The SDK cancels a pending transaction with Error('set') when this client writes an
  // overlapping path (a vote, card edit or comment); retry those instead of failing
  for (let attempt = 0; ; attempt++) {
    try {
      return await runTransaction(reactionRef, reaction => applyReactionToggle(reaction, uid));
    } catch (error) {
      if (error?.message !== 'set' || attempt >= MAX_CANCELLED_REACTION_RETRIES) {
        throw error;
      }
    }
  }
};
