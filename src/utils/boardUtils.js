import { ref, runTransaction, set } from 'firebase/database';
import { formatBoardDate } from './boardTitle';
import { setChildrenOfExistingNode } from './cardEdit';
import { getMovedColumnOrders, getNextColumnOrder, sortColumnEntries } from './columnOrder';
import { database } from './firebase';
import { generateId } from './ids';
import { serverNow } from './serverTime';
import { parseUrlSettings } from './urlSettings';
import { WORKFLOW_PHASES } from './workflowUtils';

/**
 * Adds a new column to the board
 *
 * @param {string} boardId - The ID of the board
 * @param {string} title - The title of the column (default: 'New Column')
 * @param {Object} [columns] - The board's current columns, used to place the new column last
 * @returns {Promise<string>} - A promise that resolves with the new column ID when the column is added
 */
export function addColumn(boardId, title = 'New Column', columns = {}) {
  if (!boardId) {
    return Promise.reject(new Error('Board ID is required'));
  }

  const columnId = generateId();
  const columnData = {
    title,
    cards: {},
    order: getNextColumnOrder(columns)
  };

  // Create a direct reference to the column path
  const columnRef = ref(database, `boards/${boardId}/columns/${columnId}`);

  // Return the promise for the caller to handle notifications
  return set(columnRef, columnData).then(() => columnId);
}

const MAX_CANCELLED_MOVE_RETRIES = 3;

const COLUMN_MOVE_FAILED_MESSAGE = 'Column cannot be moved';

/**
 * Moves a column one step left or right. The new ordering is computed in one
 * transaction on the board from the server's current `columns` and
 * `columnOrder`, so a stale snapshot can't swap with a deleted neighbour or
 * revert someone else's move. Only `columnOrder` changes, never the column
 * nodes, and a missing board is never recreated.
 *
 * @param {string} boardId - The ID of the board
 * @param {string} columnId - The column to move
 * @param {'left'|'right'} direction - Which way to move it
 * @returns {Promise<{previous: Object, next: Object}>} - Resolves with the columnId → rank maps of the
 *   server's display order before the move and the one written, both from the committed transaction run;
 *   rejects without writing if the board or column is gone or the column is already at that edge
 */
export async function moveColumn(boardId, columnId, direction) {
  if (!boardId) {
    throw new Error('Board ID is required');
  }
  let written;
  const applyMove = board => {
    if (board === null) {
      // Committing null on a missing board is a no-op; if the server has it, it reruns with it
      return null;
    }
    const next = getMovedColumnOrders(board.columns, board.columnOrder, columnId, direction);
    // Full rank map of the order shown before the move, so undo restores it even on boards
    // that had no columnOrder yet without reverting a move this run didn't see
    const previous = Object.fromEntries(
      sortColumnEntries(board.columns, board.columnOrder).map(([id], rank) => [id, rank])
    );
    written = next ? { previous, next } : null;
    return next ? { ...board, columnOrder: next } : undefined;
  };

  // The SDK cancels a pending transaction with Error('set') when this client writes a path inside
  // the board (e.g. a card edit); retry those instead of failing the move
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await runTransaction(ref(database, `boards/${boardId}`), applyMove);
      if (!result.committed || !result.snapshot.exists()) {
        throw new Error(COLUMN_MOVE_FAILED_MESSAGE);
      }
      return written;
    } catch (error) {
      if (error?.message !== 'set' || attempt >= MAX_CANCELLED_MOVE_RETRIES) {
        throw error;
      }
    }
  }
}

/**
 * Adds a new card to a column
 *
 * @param {string} boardId - The ID of the board
 * @param {string} columnId - The ID of the column
 * @param {string} content - The content of the card
 * @param {object} user - The user object who created the card
 * @returns {Promise<string>} - A promise that resolves with the new card ID when the card is added
 */
export function addCard(boardId, columnId, content, user = null, displayName = '', userColor = '') {
  if (!boardId) {
    return Promise.reject(new Error('Board ID is required'));
  }
  if (!columnId) {
    return Promise.reject(new Error('Column ID is required'));
  }
  if (!content || !content.trim()) {
    return Promise.reject(new Error('Card content is required'));
  }

  return addCardsWithData(boardId, columnId, [content], user, displayName, userColor)
    .then(([card]) => card.id);
}

/**
 * Adds several cards to a column at once, e.g. from a pasted list.
 * Earlier items get a later `created` time so they appear first in the
 * newest-first column order.
 *
 * @param {string} boardId - The ID of the board
 * @param {string} columnId - The ID of the column
 * @param {string[]} contents - Card contents, in display order
 * @param {object} user - The user object who created the cards
 * @returns {Promise<string[]>} - Resolves with the new card IDs, in the same order as contents
 */
export function addCards(boardId, columnId, contents, user = null, displayName = '', userColor = '') {
  return addCardsWithData(boardId, columnId, contents, user, displayName, userColor)
    .then(cards => cards.map(card => card.id));
}

/**
 * Same as addCards, but resolves with the written card data too, so callers
 * can record undo/redo operations for the new cards.
 *
 * @param {Function} [onCards] - Called synchronously with the new cards just before they are
 *   written, so a caller can record history in the order the add happened, before a retry
 * @returns {Promise<{id: string, data: object}[]>} - The new cards, in the same order as contents
 */
