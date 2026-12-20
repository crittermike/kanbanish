import { ref, runTransaction, set } from 'firebase/database';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { addColumn, addCard, addCards, addCardsWithData, createBoardFromTemplate, moveColumn } from './boardUtils';
import { supersedeChildWrites } from './cardEdit';
import { generateId } from './ids';
import { serverNow } from './serverTime';
import { parseUrlSettings } from './urlSettings';
// Mock Firebase
vi.mock('./firebase', () => ({ database: {} }));

vi.mock('firebase/database', () => ({
  ref: vi.fn(() => 'mock-ref'),
  set: vi.fn(() => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve()),
  runTransaction: vi.fn()
}));

vi.mock('./serverTime', () => ({
  serverNow: vi.fn(() => Date.now())
}));

vi.mock('./ids', () => ({
  generateId: vi.fn(() => 'mock-id-123')
}));

// Server state of the column the card-add transaction runs on (null = deleted)
let serverColumn;
const serverCards = () => Object.values(serverColumn?.cards || {});

vi.mock('./urlSettings', () => ({
  parseUrlSettings: vi.fn(() => ({ boardSettings: {} }))
}));

vi.mock('./workflowUtils', () => ({
  WORKFLOW_PHASES: {
    CREATION: 'CREATION',
    GROUPING: 'GROUPING',
    INTERACTIONS: 'INTERACTIONS',
    HEALTH_CHECK: 'HEALTH_CHECK',
    HEALTH_CHECK_RESULTS: 'HEALTH_CHECK_RESULTS',
    RESULTS: 'RESULTS',
    POLL: 'POLL',
    POLL_RESULTS: 'POLL_RESULTS'
  }
}));

describe('addColumn', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calls set() with correct path and data structure', async () => {
    await addColumn('board-1');

    expect(ref).toHaveBeenCalledWith({}, 'boards/board-1/columns/mock-id-123');
    expect(set).toHaveBeenCalledWith('mock-ref', {
      title: 'New Column',
      cards: {},
      order: 0
    });
  });

  it('places the new column after existing ones, including after a reorder', async () => {
    await addColumn('board-1', 'Late', { a_x: { title: 'A' }, b_y: { title: 'B' } });
    expect(set).toHaveBeenLastCalledWith('mock-ref', expect.objectContaining({ order: 2 }));

    await addColumn('board-1', 'Later', { a_x: { order: 1 }, b_y: { order: 0 }, c_z: { order: 4 } });
    expect(set).toHaveBeenLastCalledWith('mock-ref', expect.objectContaining({ order: 5 }));
  });

  it('resolves with the generated column ID', async () => {
    await expect(addColumn('board-1')).resolves.toBe('mock-id-123');
  });

  it('custom title is passed through', async () => {
    await addColumn('board-1', 'To Do');

    expect(set).toHaveBeenCalledWith('mock-ref', expect.objectContaining({
      title: 'To Do'
    }));
  });

  it('rejects when boardId is falsy', async () => {
    await expect(addColumn('')).rejects.toThrow('Board ID is required');
    await expect(addColumn(null)).rejects.toThrow('Board ID is required');
    await expect(addColumn(undefined)).rejects.toThrow('Board ID is required');
  });
});

