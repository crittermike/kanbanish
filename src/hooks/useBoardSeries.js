import { ref, get, set, remove, runTransaction } from 'firebase/database';
import { useCallback } from 'react';
import { isValidBoardId } from '../utils/boardLink';
import { refreshBoardTitleDate } from '../utils/boardTitle';
import { sortColumnEntries } from '../utils/columnOrder';
import { database } from '../utils/firebase';
import { withRetry } from '../utils/firebaseRetry';
import { generateId } from '../utils/ids';
import { getVisibleVotes } from '../utils/retrospectiveModeUtils';
import { areOthersInteractionsVisible, shouldObfuscateCards, WORKFLOW_PHASES } from '../utils/workflowUtils';

const DEFAULT_BOARD_TITLE = 'Untitled Board';
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz';

// Safety bound when walking a series chain (e.g. for cycle detection), so a
// corrupt chain in the database can never make us loop forever.
const MAX_CHAIN_WALK = 500;

// Card fields kept when copying cards to the next board; votes, reactions,
// comments, grouping and authorship start fresh.
const COPIED_CARD_FIELDS = ['content', 'color', 'tags', 'description'];

const byCreated = (a, b) => (a.created || 0) - (b.created || 0);

// The column's cards top to bottom as the board shows them: groups and
// ungrouped cards newest first, each group's cards oldest first. With
// `votesOf` (sorting by votes), most votes first and ties in that order, as
// Column and CardGroup sort. Cards whose group is gone count as ungrouped.
function cardsInDisplayOrder(column, votesOf = null) {
  const byVotes = (a, b) => votesOf(b) - votesOf(a);
  const cardEntries = Object.entries(column?.cards || {}).filter(([, card]) => card && typeof card === 'object');
  const cards = Object.fromEntries(cardEntries);
  const groups = column?.groups || {};
  const items = Object.entries(groups)
    .filter(([, group]) => group && typeof group === 'object')
    .map(([groupId, group]) => {
      // Start from the group's cardIds order, as CardGroup does, so cards
      // created at the same time keep their shown order after the stable sort
      const listed = (Array.isArray(group.cardIds) ? group.cardIds : [])
        .filter(cardId => cards[cardId]?.groupId === groupId);
      const unlisted = cardEntries
        .filter(([cardId, card]) => card.groupId === groupId && !listed.includes(cardId))
        .map(([cardId]) => cardId);
      const groupCards = [...new Set(listed), ...unlisted].map(cardId => cards[cardId]).sort(byCreated);
      return {
        created: group.created,
        item: group,
        cards: votesOf ? groupCards.sort(byVotes) : groupCards
      };
    });
  const looseItems = cardEntries
    .map(([, card]) => card)
    .filter(card => !card.groupId || !groups[card.groupId])
    .map(card => ({ created: card.created, item: card, cards: [card] }));
  const newestFirst = (a, b) => byCreated(b, a);
  // Column lists loose cards before groups when sorting by votes, groups first otherwise
  const sorted = votesOf
    ? [...looseItems, ...items].sort(newestFirst).sort((a, b) => byVotes(a.item, b.item))
    : [...items, ...looseItems].sort(newestFirst);
  return sorted.flatMap(item => item.cards);
}

function copyCards(column, { uid, now, skipOthersCards, votesOf, displayName, userColor }) {
  const visible = cardsInDisplayOrder(column, votesOf)
    .filter(card => !skipOthersCards || card.carriedOver || card.createdBy === uid);
  const cards = {};
  visible.forEach((card, index) => {
    // Copies are ungrouped and shown newest first, so the top card is newest.
    // Times count down from now so cards added later still sort above them.
    // carriedOver keeps them readable to everyone during Add.
    const copy = {
      votes: 0,
      created: now - index,
      createdBy: uid,
      displayName: displayName || '',
      userColor: userColor || '',
      carriedOver: true
    };
    COPIED_CARD_FIELDS.forEach(field => {
      if (card[field] !== undefined && card[field] !== null) copy[field] = card[field];
    });
    cards[generateId()] = copy;
  });
  return cards;
}

/**
 * Build a fresh columns object from an existing board's columns, preserving
 * order and titles. Cards start empty, except in the columns listed in
 * `copyColumnIds`, whose cards are copied (text, color, labels and description
 * only). Used to clone the "shape" of a board when starting the next board in
 * a series.
 *
 * @param {Object} sourceColumns - The source board's columns map
 * @param {Object} [sourceColumnOrder] - The source board's columnId → rank map
 * @param {Object} [options]
 * @param {string[]} [options.copyColumnIds] - Source column IDs whose cards to copy
 * @param {string} [options.uid] - Author of copied cards
 * @param {number} [options.now] - Creation time of copied cards
 * @param {boolean} [options.skipOthersCards] - Leave out cards hidden from `uid` (source in the Add step)
 * @param {Function} [options.votesOf] - Votes `uid` sees on a card or group, when the source sorts by votes
 * @param {string} [options.displayName] - Display name saved on copied cards
 * @param {string} [options.userColor] - Avatar color saved on copied cards
 * @returns {Object} A new columns map (re-prefixed keys)
 */
