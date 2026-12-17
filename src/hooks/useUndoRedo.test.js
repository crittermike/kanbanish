import { renderHook, act } from '@testing-library/react';
import { set, remove, runTransaction } from 'firebase/database';
import { vi, describe, test, beforeEach, afterEach, expect } from 'vitest';
import { supersedeChildWrites } from '../utils/cardEdit';
import { useUndoRedo } from './useUndoRedo';

vi.mock('../utils/firebase', () => ({
  database: {}
}));

vi.mock('firebase/database', () => ({
  ref: vi.fn(() => 'mock-ref'),
  set: vi.fn(() => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve()),
  runTransaction: vi.fn()
}));

describe('useUndoRedo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('initial state has canUndo=false, canRedo=false, pastCount=0, futureCount=0', () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
    expect(result.current.pastCount).toBe(0);
    expect(result.current.futureCount).toBe(0);
  });

  test('recordAction adds to past stack and sets canUndo to true', () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'test action',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    expect(result.current.pastCount).toBe(1);
    expect(result.current.canUndo).toBe(true);
  });

  test('recordAction clears future stack (redo is invalidated by new action)', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action1 = {
      description: 'action 1',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old1' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new1' }]
    };
    const action2 = {
      description: 'action 2',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old2' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new2' }]
    };

    act(() => {
      result.current.recordAction(action1);
    });

    await act(async () => {
      await result.current.undo();
    });

    expect(result.current.futureCount).toBe(1);

    act(() => {
      result.current.recordAction(action2);
    });

    expect(result.current.futureCount).toBe(0);
  });

  test('undo moves last action from past to future and calls executeOperations with action.undo', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'test action',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    await act(async () => {
      await result.current.undo();
    });

    expect(result.current.pastCount).toBe(0);
    expect(result.current.futureCount).toBe(1);
    expect(set).toHaveBeenCalledWith('mock-ref', 'old');
  });

  test('undo captured before an action is recorded still undoes that action', async () => {
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification: vi.fn() }));
    const earlierUndo = result.current.undo;

    act(() => {
      result.current.recordAction({
        description: 'Column deleted',
        undo: [{ type: 'set', path: 'boards/board-1/columns/c1', value: 'column' }],
        redo: [{ type: 'remove', path: 'boards/board-1/columns/c1' }]
      });
    });

    await act(async () => {
      await earlierUndo();
    });

    expect(set).toHaveBeenCalledWith('mock-ref', 'column');
    expect(result.current.pastCount).toBe(0);
    expect(result.current.futureCount).toBe(1);
  });

  test('undo shows notification "Undid: {description}"', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'Card deleted',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    await act(async () => {
      await result.current.undo();
    });

    expect(showNotification).toHaveBeenCalledWith('Undid: Card deleted');
  });

  test('undo with empty past does nothing', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    await act(async () => {
      await result.current.undo();
    });

    expect(result.current.pastCount).toBe(0);
    expect(showNotification).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  test('redo moves first action from future to past and calls executeOperations with action.redo', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'test action',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    await act(async () => {
      await result.current.undo();
    });

    vi.clearAllMocks();

    await act(async () => {
      await result.current.redo();
    });

    expect(result.current.pastCount).toBe(1);
    expect(result.current.futureCount).toBe(0);
    expect(set).toHaveBeenCalledWith('mock-ref', 'new');
  });

  test('redo shows notification "Redid: {description}"', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'Card created',
      undo: [{ type: 'remove', path: 'boards/board-1/cards/card-1' }],
      redo: [{ type: 'set', path: 'boards/board-1/cards/card-1', value: 'new card' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    await act(async () => {
      await result.current.undo();
    });

    showNotification.mockClear();

    await act(async () => {
      await result.current.redo();
    });

    expect(showNotification).toHaveBeenCalledWith('Redid: Card created');
  });

  test('redo with empty future does nothing', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    await act(async () => {
      await result.current.redo();
    });

    expect(result.current.futureCount).toBe(0);
    expect(showNotification).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  test('undo, redo and their shortcuts write nothing while disabled', async () => {
    const showNotification = vi.fn();
    const { result, rerender } = renderHook(
      ({ enabled }) => useUndoRedo({ boardId: 'board-1', showNotification, enabled }),
      { initialProps: { enabled: true } }
    );
    act(() => {
      result.current.recordAction({
        description: 'Board renamed',
        undo: [{ type: 'set', path: 'boards/board-1/title', value: 'old' }],
        redo: [{ type: 'set', path: 'boards/board-1/title', value: 'new' }]
      });
    });
    const capturedUndo = result.current.undo;

    rerender({ enabled: false });
    expect(result.current.canUndo).toBe(false);

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
      await capturedUndo();
      await result.current.redo();
    });

    expect(set).not.toHaveBeenCalled();
    expect(showNotification).not.toHaveBeenCalled();
    expect(result.current.pastCount).toBe(1);

    rerender({ enabled: true });
    expect(result.current.canUndo).toBe(true);
  });

  test('history clears when boardId changes', () => {
    const showNotification = vi.fn();
    const { result, rerender } = renderHook(
      ({ boardId }) => useUndoRedo({ boardId, showNotification }),
      { initialProps: { boardId: 'board-1' } }
    );

    const action = {
      description: 'test action',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    expect(result.current.pastCount).toBe(1);

    rerender({ boardId: 'board-2' });

    expect(result.current.pastCount).toBe(0);
    expect(result.current.futureCount).toBe(0);
  });

  test('MAX_HISTORY is enforced - record 51 actions, verify only 50 in past', () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    act(() => {
      for (let i = 0; i < 51; i++) {
        const action = {
          description: `action ${i}`,
          undo: [{ type: 'set', path: `boards/board-1/test/${i}`, value: 'old' }],
          redo: [{ type: 'set', path: `boards/board-1/test/${i}`, value: 'new' }]
        };
        result.current.recordAction(action);
      }
    });

    expect(result.current.pastCount).toBe(50);
  });

  test('undo then redo restores original state', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'test action',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    const pastCountBefore = result.current.pastCount;

    await act(async () => {
      await result.current.undo();
    });

    const _pastCountAfterUndo = result.current.pastCount;
    const _futureCountAfterUndo = result.current.futureCount;

    await act(async () => {
      await result.current.redo();
    });

    expect(result.current.pastCount).toBe(pastCountBefore);
    expect(result.current.futureCount).toBe(0);
  });

  test('multiple undo/redo cycles work correctly', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action1 = {
      description: 'action 1',
      undo: [{ type: 'set', path: 'boards/board-1/test1', value: 'old1' }],
      redo: [{ type: 'set', path: 'boards/board-1/test1', value: 'new1' }]
    };
    const action2 = {
      description: 'action 2',
      undo: [{ type: 'set', path: 'boards/board-1/test2', value: 'old2' }],
      redo: [{ type: 'set', path: 'boards/board-1/test2', value: 'new2' }]
    };

    act(() => {
      result.current.recordAction(action1);
      result.current.recordAction(action2);
    });

    expect(result.current.pastCount).toBe(2);

    await act(async () => {
      await result.current.undo();
      await result.current.undo();
    });

    expect(result.current.pastCount).toBe(0);
    expect(result.current.futureCount).toBe(2);

    await act(async () => {
      await result.current.redo();
      await result.current.redo();
    });

    expect(result.current.pastCount).toBe(2);
    expect(result.current.futureCount).toBe(0);
  });

  test('keyboard shortcut Ctrl+Z triggers undo', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'test action',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    vi.clearAllMocks();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
    });

    expect(result.current.pastCount).toBe(0);
    expect(result.current.futureCount).toBe(1);
  });

  test('keyboard shortcut Ctrl+Shift+Z triggers redo', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'test action',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    await act(async () => {
      await result.current.undo();
    });

    expect(result.current.futureCount).toBe(1);

    vi.clearAllMocks();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true }));
    });

    expect(result.current.pastCount).toBe(1);
    expect(result.current.futureCount).toBe(0);
  });

  test('keyboard shortcut Cmd+Z triggers undo (metaKey)', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'test action',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    vi.clearAllMocks();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true }));
    });

    expect(result.current.pastCount).toBe(0);
    expect(result.current.futureCount).toBe(1);
  });

  test('keyboard shortcut is ignored when target is INPUT element', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'test action',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();

    await act(async () => {
      const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true });
      Object.defineProperty(event, 'target', { value: input, enumerable: true });
      window.dispatchEvent(event);
    });

    expect(result.current.pastCount).toBe(1);
    expect(result.current.futureCount).toBe(0);

    document.body.removeChild(input);
  });

  test('keyboard shortcut is ignored when target is TEXTAREA element', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'test action',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    const textarea = document.createElement('textarea');
    document.body.appendChild(textarea);
    textarea.focus();

    await act(async () => {
      const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true });
      Object.defineProperty(event, 'target', { value: textarea, enumerable: true });
      window.dispatchEvent(event);
    });

    expect(result.current.pastCount).toBe(1);
    expect(result.current.futureCount).toBe(0);

    document.body.removeChild(textarea);
  });

  test('keyboard shortcut is ignored when target is contentEditable', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'test action',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    const editable = document.createElement('div');
    editable.contentEditable = 'true';
    document.body.appendChild(editable);
    editable.focus();

    await act(async () => {
      const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true });
      Object.defineProperty(event, 'target', {
        value: editable,
        enumerable: true,
        configurable: true
      });
      editable.dispatchEvent(event);
    });

    expect(result.current.pastCount).toBe(1);
    expect(result.current.futureCount).toBe(0);

    document.body.removeChild(editable);
  });

  test('failed undo shows "Undo failed" notification', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'test action',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    set.mockRejectedValueOnce(new Error('Firebase error'));

    showNotification.mockClear();

    await act(async () => {
      await result.current.undo();
    });

    expect(showNotification).toHaveBeenCalledWith('Undo failed');
    expect(consoleError).toHaveBeenCalledWith('Error undoing action:', expect.any(Error));
  });

  test('failed redo shows "Redo failed" notification', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'test action',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    await act(async () => {
      await result.current.undo();
    });

    set.mockRejectedValueOnce(new Error('Firebase error'));

    showNotification.mockClear();

    await act(async () => {
      await result.current.redo();
    });

    expect(showNotification).toHaveBeenCalledWith('Redo failed');
    expect(consoleError).toHaveBeenCalledWith('Error redoing action:', expect.any(Error));
  });

  test('actions recorded during undo/redo execution are NOT recorded (isUndoRedoRef prevents it)', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'test action',
      undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
      redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    expect(result.current.pastCount).toBe(1);

    await act(async () => {
      await result.current.undo();
    });

    expect(result.current.pastCount).toBe(0);
  });

  describe('patch operations', () => {
    const cardPath = 'boards/board-1/columns/col-1/cards/card-1';
    const editAction = {
      description: 'Card edited',
      undo: [{ type: 'patch', path: cardPath, values: { content: 'Old', displayName: null } }],
      redo: [{ type: 'patch', path: cardPath, values: { content: 'New', displayName: 'Ann' } }]
    };
    let serverCard;

    beforeEach(() => {
      runTransaction.mockImplementation(async (_ref, update) => {
        serverCard = update(serverCard);
        return { committed: true, snapshot: { exists: () => serverCard !== null } };
      });
    });

    test('undo merges the old values into the current card, removing fields that were absent', async () => {
      serverCard = { content: 'New', displayName: 'Ann', createdBy: 'user-1', votes: 2 };
      const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification: vi.fn() }));
      act(() => {
        result.current.recordAction(editAction);
      });

      await act(async () => {
        await result.current.undo();
      });

      expect(serverCard).toEqual({ content: 'Old', createdBy: 'user-1', votes: 2 });
      expect(set).not.toHaveBeenCalled();
      expect(result.current.futureCount).toBe(1);
    });

    test('undo does not recreate a card another participant deleted or moved', async () => {
      serverCard = null;
      const showNotification = vi.fn();
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));
      act(() => {
        result.current.recordAction(editAction);
      });

      await act(async () => {
        await result.current.undo();
      });

      expect(serverCard).toBeNull();
      expect(showNotification).toHaveBeenCalledWith('Undo failed');
      expect(result.current.pastCount).toBe(1);
    });
  });

  describe('restoring a deleted card', () => {
    const columnPath = 'boards/board-1/columns/col-1';
    let serverColumn;
    const deleteAction = card => ({
      description: 'Card deleted',
      undo: [{ type: 'restoreCard', path: columnPath, cardId: 'card-1', value: card }],
      redo: [{ type: 'remove', path: `${columnPath}/cards/card-1` }]
    });
    const undoDelete = async (card, showNotification = vi.fn()) => {
      const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));
      act(() => {
        result.current.recordAction(deleteAction(card));
      });
      await act(async () => {
        await result.current.undo();
      });
      return result;
    };

    beforeEach(() => {
      runTransaction.mockImplementation(async (_ref, update) => {
        serverColumn = update(serverColumn);
        return { committed: true, snapshot: { exists: () => serverColumn !== null } };
      });
    });

    test('restores the card exactly when nothing else changed', async () => {
      const card = { content: 'Idea', createdBy: 'user-1', votes: 2 };
      serverColumn = { title: 'Went well', cards: { 'card-2': { content: 'Other' } } };

      const result = await undoDelete(card);

      expect(serverColumn).toEqual({ title: 'Went well', cards: { 'card-2': { content: 'Other' }, 'card-1': card } });
      expect(set).not.toHaveBeenCalled();
      expect(result.current.futureCount).toBe(1);
    });

    test('does not recreate a column someone else deleted', async () => {
      serverColumn = null;
      const showNotification = vi.fn();
      vi.spyOn(console, 'error').mockImplementation(() => {});

      const result = await undoDelete({ content: 'Idea' }, showNotification);

      expect(serverColumn).toBeNull();
      expect(set).not.toHaveBeenCalled();
      expect(showNotification).toHaveBeenCalledWith('Undo failed');
      expect(result.current.pastCount).toBe(1);
    });

    test('restores a grouped card ungrouped when its group was removed', async () => {
      serverColumn = { title: 'Went well', cards: {} };

      await undoDelete({ content: 'Idea', groupId: 'group-1' });

      expect(serverColumn.cards['card-1']).toEqual({ content: 'Idea' });
    });

    test('restores a grouped card into its group when the group still exists', async () => {
      const group = { name: 'Theme', cardIds: ['card-1', 'card-2'] };
      serverColumn = { title: 'Went well', cards: { 'card-2': { content: 'Other', groupId: 'group-1' } }, groups: { 'group-1': group } };

      await undoDelete({ content: 'Idea', groupId: 'group-1' });

      expect(serverColumn.cards['card-1']).toEqual({ content: 'Idea', groupId: 'group-1' });
      expect(serverColumn.groups['group-1']).toEqual(group);
    });

    test('re-adds the card to its group when the group exists without it in cardIds', async () => {
      serverColumn = {
        title: 'Went well',
        cards: { 'card-2': { content: 'Other', groupId: 'group-1' } },
        groups: { 'group-1': { name: 'Theme', cardIds: ['card-2'] } }
      };

      await undoDelete({ content: 'Idea', groupId: 'group-1' });

      expect(serverColumn.cards['card-1']).toEqual({ content: 'Idea', groupId: 'group-1' });
      expect(serverColumn.groups['group-1'].cardIds).toEqual(['card-2', 'card-1']);
    });

    test('does not restore the card again when this client deleted it while the undo was saving', async () => {
      serverColumn = { title: 'Went well', cards: {} };
      runTransaction.mockImplementationOnce(async () => {
        supersedeChildWrites(`${columnPath}/cards/card-1`, Promise.resolve());
        throw new Error('set');
      });

      const result = await undoDelete({ content: 'Idea' });

      expect(runTransaction).toHaveBeenCalledTimes(1);
      expect(serverColumn.cards).toEqual({});
      expect(result.current.futureCount).toBe(1);
    });

    test('retries the restore when this client failed to delete the card while the undo was saving', async () => {
      serverColumn = { title: 'Went well', cards: {} };
      runTransaction.mockImplementationOnce(async () => {
        supersedeChildWrites(`${columnPath}/cards/card-1`, Promise.reject(new Error('denied')));
        throw new Error('set');
      });

      await undoDelete({ content: 'Idea' });

      expect(runTransaction).toHaveBeenCalledTimes(2);
      expect(serverColumn.cards['card-1']).toEqual({ content: 'Idea' });
    });
  });

  describe('undoing "Column added"', () => {
    const columnPath = 'boards/board-1/columns/col-1';
    let serverColumn;
    const undoColumnAdd = async (showNotification = vi.fn()) => {
      const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));
      act(() => {
        result.current.recordAction({
          description: 'Column added',
          undo: [{ type: 'removeEmptyColumn', path: columnPath }],
          redo: [{ type: 'set', path: columnPath, value: { title: 'New Column', cards: {} } }]
        });
      });
      await act(async () => {
        await result.current.undo();
      });
      return result;
    };

    beforeEach(() => {
      runTransaction.mockImplementation(async (_ref, update) => {
        serverColumn = update(serverColumn);
        return { committed: true, snapshot: { exists: () => serverColumn !== null } };
      });
    });

    test('removes the column while it is still empty, even if renamed', async () => {
      serverColumn = { title: 'Renamed' };

      const result = await undoColumnAdd();

      expect(serverColumn).toBeNull();
      expect(remove).not.toHaveBeenCalled();
      expect(result.current.pastCount).toBe(0);
      expect(result.current.futureCount).toBe(1);
    });

    test('keeps the column and its cards when someone added a card, and the undo fails', async () => {
      const column = { title: 'New Column', cards: { 'card-1': { content: 'Idea', createdBy: 'user-2' } } };
      serverColumn = column;
      const showNotification = vi.fn();
      vi.spyOn(console, 'error').mockImplementation(() => {});

      const result = await undoColumnAdd(showNotification);

      expect(serverColumn).toEqual(column);
      expect(remove).not.toHaveBeenCalled();
      expect(set).not.toHaveBeenCalled();
      expect(showNotification).toHaveBeenCalledWith('Undo failed');
      expect(result.current.pastCount).toBe(1);
      expect(result.current.futureCount).toBe(0);
    });

    test('keeps a column that has a group', async () => {
      const column = { title: 'New Column', groups: { 'group-1': { name: 'Theme' } } };
      serverColumn = column;
      vi.spyOn(console, 'error').mockImplementation(() => {});

      const result = await undoColumnAdd();

      expect(serverColumn).toEqual(column);
      expect(result.current.pastCount).toBe(1);
    });

    test('retries a transaction the SDK cancelled', async () => {
      serverColumn = { title: 'New Column' };
      runTransaction.mockImplementationOnce(async () => {
        throw new Error('set');
      });

      const result = await undoColumnAdd();

      expect(runTransaction).toHaveBeenCalledTimes(2);
      expect(serverColumn).toBeNull();
      expect(result.current.futureCount).toBe(1);
    });
  });

  describe('redoing "Column deleted"', () => {
    const columnPath = 'boards/board-1/columns/col-1';
    let serverColumn;
    const redoColumnDelete = async (showNotification = vi.fn()) => {
      const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));
      act(() => {
        result.current.recordAction({
          description: 'Column deleted',
          undo: [{ type: 'set', path: columnPath, value: { title: 'Went well' } }],
          redo: [{ type: 'removeUnchangedColumn', path: columnPath, cardIds: ['card-1', 'card-2'], groupIds: ['group-1'] }]
        });
      });
      await act(async () => {
        await result.current.undo();
      });
      await act(async () => {
        await result.current.redo();
      });
      return result;
    };

    beforeEach(() => {
      runTransaction.mockImplementation(async (_ref, update) => {
        serverColumn = update(serverColumn);
        return { committed: true, snapshot: { exists: () => serverColumn !== null } };
      });
    });

    test('deletes the column again when its cards were only edited or removed', async () => {
      serverColumn = {
        title: 'Went well',
        cards: { 'card-1': { content: 'Edited', votes: 2, groupId: 'group-1' } },
        groups: { 'group-1': { name: 'Theme', cardIds: ['card-1'] } }
      };

      const result = await redoColumnDelete();

      expect(serverColumn).toBeNull();
      expect(remove).not.toHaveBeenCalled();
      expect(result.current.pastCount).toBe(1);
      expect(result.current.futureCount).toBe(0);
    });

    test('keeps the column when someone added a card after the undo, and the redo fails', async () => {
      const column = {
        title: 'Went well',
        cards: { 'card-1': { content: 'Idea' }, 'card-3': { content: 'New', createdBy: 'user-2' } }
      };
      serverColumn = column;
      const showNotification = vi.fn();
      vi.spyOn(console, 'error').mockImplementation(() => {});

      const result = await redoColumnDelete(showNotification);

      expect(serverColumn).toEqual(column);
      expect(remove).not.toHaveBeenCalled();
      expect(showNotification).toHaveBeenCalledWith('Redo failed');
      expect(result.current.pastCount).toBe(0);
      expect(result.current.futureCount).toBe(1);
    });

    test('keeps the column when someone added a group after the undo', async () => {
      const column = { title: 'Went well', groups: { 'group-2': { name: 'New theme' } } };
      serverColumn = column;
      vi.spyOn(console, 'error').mockImplementation(() => {});

      const result = await redoColumnDelete();

      expect(serverColumn).toEqual(column);
      expect(result.current.futureCount).toBe(1);
    });
  });

  test('redo of "Card added" does not recreate a column someone else deleted', async () => {
    let serverColumn = null;
    runTransaction.mockImplementation(async (_ref, update) => {
      serverColumn = update(serverColumn);
      return { committed: true, snapshot: { exists: () => serverColumn !== null } };
    });
    const showNotification = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));
    act(() => {
      result.current.recordAction({
        description: 'Card added',
        undo: [{ type: 'remove', path: 'boards/board-1/columns/col-1/cards/card-1' }],
        redo: [{ type: 'setChild', path: 'boards/board-1/columns/col-1', child: 'cards/card-1', value: { content: 'Idea' } }]
      });
    });
    await act(async () => {
      await result.current.undo();
    });

    await act(async () => {
      await result.current.redo();
    });

    expect(serverColumn).toBeNull();
    expect(set).not.toHaveBeenCalled();
    expect(showNotification).toHaveBeenCalledWith('Redo failed');
    expect(result.current.futureCount).toBe(1);
  });

  test('redo of a pasted list writes every card in one column transaction', async () => {
    let serverColumn = { title: 'Ideas', cards: { other: { content: 'Other' } } };
    runTransaction.mockImplementation(async (_ref, update) => {
      serverColumn = update(serverColumn);
      return { committed: true, snapshot: { exists: () => serverColumn !== null } };
    });
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));
    act(() => {
      result.current.recordAction({
        description: '2 cards added',
        undo: [],
        redo: [{
          type: 'setChildren',
          path: 'boards/board-1/columns/col-1',
          children: { 'cards/card-1': { content: 'One' }, 'cards/card-2': { content: 'Two' } }
        }]
      });
    });
    await act(async () => {
      await result.current.undo();
    });

    await act(async () => {
      await result.current.redo();
    });

    expect(runTransaction).toHaveBeenCalledTimes(1);
    expect(serverColumn).toEqual({
      title: 'Ideas',
      cards: { other: { content: 'Other' }, 'card-1': { content: 'One' }, 'card-2': { content: 'Two' } }
    });
    expect(set).not.toHaveBeenCalled();
  });

  test('redo of a pasted list writes nothing when the column was deleted', async () => {
    let serverColumn = null;
    runTransaction.mockImplementation(async (_ref, update) => {
      serverColumn = update(serverColumn);
      return { committed: true, snapshot: { exists: () => serverColumn !== null } };
    });
    const showNotification = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));
    act(() => {
      result.current.recordAction({
        description: '2 cards added',
        undo: [],
        redo: [{
          type: 'setChildren',
          path: 'boards/board-1/columns/col-1',
          children: { 'cards/card-1': { content: 'One' }, 'cards/card-2': { content: 'Two' } }
        }]
      });
    });
    await act(async () => {
      await result.current.undo();
    });

    await act(async () => {
      await result.current.redo();
    });

    expect(serverColumn).toBeNull();
    expect(showNotification).toHaveBeenCalledWith('Redo failed');
    expect(result.current.futureCount).toBe(1);
  });

  test('remove operations are executed correctly', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'card deleted',
      undo: [{ type: 'set', path: 'boards/board-1/cards/card-1', value: 'restored card' }],
      redo: [{ type: 'remove', path: 'boards/board-1/cards/card-1' }]
    };

    act(() => {
      result.current.recordAction(action);
    });

    await act(async () => {
      await result.current.undo();
    });

    expect(remove).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith('mock-ref', 'restored card');

    vi.clearAllMocks();

    await act(async () => {
      await result.current.redo();
    });

    expect(remove).toHaveBeenCalledWith('mock-ref');
  });

  test('multiple operations per action are all executed', async () => {
    const showNotification = vi.fn();
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification }));

    const action = {
      description: 'complex action',
      undo: [
        { type: 'set', path: 'boards/board-1/test1', value: 'old1' },
        { type: 'set', path: 'boards/board-1/test2', value: 'old2' }
      ],
      redo: [
        { type: 'set', path: 'boards/board-1/test1', value: 'new1' },
        { type: 'set', path: 'boards/board-1/test2', value: 'new2' }
      ]
    };

    act(() => {
      result.current.recordAction(action);
    });

    await act(async () => {
      await result.current.undo();
    });

    expect(set).toHaveBeenCalledTimes(2);
  });

  test('discardAction removes only that action, leaving newer ones undoable', async () => {
    const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification: vi.fn() }));
    const older = { description: 'older', undo: [{ type: 'set', path: 'a', value: 1 }], redo: [] };
    const newer = { description: 'newer', undo: [{ type: 'set', path: 'b', value: 2 }], redo: [] };

    act(() => {
      result.current.recordAction(older);
      result.current.recordAction(newer);
    });
    act(() => {
      result.current.discardAction(older);
    });

    expect(result.current.pastCount).toBe(1);
    await act(async () => {
      await result.current.undo();
    });
    expect(set).toHaveBeenCalledWith('mock-ref', 2);
    expect(result.current.canUndo).toBe(false);
  });

  describe('repeated undo/redo while one is still saving', () => {
    const makeAction = n => ({
      description: `action ${n}`,
      undo: [{ type: 'set', path: `boards/board-1/a${n}`, value: `old${n}` }],
      redo: [{ type: 'set', path: `boards/board-1/a${n}`, value: `new${n}` }]
    });

    const deferNextSet = () => {
      let resolve;
      let reject;
      set.mockImplementationOnce(() => new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      }));
      return { resolve: () => resolve(), reject: err => reject(err) };
    };

    const setup = () => {
      const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification: vi.fn() }));
      act(() => {
        result.current.recordAction(makeAction(1));
        result.current.recordAction(makeAction(2));
      });
      return result;
    };

    test('a second undo during an in-flight undo is ignored', async () => {
      const result = setup();
      const pending = deferNextSet();

      let first;
      let second;
      act(() => {
        first = result.current.undo();
        second = result.current.undo();
      });
      await act(async () => {
        pending.resolve();
        await Promise.all([first, second]);
      });

      expect(set).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledWith('mock-ref', 'old2');
      expect(result.current.pastCount).toBe(1);
      expect(result.current.futureCount).toBe(1);

      await act(async () => {
        await result.current.undo();
      });
      expect(set).toHaveBeenLastCalledWith('mock-ref', 'old1');
      expect(result.current.pastCount).toBe(0);
      expect(result.current.futureCount).toBe(2);
    });

    test('a second redo during an in-flight redo is ignored', async () => {
      const result = setup();
      await act(async () => {
        await result.current.undo();
      });
      await act(async () => {
        await result.current.undo();
      });
      set.mockClear();
      const pending = deferNextSet();

      let first;
      let second;
      act(() => {
        first = result.current.redo();
        second = result.current.redo();
      });
      await act(async () => {
        pending.resolve();
        await Promise.all([first, second]);
      });

      expect(set).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledWith('mock-ref', 'new1');
      expect(result.current.pastCount).toBe(1);
      expect(result.current.futureCount).toBe(1);

      await act(async () => {
        await result.current.redo();
      });
      expect(set).toHaveBeenLastCalledWith('mock-ref', 'new2');
      expect(result.current.pastCount).toBe(2);
      expect(result.current.futureCount).toBe(0);
    });

    test('undo works again after an in-flight undo fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const result = setup();
      const pending = deferNextSet();

      let first;
      act(() => {
        first = result.current.undo();
        result.current.undo();
      });
      await act(async () => {
        pending.reject(new Error('offline'));
        await first;
      });

      expect(set).toHaveBeenCalledTimes(1);
      expect(result.current.pastCount).toBe(2);

      await act(async () => {
        await result.current.undo();
      });
      expect(set).toHaveBeenLastCalledWith('mock-ref', 'old2');
      expect(result.current.pastCount).toBe(1);
      expect(result.current.futureCount).toBe(1);
    });
  });

  describe('Ctrl+Y redo', () => {
    const setupWithRedo = async () => {
      const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification: vi.fn() }));
      act(() => {
        result.current.recordAction({
          description: 'test action',
          undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
          redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
        });
      });
      await act(async () => {
        await result.current.undo();
      });
      return result;
    };

    const mockPlatform = platform => {
      vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('');
    };

    test('triggers redo and prevents default on Windows/Linux', async () => {
      mockPlatform('Win32');
      const result = await setupWithRedo();
      const event = new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, cancelable: true });

      await act(async () => {
        window.dispatchEvent(event);
      });

      expect(event.defaultPrevented).toBe(true);
      expect(result.current.pastCount).toBe(1);
      expect(result.current.futureCount).toBe(0);
    });

    test.each([
      ['INPUT', () => document.createElement('input')],
      ['TEXTAREA', () => document.createElement('textarea')],
      ['contentEditable', () => {
        const el = document.createElement('div');
        Object.defineProperty(el, 'isContentEditable', { value: true });
        return el;
      }],
    ])('is ignored while typing in %s', async (_name, createTarget) => {
      mockPlatform('Linux x86_64');
      const result = await setupWithRedo();
      const target = createTarget();
      document.body.appendChild(target);
      const event = new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, bubbles: true, cancelable: true });

      await act(async () => {
        target.dispatchEvent(event);
      });

      expect(event.defaultPrevented).toBe(false);
      expect(result.current.futureCount).toBe(1);
      document.body.removeChild(target);
    });

    test.each([
      ['Cmd+Y', { metaKey: true }],
      ['Ctrl+Y', { ctrlKey: true }],
    ])('%s is not intercepted on Mac', async (_name, modifiers) => {
      mockPlatform('MacIntel');
      const result = await setupWithRedo();
      const event = new KeyboardEvent('keydown', { key: 'y', ...modifiers, cancelable: true });

      await act(async () => {
        window.dispatchEvent(event);
      });

      expect(event.defaultPrevented).toBe(false);
      expect(result.current.futureCount).toBe(1);
    });
  });

  describe('with a modal dialog open', () => {
    let dialog;
    let button;

    beforeEach(() => {
      vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Linux x86_64');
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('');
      dialog = document.createElement('div');
      dialog.setAttribute('aria-modal', 'true');
      button = document.createElement('button');
      dialog.appendChild(button);
      document.body.appendChild(dialog);
    });

    afterEach(() => {
      dialog.remove();
    });

    const setup = async ({ undoFirst }) => {
      const { result } = renderHook(() => useUndoRedo({ boardId: 'board-1', showNotification: vi.fn() }));
      act(() => {
        result.current.recordAction({
          description: 'test action',
          undo: [{ type: 'set', path: 'boards/board-1/test', value: 'old' }],
          redo: [{ type: 'set', path: 'boards/board-1/test', value: 'new' }]
        });
      });
      if (undoFirst) {
        await act(async () => {
          await result.current.undo();
        });
      }
      return result;
    };

    test.each([
      ['Ctrl+Z', { key: 'z', ctrlKey: true }],
      ['Cmd+Z', { key: 'z', metaKey: true }],
    ])('%s does not undo', async (_name, init) => {
      const result = await setup({ undoFirst: false });
      const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });

      await act(async () => {
        button.dispatchEvent(event);
      });

      expect(event.defaultPrevented).toBe(false);
      expect(result.current.pastCount).toBe(1);
      expect(result.current.futureCount).toBe(0);
    });

    test.each([
      ['Ctrl+Shift+Z', { key: 'Z', ctrlKey: true, shiftKey: true }],
      ['Cmd+Shift+Z', { key: 'Z', metaKey: true, shiftKey: true }],
      ['Ctrl+Y', { key: 'y', ctrlKey: true }],
    ])('%s does not redo', async (_name, init) => {
      const result = await setup({ undoFirst: true });
      const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });

      await act(async () => {
        button.dispatchEvent(event);
      });

      expect(event.defaultPrevented).toBe(false);
      expect(result.current.pastCount).toBe(0);
      expect(result.current.futureCount).toBe(1);
    });
  });
});
