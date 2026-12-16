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

// Writes each `{ childPath: value }` entry inside the node at `path` in one transaction, so either
// all of them land or none do. Rejects without writing anything when that node no longer exists
// (e.g. new cards for a column another participant deleted), instead of recreating it as a stub.
export async function setChildrenOfExistingNode(path, children) {
  const entries = Object.entries(children).map(([childPath, value]) => [childPath.split('/'), value]);
  const result = await runCancellableTransaction(ref(database, path), node => {
    if (node === null) {
      return null;
    }
    const next = { ...node };
    entries.forEach(([keys, value]) => {
      let parent = next;
      keys.slice(0, -1).forEach(key => {
        const child = parent[key];
        parent[key] = child && typeof child === 'object' ? { ...child } : {};
        parent = parent[key];
      });
      parent[keys[keys.length - 1]] = value;
    });
    return next;
  });
  if (!result.snapshot.exists()) {
    throw new Error(NODE_MISSING_MESSAGE);
  }
}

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
