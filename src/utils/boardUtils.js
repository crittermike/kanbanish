import { ref, set } from 'firebase/database';
import { formatBoardDate } from './boardTitle';
import { setChildrenOfExistingNode } from './cardEdit';
import { database } from './firebase';
import { generateId } from './ids';
import { parseUrlSettings } from './urlSettings';
import { WORKFLOW_PHASES } from './workflowUtils';

/**
 * Adds a new column to the board
 *
 * @param {string} boardId - The ID of the board
 * @param {string} title - The title of the column (default: 'New Column')
 * @returns {Promise<string>} - A promise that resolves with the new column ID when the column is added
 */
export function addColumn(boardId, title = 'New Column') {
  if (!boardId) {
    return Promise.reject(new Error('Board ID is required'));
  }

  const columnId = generateId();
  const columnData = {
    title,
    cards: {}
  };

  // Create a direct reference to the column path
  const columnRef = ref(database, `boards/${boardId}/columns/${columnId}`);

  // Return the promise for the caller to handle notifications
  return set(columnRef, columnData).then(() => columnId);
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

  const now = Date.now();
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

  return set(newBoardRef, initialData).then(() => newBoardId);
}
