import { ref, set, remove } from 'firebase/database';
import { useState, useCallback, useEffect, useRef } from 'react';
import { groupExistingCards, patchExistingNode, removeEmptyColumn, removeUnchangedColumn, restoreCardToColumn, setChildOfExistingNode, setChildrenOfExistingNode, supersedeChildWrites, ungroupInColumn } from '../utils/cardEdit';
import { moveCardInColumns } from '../utils/cardMove';
import { database } from '../utils/firebase';
import { isMacPlatform } from '../utils/platform';

const MAX_HISTORY = 50;

/**
 * Action types for the undo/redo system.
 *
 * Each recorded action stores the information needed to reverse it.
 * The `undo` array contains Firebase write operations to run when undoing,
 * and the `redo` array stores the operations to replay when redoing.
 *
 * Operation shape: { type: 'set' | 'remove', path: string, value?: any }
 * or { type: 'patch', path: string, values: Object }, which merges values (null removes a field)
 * into the node only if it still exists, and fails otherwise,
 * or { type: 'setChild', path: string, child: string, value: any }, which writes value at the
 * child path (e.g. `comments/{id}`) inside the node only if it still exists, and fails otherwise,
 * or { type: 'setChildren', path: string, children: { [childPath]: any } }, which writes every entry
 * inside the node in one transaction (all or nothing) only if it still exists, and fails otherwise,
 * or { type: 'group', path: string, groupId: string, value: Object }, which writes the group into
 * the column at path and sets groupId on only its cards that still exist, and fails if none do,
 * or { type: 'ungroup', path: string, groupId: string }, which removes the group from the column at
 * path and clears groupId on every card currently pointing at it, in one transaction from current
 * state (cards moved to another group keep theirs; a missing group or column is a no-op),
 * or { type: 'move', path: string, cardId, fromColumnId, toColumnId, groupId, beforeCardId? }, which
 * moves the card between the columns at path (into groupId, or out of any group when null) against
 * their current state, adding or removing only this card in groups' cardIds (inserted before
 * beforeCardId when that card is still in the group, else appended), and fails if the card is no
 * longer in fromColumnId or the group is gone,
 * or { type: 'restoreCard', path: string, cardId: string, value: Object }, which writes the deleted
 * card back into the column at path only if the column still exists (failing otherwise), ungrouped
 * when its group is gone and re-added to the group's cardIds when the group no longer lists it,
 * or { type: 'removeEmptyColumn', path: string }, which removes the column at path only while it has
 * no cards and no groups, and fails without writing otherwise,
 * or { type: 'removeUnchangedColumn', path: string, cardIds: string[], groupIds: string[] }, which
 * removes the column at path only while all its cards and groups are among cardIds/groupIds, and
 * fails without writing otherwise.
 */

/**
 * Hook that manages an undo/redo history stack for Firebase operations.
 *
 * @param {Object} params
 * @param {string|null} params.boardId - Current board ID (clears history on change)
 * @param {Function} params.showNotification - Notification function from NotificationContext
 * @param {boolean} [params.enabled=true] - When false (board missing or not loaded), undo/redo
 *   and their shortcuts do nothing, so no history entry can write to the board
 * @returns {Object} Undo/redo state and operations
 */
