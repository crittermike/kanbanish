import { ref, remove, set } from 'firebase/database';
import { useCallback } from 'react';
import { database } from '../utils/firebase';

// Boards whose run predates flowStartedAt fall back to plain `true` marks
export const getDiscussedRunKey = flowStartedAt => flowStartedAt ?? true;

/**
 * Keeps only marks written during the current run.
 *
 * @param {Object|null} marks - Raw `discussedItems` node
 * @param {number|null} flowStartedAt - When the current run started
 * @returns {Object} `{ itemId: true }` for items discussed this run
 */
export const filterCurrentRunMarks = (marks, flowStartedAt) => {
  const runKey = getDiscussedRunKey(flowStartedAt);
  return Object.fromEntries(
    Object.entries(marks || {})
      .filter(([, value]) => value === runKey)
      .map(([itemId]) => [itemId, true])
  );
};

/**
 * Hook for the shared "already discussed" marks in the Discuss step.
 *
 * Marks live at `boards/{boardId}/discussedItems/{itemId}`, outside `settings`,
 * because settings updates rewrite the whole settings node. Each mark holds the
 * run's `flowStartedAt`, so a write queued offline during an earlier run cannot
 * count as discussed in a later one.
 *
 * @param {Object} params
 * @param {string|null} params.boardId - Current board ID
 * @param {Object|null} params.user - Current Firebase user
 * @param {number|null} params.flowStartedAt - When the current run started
 * @returns {Object} Discussed item operations
 */
export const useDiscussedItems = ({ boardId, user, flowStartedAt = null }) => {
  const markItemDiscussed = useCallback(itemId => {
    if (!boardId || !user || !itemId) {
      return Promise.resolve();
    }
    return set(ref(database, `boards/${boardId}/discussedItems/${itemId}`), getDiscussedRunKey(flowStartedAt))
      .catch(error => {
        console.error('Error marking item discussed:', error);
      });
  }, [boardId, user, flowStartedAt]);

  const resetDiscussedItems = useCallback(() => {
    if (!boardId || !user) {
      return Promise.resolve();
    }
    return remove(ref(database, `boards/${boardId}/discussedItems`))
      .catch(error => {
        console.error('Error resetting discussed items:', error);
      });
  }, [boardId, user]);

  return { markItemDiscussed, resetDiscussedItems };
};
