import { ref, runTransaction } from 'firebase/database';
import { database } from './firebase';

const EDITABLE_FIELDS = ['content', 'displayName', 'userColor'];

export const NODE_MISSING_MESSAGE = 'This card no longer exists';

const MAX_CANCELLED_PATCH_RETRIES = 3;

// The SDK cancels a pending transaction with Error('set') when this client writes a path inside
// the node (e.g. a timer pause or card move); retry those instead of failing the patch
async function runCancellableTransaction(nodeRef, update) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await runTransaction(nodeRef, update);
    } catch (error) {
      if (error?.message !== 'set' || attempt >= MAX_CANCELLED_PATCH_RETRIES) {
        throw error;
      }
    }
  }
}

// Merges `values` into the node at `path` in one transaction (null removes a field). Rejects without
// writing anything when the node no longer exists, so a stale edit, undo or redo never recreates a
// card another participant deleted or moved as a stub missing its author, votes and comments.
export async function patchExistingNode(path, values) {
  const result = await runCancellableTransaction(ref(database, path), node => {
    if (node === null) {
      // Committing null on a missing node is a no-op; if the server has the node, it reruns with it
      return null;
    }
    const next = { ...node };
    Object.entries(values).forEach(([field, value]) => {
      if (value === null || value === undefined) {
        delete next[field];
      } else {
        next[field] = value;
      }
    });
    return next;
  });
  if (!result.snapshot.exists()) {
    throw new Error(NODE_MISSING_MESSAGE);
  }
}

// Writes `value` at `childPath` (e.g. `comments/{id}`) inside the node at `path` in one transaction.
// Rejects without writing anything when that node no longer exists, so a stale comment write, undo
// or redo never recreates a card or group another participant deleted or moved as a stub.
export function setChildOfExistingNode(path, childPath, value) {
  return setChildrenOfExistingNode(path, { [childPath]: value });
}

// Child writes pending in setChildrenOfExistingNode, by absolute path, so a later local removal of
// the same child (e.g. deleting a just-added card or comment) stops a retry from writing it back
const pendingChildWrites = new Map();

// Marks pending child writes at exactly `path` as superseded by `removal`, the promise of this
// client's remove() of that child (call it right after remove(), before awaiting it). A retry drops
// such a write only once the removal succeeds; if it fails, the write is kept. Returns `removal`.
export const supersedeChildWrites = (path, removal) => {
  pendingChildWrites.get(path)?.forEach(write => {
    write.removal = removal;
  });
  return removal;
};

// Writes each `{ childPath: value }` entry inside the node at `path` in one transaction, so either
// all of them land or none do. Rejects without writing anything when that node no longer exists
// (e.g. new cards for a column another participant deleted), instead of recreating it as a stub.
// Transactions the SDK cancelled with Error('set') are retried without the entries this client
// successfully removed meanwhile (resolving without writing when none are left).
export async function setChildrenOfExistingNode(path, children) {
  const writes = Object.entries(children).map(([childPath, value]) => ({
    absolutePath: `${path}/${childPath}`,
    keys: childPath.split('/'),
    value,
    removal: null
  }));
  writes.forEach(write => {
    if (!pendingChildWrites.has(write.absolutePath)) {
      pendingChildWrites.set(write.absolutePath, new Set());
    }
    pendingChildWrites.get(write.absolutePath).add(write);
  });

  let remaining = writes;
  const update = node => {
    if (node === null) {
      return null;
    }
    const next = { ...node };
    // Each ancestor is copied once per run, not once per entry, so a long pasted list stays linear
    const copies = new Set([next]);
    remaining.forEach(({ keys, value }) => {
      let parent = next;
      keys.slice(0, -1).forEach(key => {
        const child = parent[key];
        if (!copies.has(child)) {
          parent[key] = child && typeof child === 'object' ? { ...child } : {};
          copies.add(parent[key]);
        }
        parent = parent[key];
      });
      parent[keys[keys.length - 1]] = value;
    });
    return next;
  };

  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await runTransaction(ref(database, path), update);
        if (!result.snapshot.exists()) {
          throw new Error(NODE_MISSING_MESSAGE);
        }
        return;
      } catch (error) {
        if (error?.message !== 'set' || attempt >= MAX_CANCELLED_PATCH_RETRIES) {
          throw error;
        }
        const superseded = remaining.filter(write => write.removal);
        const outcomes = await Promise.allSettled(superseded.map(write => write.removal));
        const removed = new Set(superseded.filter((_write, index) => outcomes[index].status === 'fulfilled'));
        superseded.forEach(write => {
          write.removal = null;
        });
        remaining = remaining.filter(write => !removed.has(write));
        if (remaining.length === 0) {
          return;
        }
      }
    }
  } finally {
    writes.forEach(write => {
      const pending = pendingChildWrites.get(write.absolutePath);
      pending.delete(write);
      if (pending.size === 0) {
        pendingChildWrites.delete(write.absolutePath);
      }
    });
  }
}

