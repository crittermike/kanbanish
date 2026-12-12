import { ref, remove, set } from 'firebase/database';
import { useCallback } from 'react';
import { database } from '../utils/firebase';

/**
 * Hook for the shared "already discussed" marks in the Discuss step.
 *
 * Marks live at `boards/{boardId}/discussedItems/{itemId}`, outside `settings`,
 * because settings updates rewrite the whole settings node.
 *
 * @param {Object} params
 * @param {string|null} params.boardId - Current board ID
 * @param {Object|null} params.user - Current Firebase user
 * @returns {Object} Discussed item operations
 */
export const useDiscussedItems = ({ boardId, user }) => {
  const markItemDiscussed = useCallback(itemId => {
    if (!boardId || !user || !itemId) {
      return Promise.resolve();
    }
    return set(ref(database, `boards/${boardId}/discussedItems/${itemId}`), true)
      .catch(error => {
        console.error('Error marking item discussed:', error);
      });
  }, [boardId, user]);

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
