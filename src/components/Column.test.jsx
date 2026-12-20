import { render, screen, fireEvent, act, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { remove, runTransaction, set } from 'firebase/database';
import { vi, describe, test, expect, beforeEach } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import { setAddCardShortcutOn, useAddCardShortcut } from '../hooks/useAddCardShortcut';
import { addCardsWithData } from '../utils/boardUtils';
import Column from './Column';

// Mock react-dnd
vi.mock('react-dnd', () => ({
  useDrop: vi.fn().mockReturnValue([{ isOver: false }, vi.fn()])
}));

// Mock Card component
vi.mock('./Card', () => ({
  default: ({ cardData }) => (
    <div data-testid="card" data-card-id={cardData.id}>
      {cardData.content}
    </div>
  )
}));

// Mock CardGroup component
vi.mock('./CardGroup', () => ({
  default: ({ groupData }) => (
    <div data-testid="card-group" data-group-id={groupData.id}>
      {groupData.name}
    </div>
  )
}));

// Mock CardCreationIndicator component
vi.mock('./CardCreationIndicator', () => ({
  default: () => <div data-testid="card-creation-indicator">Users adding cards...</div>
}));

// Mock react-feather
vi.mock('react-feather', () => {
  const icon = text => ({ 'aria-hidden': ariaHidden }) => <div aria-hidden={ariaHidden}>{text}</div>;
  return {
    Trash2: icon('trash-icon'),
    Plus: icon('plus-icon'),
    ArrowLeft: icon('arrow-left-icon'),
    ArrowRight: icon('arrow-right-icon'),
    ChevronLeft: icon('chevron-left-icon'),
    ChevronRight: icon('chevron-right-icon'),
    MoreVertical: icon('more-icon'),
    Clock: icon('clock-icon'),
    Pause: icon('pause-icon'),
    Play: icon('play-icon'),
    RotateCcw: icon('rotate-icon'),
    Square: icon('square-icon'),
    X: icon('x-icon')
  };
});

// Mock useOnClickOutside (used by ColumnTimer)
vi.mock('../hooks/useOnClickOutside', () => ({
  useOnClickOutside: vi.fn()
}));

// Mock utils
vi.mock('../utils/boardUtils', () => ({
  addCardsWithData: vi.fn((_boardId, _columnId, contents, user, _name, _color, onCards) => {
    const cards = contents.map((content, index) => ({
      id: `new-${index + 1}`,
      data: { content: content.trim(), votes: 0, created: 5000 - index, createdBy: user.uid }
    }));
    onCards?.(cards);
    return Promise.resolve(cards);
  })
}));

vi.mock('firebase/database', () => ({
  ref: vi.fn((_db, path) => ({ path })),
  set: vi.fn().mockResolvedValue(undefined),
  remove: vi.fn().mockResolvedValue(undefined),
  runTransaction: vi.fn()
}));

vi.mock('../utils/firebase', () => ({
  database: {}
}));

vi.mock('../utils/workflowUtils', () => ({
  isGroupingAllowed: vi.fn().mockReturnValue(true),
  isCardCreationAllowed: vi.fn().mockReturnValue(true),
  areOthersInteractionsVisible: vi.fn((phase, retro) => !retro || phase === 'RESULTS')
}));

// Mock BoardContext
vi.mock('../context/BoardContext');
const { mockShowNotification } = vi.hoisted(() => ({
  mockShowNotification: vi.fn()
}));
vi.mock('../context/NotificationContext', () => ({
  useNotification: () => ({
    showNotification: mockShowNotification,
    notification: { message: '', show: false }
  }),
  NotificationProvider: ({ children }) => children
}));


describe('Column Component', () => {
const mockProps = {
    columnId: 'col1',
    columnData: {
      title: 'Test Column',
      cards: {
        card1: { id: 'card1', content: 'First card', created: 1000 },
        card2: { id: 'card2', content: 'Second card', created: 2000 }
      },
      groups: {}
    },
    sortByVotes: false,
    collapsed: false,
    onToggleCollapse: vi.fn()
  };

  const mockBoardContext = {
    boardId: 'board1',
    moveCard: vi.fn(),
    user: { uid: 'user1' },
    createCardGroup: vi.fn(),
    retrospectiveMode: false,
    workflowPhase: 'CREATION',
    columns: {},
    startCardCreation: vi.fn(),
    stopCardCreation: vi.fn(),
    getUsersAddingCardsInColumn: vi.fn().mockReturnValue([]),
    startColumnTimer: vi.fn(),
    pauseColumnTimer: vi.fn(),
    resumeColumnTimer: vi.fn(),
    resetColumnTimer: vi.fn(),
    restartColumnTimer: vi.fn()
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useBoardContext.mockReturnValue(mockBoardContext);
  });

  test('renders add card button outside scrollable card area', () => {
    render(<Column {...mockProps} />);
    
    const addCardButton = screen.getByRole('button', { name: /add card/i });
    const cards = screen.getAllByTestId('card');
    
    expect(addCardButton).toBeInTheDocument();
    expect(cards).toHaveLength(2);
    
    // The add card button should be a direct child of .column, not inside .column-content
    const columnEl = document.querySelector('.column');
    const columnContentEl = columnEl.querySelector('.column-content');
    const addCardButtonEl = columnEl.querySelector('.add-card');
    
    expect(columnContentEl).not.toContainElement(addCardButtonEl);
    expect(columnEl).toContainElement(addCardButtonEl);
  });

  test('shows add card form outside scrollable card area when adding a card', () => {
    render(<Column {...mockProps} />);
    
    const addCardButton = screen.getByRole('button', { name: /add card/i });
    fireEvent.click(addCardButton);
    
    const textarea = screen.getByPlaceholderText('Enter card content...');
    const cards = screen.getAllByTestId('card');
    
    expect(textarea).toBeInTheDocument();
    expect(cards).toHaveLength(2);
    
    // The inline form should be a direct child of .column, not inside .column-content
    const columnEl = document.querySelector('.column');
    const columnContentEl = columnEl.querySelector('.column-content');
    const formEl = columnEl.querySelector('.inline-card-form');
    
    expect(columnContentEl).not.toContainElement(formEl);
    expect(columnEl).toContainElement(formEl);
  });

  describe('editing the title', () => {
    // Server copy of the column for title transactions; undefined once the column is deleted
    let serverColumn;
    const renamedTo = () => serverColumn?.title;

    beforeEach(() => {
      serverColumn = { title: 'Test Column', cards: {} };
      runTransaction.mockImplementation(async (ref, update) => {
        expect(ref).toEqual({ path: 'boards/board1/columns/col1' });
        serverColumn = update(serverColumn ?? null) ?? undefined;
        return { committed: true, snapshot: { exists: () => serverColumn !== undefined } };
      });
    });

    const startEditing = (value) => {
      fireEvent.click(screen.getByTitle('Click to edit column title'));
      const input = screen.getByRole('textbox', { name: 'Column title' });
      fireEvent.change(input, { target: { value } });
      return input;
    };

    test('names the title control with its edit purpose and card count', () => {
      const { rerender } = render(<Column {...mockProps} />);
      expect(screen.getByRole('button', { name: 'Edit column title: Test Column (2 cards)' })).toBeInTheDocument();

      rerender(<Column {...mockProps} columnData={{ ...mockProps.columnData, cards: { card1: mockProps.columnData.cards.card1 } }} />);
      fireEvent.keyDown(screen.getByRole('button', { name: 'Edit column title: Test Column (1 card)' }), { key: 'Enter' });
      expect(screen.getByRole('textbox', { name: 'Column title' })).toBeInTheDocument();
    });

    test('does not save a whitespace-only title and restores the original', () => {
      render(<Column {...mockProps} />);
      fireEvent.keyDown(startEditing('   '), { key: 'Enter' });

      expect(set).not.toHaveBeenCalled();
      expect(screen.queryByRole('textbox', { name: 'Column title' })).not.toBeInTheDocument();
      expect(screen.getByTitle('Click to edit column title')).toHaveTextContent('Test Column');
    });

    test('saves the trimmed title', async () => {
      render(<Column {...mockProps} />);
      fireEvent.keyDown(startEditing('  New name  '), { key: 'Enter' });

      expect(renamedTo()).toBe('New name');
      expect(await screen.findByRole('button', { name: /new name/i })).toBeInTheDocument();
    });

    test('Escape restores the saved title without saving', () => {
      render(<Column {...mockProps} />);
      const input = startEditing('Renamed');

      fireEvent.keyDown(input, { key: 'Escape' });
      fireEvent.blur(input);

      expect(screen.queryByRole('textbox', { name: 'Column title' })).not.toBeInTheDocument();
      expect(screen.getByTitle('Click to edit column title')).toHaveTextContent('Test Column');
      expect(set).not.toHaveBeenCalled();
    });

    test('Escape does not reach parent handlers', () => {
      const parentKeyDown = vi.fn();
      render(<div onKeyDown={parentKeyDown}><Column {...mockProps} /></div>);
      const input = startEditing('Renamed');

      fireEvent.keyDown(input, { key: 'Escape' });

      expect(parentKeyDown).not.toHaveBeenCalled();
    });

    test('Enter saves the new title', async () => {
      render(<Column {...mockProps} />);
      const input = startEditing('Renamed');

      await act(async () => fireEvent.keyDown(input, { key: 'Enter' }));

      expect(renamedTo()).toBe('Renamed');
    });

    test('blur after an earlier Escape still saves', async () => {
      render(<Column {...mockProps} />);
      fireEvent.keyDown(startEditing('Discarded'), { key: 'Escape' });
      const input = startEditing('Renamed');

      await act(async () => fireEvent.blur(input));

      expect(renamedTo()).toBe('Renamed');
    });

    test('records an undoable rename', async () => {
      const recordAction = vi.fn();
      useBoardContext.mockReturnValue({ ...mockBoardContext, recordAction });
      render(<Column {...mockProps} />);

      const input = startEditing('Renamed');
      await act(async () => fireEvent.keyDown(input, { key: 'Enter' }));

      const path = 'boards/board1/columns/col1';
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Column renamed',
        undo: [{ type: 'patch', path, values: { title: 'Test Column' } }],
        redo: [{ type: 'patch', path, values: { title: 'Renamed' } }]
      });
    });

    test('saving an unchanged title writes nothing and records no undo', async () => {
      const recordAction = vi.fn();
      useBoardContext.mockReturnValue({ ...mockBoardContext, recordAction });
      render(<Column {...mockProps} />);

      const input = startEditing(' Test Column ');
      await act(async () => fireEvent.keyDown(input, { key: 'Enter' }));

      expect(set).not.toHaveBeenCalled();
      expect(recordAction).not.toHaveBeenCalled();
      expect(screen.queryByRole('textbox', { name: 'Column title' })).not.toBeInTheDocument();
    });

    test('a failed save shows an error and records no undo', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const recordAction = vi.fn();
      useBoardContext.mockReturnValue({ ...mockBoardContext, recordAction });
      runTransaction.mockRejectedValueOnce(new Error('denied'));
      render(<Column {...mockProps} />);

      const input = startEditing('Renamed');
      await act(async () => fireEvent.keyDown(input, { key: 'Enter' }));

      expect(mockShowNotification).toHaveBeenCalledWith('Error renaming column');
      expect(recordAction).not.toHaveBeenCalled();
      console.error.mockRestore();
    });

    test('renaming a deleted column does not recreate it and shows an error', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const recordAction = vi.fn();
      useBoardContext.mockReturnValue({ ...mockBoardContext, recordAction });
      serverColumn = undefined;
      render(<Column {...mockProps} />);

      const input = startEditing('Renamed');
      await act(async () => fireEvent.keyDown(input, { key: 'Enter' }));

      expect(serverColumn).toBeUndefined();
      expect(mockShowNotification).toHaveBeenCalledWith('Error renaming column');
      expect(recordAction).not.toHaveBeenCalled();
      console.error.mockRestore();
    });

    test('retries a rename the SDK cancelled for an overlapping local write', async () => {
      const recordAction = vi.fn();
      useBoardContext.mockReturnValue({ ...mockBoardContext, recordAction });
      runTransaction.mockRejectedValueOnce(new Error('set'));
      render(<Column {...mockProps} />);

      const input = startEditing('Renamed');
      await act(async () => fireEvent.keyDown(input, { key: 'Enter' }));

      expect(runTransaction).toHaveBeenCalledTimes(2);
      expect(renamedTo()).toBe('Renamed');
      expect(mockShowNotification).not.toHaveBeenCalledWith('Error renaming column');
      expect(recordAction).toHaveBeenCalled();
    });

    test('undoing a rename after the column was deleted does not recreate it', async () => {
      const recordAction = vi.fn();
      useBoardContext.mockReturnValue({ ...mockBoardContext, recordAction });
      render(<Column {...mockProps} />);

      const input = startEditing('Renamed');
      await act(async () => fireEvent.keyDown(input, { key: 'Enter' }));
      const [undo] = recordAction.mock.calls[0][0].undo;
      serverColumn = undefined;
      const { patchExistingNode } = await import('../utils/cardEdit');

      await expect(patchExistingNode(undo.path, undo.values)).rejects.toThrow();
      expect(serverColumn).toBeUndefined();
      expect(set).not.toHaveBeenCalled();
    });

    describe.each([
      ['isComposing', { isComposing: true }],
      ['keyCode 229', { keyCode: 229 }]
    ])('during IME composition (%s)', (_label, composition) => {
      test.each(['Enter', 'Escape'])('%s keeps the editor open without saving', (key) => {
        const parentKeyDown = vi.fn();
        render(<div onKeyDown={parentKeyDown}><Column {...mockProps} /></div>);
        const input = startEditing('Renamed');

        fireEvent.keyDown(input, { key, ...composition });

        expect(screen.getByRole('textbox', { name: 'Column title' })).toHaveValue('Renamed');
        expect(set).not.toHaveBeenCalled();
        if (key === 'Escape') {
          expect(parentKeyDown).not.toHaveBeenCalled();
        }
      });
    });
  });

  describe('pasting a list', () => {
    const paste = (text) => {
      fireEvent.click(screen.getByRole('button', { name: /add card/i }));
      const textarea = screen.getByPlaceholderText('Enter card content...');
      fireEvent.paste(textarea, { clipboardData: { getData: () => text } });
      fireEvent.change(textarea, { target: { value: text } });
      return textarea;
    };

    test('a multi-line paste adds one card per line', async () => {
      render(<Column {...mockProps} />);
      paste('- One\n- Two\n\n- Three');

      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add 3 cards' })));

      expect(addCardsWithData).toHaveBeenCalledTimes(1);
      expect(addCardsWithData).toHaveBeenCalledWith('board1', 'col1', ['One', 'Two', 'Three'], { uid: 'user1' }, undefined, undefined, expect.any(Function));
    });

    test('"Add as 1" keeps a multi-line paste as a single card', async () => {
      render(<Column {...mockProps} />);
      paste('One\nTwo');

      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add as 1' })));

      expect(addCardsWithData).toHaveBeenCalledTimes(1);
      expect(addCardsWithData).toHaveBeenCalledWith('board1', 'col1', ['One\nTwo'], { uid: 'user1' }, undefined, undefined, expect.any(Function));
    });

    test.each([
      ['isComposing', { isComposing: true }],
      ['keyCode 229', { keyCode: 229 }]
    ])('Enter during IME composition (%s) does not save the card', async (_label, composition) => {
      render(<Column {...mockProps} />);
      const textarea = paste('かんじ');

      await act(async () => fireEvent.keyDown(textarea, { key: 'Enter', ...composition }));

      expect(addCardsWithData).not.toHaveBeenCalled();
      expect(textarea).toHaveValue('かんじ');
    });

    test.each([
      ['isComposing', { isComposing: true }],
      ['keyCode 229', { keyCode: 229 }]
    ])('Escape during IME composition (%s) keeps the add-card form open', async (_label, composition) => {
      render(<Column {...mockProps} />);
      const textarea = paste('かんじ');

      await act(async () => fireEvent.keyDown(textarea, { key: 'Escape', ...composition }));

      expect(screen.getByPlaceholderText('Enter card content...')).toHaveValue('かんじ');
    });

    test('a single-line paste behaves as before', async () => {
      render(<Column {...mockProps} />);
      const textarea = paste('Just one');

      expect(screen.queryByRole('button', { name: 'Add as 1' })).not.toBeInTheDocument();
      await act(async () => fireEvent.keyDown(textarea, { key: 'Enter' }));

      expect(addCardsWithData).toHaveBeenCalledWith('board1', 'col1', ['Just one'], { uid: 'user1' }, undefined, undefined, expect.any(Function));
    });
  });

  describe('undoing an add', () => {
    const cardPath = (id) => `boards/board1/columns/col1/cards/${id}`;
    const typeAndSave = async (text, { paste = false, button } = {}) => {
      fireEvent.click(screen.getByRole('button', { name: /add card/i }));
      const textarea = screen.getByPlaceholderText('Enter card content...');
      if (paste) {
        fireEvent.paste(textarea, { clipboardData: { getData: () => text } });
      }
      fireEvent.change(textarea, { target: { value: text } });
      await act(async () => (button
        ? fireEvent.click(screen.getByRole('button', { name: button }))
        : fireEvent.keyDown(textarea, { key: 'Enter' })));
    };

    test('records one undoable action for a single card', async () => {
      const recordAction = vi.fn();
      useBoardContext.mockReturnValue({ ...mockBoardContext, recordAction });
      render(<Column {...mockProps} />);

      await typeAndSave('New idea');

      expect(recordAction).toHaveBeenCalledTimes(1);
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card added',
        undo: [{ type: 'remove', path: cardPath('new-1') }],
        redo: [{
          type: 'setChildren',
          path: 'boards/board1/columns/col1',
          children: { 'cards/new-1': { content: 'New idea', votes: 0, created: 5000, createdBy: 'user1' } }
        }]
      });
    });

    test('records one action covering every card of a split paste', async () => {
      const recordAction = vi.fn();
      useBoardContext.mockReturnValue({ ...mockBoardContext, recordAction });
      render(<Column {...mockProps} />);

      await typeAndSave('One\nTwo\nThree', { paste: true, button: 'Add 3 cards' });

      expect(recordAction).toHaveBeenCalledTimes(1);
      const action = recordAction.mock.calls[0][0];
      expect(action.description).toBe('3 cards added');
      expect(action.undo).toEqual(['new-1', 'new-2', 'new-3'].map(id => ({ type: 'remove', path: cardPath(id) })));
      expect(action.redo).toHaveLength(1);
      const [redo] = action.redo;
      expect([redo.type, redo.path]).toEqual(['setChildren', 'boards/board1/columns/col1']);
      expect(Object.entries(redo.children).map(([child, value]) => [child, value.content])).toEqual([
        ['cards/new-1', 'One'],
        ['cards/new-2', 'Two'],
        ['cards/new-3', 'Three']
      ]);
    });

    test('a failed add shows an error toast and records nothing', async () => {
      const recordAction = vi.fn();
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      useBoardContext.mockReturnValue({ ...mockBoardContext, recordAction });
      addCardsWithData.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
      render(<Column {...mockProps} />);

      await typeAndSave('Will fail');

      expect(mockShowNotification).toHaveBeenCalledWith('Error adding card');
      expect(recordAction).not.toHaveBeenCalled();
      expect(screen.getByPlaceholderText('Enter card content...')).toHaveValue('Will fail');
      consoleError.mockRestore();
    });

    test('records the add before its write settles, so a delete during a retry stays later in history', async () => {
      const recordAction = vi.fn();
      const discardAction = vi.fn();
      useBoardContext.mockReturnValue({ ...mockBoardContext, recordAction, discardAction });
      let finishAdd;
      addCardsWithData.mockImplementationOnce((_b, _c, contents, user, _n, _col, onCards) => {
        const cards = contents.map((content, index) => ({ id: `new-${index + 1}`, data: { content, createdBy: user.uid } }));
        onCards(cards);
        return new Promise(resolve => {
          finishAdd = () => resolve(cards);
        });
      });
      render(<Column {...mockProps} />);

      await typeAndSave('One\nTwo', { paste: true, button: 'Add 2 cards' });
      expect(recordAction).toHaveBeenCalledTimes(1);
      expect(recordAction.mock.calls[0][0].description).toBe('2 cards added');

      await act(async () => finishAdd());
      expect(recordAction).toHaveBeenCalledTimes(1);
      expect(discardAction).not.toHaveBeenCalled();
    });

    test('discards the recorded add when its write fails', async () => {
      const recordAction = vi.fn();
      const discardAction = vi.fn();
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      useBoardContext.mockReturnValue({ ...mockBoardContext, recordAction, discardAction });
      addCardsWithData.mockImplementationOnce((_b, _c, contents, user, _n, _col, onCards) => {
        onCards([{ id: 'new-1', data: { content: contents[0], createdBy: user.uid } }]);
        return Promise.reject(new Error('This column no longer exists'));
      });
      render(<Column {...mockProps} />);

      await typeAndSave('Will fail');

      expect(recordAction).toHaveBeenCalledTimes(1);
      expect(discardAction).toHaveBeenCalledWith(recordAction.mock.calls[0][0]);
      expect(mockShowNotification).toHaveBeenCalledWith('Error adding card');
      expect(screen.getByPlaceholderText('Enter card content...')).toHaveValue('Will fail');
      consoleError.mockRestore();
    });
  });

  describe('unsaved add-card draft', () => {
    const openForm = (container = document.body) => {
      fireEvent.click(within(container).getByRole('button', { name: /add card/i }));
      return within(container).getByPlaceholderText('Enter card content...');
    };

    const typeDraft = (text, container) => {
      const textarea = openForm(container);
      fireEvent.change(textarea, { target: { value: text } });
      return textarea;
    };

    test('Escape keeps the draft and reopening restores it with the cursor at the end', () => {
      render(<Column {...mockProps} />);
      fireEvent.keyDown(typeDraft('Long thought'), { key: 'Escape' });
      expect(screen.queryByPlaceholderText('Enter card content...')).not.toBeInTheDocument();

      const textarea = openForm();
      expect(textarea).toHaveValue('Long thought');
      expect(textarea.selectionStart).toBe('Long thought'.length);
      expect(textarea.selectionEnd).toBe('Long thought'.length);
    });

    test('Cancel keeps the draft', () => {
      render(<Column {...mockProps} />);
      typeDraft('Half written');
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(openForm()).toHaveValue('Half written');
    });

    test('closing stops the typing indicator and restoring does not restart it', () => {
      render(<Column {...mockProps} />);
      fireEvent.keyDown(typeDraft('Draft'), { key: 'Escape' });
      expect(mockBoardContext.stopCardCreation).toHaveBeenCalled();
      mockBoardContext.startCardCreation.mockClear();

      openForm();
      expect(mockBoardContext.startCardCreation).not.toHaveBeenCalled();
    });

    test('saving clears the draft', async () => {
      render(<Column {...mockProps} />);
      const textarea = typeDraft('Saved card');
      await act(async () => fireEvent.keyDown(textarea, { key: 'Enter' }));

      expect(addCardsWithData).toHaveBeenCalled();
      expect(openForm()).toHaveValue('');
    });

    test('saving a pasted list clears the draft', async () => {
      render(<Column {...mockProps} />);
      const textarea = openForm();
      fireEvent.paste(textarea, { clipboardData: { getData: () => 'One\nTwo' } });
      fireEvent.change(textarea, { target: { value: 'One\nTwo' } });
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add 2 cards' })));

      expect(addCardsWithData).toHaveBeenCalled();
      expect(openForm()).toHaveValue('');
    });

    test('drafts do not leak between columns', () => {
      render(
        <>
          <div data-testid="first"><Column {...mockProps} /></div>
          <div data-testid="second"><Column {...mockProps} columnId="col2" /></div>
        </>
      );
      const first = screen.getByTestId('first');
      const second = screen.getByTestId('second');
      fireEvent.keyDown(typeDraft('Only in col1', first), { key: 'Escape' });

      expect(openForm(second)).toHaveValue('');
      expect(openForm(first)).toHaveValue('Only in col1');
    });

    test('drafts do not leak between boards', () => {
      const { unmount } = render(<Column {...mockProps} />);
      fireEvent.keyDown(typeDraft('Board one draft'), { key: 'Escape' });
      unmount();

      useBoardContext.mockReturnValue({ ...mockBoardContext, boardId: 'board2' });
      render(<Column {...mockProps} />);
      expect(openForm()).toHaveValue('');
    });
  });

  describe('column actions menu', () => {
    const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Test Column column actions' }));

    test('replaces the inline header buttons with one menu button', () => {
      render(<Column {...mockProps} onMoveColumn={vi.fn()} />);

      expect(screen.queryByRole('button', { name: /collapse column/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /delete column/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();

      openMenu();

      const menu = screen.getByRole('menu', { name: 'Test Column column actions' });
      expect(within(menu).getAllByRole('menuitem').map(item => item.textContent)).toEqual([
        'arrow-left-iconMove left',
        'arrow-right-iconMove right',
        'chevron-left-iconCollapse column',
        'trash-iconDelete column'
      ]);
      expect(within(menu).getAllByRole('separator')).toHaveLength(2);
      expect(within(menu).getByRole('menuitem', { name: 'Delete column' })).toHaveClass('header-menu-item-danger');
    });

    test('moves the column left or right', () => {
      const onMoveColumn = vi.fn();
      render(<Column {...mockProps} onMoveColumn={onMoveColumn} />);

      openMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Move left' }));
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      openMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Move right' }));

      expect(onMoveColumn).toHaveBeenNthCalledWith(1, 'col1', 'left');
      expect(onMoveColumn).toHaveBeenNthCalledWith(2, 'col1', 'right');
    });

    test('disables Move left on the first column and Move right on the last', () => {
      const { rerender } = render(<Column {...mockProps} onMoveColumn={vi.fn()} isFirstColumn isLastColumn={false} />);
      openMenu();
      expect(screen.getByRole('menuitem', { name: 'Move left' })).toBeDisabled();
      expect(screen.getByRole('menuitem', { name: 'Move right' })).toBeEnabled();

      rerender(<Column {...mockProps} onMoveColumn={vi.fn()} isFirstColumn={false} isLastColumn />);
      expect(screen.getByRole('menuitem', { name: 'Move left' })).toBeEnabled();
      expect(screen.getByRole('menuitem', { name: 'Move right' })).toBeDisabled();
    });

    test('leaves out the move items when reordering is not allowed', () => {
      render(<Column {...mockProps} />);
      openMenu();

      expect(screen.queryByRole('menuitem', { name: /move/i })).not.toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'Collapse column' })).toBeInTheDocument();
    });

    test('Collapse column collapses the column', () => {
      const onToggleCollapse = vi.fn();
      render(<Column {...mockProps} onToggleCollapse={onToggleCollapse} />);
      openMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Collapse column' }));

      expect(onToggleCollapse).toHaveBeenCalledWith('col1');
    });

    test('has no menu on collapsed columns, which keep the one-click Expand button', () => {
      render(<Column {...mockProps} collapsed onMoveColumn={vi.fn()} />);

      expect(screen.queryByRole('button', { name: /column actions/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Expand Test Column column (2 cards)' })).toBeInTheDocument();
    });
  });

  describe('deleting the column', () => {
    const recordAction = vi.fn();
    const undo = vi.fn();
    const columnPath = 'boards/board1/columns/col1';

    beforeEach(() => {
      useBoardContext.mockReturnValue({ ...mockBoardContext, recordAction, undo });
    });

    test('records an undo step with the full column and shows an Undo toast', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      render(<Column {...mockProps} />);

      fireEvent.click(screen.getByRole('button', { name: 'Test Column column actions' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete column' }));

      expect(remove).toHaveBeenCalledWith({ path: columnPath });
      await waitFor(() => expect(recordAction).toHaveBeenCalledWith({
        description: 'Column deleted',
        undo: [{ type: 'set', path: columnPath, value: mockProps.columnData }],
        redo: [{ type: 'removeUnchangedColumn', path: columnPath, cardIds: ['card1', 'card2'], groupIds: [] }]
      }));
      await waitFor(() => expect(mockShowNotification).toHaveBeenCalledWith('Column deleted', {
        actionLabel: 'Undo',
        onAction: undo,
        timeoutMs: 6000
      }));
    });

    test('undo restores a running column timer paused with its remaining time', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      vi.spyOn(Date, 'now').mockReturnValue(100000);
      const columnData = {
        ...mockProps.columnData,
        defaultTimerSeconds: 300,
        timer: { duration: 300, originalDuration: 300, startedAt: 40000, isRunning: true, pausedRemaining: null }
      };
      render(<Column {...mockProps} columnData={columnData} />);

      fireEvent.click(screen.getByRole('button', { name: /column actions$/ }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete column' }));

      await waitFor(() => expect(recordAction).toHaveBeenCalledWith({
        description: 'Column deleted',
        undo: [{
          type: 'set',
          path: columnPath,
          value: {
            ...columnData,
            timer: { duration: 300, originalDuration: 300, startedAt: null, isRunning: false, pausedRemaining: 240 }
          }
        }],
        redo: [{ type: 'removeUnchangedColumn', path: columnPath, cardIds: ['card1', 'card2'], groupIds: [] }]
      }));
    });

    test('shows an error when the delete fails', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      remove.mockRejectedValueOnce(new Error('denied'));
      render(<Column {...mockProps} />);

      fireEvent.click(screen.getByRole('button', { name: 'Test Column column actions' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete column' }));

      await waitFor(() => expect(mockShowNotification).toHaveBeenCalledWith('Error deleting column'));
      expect(mockShowNotification).not.toHaveBeenCalledWith('Column deleted', expect.anything());
      expect(recordAction).not.toHaveBeenCalled();
    });

    test('does nothing when the confirm is cancelled', () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      render(<Column {...mockProps} />);

      fireEvent.click(screen.getByRole('button', { name: 'Test Column column actions' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete column' }));

      expect(recordAction).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Test Column column actions' })).toHaveFocus();
    });
  });

  describe('Column - Collapsed State', () => {
    test('labels a collapsed column with one card in the singular', () => {
      const columnData = { ...mockProps.columnData, cards: { card1: mockProps.columnData.cards.card1 } };
      render(<Column {...mockProps} columnData={columnData} collapsed />);

      const columnEl = document.querySelector('.column.collapsed');
      expect(columnEl).toHaveAttribute('aria-label', 'Expand Test Column column (1 card)');
      expect(columnEl).toHaveAttribute('title', 'Test Column — 1 card. Click to expand.');
    });

    test('renders collapsed view when collapsed prop is true', () => {
      const collapsedProps = { ...mockProps, collapsed: true };
      render(<Column {...collapsedProps} />);
      
      const columnEl = document.querySelector('.column.collapsed');
      expect(columnEl).toBeInTheDocument();
      
      const collapsedTitle = screen.getByText('Test Column');
      expect(collapsedTitle).toHaveClass('collapsed-title');
      
      const cardCountBadge = screen.getByText('2');
      expect(cardCountBadge).toHaveClass('collapsed-card-count');
      
      const chevron = document.querySelector('.collapse-toggle');
      expect(chevron).toBeInTheDocument();
      expect(chevron).toHaveAttribute('aria-hidden', 'true');
    });

    test('is a single button with no nested buttons', () => {
      render(<Column {...mockProps} collapsed />);

      const buttons = screen.getAllByRole('button');
      expect(buttons).toHaveLength(1);
      expect(buttons[0]).toHaveAccessibleName('Expand Test Column column (2 cards)');
      expect(buttons[0].querySelector('button, [role="button"], [tabindex]')).toBeNull();
    });

    test('calls onToggleCollapse when collapsed column is clicked', () => {
      const onToggleCollapseMock = vi.fn();
      const collapsedProps = { ...mockProps, collapsed: true, onToggleCollapse: onToggleCollapseMock };
      render(<Column {...collapsedProps} />);
      
      const columnEl = document.querySelector('.column.collapsed');
      fireEvent.click(columnEl);
      
      expect(onToggleCollapseMock).toHaveBeenCalledWith('col1');
    });

    test('expands once when the chevron is clicked', () => {
      const onToggleCollapse = vi.fn();
      render(<Column {...mockProps} collapsed onToggleCollapse={onToggleCollapse} />);

      fireEvent.click(document.querySelector('.collapse-toggle'));

      expect(onToggleCollapse).toHaveBeenCalledTimes(1);
      expect(onToggleCollapse).toHaveBeenCalledWith('col1');
    });

    test.each(['Enter', ' '])('expands once on %j', key => {
      const onToggleCollapse = vi.fn();
      render(<Column {...mockProps} collapsed onToggleCollapse={onToggleCollapse} />);

      fireEvent.keyDown(screen.getByRole('button'), { key });

      expect(onToggleCollapse).toHaveBeenCalledTimes(1);
      expect(onToggleCollapse).toHaveBeenCalledWith('col1');
    });

    test('renders expanded view when collapsed prop is false', () => {
      render(<Column {...mockProps} />);
      
      const columnEl = document.querySelector('.column:not(.collapsed)');
      expect(columnEl).toBeInTheDocument();
      
      const cards = screen.getAllByTestId('card');
      expect(cards).toHaveLength(2);
      
      expect(screen.getByRole('button', { name: 'Test Column column actions' })).toBeInTheDocument();
    });

    test('does not render cards in collapsed state', () => {
      const collapsedProps = { ...mockProps, collapsed: true };
      render(<Column {...collapsedProps} />);
      
      const cards = screen.queryAllByTestId('card');
      expect(cards).toHaveLength(0);
    });
  });

  describe('N keyboard shortcut', () => {
    const ShortcutBoard = ({ enabled = true, children }) => {
      useAddCardShortcut(enabled);
      return (
        <>
          <input aria-label="Search" />
          <Column {...mockProps} />
          <Column {...mockProps} columnId="col2" columnData={{ title: 'Second', cards: {}, groups: {} }} />
          {children}
        </>
      );
    };

    const columnFormTextarea = index =>
      document.querySelectorAll('.column')[index].querySelector('.inline-card-textarea');

    test('pressing N on the page opens the first column form with the textarea focused', () => {
      render(<ShortcutBoard />);
      fireEvent.keyDown(document.body, { key: 'n' });

      const textarea = columnFormTextarea(0);
      expect(textarea).toBeInTheDocument();
      expect(textarea).toHaveFocus();
      expect(textarea).toHaveValue('');
      expect(columnFormTextarea(1)).toBeNull();
    });

    test('pressing N with focus inside the second column opens that column form', () => {
      render(<ShortcutBoard />);
      const secondAddButton = screen.getAllByRole('button', { name: /add card/i })[1];
      secondAddButton.focus();
      fireEvent.keyDown(secondAddButton, { key: 'n' });

      expect(columnFormTextarea(0)).toBeNull();
      expect(columnFormTextarea(1)).toHaveFocus();
    });

    test('pressing N while typing in a field opens nothing', () => {
      render(<ShortcutBoard />);
      const search = screen.getByRole('textbox', { name: 'Search' });
      search.focus();
      const notPrevented = fireEvent.keyDown(search, { key: 'n' });

      expect(notPrevented).toBe(true);
      expect(document.querySelector('.inline-card-textarea')).toBeNull();
    });

    test('pressing N with a modifier, with a dialog open, or when adding is not allowed opens nothing', () => {
      const { rerender } = render(<ShortcutBoard />);
      fireEvent.keyDown(document.body, { key: 'n', ctrlKey: true });
      fireEvent.keyDown(document.body, { key: 'n', metaKey: true });
      expect(document.querySelector('.inline-card-textarea')).toBeNull();

      rerender(<ShortcutBoard><div role="dialog" aria-modal="true" /></ShortcutBoard>);
      fireEvent.keyDown(document.body, { key: 'n' });
      expect(document.querySelector('.inline-card-textarea')).toBeNull();

      rerender(<ShortcutBoard enabled={false} />);
      fireEvent.keyDown(document.body, { key: 'n' });
      expect(document.querySelector('.inline-card-textarea')).toBeNull();
    });

    test('pressing N opens nothing after the user turns the shortcut off', () => {
      setAddCardShortcutOn(false);
      try {
        render(<ShortcutBoard />);
        const notPrevented = fireEvent.keyDown(document.body, { key: 'n' });
        expect(notPrevented).toBe(true);
        expect(document.querySelector('.inline-card-textarea')).toBeNull();
      } finally {
        setAddCardShortcutOn(true);
      }
    });
  });
  describe('sort by votes with hidden votes', () => {
    // card1 has the most votes overall, but only from other users; user1 voted on card2 and the group
    const votedColumn = {
      title: 'Votes',
      cards: {
        card1: { id: 'card1', content: 'Others voted', created: 3000, votes: 5, voters: { userB: 5 } },
        card2: { id: 'card2', content: 'I voted', created: 2000, votes: 2, voters: { userB: 1, user1: 1 } },
        card3: { id: 'card3', content: 'No votes', created: 1000, votes: 0 }
      },
      groups: {
        group1: { id: 'group1', name: 'Mine too', created: 500, votes: 4, voters: { userB: 2, user1: 2 }, cardIds: [] }
      }
    };

    const renderedOrder = () => screen.getAllByTestId(/^card(-group)?$/).map(el =>
      el.getAttribute('data-card-id') || el.getAttribute('data-group-id')
    );

    test.each(['GROUPING', 'INTERACTIONS'])('orders by the current user\'s own votes during %s', phase => {
      useBoardContext.mockReturnValue({ ...mockBoardContext, retrospectiveMode: true, workflowPhase: phase });
      render(<Column {...mockProps} columnData={votedColumn} sortByVotes />);

      expect(renderedOrder()).toEqual(['group1', 'card2', 'card1', 'card3']);
    });

    test('orders by total votes in Discuss', () => {
      useBoardContext.mockReturnValue({ ...mockBoardContext, retrospectiveMode: true, workflowPhase: 'RESULTS' });
      render(<Column {...mockProps} columnData={votedColumn} sortByVotes />);

      expect(renderedOrder()).toEqual(['card1', 'group1', 'card2', 'card3']);
    });

    test('orders by total votes when the steps are not running', () => {
      render(<Column {...mockProps} columnData={votedColumn} sortByVotes />);

      expect(renderedOrder()).toEqual(['card1', 'group1', 'card2', 'card3']);
    });

    test('keeps items with equal votes newest first', () => {
      const tiedColumn = {
        title: 'Ties',
        cards: {
          oldest: { id: 'oldest', content: 'Oldest', created: 1000, votes: 1 },
          newest: { id: 'newest', content: 'Newest', created: 3000, votes: 1 },
          top: { id: 'top', content: 'Top', created: 500, votes: 2 }
        },
        groups: {
          group1: { id: 'group1', name: 'Middle', created: 2000, votes: 1, cardIds: [] }
        }
      };
      render(<Column {...mockProps} columnData={tiedColumn} sortByVotes />);

      expect(renderedOrder()).toEqual(['top', 'newest', 'group1', 'oldest']);
    });
  });
  describe('dropping a card', () => {
    const dropOnColumn = async item => {
      const { useDrop } = await import('react-dnd');
      const spec = useDrop.mock.calls[useDrop.mock.calls.length - 1][0]();
      spec.drop(item, { didDrop: () => false });
    };

    test.each([
      ['onto another column', { cardId: 'card9', columnId: 'col2' }],
      ['out of a group', { cardId: 'card1', columnId: 'col1', groupId: 'group1' }]
    ])('shows an error when moving a card %s fails', async (_label, item) => {
      const moveCard = vi.fn().mockRejectedValue(new Error('denied'));
      useBoardContext.mockReturnValue({ ...mockBoardContext, moveCard });
      render(<Column {...mockProps} />);

      await dropOnColumn(item);

      expect(moveCard).toHaveBeenCalled();
      await waitFor(() => expect(mockShowNotification).toHaveBeenCalledWith('Could not move the card. Please try again.'));
    });

    test('shows no error when the move succeeds', async () => {
      const moveCard = vi.fn().mockResolvedValue(undefined);
      useBoardContext.mockReturnValue({ ...mockBoardContext, moveCard });
      render(<Column {...mockProps} />);

      await dropOnColumn({ cardId: 'card9', columnId: 'col2' });

      expect(moveCard).toHaveBeenCalledWith('card9', 'col2', 'col1');
      await Promise.resolve();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });
  });
});