const COLUMN_MISSING_MESSAGE = 'This column no longer exists';

// Restores a deleted card into the column at `columnPath` in one transaction, for undo of "Card
// deleted". Rejects without writing anything when the column no longer exists, so a stale undo never
// recreates it as an untitled ghost column. If the card's group is gone (someone ungrouped it
// meanwhile) the card comes back ungrouped; if the group exists without it in `cardIds`, the card is
// appended there, so it never comes back with a `groupId` that nothing renders. Like
// setChildrenOfExistingNode, a retry of an SDK-cancelled (Error('set')) transaction is dropped once
// this client's removal of the restored card (see supersedeChildWrites) succeeded.
export async function restoreCardToColumn(columnPath, cardId, card) {
  const write = { removal: null };
  const cardPath = `${columnPath}/cards/${cardId}`;
  if (!pendingChildWrites.has(cardPath)) {
    pendingChildWrites.set(cardPath, new Set());
  }
  pendingChildWrites.get(cardPath).add(write);

  const update = column => {
    if (column === null) {
      // Committing null on a missing column is a no-op; if the server has it, it reruns with it
      return null;
    }
    const next = { ...column, cards: { ...(column.cards || {}) } };
    const restored = { ...card };
    const group = restored.groupId ? column.groups?.[restored.groupId] : null;
    if (restored.groupId && !group) {
      delete restored.groupId;
    } else if (group) {
      const cardIds = Array.isArray(group.cardIds) ? group.cardIds : Object.values(group.cardIds || {});
      if (!cardIds.includes(cardId)) {
        next.groups = { ...column.groups, [restored.groupId]: { ...group, cardIds: [...cardIds, cardId] } };
      }
    }
    next.cards[cardId] = restored;
    return next;
  };

  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await runTransaction(ref(database, columnPath), update);
        if (!result.snapshot.exists()) {
          throw new Error(COLUMN_MISSING_MESSAGE);
        }
        return;
      } catch (error) {
        if (error?.message !== 'set' || attempt >= MAX_CANCELLED_PATCH_RETRIES) {
          throw error;
        }
        if (write.removal) {
          const [outcome] = await Promise.allSettled([write.removal]);
          write.removal = null;
          if (outcome.status === 'fulfilled') {
            return;
          }
        }
      }
    }
  } finally {
    const pending = pendingChildWrites.get(cardPath);
    pending.delete(write);
    if (pending.size === 0) {
      pendingChildWrites.delete(cardPath);
    }
  }
}

export const COLUMN_NOT_EMPTY_MESSAGE = 'This column has cards now';

// Removes the column at `columnPath` in one transaction only while it has no cards and no groups,
// so undoing "Column added" never deletes cards other participants added to it meanwhile. Rejects
// without writing anything when the column has cards or groups; a column that is already gone is
// left gone.
export function removeEmptyColumn(columnPath) {
  return removeUnchangedColumn(columnPath);
}

