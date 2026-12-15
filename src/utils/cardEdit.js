import { ref, set } from 'firebase/database';
import { database } from './firebase';

const EDITABLE_FIELDS = ['content', 'displayName', 'userColor'];

// Saves a card text edit by writing only the fields that changed, never the cached card: the cache
// can hold optimistic values from this client's pending vote transactions, and writing those would
// persist them before the cancelled transaction is retried. Resolves to field-level undo/redo ops.
export async function saveCardEdit(cardPath, cardData, edits) {
  const changedFields = EDITABLE_FIELDS.filter(field => (edits[field] ?? '') !== (cardData[field] ?? ''));
  await Promise.all(changedFields.map(field => set(ref(database, `${cardPath}/${field}`), edits[field])));
  const toOp = (field, value) => (value === undefined
    ? { type: 'remove', path: `${cardPath}/${field}` }
    : { type: 'set', path: `${cardPath}/${field}`, value });
  return {
    undo: changedFields.map(field => toOp(field, cardData[field])),
    redo: changedFields.map(field => toOp(field, edits[field]))
  };
}
