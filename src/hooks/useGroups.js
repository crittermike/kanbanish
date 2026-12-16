import { ref, set, remove, runTransaction } from 'firebase/database';
import { useCallback } from 'react';
import { groupExistingCards, NODE_MISSING_MESSAGE, patchExistingNode } from '../utils/cardEdit';
import { database } from '../utils/firebase';
import { withRetry } from '../utils/firebaseRetry';
import { generateId } from '../utils/ids';
import { hasCardAddedSince } from '../utils/workflowUtils';

const applyOps = ops => Promise.all(ops.map(op => (op.type === 'set'
  ? set(ref(database, op.path), op.value)
  : remove(ref(database, op.path)))));

const MAX_CANCELLED_MOVE_RETRIES = 3;

// Returns a copy of `node` with `value` at `keys` (null removes it), copying only along the path
const withValueAt = (node, [key, ...rest], value) => {
  const copy = node && typeof node === 'object' ? { ...node } : {};
  if (rest.length > 0) {
    copy[key] = withValueAt(copy[key], rest, value);
  } else if (value === null) {
    delete copy[key];
  } else {
    copy[key] = value;
  }
  return copy;
};

// Moves a card to another column in one transaction on the board's columns, built from their current
// value: the cached snapshot can miss votes, reactions or comments added by others (or hold this
// client's pending optimistic votes), and separate writes could recreate a card someone else just
// deleted or leave it in neither column after a partial failure. The group cardIds updates and the
// undo/redo ops are derived from the same state as the card. Rejects without writing anything when
// the card is no longer in the source column.
const moveCardAcrossColumns = async (base, cardId, sourceColumnId, targetColumnId, targetGroupId) => {
  let ops = null;
  const buildMove = columnsNow => {
    ops = null;
    if (columnsNow === null) {
      // Committing null on missing columns is a no-op; if the server has them, it reruns with them
      return null;
    }
    const card = columnsNow[sourceColumnId]?.cards?.[cardId];
    if (!card) {
      return undefined; // Abort: the card was deleted or moved
    }
    const targetGroup = targetGroupId && columnsNow[targetColumnId]?.groups?.[targetGroupId];
    if (targetGroupId && !targetGroup) {
      return undefined; // Abort: the target group was ungrouped, so the card would point at nothing
    }
    const redo = [];
    const undo = [];
    let next = columnsNow;
    const write = (keys, value, previous) => {
      const path = `${base}/${keys.join('/')}`;
      redo.push(value === null ? { type: 'remove', path } : { type: 'set', path, value });
      undo.push(previous === undefined || previous === null
        ? { type: 'remove', path }
        : { type: 'set', path, value: previous });
      next = withValueAt(next, keys, value);
    };

    const { groupId: sourceGroupId, ...cardWithoutGroup } = card;
    write([sourceColumnId, 'cards', cardId], null, card);
    write([targetColumnId, 'cards', cardId], targetGroupId ? { ...cardWithoutGroup, groupId: targetGroupId } : cardWithoutGroup);

    if (targetGroup) {
      const currentCardIds = targetGroup.cardIds || [];
      if (!currentCardIds.includes(cardId)) {
        write([targetColumnId, 'groups', targetGroupId, 'cardIds'], [...currentCardIds, cardId], targetGroup.cardIds);
      }
    }
    const sourceGroup = sourceGroupId && columnsNow[sourceColumnId]?.groups?.[sourceGroupId];
    if (sourceGroup?.cardIds?.includes(cardId)) {
      write([sourceColumnId, 'groups', sourceGroupId, 'cardIds'], sourceGroup.cardIds.filter(id => id !== cardId), sourceGroup.cardIds);
    }

    ops = { undo, redo };
    return next;
  };

  // The SDK cancels a pending transaction with Error('set') when this client writes an
  // overlapping path; retry those instead of failing
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await runTransaction(ref(database, base), buildMove);
      if (!result.committed || !ops) {
        throw new Error(NODE_MISSING_MESSAGE);
      }
      return ops;
    } catch (error) {
      if (error?.message !== 'set' || attempt >= MAX_CANCELLED_MOVE_RETRIES) {
        throw error;
      }
    }
  }
};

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
      return undefined; // Nothing to ungroup; abort instead of rewriting the column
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
      return commit(() => moveCardAcrossColumns(base, cardId, sourceColumnId, targetColumnId, targetGroupId));
    }

    return commit(() => applyOps(forward).then(() => ({ undo, redo: forward })));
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
