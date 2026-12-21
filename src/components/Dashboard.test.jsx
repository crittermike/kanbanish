import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, describe, test, beforeEach, afterEach, expect } from 'vitest';
import { useRecentBoards } from '../hooks/useRecentBoards';
import { createBoardFromTemplate } from '../utils/boardUtils';
import { auth, get, signInAnonymously } from '../utils/firebase';
import Dashboard from './Dashboard';

// Mock useRecentBoards hook
vi.mock('../hooks/useRecentBoards');

// Mock Firebase
vi.mock('../utils/firebase', () => ({
  database: {},
  auth: {
    onAuthStateChanged: vi.fn((cb) => {
      cb({ uid: 'test-user' });
      return vi.fn();
    })
  },
  signInAnonymously: vi.fn(),
  get: vi.fn().mockResolvedValue({ exists: () => false }),
  ref: vi.fn()
}));

vi.mock('firebase/database', () => ({
  ref: vi.fn(),
  set: vi.fn().mockResolvedValue()
}));

// Mock NewBoardTemplateModal — captures onSelectTemplate for test invocation
let capturedOnSelectTemplate = null;
vi.mock('./modals/NewBoardTemplateModal', () => ({
  default: ({ isOpen, onSelectTemplate, error }) => {
    capturedOnSelectTemplate = onSelectTemplate;
    return isOpen ? <div data-testid="template-modal">Template Modal{error && <p data-testid="template-modal-error">{error}</p>}</div> : null;
  }
}));

const LAST_TEMPLATE_KEY = 'kanbanish_last_template';

// Mock boardUtils
vi.mock('../utils/boardUtils', () => ({
  createBoardFromTemplate: vi.fn(() => Promise.resolve('new-board-123'))
}));