function cloneColumnStructure(sourceColumns, sourceColumnOrder, { copyColumnIds = [], uid = null, now = Date.now(), skipOthersCards = false, votesOf = null, displayName = '', userColor = '' } = {}) {
  const columnsObj = {};
  const ordered = sortColumnEntries(sourceColumns, sourceColumnOrder);

  ordered.forEach(([columnId, column], index) => {
    const prefix = index < 26 ? ALPHABET[index] : `col${index}`;
    const cards = copyColumnIds.includes(columnId)
      ? copyCards(column, { uid, now, skipOthersCards, votesOf, displayName, userColor })
      : {};
    // `order` keeps the source display order; IDs past z_ (col26_…) wouldn't sort by ID.
    const newColumn = { title: column?.title || '', cards, order: index };
    if (column?.defaultTimerSeconds) {
      newColumn.defaultTimerSeconds = column.defaultTimerSeconds;
    }
    columnsObj[`${prefix}_${generateId()}`] = newColumn;
  });

  return columnsObj;
}

// Firebase drops empty objects and nulls, so normalize them away before comparing.
function withoutEmpty(value) {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== 'object') return value;
  const result = {};
  Object.entries(value).forEach(([key, child]) => {
    const normalized = withoutEmpty(child);
    if (normalized !== undefined) result[key] = normalized;
  });
  return Object.keys(result).length ? result : undefined;
}

function isSameNormalized(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && isSameNormalized(a[key], b[key]));
}

// True when stored board data still matches what was written, as Firebase would store it.
function isSameData(stored, written) {
  return isSameNormalized(withoutEmpty(stored), withoutEmpty(written));
}

/**
 * Hook for board series operations — linking boards into an ordered chain so
 * users can page back to previous boards (e.g. to review a prior retro's
 * commitments). Pointers are stored on the board nodes in Firebase so the
 * relationship is shared with everyone, not local to one browser.
 *
 *   boards/{boardId}/previousBoardId
 *   boards/{boardId}/nextBoardId
 *
 * @param {Object} params
 * @param {string|null} params.boardId - Current board ID
 * @param {Object|null} params.user - Current Firebase user
 * @returns {Object} Series operations
 */