export const useUndoRedo = ({ boardId, showNotification, enabled = true }) => {
  // History lives in refs so undo/redo stay stable and always act on the
  // current stacks, even when called from a callback captured earlier
  // (e.g. a toast's Undo action). State mirrors it for rendering.
  const pastRef = useRef([]);
  const futureRef = useRef([]);
  const [past, setPastState] = useState([]);
  const [future, setFutureState] = useState([]);

  const setPast = useCallback((next) => {
    pastRef.current = typeof next === 'function' ? next(pastRef.current) : next;
    setPastState(pastRef.current);
  }, []);

  const setFuture = useCallback((next) => {
    futureRef.current = typeof next === 'function' ? next(futureRef.current) : next;
    setFutureState(futureRef.current);
  }, []);

  // Track whether an undo/redo is currently executing to avoid recording it
  const isUndoRedoRef = useRef(false);

  // A ref so callbacks captured earlier (e.g. a toast's Undo action) see the current value
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  // Clear history when board changes
  useEffect(() => {
    setPast([]);
    setFuture([]);
  }, [boardId, setPast, setFuture]);

  /**
   * Execute an array of Firebase operations.
   * @param {Array<{type: 'set'|'remove'|'patch'|'setChild'|'setChildren'|'group'|'ungroup'|'move'|'restoreCard'|'removeEmptyColumn'|'removeUnchangedColumn', path: string, value?: any, values?: Object, child?: string, children?: Object, groupId?: string, cardId?: string, cardIds?: string[], groupIds?: string[]}>} operations
   */
  const executeOperations = useCallback(async (operations) => {
    const promises = operations.map(op => {
      if (op.type === 'patch') {
        return patchExistingNode(op.path, op.values);
      }
      if (op.type === 'setChild') {
        return setChildOfExistingNode(op.path, op.child, op.value);
      }
      if (op.type === 'setChildren') {
        return setChildrenOfExistingNode(op.path, op.children);
      }
      if (op.type === 'group') {
        return groupExistingCards(op.path, op.groupId, op.value);
      }
      if (op.type === 'ungroup') {
        return ungroupInColumn(op.path, () => [op.groupId]);
      }
      if (op.type === 'restoreCard') {
        return restoreCardToColumn(op.path, op.cardId, op.value);
      }
      if (op.type === 'move') {
        return moveCardInColumns(op.path, op);
      }
      if (op.type === 'removeEmptyColumn') {
        return removeEmptyColumn(op.path);
      }
      if (op.type === 'removeUnchangedColumn') {
        return supersedeChildWrites(op.path, removeUnchangedColumn(op.path, op.cardIds, op.groupIds));
      }
      const dbRef = ref(database, op.path);
      if (op.type === 'set') {
        return set(dbRef, op.value);
      }
      return supersedeChildWrites(op.path, remove(dbRef));
    });
    await Promise.all(promises);
  }, []);

  /**
   * Record an undoable action. Call this AFTER the action has been performed.
   *
   * @param {Object} action
   * @param {string} action.description - Human-readable description (e.g. "Card deleted")
   * @param {Array} action.undo - Operations to run to undo this action
   * @param {Array} action.redo - Operations to run to redo this action
   */
  const recordAction = useCallback((action) => {
    // Don't record actions triggered by undo/redo itself
    if (isUndoRedoRef.current) {
      return;
    }

    setPast(prev => {
      const newPast = [...prev, action];
      // Trim to max history size
      if (newPast.length > MAX_HISTORY) {
        return newPast.slice(newPast.length - MAX_HISTORY);
      }
      return newPast;
    });
    // Any new action clears the redo stack
    setFuture([]);
  }, [setPast, setFuture]);

  /**
   * Drop a recorded action from history, e.g. when the write it recorded failed.
   *
   * @param {Object} action - The exact object passed to recordAction
   */
  const discardAction = useCallback((action) => {
    if (pastRef.current.includes(action)) {
      setPast(prev => prev.filter(a => a !== action));
    }
    if (futureRef.current.includes(action)) {
      setFuture(prev => prev.filter(a => a !== action));
    }
  }, [setPast, setFuture]);

  /**
   * Undo the last action. Ignored while another undo/redo is still saving,
   * so a repeated press can't run the same entry twice.
   */
  const undo = useCallback(async () => {
    const currentPast = pastRef.current;
    if (!enabledRef.current || isUndoRedoRef.current || currentPast.length === 0) {
      return;
    }

    const action = currentPast[currentPast.length - 1];
    isUndoRedoRef.current = true;

    try {
      await executeOperations(action.undo);
      setPast(prev => prev.slice(0, -1));
      setFuture(prev => [action, ...prev]);

      if (showNotification) {
        showNotification(`Undid: ${action.description}`);
      }
    } catch (error) {
      console.error('Error undoing action:', error);
      if (showNotification) {
        showNotification('Undo failed');
      }
    } finally {
      isUndoRedoRef.current = false;
    }
  }, [executeOperations, showNotification, setPast, setFuture]);

  /**
   * Redo the last undone action. Ignored while another undo/redo is still saving.
   */
  const redo = useCallback(async () => {
    if (!enabledRef.current || isUndoRedoRef.current || futureRef.current.length === 0) {
      return;
    }

    const action = futureRef.current[0];
    isUndoRedoRef.current = true;

    try {
      await executeOperations(action.redo);
      setFuture(prev => prev.slice(1));
      setPast(prev => [...prev, action]);

      if (showNotification) {
        showNotification(`Redid: ${action.description}`);
      }
    } catch (error) {
      console.error('Error redoing action:', error);
      if (showNotification) {
        showNotification('Redo failed');
      }
    } finally {
      isUndoRedoRef.current = false;
    }
  }, [executeOperations, showNotification, setPast, setFuture]);

  /**
   * Keyboard shortcut handler for Ctrl+Z / Cmd+Z (undo)
   * and Ctrl+Shift+Z / Cmd+Shift+Z (redo), plus Ctrl+Y (redo) off Mac.
   */
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const handleKeyDown = (e) => {
      // Don't intercept when user is typing in an input/textarea
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target.isContentEditable) {
        return;
      }
      // Leave the keys to the browser while a dialog covers the board
      if (document.querySelector('[aria-modal="true"]')) {
        return;
      }

      const key = e.key.toLowerCase();
      // Cmd+Y opens History on Mac browsers, so Ctrl+Y redo is Windows/Linux only.
      if (key === 'y' && e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && !isMacPlatform()) {
        e.preventDefault();
        e.stopPropagation();
        redo();
        return;
      }

      const isMod = e.metaKey || e.ctrlKey;
      if (!isMod || key !== 'z') {
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      if (e.shiftKey) {
        redo();
      } else {
        undo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, undo, redo]);

  return {
    recordAction,
    discardAction,
    undo,
    redo,
    canUndo: enabled && past.length > 0,
    canRedo: enabled && future.length > 0,
    pastCount: past.length,
    futureCount: future.length
  };
};