describe('addCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    serverColumn = { title: 'Went well', cards: { existing: { content: 'Old card' } } };
    runTransaction.mockImplementation(async (_ref, update) => {
      serverColumn = update(serverColumn);
      return { committed: true, snapshot: { exists: () => serverColumn !== null } };
    });
  });

  it('writes the card into the existing column in one transaction', async () => {
    const user = { uid: 'user-1' };
    await addCard('board-1', 'col-1', 'My card', user);

    expect(ref).toHaveBeenCalledWith({}, 'boards/board-1/columns/col-1');
    expect(set).not.toHaveBeenCalled();
    expect(serverColumn.title).toBe('Went well');
    expect(serverColumn.cards.existing).toEqual({ content: 'Old card' });
    expect(serverColumn.cards['mock-id-123']).toEqual(expect.objectContaining({
      content: 'My card',
      votes: 0,
      created: expect.any(Number),
      createdBy: 'user-1'
    }));
  });

  it('trims whitespace from content', async () => {
    await addCard('board-1', 'col-1', '  trimmed  ', { uid: 'u1' });

    expect(serverColumn.cards['mock-id-123'].content).toBe('trimmed');
  });

  it('rejects when boardId is falsy', async () => {
    await expect(addCard('', 'col-1', 'text')).rejects.toThrow('Board ID is required');
    await expect(addCard(null, 'col-1', 'text')).rejects.toThrow('Board ID is required');
  });

  it('rejects when columnId is falsy', async () => {
    await expect(addCard('board-1', '', 'text')).rejects.toThrow('Column ID is required');
    await expect(addCard('board-1', null, 'text')).rejects.toThrow('Column ID is required');
  });

  it('rejects when content is empty or whitespace', async () => {
    await expect(addCard('board-1', 'col-1', '')).rejects.toThrow('Card content is required');
    await expect(addCard('board-1', 'col-1', '   ')).rejects.toThrow('Card content is required');
    await expect(addCard('board-1', 'col-1', null)).rejects.toThrow('Card content is required');
  });

  it('handles null user (createdBy: null)', async () => {
    await addCard('board-1', 'col-1', 'No user card');

    expect(serverColumn.cards['mock-id-123'].createdBy).toBeNull();
  });

  it('returns cardId on success', async () => {
    const result = await addCard('board-1', 'col-1', 'test', { uid: 'u1' });
    expect(result).toBe('mock-id-123');
  });

  it('rejects without recreating a column someone else deleted', async () => {
    serverColumn = null;

    await expect(addCard('board-1', 'col-1', 'Too late', { uid: 'u1' })).rejects.toThrow();

    expect(serverColumn).toBeNull();
    expect(set).not.toHaveBeenCalled();
  });
});

describe('addCards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    let nextId = 0;
    vi.mocked(generateId).mockImplementation(() => `id-${++nextId}`);
    serverColumn = { title: 'Ideas' };
    runTransaction.mockImplementation(async (_ref, update) => {
      serverColumn = update(serverColumn);
      return { committed: true, snapshot: { exists: () => serverColumn !== null } };
    });
  });

  afterEach(() => {
    vi.mocked(generateId).mockImplementation(() => 'mock-id-123');
  });

  it('writes one card per item, with earlier items newer so they sort first', async () => {
    await addCards('board-1', 'col-1', ['First', 'Second', 'Third'], { uid: 'u1' });

    expect(runTransaction).toHaveBeenCalledTimes(1);
    const cards = serverCards();
    expect(cards.map(card => card.content)).toEqual(['First', 'Second', 'Third']);
    expect(cards.every(card => card.createdBy === 'u1')).toBe(true);
    expect(cards[0].created).toBeGreaterThan(cards[1].created);
    expect(cards[1].created).toBeGreaterThan(cards[2].created);
  });

  it('stamps cards with server-aligned time, so other devices compare it with the run start', async () => {
    vi.mocked(serverNow).mockReturnValueOnce(61_000);

    await addCards('board-1', 'col-1', ['First', 'Second'], { uid: 'u1' });

    expect(serverCards().map(card => card.created)).toEqual([61_000, 60_999]);
  });

  it('retries a transaction the SDK cancelled for an overlapping local write', async () => {
    runTransaction.mockRejectedValueOnce(new Error('set'));

    await addCards('board-1', 'col-1', ['One', 'Two'], { uid: 'u1' });

    expect(runTransaction).toHaveBeenCalledTimes(2);
    expect(serverCards().map(card => card.content)).toEqual(['One', 'Two']);
  });

  it('does not write back a card this client deleted before the retry', async () => {
    runTransaction.mockImplementationOnce(async () => {
      // The user deletes the first (locally visible) card, which cancels the pending add
      supersedeChildWrites('boards/board-1/columns/col-1/cards/id-1', Promise.resolve());
      throw new Error('set');
    });

    await addCards('board-1', 'col-1', ['One', 'Two'], { uid: 'u1' });

    expect(runTransaction).toHaveBeenCalledTimes(2);
    expect(Object.keys(serverColumn.cards)).toEqual(['id-2']);
  });

  it('keeps writing a card whose local delete failed', async () => {
    runTransaction.mockImplementationOnce(async () => {
      supersedeChildWrites('boards/board-1/columns/col-1/cards/id-1', Promise.reject(new Error('denied')));
      throw new Error('set');
    });

    await addCards('board-1', 'col-1', ['One', 'Two'], { uid: 'u1' });

    expect(runTransaction).toHaveBeenCalledTimes(2);
    expect(Object.keys(serverColumn.cards).sort()).toEqual(['id-1', 'id-2']);
  });

  it('writes nothing on retry when this client deleted every card it was adding', async () => {
    runTransaction.mockImplementationOnce(async () => {
      supersedeChildWrites('boards/board-1/columns/col-1/cards/id-1', Promise.resolve());
      throw new Error('set');
    });

    await addCards('board-1', 'col-1', ['Only'], { uid: 'u1' });

    expect(runTransaction).toHaveBeenCalledTimes(1);
    expect(serverColumn.cards).toBeUndefined();
  });

  it('writes none of a pasted list when the column was deleted', async () => {
    serverColumn = null;

    await expect(addCards('board-1', 'col-1', ['One', 'Two'], { uid: 'u1' })).rejects.toThrow();

    expect(serverColumn).toBeNull();
    expect(set).not.toHaveBeenCalled();
  });
});