export const useBoardSeries = ({ boardId, user, displayName = '', userColor = '' }) => {
  /**
   * Create the next board in the series: clones the current board's column
   * structure and settings (with empty cards, or copies of the cards in the
   * chosen columns), links the two boards together, and returns the new board
   * ID so the caller can navigate to it.
   *
   * @param {Object} [options]
   * @param {string[]} [options.copyColumnIds] - Current board's column IDs whose cards to copy
   * @returns {Promise<string|null>} The new board ID, or null if unavailable
   */
  const startNextBoard = useCallback(async ({ copyColumnIds = [] } = {}) => {
    if (!boardId || !user) return null;

    const currentSnapshot = await get(ref(database, `boards/${boardId}`));
    const currentData = currentSnapshot.val() || {};

    const newBoardId = generateId();

    // Clone settings verbatim to keep the same "shape", but reset the
    // transient workflow position so the new board starts fresh.
    const settings = { ...(currentData.settings || {}) };
    // Teammates' cards are hidden during Add, so they aren't copied then either
    const sourcePhase = settings.workflowPhase || WORKFLOW_PHASES.CREATION;
    const skipOthersCards = shouldObfuscateCards(sourcePhase, settings.retrospectiveMode);
    // Copy in the order this user sees: by votes when sorting by them, counting
    // only their own votes while teammates' are hidden
    const hideOthersVotes = !!settings.retrospectiveMode &&
      !areOthersInteractionsVisible(sourcePhase, settings.retrospectiveMode);
    const votesOf = settings.sortByVotes
      ? item => getVisibleVotes(item, user.uid, hideOthersVotes)
      : null;
    settings.workflowPhase = WORKFLOW_PHASES.CREATION;
    settings.resultsViewIndex = 0;

    const now = Date.now();
    const initialData = {
      title: refreshBoardTitleDate(currentData.title) || DEFAULT_BOARD_TITLE,
      created: now,
      owner: user.uid,
      columns: cloneColumnStructure(currentData.columns, currentData.columnOrder, { copyColumnIds, uid: user.uid, now, skipOthersCards, votesOf, displayName, userColor }),
      settings,
      previousBoardId: boardId
    };

    await withRetry(() => set(ref(database, `boards/${newBoardId}`), initialData), {
      operationName: 'Create next board in series'
    });

    // The forward link is published to local listeners before the server
    // confirms it, so this user (or, once confirmed, collaborators) may already
    // have followed Next and used the new board: added cards, started its
    // successor or opened it. Delete it only while it is still exactly as
    // created; otherwise keep it so nobody's work is lost. Resolves to whether
    // it was deleted.
    const removeNewBoardIfUnused = async () => {
      try {
        const result = await runTransaction(
          ref(database, `boards/${newBoardId}`),
          // A null (uncached first run or already gone) stays null, which
          // lets the transaction rerun with the server value if it differs.
          current => (current === null || isSameData(current, initialData) ? null : undefined)
        );
        return result.committed;
      } catch {
        // Ignore: best effort, so the original error reaches the caller, and
        // keep the board when unsure.
        return false;
      }
    };

    // Link the current board forward to the new one. Nothing else has been
    // changed yet, so a failure only needs the (unused) new board removed.
    try {
      await withRetry(
        () => set(ref(database, `boards/${boardId}/nextBoardId`), newBoardId),
        { operationName: 'Link board to next' }
      );
    } catch (error) {
      await removeNewBoardIfUnused();
      throw error;
    }

    // If the current board already had a successor, detach its back-pointer so
    // it doesn't keep claiming this board as its predecessor.
    const oldNextId = currentData.nextBoardId;
    if (oldNextId) {
      try {
        await withRetry(
          () => remove(ref(database, `boards/${oldNextId}/previousBoardId`)),
          { operationName: 'Detach replaced next board' }
        );
      } catch (error) {
        // Keep a new board someone already used, and the link to it.
        if (await removeNewBoardIfUnused()) {
          // The old successor still points back here, so point this board at
          // it again, but only while the forward link is still ours: if a
          // collaborator has since linked another next board, keep theirs.
          try {
            await runTransaction(
              ref(database, `boards/${boardId}/nextBoardId`),
              // The SDK may first run this against an uncached null; returning
              // it unchanged lets the transaction rerun with the server value.
              current => {
                if (current === newBoardId) return oldNextId;
                return current === null ? null : undefined;
              }
            );
          } catch {
            // Ignore: best effort.
          }
        }
        throw error;
      }
    }

    return newBoardId;
  }, [boardId, user, displayName, userColor]);

  /**
   * Link the current board to a previously-created board as its predecessor.
   * Sets a doubly-linked pointer pair so the pager can page in both directions.
   *
   * Refuses links that would create a cycle (the current board already appears
   * earlier in the target's chain), and detaches any pointers the new link
   * replaces so no dangling back-references are left behind. If a write
   * fails, the pointers already changed are restored (best effort) and the
   * original error is rethrown.
   *
   * @param {string} previousBoardId - The board ID to link as the previous board
   * @returns {Promise<boolean>} True when linked, false on invalid input/missing board/cycle
   */
  const linkToPreviousBoard = useCallback(
    async (previousBoardId) => {
      if (!boardId || !user) return false;
      const trimmed = (previousBoardId || '').trim();
      if (!isValidBoardId(trimmed) || trimmed === boardId) return false;

      // Make sure the target board actually exists before linking.
      const targetSnapshot = await get(ref(database, `boards/${trimmed}`));
      if (!targetSnapshot.exists()) return false;
      const targetData = targetSnapshot.val() || {};

      // Cycle guard: walk the target's predecessor chain — if the current
      // board is already an ancestor, this link would make the series loop.
      let ancestorId = targetData.previousBoardId;
      for (let hops = 0; ancestorId && hops < MAX_CHAIN_WALK; hops++) {
        if (ancestorId === boardId) return false;
        const ancestorSnapshot = await get(
          ref(database, `boards/${ancestorId}/previousBoardId`)
        );
        ancestorId = ancestorSnapshot.val();
      }

      // Each completed write pushes its undo, so a failure part-way through
      // can put the series back the way it was.
      const undo = [];
      try {
        // If this board already had a different predecessor, detach that
        // board's forward pointer so it no longer claims this board as its
        // successor.
        const oldPreviousSnapshot = await get(
          ref(database, `boards/${boardId}/previousBoardId`)
        );
        const oldPreviousId = oldPreviousSnapshot.val();
        if (oldPreviousId && oldPreviousId !== trimmed) {
          await withRetry(
            () => remove(ref(database, `boards/${oldPreviousId}/nextBoardId`)),
            { operationName: 'Detach replaced previous board' }
          );
          undo.push(() => set(ref(database, `boards/${oldPreviousId}/nextBoardId`), boardId));
        }

        // If the target already had a different successor, detach its
        // back-pointer for the same reason.
        const oldTargetNextId = targetData.nextBoardId;
        if (oldTargetNextId && oldTargetNextId !== boardId) {
          await withRetry(
            () => remove(ref(database, `boards/${oldTargetNextId}/previousBoardId`)),
            { operationName: "Detach target's replaced next board" }
          );
          undo.push(() => set(ref(database, `boards/${oldTargetNextId}/previousBoardId`), trimmed));
        }

        await withRetry(
          () => set(ref(database, `boards/${boardId}/previousBoardId`), trimmed),
          { operationName: 'Link board to previous' }
        );
        undo.push(() => (oldPreviousId
          ? set(ref(database, `boards/${boardId}/previousBoardId`), oldPreviousId)
          : remove(ref(database, `boards/${boardId}/previousBoardId`))));

        await withRetry(
          () => set(ref(database, `boards/${trimmed}/nextBoardId`), boardId),
          { operationName: 'Link previous board forward' }
        );
      } catch (error) {
        for (const step of undo.reverse()) {
          try {
            await step();
          } catch {
            // Ignore: rollback is best effort, so the original error reaches the caller.
          }
        }
        throw error;
      }

      return true;
    },
    [boardId, user]
  );

  /**
   * Detach the current board from its series, removing its own pointers. When
   * the board sits in the middle of a chain, its two neighbours are spliced
   * together so the rest of the series stays intact; at either end, the lone
   * neighbour's reciprocal pointer is simply removed.
   *
   * The pointer writes are not atomic, so if any of them fails the writes
   * already made are reverted (best effort) and the original error is
   * rethrown, leaving the series as it was.
   *
   * @returns {Promise<void>}
   */
  const unlinkFromSeries = useCallback(async () => {
    if (!boardId || !user) return;

    const currentSnapshot = await get(ref(database, `boards/${boardId}`));
    const currentData = currentSnapshot.val() || {};
    const { previousBoardId, nextBoardId } = currentData;

    // Each step writes one pointer path: a value to set, or null to remove.
    const steps = [];
    if (previousBoardId && nextBoardId) {
      // Middle of the chain: splice the neighbours together.
      steps.push(
        { path: `boards/${previousBoardId}/nextBoardId`, value: nextBoardId, operationName: 'Splice previous neighbour forward' },
        { path: `boards/${nextBoardId}/previousBoardId`, value: previousBoardId, operationName: 'Splice next neighbour backward' }
      );
    } else if (previousBoardId) {
      steps.push({ path: `boards/${previousBoardId}/nextBoardId`, value: null, operationName: 'Unlink previous neighbour' });
    } else if (nextBoardId) {
      steps.push({ path: `boards/${nextBoardId}/previousBoardId`, value: null, operationName: 'Unlink next neighbour' });
    }
    steps.push(
      { path: `boards/${boardId}/previousBoardId`, value: null, operationName: 'Remove own previous pointer', previousValue: previousBoardId ?? null },
      { path: `boards/${boardId}/nextBoardId`, value: null, operationName: 'Remove own next pointer', previousValue: nextBoardId ?? null }
    );

    const writePointer = (path, value) =>
      value === null || value === undefined
        ? remove(ref(database, path))
        : set(ref(database, path), value);

    const completed = [];
    try {
      for (const step of steps) {
        let previousValue = step.previousValue;
        if (previousValue === undefined) {
          const previousSnapshot = await get(ref(database, step.path));
          previousValue = previousSnapshot.val() ?? null;
        }
        await withRetry(() => writePointer(step.path, step.value), {
          operationName: step.operationName
        });
        completed.push({ path: step.path, value: step.value ?? null, previousValue });
      }
    } catch (error) {
      // Undo in reverse order; a failed revert must not mask the original error.
      // Restore a pointer only while it still holds what this unlink wrote, so
      // a collaborator's concurrent relink is kept. The SDK may first run the
      // update against an uncached null; returning it unchanged lets the
      // transaction rerun with the server value.
      for (const { path, value, previousValue } of completed.reverse()) {
        try {
          await runTransaction(ref(database, path), current => {
            if ((current ?? null) === value) return previousValue;
            return current === null ? null : undefined;
          });
        } catch {
          // Best effort.
        }
      }
      throw error;
    }
  }, [boardId, user]);

  return {
    startNextBoard,
    linkToPreviousBoard,
    unlinkFromSeries
  };
};
