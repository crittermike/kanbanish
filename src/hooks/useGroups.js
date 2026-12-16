import { get, ref, set, remove } from 'firebase/database';
import { useCallback } from 'react';
import { NODE_MISSING_MESSAGE } from '../utils/cardEdit';
import { database } from '../utils/firebase';
import { withRetry } from '../utils/firebaseRetry';
import { generateId } from '../utils/ids';
import { hasCardAddedSince } from '../utils/workflowUtils';

/**
 * Hook for card grouping operations.
 *
 * Handles creating groups, ungrouping cards, moving cards between
 * columns/groups, updating group names, and toggling group expansion.
 *
 * @param {Object} params
 * @param {string|null} params.boardId - Current board ID
 * @param {Object|null} params.user - Current Firebase user
 * @param {Object} params.columns - Board columns data
 * @param {Function|null} [params.recordAction] - Records an undoable action
 * @param {Function|null} [params.showNotification] - Shows an error toast when a write fails
 * @returns {Object} Group operations
 */
const applyOps = ops => Promise.all(ops.map(op => (op.type === 'set'
  ? set(ref(database, op.path), op.value)
  : remove(ref(database, op.path)))));

export const useGroups = ({ boardId, user, columns, recordAction = null, showNotification = null }) => {
  // Move a card between columns or into/out of groups
  const moveCard = useCallback((cardId, sourceColumnId, targetColumnId, targetGroupId = null) => {
    if (!boardId || !user) {
      return;
    }

    // Get card data from source column (cards always live in column now)
    const cardData = columns[sourceColumnId]?.cards?.[cardId];
    if (!cardData) {
      console.error('Card not found');
      return;
    }

    const base = `boards/${boardId}/columns`;
    const forward = [];
    const undo = [];

    // Queue a cardIds update for a group, remembering its original list for undo
    const updateGroupCardIds = (columnId, groupId, group, newCardIds) => {
      const path = `${base}/${columnId}/groups/${groupId}/cardIds`;
      forward.push({ type: 'set', path, value: newCardIds });
      undo.push(group.cardIds
        ? { type: 'set', path, value: group.cardIds }
        : { type: 'remove', path });
    };

    const addToTargetGroup = () => {
      const targetGroup = columns[targetColumnId]?.groups?.[targetGroupId];
      if (targetGroup) {
        const currentCardIds = targetGroup.cardIds || [];
        if (!currentCardIds.includes(cardId)) {
          updateGroupCardIds(targetColumnId, targetGroupId, targetGroup, [...currentCardIds, cardId]);
        }
      }
    };

    const removeFromSourceGroup = () => {
      const sourceGroupId = cardData.groupId;
      const sourceGroup = sourceGroupId && columns[sourceColumnId]?.groups?.[sourceGroupId];
      if (sourceGroup && sourceGroup.cardIds && sourceGroup.cardIds.includes(cardId)) {
        updateGroupCardIds(sourceColumnId, sourceGroupId, sourceGroup, sourceGroup.cardIds.filter(id => id !== cardId));
      }
    };

    // Issue the writes inside the attempt so each retry re-sends them; resolves to the undo/redo ops
    const commit = attempt => withRetry(attempt, { operationName: 'Move card' })
      .then(({ undo: undoOps, redo: redoOps }) => {
        if (recordAction) {
          recordAction({ description: 'Card moved', undo: undoOps, redo: redoOps });
        }
      })
      .catch(error => {
        console.error('Error moving card:', error);
        throw error; // Re-throw so caller can handle it
      });

    if (sourceColumnId === targetColumnId) {
      // Moving within the same column (grouping/ungrouping)
      if ((cardData.groupId || null) === (targetGroupId || null)) {
        return;
      }

      const groupIdPath = `${base}/${sourceColumnId}/cards/${cardId}/groupId`;
      forward.push(targetGroupId
        ? { type: 'set', path: groupIdPath, value: targetGroupId }
        : { type: 'remove', path: groupIdPath });
      undo.push(cardData.groupId
        ? { type: 'set', path: groupIdPath, value: cardData.groupId }
        : { type: 'remove', path: groupIdPath });

      if (targetGroupId) {
        addToTargetGroup();
      }
      removeFromSourceGroup();
    } else {
      // Moving between different columns
      const sourceCardPath = `${base}/${sourceColumnId}/cards/${cardId}`;
      const targetCardPath = `${base}/${targetColumnId}/cards/${cardId}`;

      if (targetGroupId) {
        addToTargetGroup();
      }
      removeFromSourceGroup();

      // Read the card fresh before every attempt: the local snapshot can miss votes, reactions or
      // comments added by others (or hold this client's pending optimistic votes), and writing it
      // would also recreate a card someone else just deleted.
      return commit(async () => {
        const snapshot = await get(ref(database, sourceCardPath));
        if (!snapshot.exists()) {
          throw new Error(NODE_MISSING_MESSAGE);
        }
        const freshCard = snapshot.val();
        const { groupId: _groupId, ...cardWithoutGroup } = freshCard;
        const newCardData = targetGroupId ? { ...cardWithoutGroup, groupId: targetGroupId } : cardWithoutGroup;
        const cardForward = [
          { type: 'remove', path: sourceCardPath },
          { type: 'set', path: targetCardPath, value: newCardData }
        ];
        const cardUndo = [
          { type: 'remove', path: targetCardPath },
          { type: 'set', path: sourceCardPath, value: freshCard }
        ];
        await applyOps([...cardForward, ...forward]);
        return { undo: [...cardUndo, ...undo], redo: [...cardForward, ...forward] };
      });
    }

    return commit(() => applyOps(forward).then(() => ({ undo, redo: forward })));
  }, [boardId, user, columns, recordAction]);

  // Create a new group with selected cards
  const createCardGroup = useCallback((columnId, cardIds, groupName = 'New Group', targetCreatedTime = null) => {
    if (!boardId || !user || !cardIds.length) {
      return;
    }

    const groupId = generateId();
    const groupRef = ref(database, `boards/${boardId}/columns/${columnId}/groups/${groupId}`);

    // Use target card's created time if provided, otherwise use current time
    const createdTime = targetCreatedTime || Date.now();

    // Create group with card ID references only
    const groupData = {
      name: groupName,
      created: createdTime,
      expanded: true,
      votes: 0,
      voters: {},
      cardIds // Just store the card IDs, not the card data
    };

    // Create the group and point each card at it; writes are issued per attempt
    withRetry(() => Promise.all([
      set(groupRef, groupData),
      ...cardIds.map(cardId => set(
        ref(database, `boards/${boardId}/columns/${columnId}/cards/${cardId}/groupId`),
        groupId
      ))
    ]), { operationName: 'Create card group' })
      .then(() => {
        // Record undo after successful creation
        if (recordAction) {
          const undoOps = [
            // Remove the group
            { type: 'remove', path: `boards/${boardId}/columns/${columnId}/groups/${groupId}` },
            // Remove groupId from each card
            ...cardIds.map(cId => ({
              type: 'remove', path: `boards/${boardId}/columns/${columnId}/cards/${cId}/groupId`
            }))
          ];
          const redoOps = [
            // Re-create the group
            { type: 'set', path: `boards/${boardId}/columns/${columnId}/groups/${groupId}`, value: groupData },
            // Re-set groupId on each card
            ...cardIds.map(cId => ({
              type: 'set', path: `boards/${boardId}/columns/${columnId}/cards/${cId}/groupId`, value: groupId
            }))
          ];
          recordAction({ description: 'Cards grouped', undo: undoOps, redo: redoOps });
        }
      })
      .catch(error => {
        console.error('Error creating group:', error);
        if (showNotification) {
          showNotification('Error grouping cards');
        }
      });

    return groupId;
  }, [boardId, user, recordAction, showNotification]);

  // Ungroup cards (remove group and clear groupId from cards)
  const ungroupCards = useCallback((columnId, groupId) => {
    if (!boardId || !user) {
      return;
    }

    const groupData = columns[columnId]?.groups?.[groupId];
    if (!groupData || !groupData.cardIds) {
      return;
    }

    const groupRef = ref(database, `boards/${boardId}/columns/${columnId}/groups/${groupId}`);

    // Clear groupId from each card and remove the group; writes are issued per attempt
    withRetry(() => Promise.all([
      ...groupData.cardIds.map(cardId => remove(
        ref(database, `boards/${boardId}/columns/${columnId}/cards/${cardId}/groupId`)
      )),
      remove(groupRef)
    ]), { operationName: 'Ungroup cards' })
      .then(() => {
        // Record undo after successful ungroup
        if (recordAction) {
          const undoOps = [
            // Re-create the group
            { type: 'set', path: `boards/${boardId}/columns/${columnId}/groups/${groupId}`, value: groupData },
            // Re-set groupId on each card
            ...groupData.cardIds.map(cId => ({
              type: 'set', path: `boards/${boardId}/columns/${columnId}/cards/${cId}/groupId`, value: groupId
            }))
          ];
          const redoOps = [
            // Remove groupId from cards
            ...groupData.cardIds.map(cId => ({
              type: 'remove', path: `boards/${boardId}/columns/${columnId}/cards/${cId}/groupId`
            })),
            // Remove the group
            { type: 'remove', path: `boards/${boardId}/columns/${columnId}/groups/${groupId}` }
          ];
          recordAction({ description: 'Cards ungrouped', undo: undoOps, redo: redoOps });
        }
      })
      .catch(error => {
        console.error('Error ungrouping cards:', error);
        if (showNotification) {
          showNotification('Error ungrouping cards');
        }
      });
  }, [boardId, user, columns, recordAction, showNotification]);

  // Remove all grouping from the board
  // Removes every group, or with `since`, only groups that hold a card added at or after it
  const removeAllGrouping = useCallback((since = null) => {
    if (!boardId || !user) {
      return Promise.resolve();
    }

    const paths = [];

    Object.entries(columns).forEach(([columnId, column]) => {
      if (column.groups) {
        Object.entries(column.groups).forEach(([groupId, group]) => {
          if (since && !hasCardAddedSince(column, group, since)) {
            return;
          }
          if (group.cardIds) {
            // Clear groupId from each card in the group
            group.cardIds.forEach(cardId => {
              paths.push(`boards/${boardId}/columns/${columnId}/cards/${cardId}/groupId`);
            });
          }

          // Remove the group itself
          paths.push(`boards/${boardId}/columns/${columnId}/groups/${groupId}`);
        });
      }
    });

    // Issue the removes inside the callback so each retry re-sends them
    return withRetry(
      () => Promise.all(paths.map(path => remove(ref(database, path)))),
      { operationName: 'Remove all grouping' }
    )
      .catch(error => {
        console.error('Error removing all grouping:', error);
        throw error;
      });
  }, [boardId, user, columns]);

  // Update group name
  const updateGroupName = useCallback((columnId, groupId, newName) => {
    if (!boardId || !user) {
      return;
    }

    const previousName = columns?.[columnId]?.groups?.[groupId]?.name;
    if (newName === previousName) {
      return;
    }

    const namePath = `boards/${boardId}/columns/${columnId}/groups/${groupId}/name`;
    const nameRef = ref(database, namePath);
    withRetry(() => set(nameRef, newName), { operationName: 'Update group name' })
      .then(() => {
        if (recordAction) {
          recordAction({
            description: 'Group renamed',
            undo: [previousName === undefined
              ? { type: 'remove', path: namePath }
              : { type: 'set', path: namePath, value: previousName }],
            redo: [{ type: 'set', path: namePath, value: newName }]
          });
        }
      })
      .catch(error => {
        console.error('Error updating group name:', error);
        if (showNotification) {
          showNotification('Error renaming group');
        }
      });
  }, [boardId, user, columns, recordAction, showNotification]);

  // Toggle group expanded state
  const toggleGroupExpanded = useCallback((columnId, groupId, expanded) => {
    if (!boardId || !user) {
      return;
    }

    const expandedRef = ref(database, `boards/${boardId}/columns/${columnId}/groups/${groupId}/expanded`);
    withRetry(() => set(expandedRef, expanded), { operationName: 'Toggle group expanded' })
      .catch(error => {
        console.error('Error updating group expanded state:', error);
      });
  }, [boardId, user]);

  return {
    moveCard,
    createCardGroup,
    ungroupCards,
    removeAllGrouping,
    updateGroupName,
    toggleGroupExpanded
  };
};