describe('addCardsWithData', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    let nextId = 0;
    vi.mocked(generateId).mockImplementation(() => `id-${++nextId}`);
    serverColumn = { title: 'Ideas' };
    runTransaction.mockImplementation(async (_ref, update) => {
      serverColumn = update(serverColumn);
      return { committed: true, snapshot: { exists: () => serverColumn !== null } };
    });
  });

  afterEach(() => {
    vi.mocked(generateId).mockImplementation(() => 'mock-id-123');
  });

  it('resolves with each new card ID and the exact data written', async () => {
    const cards = await addCardsWithData('board-1', 'col-1', ['  One ', 'Two'], { uid: 'u1' }, 'Ann', '#fff');

    expect(cards).toHaveLength(2);
    expect(cards.map(card => [card.id, card.data])).toEqual(Object.entries(serverColumn.cards));
    expect(cards[0]).toEqual({ id: 'id-1', data: expect.objectContaining({ content: 'One', createdBy: 'u1', displayName: 'Ann' }) });
  });
});

describe('createBoardFromTemplate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('retries the write once when it is denied right after sign-in', async () => {
    vi.useFakeTimers();
    const denied = Object.assign(new Error('PERMISSION_DENIED: Permission denied'), { code: 'PERMISSION_DENIED' });
    set.mockRejectedValueOnce(denied).mockResolvedValueOnce();

    const promise = createBoardFromTemplate({ columns: ['A'], user: { uid: 'user-1' } });
    await vi.advanceTimersByTimeAsync(1000);
    const boardId = await promise;
    vi.useRealTimers();

    expect(set).toHaveBeenCalledTimes(2);
    expect(set.mock.calls[1]).toEqual(set.mock.calls[0]);
    expect(boardId).toEqual(expect.any(String));
  });

  it('rejects when the retried write is denied too', async () => {
    vi.useFakeTimers();
    const denied = new Error('PERMISSION_DENIED: Permission denied');
    set.mockRejectedValueOnce(denied).mockRejectedValueOnce(denied);

    const promise = createBoardFromTemplate({ columns: ['A'], user: { uid: 'user-1' } });
    const assertion = expect(promise).rejects.toBe(denied);
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    vi.useRealTimers();

    expect(set).toHaveBeenCalledTimes(2);
  });

  it('does not retry other write errors', async () => {
    const error = new Error('network down');
    set.mockRejectedValueOnce(error);

    await expect(createBoardFromTemplate({ columns: ['A'], user: { uid: 'user-1' } })).rejects.toBe(error);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('calls set() with correct board data structure', async () => {
    const user = { uid: 'user-1' };
    await createBoardFromTemplate({
      columns: ['To Do', 'In Progress', 'Done'],
      templateName: 'Basic',
      user
    });

    expect(set).toHaveBeenCalledWith(
      'mock-ref',
      expect.objectContaining({
        title: expect.any(String),
        created: expect.any(Number),
        owner: 'user-1',
        columns: expect.any(Object),
        settings: expect.any(Object)
      })
    );
  });

  it('board title is templateName plus the current date', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2025, 5, 12, 12));
    const user = { uid: 'user-1' };
    await createBoardFromTemplate({
      columns: ['A', 'B'],
      templateName: 'Retro',
      user
    });
    vi.useRealTimers();

    const date = new Date(2025, 5, 12).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const boardData = set.mock.calls[0][1];
    expect(boardData.title).toBe(`Retro – ${date}`);
  });

  it('board title falls back to "Board" when templateName is null', async () => {
    const user = { uid: 'user-1' };
    await createBoardFromTemplate({
      columns: ['A'],
      templateName: null,
      user
    });

    const boardData = set.mock.calls[0][1];
    expect(boardData.title).toMatch(/^Board – /);
  });

  it('columns are created with alphabetical prefixes', async () => {
    const user = { uid: 'user-1' };
    await createBoardFromTemplate({
      columns: ['To Do', 'In Progress', 'Done'],
      user
    });

    const boardData = set.mock.calls[0][1];
    const columnKeys = Object.keys(boardData.columns);

    expect(columnKeys[0]).toMatch(/^a_/);
    expect(columnKeys[1]).toMatch(/^b_/);
    expect(columnKeys[2]).toMatch(/^c_/);
  });

  it('column objects have title and empty cards object', async () => {
    const user = { uid: 'user-1' };
    await createBoardFromTemplate({
      columns: ['Col1', 'Col2'],
      user
    });

    const boardData = set.mock.calls[0][1];
    const columns = Object.values(boardData.columns);

    columns.forEach(col => {
      expect(col).toEqual({
        title: expect.any(String),
        cards: {}
      });
    });
  });

  it('default settings are set correctly', async () => {
    const user = { uid: 'user-1' };
    await createBoardFromTemplate({
      columns: ['A'],
      user
    });

    const boardData = set.mock.calls[0][1];
    expect(boardData.settings).toEqual({
      votingEnabled: false,
      downvotingEnabled: false,
      multipleVotesAllowed: false,
      votesPerUser: 5,
      sortByVotes: false,
      retrospectiveMode: false,
      workflowPhase: 'CREATION',
      resultsViewIndex: 0
    });
  });

  it('a vote limit override replaces the default of 5', async () => {
    await createBoardFromTemplate({
      columns: ['A'],
      user: { uid: 'user-1' },
      settingsOverrides: { votesPerUser: 0 }
    });

    expect(set.mock.calls[0][1].settings.votesPerUser).toBe(0);
  });

  it('URL settings overrides are applied when queryString is provided', async () => {
    const user = { uid: 'user-1' };
    vi.mocked(parseUrlSettings).mockReturnValue({
      boardSettings: {
        votingEnabled: false,
        retrospectiveMode: true
      }
    });

    await createBoardFromTemplate({
      columns: ['A'],
      user,
      queryString: '?votingEnabled=false&retrospectiveMode=true'
    });

    const boardData = set.mock.calls[0][1];
    expect(boardData.settings.votingEnabled).toBe(false);
    expect(boardData.settings.retrospectiveMode).toBe(true);
  });

  it('only allowed settings keys are overridden', async () => {
    const user = { uid: 'user-1' };
    vi.mocked(parseUrlSettings).mockReturnValue({
      boardSettings: {
        votingEnabled: false,
        downvotingEnabled: true,
        multipleVotesAllowed: true,
        votesPerUser: 3,
        retrospectiveMode: true,
        sortByVotes: true,
        unauthorizedKey: 'should-not-appear'
      }
    });

    await createBoardFromTemplate({
      columns: ['A'],
      user,
      queryString: '?test=1'
    });

    const boardData = set.mock.calls[0][1];
    expect(boardData.settings.votingEnabled).toBe(false);
    expect(boardData.settings.downvotingEnabled).toBe(true);
    expect(boardData.settings.multipleVotesAllowed).toBe(true);
    expect(boardData.settings.votesPerUser).toBe(3);
    expect(boardData.settings.retrospectiveMode).toBe(true);
    expect(boardData.settings.sortByVotes).toBe(true);
    expect(boardData.settings.unauthorizedKey).toBeUndefined();
  });

  it('explicit URL settings take precedence over template defaults', async () => {
    parseUrlSettings.mockReturnValueOnce({
      boardSettings: { retrospectiveMode: true, votesPerUser: 2 }
    });
    await createBoardFromTemplate({
      user: { uid: 'user-1' },
      queryString: '?retro=true&votes=2',
      settingsOverrides: { retrospectiveMode: false, votesPerUser: 5 }
    });
    expect(set.mock.calls[0][1].settings).toMatchObject({
      retrospectiveMode: true,
      votingEnabled: true,
      votesPerUser: 2,
      workflowPhase: 'CREATION'
    });
  });

  it('rejects when user is null', async () => {
    await expect(
      createBoardFromTemplate({
        columns: ['A'],
        user: null
      })
    ).rejects.toThrow('User is required');
  });

  it('rejects when user uid is missing', async () => {
    await expect(
      createBoardFromTemplate({
        columns: ['A'],
        user: {}
      })
    ).rejects.toThrow('User is required');
  });

  it('returns the new board ID on success', async () => {
    const user = { uid: 'user-1' };
    const result = await createBoardFromTemplate({
      columns: ['A'],
      user
    });

    expect(result).toBe('mock-id-123');
  });

  it('uses default columns when columns param is null', async () => {
    const user = { uid: 'user-1' };
    await createBoardFromTemplate({
      columns: null,
      user
    });

    const boardData = set.mock.calls[0][1];
    const columnTitles = Object.values(boardData.columns).map(c => c.title);

    expect(columnTitles).toEqual(['To Do', 'In Progress', 'Done']);
  });

  it('uses default columns when columns param is undefined', async () => {
    const user = { uid: 'user-1' };
    await createBoardFromTemplate({
      user
    });

    const boardData = set.mock.calls[0][1];
    const columnTitles = Object.values(boardData.columns).map(c => c.title);

    expect(columnTitles).toEqual(['To Do', 'In Progress', 'Done']);
  });

  it('settingsOverrides with workflowPhase sets the workflow phase', async () => {
    const user = { uid: 'user-1' };
    await createBoardFromTemplate({
      columns: ['A'],
      user,
      settingsOverrides: {
        workflowPhase: 'HEALTH_CHECK'
      }
    });

    const boardData = set.mock.calls[0][1];
    expect(boardData.settings.workflowPhase).toBe('HEALTH_CHECK');
  });
});