describe('Dashboard Component', () => {
  const mockOnOpenBoard = vi.fn();
  const mockToggleDarkMode = vi.fn();
  const mockRemoveBoard = vi.fn();
  const mockTogglePin = vi.fn();
  const mockClearAll = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    get.mockResolvedValue({ exists: () => false });
    localStorage.clear();
    useRecentBoards.mockReturnValue({
      recentBoards: [],
      removeBoard: mockRemoveBoard,
      togglePin: mockTogglePin,
      updateBoardMeta: vi.fn(),
      clearAll: mockClearAll
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const renderDashboard = (props = {}) =>
    render(
      <Dashboard
        onOpenBoard={mockOnOpenBoard}
        darkMode={true}
        onToggleDarkMode={mockToggleDarkMode}
        {...props}
      />
    );

  const renderRecentBoards = async recentBoards => {
    useRecentBoards.mockReturnValue({
      recentBoards,
      removeBoard: mockRemoveBoard,
      togglePin: mockTogglePin,
      updateBoardMeta: vi.fn(),
      clearAll: mockClearAll
    });
    await act(async () => renderDashboard());
  };

  test('hides the Recent section when there are no recent boards', () => {
    renderDashboard();

    expect(screen.getByText('Kanbanish')).toBeInTheDocument();
    expect(screen.queryByText('Recent')).not.toBeInTheDocument();
    expect(screen.queryByText('Clear all')).not.toBeInTheDocument();
  });

  const tileHrefs = () => screen.getAllByRole('link').map(link => link.getAttribute('href'));

  test('renders template tiles linking to ?template= URLs', () => {
    renderDashboard();

    expect(tileHrefs()).toEqual([
      '?template=default',
      '?template=retro',
      '?template=lean-coffee',
      '?template=start-stop-continue'
    ]);
    expect(screen.getByRole('link', { name: 'Default' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Big Orca/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All templates' })).toBeInTheDocument();
  });

  test('puts the last-used template first without duplicating it', () => {
    localStorage.setItem(LAST_TEMPLATE_KEY, 'retro');
    renderDashboard();

    expect(tileHrefs()).toEqual([
      '?template=retro',
      '?template=default',
      '?template=lean-coffee',
      '?template=start-stop-continue'
    ]);
  });

  test('adds a non-featured last-used template as the first tile', () => {
    localStorage.setItem(LAST_TEMPLATE_KEY, 'sailboat');
    renderDashboard();

    expect(tileHrefs()).toEqual([
      '?template=sailboat',
      '?template=default',
      '?template=retro',
      '?template=lean-coffee'
    ]);
  });

  test('clicking a tile creates the board with the template settings and opens it', async () => {
    renderDashboard();

    fireEvent.click(screen.getByRole('link', { name: /Retrospective/ }));

    await waitFor(() => {
      expect(createBoardFromTemplate).toHaveBeenCalledWith(
        expect.objectContaining({
          columns: ['Went Well', 'Could Improve', 'Action Items'],
          templateName: 'Retro',
          settingsOverrides: { retrospectiveMode: true },
          user: { uid: 'test-user' }
        })
      );
    });
    await waitFor(() => {
      expect(mockOnOpenBoard).toHaveBeenCalledWith('new-board-123');
    });
    expect(localStorage.getItem(LAST_TEMPLATE_KEY)).toBe('retro');
  });

  test('creates a board on the first click before anonymous auth has finished', async () => {
    auth.onAuthStateChanged.mockImplementationOnce(() => vi.fn());
    signInAnonymously.mockResolvedValueOnce({ user: { uid: 'new-user' } });
    renderDashboard();

    fireEvent.click(screen.getByRole('link', { name: 'Default' }));

    await waitFor(() => expect(mockOnOpenBoard).toHaveBeenCalledWith('new-board-123'));
    expect(signInAnonymously).toHaveBeenCalledWith(auth);
    expect(createBoardFromTemplate).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ user: { uid: 'new-user' }, templateName: 'Board' })
    );
  });

  test('ignores repeated template clicks while board creation is pending', async () => {
    let completeCreation;
    createBoardFromTemplate.mockReturnValueOnce(new Promise(resolve => {
      completeCreation = resolve;
    }));
    renderDashboard();

    fireEvent.click(screen.getByRole('link', { name: 'Default' }));
    fireEvent.click(screen.getByRole('link', { name: 'Retrospective' }));

    await waitFor(() => expect(createBoardFromTemplate).toHaveBeenCalledTimes(1));
    expect(mockOnOpenBoard).not.toHaveBeenCalled();
    expect(localStorage.getItem(LAST_TEMPLATE_KEY)).toBeNull();

    await act(async () => completeCreation('created-once'));

    expect(mockOnOpenBoard).toHaveBeenCalledExactlyOnceWith('created-once');
    expect(localStorage.getItem(LAST_TEMPLATE_KEY)).toBe('default');
  });

  test('allows retrying failed creation without recording or opening a failed board', async () => {
    const error = new Error('Board write failed');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    createBoardFromTemplate.mockRejectedValueOnce(error);
    renderDashboard();

    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Default' })));

    expect(consoleError).toHaveBeenCalledWith('Error creating board:', error);
    expect(mockOnOpenBoard).not.toHaveBeenCalled();
    expect(localStorage.getItem(LAST_TEMPLATE_KEY)).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't create the board. Try again.");

    fireEvent.click(screen.getByRole('link', { name: 'Default' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(mockOnOpenBoard).toHaveBeenCalledExactlyOnceWith('new-board-123'));
    expect(createBoardFromTemplate).toHaveBeenCalledTimes(2);
  });

  test('shows the create error when sign-in fails before creating a board', async () => {
    auth.onAuthStateChanged.mockImplementationOnce(() => vi.fn());
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    signInAnonymously.mockRejectedValueOnce(new Error('auth failed'));
    renderDashboard();

    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Default' })));

    expect(createBoardFromTemplate).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't create the board. Try again.");
    expect(screen.getByRole('link', { name: 'Default' })).not.toHaveAttribute('aria-disabled', 'true');
    consoleError.mockRestore();
  });

  test('passes the create error to the All templates picker', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    createBoardFromTemplate.mockRejectedValueOnce(new Error('Board write failed'));
    renderDashboard();

    fireEvent.click(screen.getByText('All templates'));
    await act(async () => capturedOnSelectTemplate({ id: 'default', name: 'Default', columns: ['A'], tags: [] }));

    expect(screen.getByTestId('template-modal-error')).toHaveTextContent("Couldn't create the board. Try again.");
    consoleError.mockRestore();
  });

  test('shows the create error for a failed ?template= link and clears it on the next attempt', async () => {
    const onClearTemplateLinkError = vi.fn();
    renderDashboard({ templateLinkFailed: true, onClearTemplateLinkError });

    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't create the board. Try again.");

    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Default' })));

    expect(onClearTemplateLinkError).toHaveBeenCalledTimes(1);
  });

  test('uses template defaultSettings when present', async () => {
    localStorage.setItem(LAST_TEMPLATE_KEY, 'big-orca');
    renderDashboard();

    fireEvent.click(screen.getByRole('link', { name: /Big Orca/ }));

    await waitFor(() => {
      expect(createBoardFromTemplate).toHaveBeenCalledWith(
        expect.objectContaining({
          templateName: 'Big Orca',
          settingsOverrides: {
            retrospectiveMode: false,
            showDisplayNames: false,
            workflowPhase: 'HEALTH_CHECK'
          }
        })
      );
    });
    await waitFor(() => expect(mockOnOpenBoard).toHaveBeenCalledWith('new-board-123'));
  });

  test('modifier-clicking a tile leaves navigation to the browser', () => {
    renderDashboard();
    // jsdom can't navigate; stop the default action after React has seen the event
    const blockNavigation = e => e.preventDefault();
    document.addEventListener('click', blockNavigation);

    fireEvent.click(screen.getByRole('link', { name: /Default/ }), { metaKey: true });

    document.removeEventListener('click', blockNavigation);
    expect(createBoardFromTemplate).not.toHaveBeenCalled();
  });

  test('renders join board input', () => {
    renderDashboard();

    expect(screen.getByLabelText('Board ID or URL')).toBeInTheDocument();
    expect(screen.getByText('Join')).toBeInTheDocument();
  });

  test('renders recent boards', async () => {
    await renderRecentBoards([
      { id: 'board-1', title: 'Board One', lastVisited: Date.now(), cardCount: 3, pinned: false },
      { id: 'board-2', title: 'Board Two', lastVisited: Date.now() - 1000, cardCount: 7, pinned: false }
    ]);

    expect(screen.getByText('Board One')).toBeInTheDocument();
    expect(screen.getByText('Board Two')).toBeInTheDocument();
  });

  test('renders pinned boards in separate section', async () => {
    await renderRecentBoards([
      { id: 'board-pinned', title: 'Pinned Board', lastVisited: Date.now(), cardCount: 2, pinned: true },
      { id: 'board-recent', title: 'Recent Board', lastVisited: Date.now(), cardCount: 1, pinned: false }
    ]);

    expect(screen.getByText('Pinned Board')).toBeInTheDocument();
    expect(screen.getByText('Recent Board')).toBeInTheDocument();
  });

  test('uses the singular for a board with one card', async () => {
    await renderRecentBoards([
      { id: 'board-1', title: 'One Card Board', lastVisited: Date.now(), cardCount: 1, pinned: false },
      { id: 'board-2', title: 'Two Card Board', lastVisited: Date.now() - 1000, cardCount: 2, pinned: false }
    ]);

    expect(screen.getByText('1 card')).toBeInTheDocument();
    expect(screen.getByText('2 cards')).toBeInTheDocument();
  });

  test('calls onOpenBoard when board card is clicked', async () => {
    await renderRecentBoards([
      { id: 'board-1', title: 'Click Me', lastVisited: Date.now(), cardCount: 0, pinned: false }
    ]);

    fireEvent.click(screen.getByText('Click Me'));
    expect(mockOnOpenBoard).toHaveBeenCalledWith('board-1');
  });

  test('calls removeBoard when remove button is clicked', async () => {
    await renderRecentBoards([
      { id: 'board-1', title: 'Board One', lastVisited: Date.now(), cardCount: 0, pinned: false }
    ]);

    window.confirm = vi.fn().mockReturnValue(true);
    const removeBtn = screen.getByRole('button', { name: 'Remove Board One from list' });
    fireEvent.click(removeBtn);
    expect(window.confirm).toHaveBeenCalled();
    expect(mockRemoveBoard).toHaveBeenCalledWith('board-1');
  });

  test('fetches metadata only for board IDs it has not fetched yet', async () => {
    const board = (id, pinned = false) => ({ id, title: id, lastVisited: Date.now(), cardCount: 0, pinned });
    const mockReturn = recentBoards => useRecentBoards.mockReturnValue({
      recentBoards,
      removeBoard: mockRemoveBoard,
      togglePin: mockTogglePin,
      updateBoardMeta: vi.fn(),
      clearAll: mockClearAll
    });

    mockReturn([board('board-1'), board('board-2'), board('board-3')]);
    const { rerender, container } = await act(async () => renderDashboard());
    expect(get).toHaveBeenCalledTimes(3);
    const rerenderDashboard = () => rerender(
      <Dashboard onOpenBoard={mockOnOpenBoard} darkMode={true} onToggleDarkMode={mockToggleDarkMode} />
    );

    // Removing one board
    mockReturn([board('board-1'), board('board-3')]);
    await act(async () => rerenderDashboard());
    // Pinning one
    mockReturn([board('board-1', true), board('board-3')]);
    await act(async () => rerenderDashboard());
    expect(get).toHaveBeenCalledTimes(3);
    expect(container.querySelector('.dashboard-board-meta-loading')).toBeNull();

    // A same-size list with a new board fetches just the new one
    mockReturn([board('board-1', true), board('board-4')]);
    await act(async () => rerenderDashboard());
    expect(get).toHaveBeenCalledTimes(4);
  });

  test('calls togglePin when pin button is clicked', async () => {
    await renderRecentBoards([
      { id: 'board-1', title: 'Board One', lastVisited: Date.now(), cardCount: 0, pinned: false }
    ]);

    const pinBtn = screen.getByRole('button', { name: 'Pin Board One' });
    fireEvent.click(pinBtn);
    expect(mockTogglePin).toHaveBeenCalledWith('board-1');
  });

  test('opens a board with its title link, and Pin/Remove are named by the title', async () => {
    await renderRecentBoards([
      { id: 'board-pinned', title: 'Pinned One', lastVisited: Date.now(), cardCount: 0, pinned: true },
      { id: 'board-1', title: 'Board One', lastVisited: Date.now(), cardCount: 0, pinned: false },
      { id: 'board-2', title: '', lastVisited: Date.now(), cardCount: 0, pinned: false }
    ]);

    expect(screen.getByRole('link', { name: 'Pinned One' })).toHaveAttribute('href', '?board=board-pinned');
    expect(screen.getByRole('link', { name: 'Untitled Board' })).toHaveAttribute('href', '?board=board-2');
    const link = screen.getByRole('link', { name: 'Board One' });
    expect(link).toHaveAttribute('href', '?board=board-1');

    expect(fireEvent.click(link)).toBe(false);
    expect(mockOnOpenBoard).toHaveBeenCalledTimes(1);
    expect(mockOnOpenBoard).toHaveBeenCalledWith('board-1');

    expect(screen.getByRole('button', { name: 'Unpin Pinned One' })).toHaveAttribute('title', 'Unpin board');
    expect(screen.getByRole('button', { name: 'Remove Pinned One from list' })).toHaveAttribute('title', 'Remove from list');
    expect(screen.getByRole('button', { name: 'Pin Untitled Board' })).toHaveAttribute('title', 'Pin board');
    expect(screen.getByRole('button', { name: 'Remove Untitled Board from list' })).toBeInTheDocument();

    const row = link.closest('.dashboard-board-card');
    expect(row).not.toHaveAttribute('role');
    expect(row).not.toHaveAttribute('tabindex');
    expect(Array.from(row.querySelectorAll('a, button')).map(b => b.getAttribute('aria-label') || b.textContent))
      .toEqual(['Board One', 'Pin Board One', 'Remove Board One from list']);
    document.querySelectorAll('a, button, [role="button"]').forEach(el => {
      expect(el.querySelector('a, button, [role="button"]')).toBeNull();
    });
  });

  test.each([
    ['ctrl click', { button: 0, ctrlKey: true }],
    ['meta click', { button: 0, metaKey: true }],
    ['shift click', { button: 0, shiftKey: true }],
    ['alt click', { button: 0, altKey: true }],
    ['middle click', { button: 1 }]
  ])('leaves a %s on a board title to the browser', async (_name, init) => {
    await renderRecentBoards([
      { id: 'board-1', title: 'Board One', lastVisited: Date.now(), cardCount: 0, pinned: false }
    ]);

    expect(fireEvent.click(screen.getByRole('link', { name: 'Board One' }), init)).toBe(true);
    expect(mockOnOpenBoard).not.toHaveBeenCalled();
  });

  test.each([
    ['recent', false, 'Pin Board One', '{enter}'],
    ['recent', false, 'Pin Board One', '{space}'],
    ['recent', false, 'Remove Board One from list', '{enter}'],
    ['recent', false, 'Remove Board One from list', '{space}'],
    ['pinned', true, 'Unpin Board One', '{enter}'],
    ['pinned', true, 'Unpin Board One', '{space}'],
    ['pinned', true, 'Remove Board One from list', '{enter}'],
    ['pinned', true, 'Remove Board One from list', '{space}']
  ])('%s tile (pinned: %s): %s activates with %s without opening the board', async (_list, pinned, label, key) => {
    await renderRecentBoards([
      { id: 'board-1', title: 'Board One', lastVisited: Date.now(), cardCount: 0, pinned }
    ]);
    window.confirm = vi.fn().mockReturnValue(true);

    const button = screen.getByLabelText(label);
    button.focus();
    // user-event only performs the native button click if keydown is not default-prevented.
    userEvent.keyboard(key);

    if (label.startsWith('Remove')) {
      expect(window.confirm).toHaveBeenCalledTimes(1);
      expect(mockRemoveBoard).toHaveBeenCalledTimes(1);
      expect(mockRemoveBoard).toHaveBeenCalledWith('board-1');
    } else {
      expect(mockTogglePin).toHaveBeenCalledTimes(1);
      expect(mockTogglePin).toHaveBeenCalledWith('board-1');
    }
    expect(mockOnOpenBoard).not.toHaveBeenCalled();
  });

  test('opens template modal when All templates is clicked', () => {
    renderDashboard();

    expect(screen.queryByTestId('template-modal')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('All templates'));

    expect(screen.getByTestId('template-modal')).toBeInTheDocument();
  });

  test('calls onOpenBoard when joining by board ID', () => {
    renderDashboard();

    const input = screen.getByLabelText('Board ID or URL');
    fireEvent.change(input, { target: { value: 'some-board-id' } });
    fireEvent.click(screen.getByText('Join'));

    expect(mockOnOpenBoard).toHaveBeenCalledWith('some-board-id');
  });

  test('extracts board ID from full URL when joining', () => {
    renderDashboard();

    const input = screen.getByLabelText('Board ID or URL');
    fireEvent.change(input, { target: { value: 'https://kanbanish.com/?board=extracted-id' } });
    fireEvent.click(screen.getByText('Join'));

    expect(mockOnOpenBoard).toHaveBeenCalledWith('extracted-id');
  });

  test('extracts board ID from a link pasted without https://', () => {
    renderDashboard();

    const input = screen.getByLabelText('Board ID or URL');
    fireEvent.change(input, { target: { value: 'www.kanbanish.com/?board=abc123' } });
    fireEvent.click(screen.getByText('Join'));

    expect(mockOnOpenBoard).toHaveBeenCalledWith('abc123');
  });

  test.each([
    'https://www.kanbanish.com/',
    'not a/valid id'
  ])('shows an error and does not open a board for %j', (value) => {
    renderDashboard();

    const input = screen.getByLabelText('Board ID or URL');
    fireEvent.change(input, { target: { value } });
    fireEvent.click(screen.getByText('Join'));

    expect(mockOnOpenBoard).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent("That isn't a board link or ID");
    expect(input).toHaveValue(value);
    expect(input).toHaveAttribute('aria-invalid', 'true');

    fireEvent.change(input, { target: { value: 'abc123' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('submits the join form', () => {
    renderDashboard();

    const input = screen.getByLabelText('Board ID or URL');
    fireEvent.change(input, { target: { value: 'enter-board' } });
    fireEvent.submit(input.closest('form'));

    expect(mockOnOpenBoard).toHaveBeenCalledWith('enter-board');
  });

  test('toggles dark mode when theme button is clicked', () => {
    renderDashboard();

    const themeBtn = screen.getByLabelText('Switch to light mode');
    fireEvent.click(themeBtn);

    expect(mockToggleDarkMode).toHaveBeenCalled();
  });

  test('calls clearAll when Clear all button is clicked', async () => {
    await renderRecentBoards([
      { id: 'board-1', title: 'Board One', lastVisited: Date.now(), cardCount: 0, pinned: false }
    ]);

    window.confirm = vi.fn().mockReturnValue(true);
    fireEvent.click(screen.getByText('Clear all'));
    expect(window.confirm).toHaveBeenCalled();
    expect(mockClearAll).toHaveBeenCalled();
  });

  test('does not remove board when confirmation is cancelled', async () => {
    await renderRecentBoards([
      { id: 'board-1', title: 'Board One', lastVisited: Date.now(), cardCount: 0, pinned: false }
    ]);

    window.confirm = vi.fn().mockReturnValue(false);
    const removeBtn = screen.getByRole('button', { name: 'Remove Board One from list' });
    fireEvent.click(removeBtn);
    expect(window.confirm).toHaveBeenCalled();
    expect(mockRemoveBoard).not.toHaveBeenCalled();
  });

  test('does not clear all when confirmation is cancelled', async () => {
    await renderRecentBoards([
      { id: 'board-1', title: 'Board One', lastVisited: Date.now(), cardCount: 0, pinned: false }
    ]);

    window.confirm = vi.fn().mockReturnValue(false);
    fireEvent.click(screen.getByText('Clear all'));
    expect(window.confirm).toHaveBeenCalled();
    expect(mockClearAll).not.toHaveBeenCalled();
  });

  test('creates a board when a template is picked from the modal', async () => {
    renderDashboard();

    fireEvent.click(screen.getByText('All templates'));
    await act(async () => {
      capturedOnSelectTemplate({
        id: 'lean-coffee',
        name: 'Lean Coffee',
        columns: ['Topics', 'Discussing', 'Done'],
        tags: ['discussion']
      });
    });

    await waitFor(() => {
      expect(createBoardFromTemplate).toHaveBeenCalledWith(
        expect.objectContaining({
          columns: ['Topics', 'Discussing', 'Done'],
          templateName: 'Lean Coffee',
          settingsOverrides: { retrospectiveMode: false }
        })
      );
    });
    await waitFor(() => {
      expect(mockOnOpenBoard).toHaveBeenCalledWith('new-board-123');
    });
  });
});
