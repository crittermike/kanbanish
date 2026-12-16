import { ref, runTransaction } from 'firebase/database';
import { NODE_MISSING_MESSAGE } from './cardEdit';
import { database } from './firebase';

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

// Runs `buildMove` (nodeNow, write) => { previousGroupId, previousBeforeCardId } | false in one transaction on `base`, retrying
// transactions the SDK cancelled with Error('set') for an overlapping local write. `write(keys, value)`
// records a change; returning false means the card or target column or group is gone. Resolves to
// { changed, previousGroupId, previousBeforeCardId } for the committed state (changed is false, with nothing changed, when
// the current state needs no change), rejects when the card or target is gone.
// No-op and missing cases commit the node unchanged instead of aborting: the SDK runs the update on
// the local cache first and an abort there never reaches the server, so a stale cache would turn a
// real move into a silent no-op. The outcome is decided from the last run, against server state.
const runMoveTransaction = async (base, buildMove) => {
  let outcome = null;
  const update = nodeNow => {
    outcome = null;
    if (nodeNow === null) {
      // Committing null on a missing node is a no-op; if the server has it, it reruns with it
      return null;
    }
    let next = nodeNow;
    let changed = false;
    const write = (keys, value) => {
      next = withValueAt(next, keys, value);
      changed = true;
    };
    const previous = buildMove(nodeNow, write);
    if (previous === false) {
      return nodeNow; // Missing card or target; outcome stays null
    }
    outcome = { changed, ...previous };
    return changed ? next : nodeNow;
  };

  for (let attempt = 0; ; attempt++) {
    try {
      const result = await runTransaction(ref(database, base), update);
      if (!result.committed || !outcome) {
        throw new Error(NODE_MISSING_MESSAGE);
      }
      return outcome;
    } catch (error) {
      if (error?.message !== 'set' || attempt >= MAX_CANCELLED_MOVE_RETRIES) {
        throw error;
      }
    }
  }
};

// The card's group before the move, if that group still exists (a dangling groupId undoes to no
// group), and the card that followed it there, so undo can put it back in the same place
const previousPlace = (column, cardId, card) => {
  const groupId = card.groupId && column?.groups?.[card.groupId] ? card.groupId : null;
  const cardIds = groupId ? column.groups[groupId].cardIds || [] : [];
  const index = cardIds.indexOf(cardId);
  return { previousGroupId: groupId, previousBeforeCardId: index >= 0 ? cardIds[index + 1] ?? null : null };
};

// cardIds with cardId inserted before beforeCardId, or appended when that card is not in the group
const withCardId = (cardIds, cardId, beforeCardId) => {
  const index = beforeCardId ? cardIds.indexOf(beforeCardId) : -1;
  return index >= 0 ? [...cardIds.slice(0, index), cardId, ...cardIds.slice(index)] : [...cardIds, cardId];
};

// Moves a card to another column in one transaction on the board's columns, built from their current
// value: the cached snapshot can miss votes, reactions or comments added by others (or hold this
// client's pending optimistic votes), and separate writes could recreate a card someone else just
// deleted or leave it in neither column after a partial failure. Rejects without writing anything
// when the card is no longer in the source column or the target column or group is gone.
const moveCardAcrossColumns = (base, cardId, sourceColumnId, targetColumnId, targetGroupId, beforeCardId) =>
  runMoveTransaction(base, (columnsNow, write) => {
    const card = columnsNow[sourceColumnId]?.cards?.[cardId];
    if (!card) {
      return false; // The card was deleted or moved
    }
    if (!columnsNow[targetColumnId]) {
      return false; // The target column was deleted, so writing the card would recreate it untitled
    }
    const targetGroup = targetGroupId ? columnsNow[targetColumnId]?.groups?.[targetGroupId] : null;
    if (targetGroupId && !targetGroup) {
      return false; // The target group was ungrouped, so the card would point at nothing
    }

    const { groupId: sourceGroupId, ...cardWithoutGroup } = card;
    write([sourceColumnId, 'cards', cardId], null);
    write([targetColumnId, 'cards', cardId], targetGroupId ? { ...cardWithoutGroup, groupId: targetGroupId } : cardWithoutGroup);

    if (targetGroup) {
      const currentCardIds = targetGroup.cardIds || [];
      if (!currentCardIds.includes(cardId)) {
        write([targetColumnId, 'groups', targetGroupId, 'cardIds'], withCardId(currentCardIds, cardId, beforeCardId));
      }
    }
    const sourceGroup = sourceGroupId && columnsNow[sourceColumnId]?.groups?.[sourceGroupId];
    if (sourceGroup?.cardIds?.includes(cardId)) {
      write([sourceColumnId, 'groups', sourceGroupId, 'cardIds'], sourceGroup.cardIds.filter(id => id !== cardId));
    }
    return previousPlace(columnsNow[sourceColumnId], cardId, card);
  });

// Moves a card into or out of a group within its column in one transaction on the column, so the
// card's groupId and both groups' cardIds come from the current server state: writing cardIds from
// the cached snapshot drops cards others grouped at the same time (leaving them hidden), and separate
// writes could recreate a deleted card or ungrouped group. Rejects without writing anything when the
// card or the target group is gone.
const moveCardWithinColumn = (columnPath, cardId, targetGroupId, beforeCardId) =>
  runMoveTransaction(columnPath, (columnNow, write) => {
    const card = columnNow.cards?.[cardId];
    if (!card) {
      return false; // The card was deleted or moved
    }
    const targetGroup = targetGroupId ? columnNow.groups?.[targetGroupId] : null;
    if (targetGroupId && !targetGroup) {
      return false; // The target group was ungrouped
    }

    const sourceGroupId = card.groupId || null;
    if (sourceGroupId !== targetGroupId) {
      write(['cards', cardId, 'groupId'], targetGroupId);
    }
    if (targetGroup) {
      const currentCardIds = targetGroup.cardIds || [];
      if (!currentCardIds.includes(cardId)) {
        write(['groups', targetGroupId, 'cardIds'], withCardId(currentCardIds, cardId, beforeCardId));
      }
    }
    const sourceGroup = sourceGroupId && sourceGroupId !== targetGroupId && columnNow.groups?.[sourceGroupId];
    if (sourceGroup?.cardIds?.includes(cardId)) {
      write(['groups', sourceGroupId, 'cardIds'], sourceGroup.cardIds.filter(id => id !== cardId));
    }
    return previousPlace(columnNow, cardId, card);
  });

/**
 * Moves a card from one column to another (or the same one), into `groupId` or out of any group,
 * against the current server state of the columns at `columnsPath`. Only this card is added to or
 * removed from groups' cardIds (inserted before `beforeCardId` when that card is in the group, else
 * appended); nothing is written when the card is no longer in `fromColumnId` or
 * the target column or group is gone (rejects), or when the card is already there (resolves unchanged).
 *
 * @returns {Promise<{changed: boolean, previousGroupId: string|null, previousBeforeCardId: string|null}>}
 */
export const moveCardInColumns = (columnsPath, { cardId, fromColumnId, toColumnId, groupId = null, beforeCardId = null }) => (
  fromColumnId === toColumnId
    ? moveCardWithinColumn(`${columnsPath}/${fromColumnId}`, cardId, groupId || null, beforeCardId)
    : moveCardAcrossColumns(columnsPath, cardId, fromColumnId, toColumnId, groupId || null, beforeCardId)
);