export function addCardsWithData(boardId, columnId, contents, user = null, displayName = '', userColor = '', onCards = null) {
  if (!boardId) {
    return Promise.reject(new Error('Board ID is required'));
  }
  if (!columnId) {
    return Promise.reject(new Error('Column ID is required'));
  }
  const items = (contents || []).filter(content => content && content.trim());
  if (items.length === 0) {
    return Promise.reject(new Error('Card content is required'));
  }

  // Server-aligned, so comparing it with flowStartedAt from another device isn't thrown off by clock skew
  const now = serverNow();
  const cards = items.map((content, index) => ({
    id: generateId(),
    data: buildCardData(content, now - index, user, displayName, userColor)
  }));
  // One transaction on the column: if someone deleted it, nothing is written and the add rejects,
  // instead of a plain set() recreating it as an untitled column holding just these cards
  const children = Object.fromEntries(cards.map(card => [`cards/${card.id}`, card.data]));
  onCards?.(cards);

  return setChildrenOfExistingNode(`boards/${boardId}/columns/${columnId}`, children).then(() => cards);
}

function buildCardData(content, created, user, displayName, userColor) {
  return {
    content: content.trim(),
    votes: 0,
    created,
    createdBy: user ? user.uid : null,
    displayName: displayName || '',
    userColor: userColor || '' // Used for author avatar (not card border)
  };
}

const CREATE_RETRY_DELAY_MS = 1000;

function isPermissionDenied(error) {
  return error?.code === 'PERMISSION_DENIED' || String(error?.message || '').startsWith('PERMISSION_DENIED');
}

/**
 * Creates a new board from a template definition.
 *
 * @param {Object} params
 * @param {(string|{title: string, defaultTimerSeconds?: number})[]} params.columns - Column definitions (strings or objects with optional timer defaults)
 * @param {string} [params.templateName] - Template name (board title becomes "<name> – <date>")
 * @param {Object} params.user - Firebase user object with uid
 * @param {string} [params.queryString] - URL query string for settings overrides
 * @param {Object} [params.settingsOverrides] - Direct settings overrides (e.g. template defaults)
 * @returns {Promise<string>} Resolves with the new board ID
 */
export function createBoardFromTemplate({ columns, templateName = null, user, queryString = '', settingsOverrides = {} }) {
  if (!user || !user.uid) {
    return Promise.reject(new Error('User is required'));
  }

  const date = formatBoardDate();
  const boardTitle = `${templateName || 'Board'} – ${date}`;
  const parsed = parseUrlSettings(queryString);

  const newBoardId = generateId();
  const newBoardRef = ref(database, `boards/${newBoardId}`);

  const columnsToCreate = columns || ['To Do', 'In Progress', 'Done'];
  const columnsObj = {};
  const alphabet = 'abcdefghijklmnopqrstuvwxyz';

  columnsToCreate.forEach((columnDef, index) => {
    const prefix = index < 26 ? alphabet[index] : `col${index}`;
    // Support both string and object column definitions
    const isObject = typeof columnDef === 'object' && columnDef !== null;
    const columnData = {
      title: isObject ? columnDef.title : columnDef,
      cards: {}
    };
    if (isObject && columnDef.defaultTimerSeconds) {
      columnData.defaultTimerSeconds = columnDef.defaultTimerSeconds;
    }
    columnsObj[`${prefix}_${generateId()}`] = columnData;
  });

  // Only allow a safe subset of settings to be overridden on creation
  const allowedOverrideKeys = ['votingEnabled', 'downvotingEnabled', 'multipleVotesAllowed', 'votesPerUser', 'retrospectiveMode', 'sortByVotes', 'showDisplayNames', 'workflowPhase'];
  const sanitizedOverrides = {};
  // Explicit URL settings take precedence over template defaults.
  for (const overrides of [settingsOverrides, parsed.boardSettings]) {
    if (overrides && typeof overrides === 'object') {
      allowedOverrideKeys.forEach(k => {
        if (overrides[k] !== undefined) {
          sanitizedOverrides[k] = overrides[k];
        }
      });
    }
  }

  const initialData = {
    title: boardTitle,
    created: Date.now(),
    owner: user.uid,
    columns: columnsObj,
    settings: {
      // Voting is off by default; the steps require it
      votingEnabled: sanitizedOverrides.retrospectiveMode === true,
      downvotingEnabled: false,
      multipleVotesAllowed: false,
      votesPerUser: 5,
      sortByVotes: false,
      retrospectiveMode: false,
      workflowPhase: WORKFLOW_PHASES.CREATION,
      resultsViewIndex: 0,
      ...sanitizedOverrides
    }
  };

  // Right after anonymous sign-in the database connection may not have the
  // new auth token yet, so the first write can be denied; retry it once.
  return set(newBoardRef, initialData)
    .catch(error => {
      if (!isPermissionDenied(error)) throw error;
      return new Promise(resolve => setTimeout(resolve, CREATE_RETRY_DELAY_MS))
        .then(() => set(newBoardRef, initialData));
    })
    .then(() => newBoardId);
}
