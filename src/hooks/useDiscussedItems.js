import { ref, remove, set } from 'firebase/database';
import { useCallback } from 'react';
import { database } from '../utils/firebase';

// Boards whose run predates flowStartedAt share one `none` run
export const getDiscussedRunKey = flowStartedAt => (flowStartedAt == null ? 'none' : String(flowStartedAt));

/**
 * Keeps only marks written during the current run.
 *
 * @param {Object|null} marks - Raw `discussedItems` node, keyed by run
 * @param {number|null} flowStartedAt - When the current run started
 * @returns {Object} `{ itemId: true }` for items discussed this run
 */
export const filterCurrentRunMarks = (marks, flowStartedAt) => {
  const runMarks = marks?.[getDiscussedRunKey(flowStartedAt)];
  if (!runMarks || typeof runMarks !== 'object') {
    return {};
  }
  return Object.fromEntries(
    Object.entries(runMarks)
      .filter(([, value]) => value === true)
      .map(([itemId]) => [itemId, true])
  );
};

/**
 * Hook for the shared "already discussed" marks in the Discuss step.
 *
 * Marks live at `boards/{boardId}/discussedItems/{runKey}/{itemId}`, outside
 * `settings`, because settings updates rewrite the whole settings node. Keying
 * by the run's `flowStartedAt` means a write queued offline during an earlier
 * run lands under that run and can never overwrite a later run's marks.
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
    return set(ref(database, `boards/${boardId}/discussedItems/${getDiscussedRunKey(flowStartedAt)}/${itemId}`), true)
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
