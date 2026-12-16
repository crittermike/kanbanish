import { ref, runTransaction } from 'firebase/database';
import { useCallback } from 'react';
import { groupExistingCards, NODE_MISSING_MESSAGE, patchExistingNode } from '../utils/cardEdit';
import { moveCardInColumns } from '../utils/cardMove';
import { database } from '../utils/firebase';
import { withRetry } from '../utils/firebaseRetry';
import { generateId } from '../utils/ids';
import { hasCardAddedSince } from '../utils/workflowUtils';

const MAX_CANCELLED_UNGROUP_RETRIES = 3;

// Removes the groups `selectGroupIds` picks from the current column and clears `groupId` on every
// card that points at one of them, in one transaction on the column. Built from the current column,
// not the cached snapshot, so a card someone just dragged into a group (not yet in this client's
// cardIds) is ungrouped too instead of being left pointing at a missing group, where it shows
// nowhere. Resolves to the removed groups by ID (empty when there was nothing to remove).
const ungroupInColumn = async (columnPath, selectGroupIds) => {
  let removed = {};
  const buildUngroup = column => {
    removed = {};
    if (column === null) {
      // Committing null on a missing column is a no-op; if the server has it, it reruns with it
      return null;
    }
    const groups = column.groups || {};
    const cards = column.cards || {};
    const groupIds = new Set(selectGroupIds(column));
    const nextCards = { ...cards };
    let changed = false;
    Object.entries(cards).forEach(([cardId, card]) => {
      if (card && groupIds.has(card.groupId)) {
        const { groupId: _groupId, ...ungrouped } = card;
        nextCards[cardId] = ungrouped;
        changed = true;
      }
    });
    const nextGroups = { ...groups };
    groupIds.forEach(groupId => {
      if (groups[groupId]) {
        removed[groupId] = groups[groupId];
        delete nextGroups[groupId];
        changed = true;
      }
    });
    if (!changed) {
      // Nothing to ungroup in this view; commit it unchanged so a stale cache is checked on the server
      return column;
    }
    return { ...column, cards: nextCards, groups: nextGroups };
  };

  // The SDK cancels a pending transaction with Error('set') when this client writes an
  // overlapping path; retry those instead of failing
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await runTransaction(ref(database, columnPath), buildUngroup);
      return result.committed ? removed : {};
    } catch (error) {
      if (error?.message !== 'set' || attempt >= MAX_CANCELLED_UNGROUP_RETRIES) {
        throw error;
      }
    }
  }
};

// Card IDs in a group: its cardIds plus any card in the column that points at it
const groupMemberIds = (column, groupId, group) => {
  const ids = new Set(group?.cardIds || []);
  Object.entries(column.cards || {}).forEach(([cardId, card]) => {
    if (card?.groupId === groupId) {
      ids.add(cardId);
    }
  });
  return [...ids];
};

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
      // Reject so drop handlers show the move error, as when the transaction finds it gone
      return Promise.reject(new Error(NODE_MISSING_MESSAGE));
    }

    const base = `boards/${boardId}/columns`;
    const redoOp = { type: 'move', path: base, cardId, fromColumnId: sourceColumnId, toColumnId: targetColumnId, groupId: targetGroupId || null };

    // The transaction runs inside the attempt so each retry rereads the current state. Undo/redo
    // replay the move against the state current then, so they only move this card
    return withRetry(() => moveCardInColumns(base, redoOp), { operationName: 'Move card' })
      .then(({ changed, previousGroupId, previousBeforeCardId }) => {
        if (recordAction && changed) {
          const undoOp = {
            ...redoOp,
            fromColumnId: targetColumnId,
            toColumnId: sourceColumnId,
            groupId: previousGroupId,
            beforeCardId: previousBeforeCardId
          };
          recordAction({ description: 'Card moved', undo: [undoOp], redo: [redoOp] });
        }
      })
      .catch(error => {
        console.error('Error moving card:', error);
        throw error; // Re-throw so caller can handle it
      });
  }, [boardId, user, columns, recordAction]);

  // Create a new group with selected cards
  const createCardGroup = useCallback((columnId, cardIds, groupName = 'New Group', targetCreatedTime = null) => {
    if (!boardId || !user || !cardIds.length) {
      return;
    }

    const groupId = generateId();
    const columnPath = `boards/${boardId}/columns/${columnId}`;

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

    // Create the group and point each card that still exists at it in one transaction
    withRetry(() => groupExistingCards(columnPath, groupId, groupData), { operationName: 'Create card group' })
      .then(() => {
        // Record undo after successful creation
        if (recordAction) {
          const undoOps = [
            // Remove the group
            { type: 'remove', path: `${columnPath}/groups/${groupId}` },
            // Remove groupId from each card
            ...cardIds.map(cId => ({
              type: 'remove', path: `${columnPath}/cards/${cId}/groupId`
            }))
          ];
          // Re-create the group on the cards that still exist when redoing
          const redoOps = [{ type: 'group', path: columnPath, groupId, value: groupData }];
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

    const columnPath = `boards/${boardId}/columns/${columnId}`;

    // Remove the group and clear groupId from every card that currently points at it
    withRetry(() => ungroupInColumn(columnPath, () => [groupId]), { operationName: 'Ungroup cards' })
      .then(() => {
        // Record undo after successful ungroup
        if (recordAction) {
          // Re-create the group on the cards that still exist when undoing
          const undoOps = [
            { type: 'group', path: `boards/${boardId}/columns/${columnId}`, groupId, value: groupData }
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

    // Pick the groups from each column's current state, so groups and cards added since this
    // client's snapshot are handled too
    const selectGroupIds = column => Object.entries(column.groups || {})
      .filter(([groupId, group]) => !since
        || hasCardAddedSince(column, { cardIds: groupMemberIds(column, groupId, group) }, since))
      .map(([groupId]) => groupId);

    // Run the transactions inside the callback so each retry re-sends them
    return withRetry(
      () => Promise.all(Object.keys(columns).map(columnId => ungroupInColumn(
        `boards/${boardId}/columns/${columnId}`, selectGroupIds
      ))),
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

    // Patch only an existing group so a stale rename, undo or redo never recreates an ungrouped one
    const groupPath = `boards/${boardId}/columns/${columnId}/groups/${groupId}`;
    withRetry(() => patchExistingNode(groupPath, { name: newName }), { operationName: 'Update group name' })
      .then(() => {
        if (recordAction) {
          recordAction({
            description: 'Group renamed',
            undo: [{ type: 'patch', path: groupPath, values: { name: previousName ?? null } }],
            redo: [{ type: 'patch', path: groupPath, values: { name: newName } }]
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

    const groupPath = `boards/${boardId}/columns/${columnId}/groups/${groupId}`;
    withRetry(() => patchExistingNode(groupPath, { expanded }), { operationName: 'Toggle group expanded' })
      .catch(error => {
        // The group was ungrouped meanwhile; nothing to collapse or expand
        if (error?.message === NODE_MISSING_MESSAGE) {
          return;
        }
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