// Removes the column at `columnPath` in one transaction only while every card and group in it is
// one of `cardIds`/`groupIds` (e.g. the ones it had when it was deleted, for redo of "Column
// deleted"), so it never deletes cards or groups other participants added meanwhile. Those listed
// may have been edited or removed since. Rejects without writing anything otherwise; a column that
// is already gone is left gone.
export async function removeUnchangedColumn(columnPath, cardIds = [], groupIds = []) {
  const knownCards = new Set(cardIds);
  const knownGroups = new Set(groupIds);
  let kept = false;
  await runCancellableTransaction(ref(database, columnPath), column => {
    kept = false;
    if (column === null) {
      // Committing null on a missing column is a no-op; if the server has it, it reruns with it
      return null;
    }
    if (
      Object.keys(column.cards || {}).some(cardId => !knownCards.has(cardId)) ||
      Object.keys(column.groups || {}).some(groupId => !knownGroups.has(groupId))
    ) {
      kept = true;
      // Commit unchanged rather than abort, so a stale cache is checked on the server
      return column;
    }
    return null;
  });
  if (kept) {
    throw new Error(COLUMN_NOT_EMPTY_MESSAGE);
  }
}

// Removes the groups `selectGroupIds` picks from the current column and clears `groupId` on every
// card that points at one of them, in one transaction on the column. Built from the current column,
// not the cached snapshot, so a card someone just dragged into a group (not yet in this client's
// cardIds) is ungrouped too instead of being left pointing at a missing group, where it shows
// nowhere. Resolves to the removed groups by ID (empty when there was nothing to remove).
export const ungroupInColumn = async (columnPath, selectGroupIds) => {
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

  const result = await runCancellableTransaction(ref(database, columnPath), buildUngroup);
  return result.committed ? removed : {};
};

export const NO_CARDS_TO_GROUP_MESSAGE = 'None of these cards exist anymore';

const MAX_CANCELLED_GROUP_RETRIES = 3;

// Writes the group at `groups/{groupId}` and points its cards at it in one transaction on the
// column at `columnPath`, built from the current column: only cards that still exist get `groupId`
// and stay in the group's cardIds, so a stale group, undo or redo never recreates a deleted card as
// a stub. Rejects without writing anything when none of the group's cards exist. Resolves to the
// card IDs that were grouped.
export async function groupExistingCards(columnPath, groupId, group) {
  let groupedCardIds = [];
  const buildGroup = column => {
    groupedCardIds = [];
    if (column === null) {
      // Committing null on a missing column is a no-op; if the server has it, it reruns with it
      return null;
    }
    const cards = column.cards || {};
    groupedCardIds = (group.cardIds || []).filter(cardId => cards[cardId]);
    if (groupedCardIds.length === 0) {
      // Commit unchanged rather than abort, so a stale cache missing the cards is checked on the server
      return column;
    }
    const nextCards = { ...cards };
    groupedCardIds.forEach(cardId => {
      nextCards[cardId] = { ...cards[cardId], groupId };
    });
    return {
      ...column,
      cards: nextCards,
      groups: { ...(column.groups || {}), [groupId]: { ...group, cardIds: groupedCardIds } }
    };
  };

  // The SDK cancels a pending transaction with Error('set') when this client writes an
  // overlapping path; retry those instead of failing
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await runTransaction(ref(database, columnPath), buildGroup);
      if (!result.committed || groupedCardIds.length === 0) {
        throw new Error(NO_CARDS_TO_GROUP_MESSAGE);
      }
      return groupedCardIds;
    } catch (error) {
      if (error?.message !== 'set' || attempt >= MAX_CANCELLED_GROUP_RETRIES) {
        throw error;
      }
    }
  }
}

// Saves a card text edit by merging only the fields that changed into the current card, never the
// cached card: the cache can hold optimistic values from this client's pending vote transactions,
// and writing those would persist them before the cancelled transaction is retried. Resolves to
// undo/redo ops that apply the same conditional patch.
export async function saveCardEdit(cardPath, cardData, edits) {
  const changedFields = EDITABLE_FIELDS.filter(field => (edits[field] ?? '') !== (cardData[field] ?? ''));
  if (changedFields.length === 0) {
    return { undo: [], redo: [] };
  }
  const valuesOf = source => Object.fromEntries(changedFields.map(field => [field, source[field] ?? null]));
  const redoValues = valuesOf(edits);
  await patchExistingNode(cardPath, redoValues);
  return {
    undo: [{ type: 'patch', path: cardPath, values: valuesOf(cardData) }],
    redo: [{ type: 'patch', path: cardPath, values: redoValues }]
  };
}