describe('moveColumn', () => {
  let serverBoard;

  beforeEach(() => {
    vi.clearAllMocks();
    ref.mockImplementation((_db, path) => path);
    serverBoard = { title: 'Board', columns: { a_1: { title: 'A' }, b_2: { title: 'B' }, c_3: { title: 'C' } } };
    runTransaction.mockImplementation(async (_ref, update) => {
      const next = update(serverBoard);
      if (next === undefined) {
        return { committed: false, snapshot: { exists: () => serverBoard !== null } };
      }
      serverBoard = next;
      return { committed: true, snapshot: { exists: () => serverBoard !== null } };
    });
  });

  afterEach(() => {
    ref.mockImplementation(() => 'mock-ref');
  });

  it('writes the complete ordering as one columnOrder value inside the board, never into column nodes', async () => {
    const columns = serverBoard.columns;

    await expect(moveColumn('board-1', 'a_1', 'right')).resolves.toEqual({
      previous: { a_1: 0, b_2: 1, c_3: 2 },
      next: { b_2: 0, a_1: 1, c_3: 2 }
    });

    expect(runTransaction).toHaveBeenCalledTimes(1);
    expect(runTransaction.mock.calls[0][0]).toBe('boards/board-1');
    expect(serverBoard.columnOrder).toEqual({ b_2: 0, a_1: 1, c_3: 2 });
    expect(serverBoard.columns).toBe(columns);
    expect(set).not.toHaveBeenCalled();
  });

  it('computes the move from the server state, not a stale snapshot', async () => {
    // Client still shows A,B,C but B was deleted on the server
    serverBoard.columnOrder = { a_1: 0, b_2: 1, c_3: 2 };
    delete serverBoard.columns.b_2;

    await moveColumn('board-1', 'a_1', 'right');

    expect(serverBoard.columnOrder).toEqual({ c_3: 0, a_1: 1 });
  });

  it('keeps a move someone else made on the server, also in the previous order it resolves with', async () => {
    serverBoard.columnOrder = { c_3: 0, a_1: 1, b_2: 2 };

    const { previous, next } = await moveColumn('board-1', 'a_1', 'right');

    expect(serverBoard.columnOrder).toEqual({ c_3: 0, b_2: 1, a_1: 2 });
    expect(next).toEqual({ c_3: 0, b_2: 1, a_1: 2 });
    // Undo writes this map, so it must not revert the other move to the client's stale order
    expect(previous).toEqual({ c_3: 0, a_1: 1, b_2: 2 });
  });

  it('resolves with the previous order from the committed run when the transaction reruns with a newer server order', async () => {
    runTransaction.mockImplementationOnce(async (_ref, update) => {
      // First run sees the cached board, then the server's newer order arrives and the callback reruns
      update({ ...serverBoard, columnOrder: { a_1: 0, b_2: 1, c_3: 2 } });
      serverBoard = { ...serverBoard, columnOrder: { b_2: 0, a_1: 1, c_3: 2 } };
      serverBoard = update(serverBoard);
      return { committed: true, snapshot: { exists: () => true } };
    });

    const { previous, next } = await moveColumn('board-1', 'a_1', 'right');

    expect(previous).toEqual({ b_2: 0, a_1: 1, c_3: 2 });
    expect(next).toEqual({ b_2: 0, c_3: 1, a_1: 2 });
    expect(serverBoard.columnOrder).toEqual(next);
  });

  it('rejects without writing when the column was deleted', async () => {
    const before = serverBoard;

    await expect(moveColumn('board-1', 'gone', 'right')).rejects.toThrow('Column cannot be moved');
    expect(serverBoard).toBe(before);
  });

  it('rejects without recreating a board that was deleted', async () => {
    serverBoard = null;

    await expect(moveColumn('board-1', 'a_1', 'right')).rejects.toThrow('Column cannot be moved');
    expect(serverBoard).toBeNull();
    expect(set).not.toHaveBeenCalled();
  });

  it('rejects moves past either end without writing', async () => {
    const before = serverBoard;
    await expect(moveColumn('board-1', 'a_1', 'left')).rejects.toThrow('Column cannot be moved');
    await expect(moveColumn('board-1', 'c_3', 'right')).rejects.toThrow('Column cannot be moved');
    expect(serverBoard).toBe(before);
  });

  it('retries a transaction the SDK cancelled for an overlapping local write', async () => {
    runTransaction.mockRejectedValueOnce(new Error('set'));

    await moveColumn('board-1', 'a_1', 'right');

    expect(runTransaction).toHaveBeenCalledTimes(2);
    expect(serverBoard.columnOrder).toEqual({ b_2: 0, a_1: 1, c_3: 2 });
  });

  it('rejects other transaction errors without retrying', async () => {
    runTransaction.mockRejectedValueOnce(new Error('permission_denied'));

    await expect(moveColumn('board-1', 'a_1', 'right')).rejects.toThrow('permission_denied');
    expect(runTransaction).toHaveBeenCalledTimes(1);
  });
});
