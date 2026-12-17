import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import App from './App';

// Mock Dashboard — rendered when no ?board= param
vi.mock('./components/Dashboard', () => ({
  default: ({ templateLinkFailed }) => (
    <div data-testid="dashboard" data-template-link-failed={templateLinkFailed ? 'true' : 'false'}>Dashboard</div>
  )
}));

// Mock Board — rendered inside BoardGate when ?board= param exists
vi.mock('./components/Board', () => ({
  default: () => <div data-testid="board">Board</div>
}));

// Mock useRecentBoards — used directly in AppContent. Keep the functions stable
// across renders, like the real hook, so effects depending on them don't re-run.
const recentBoardsMock = vi.hoisted(() => ({
  recentBoards: [],
  addBoard: vi.fn(),
  removeBoard: vi.fn(),
  togglePin: vi.fn(),
  updateBoardMeta: vi.fn(),
  clearAll: vi.fn()
}));
vi.mock('./hooks/useRecentBoards', () => ({
  useRecentBoards: () => recentBoardsMock
}));

// Mock BoardContext — needed when BoardGate renders BoardProvider
const boardContextState = vi.hoisted(() => ({ boardId: null, boardStatus: 'ready' }));
vi.mock('./context/BoardContext', () => ({
  BoardProvider: ({ children }) => <div data-testid="board-provider">{children}</div>,
  useBoardContext: () => ({
    user: null,
    boardId: boardContextState.boardId,
    boardStatus: boardContextState.boardStatus,
    setBoardId: vi.fn(),
    boardTitle: 'Test Board',
    setBoardTitle: vi.fn(),
    columns: {},
    updateBoardTitle: vi.fn(),
    sortByVotes: false,
    setSortByVotes: vi.fn(),
    boardRef: null,
    createNewBoard: vi.fn(),
    openExistingBoard: vi.fn(),
    moveCard: vi.fn(),
    getAllUsersAddingCards: vi.fn().mockReturnValue([])
  }),
  DEFAULT_BOARD_TITLE: 'Untitled Board'
}));
vi.mock('./context/NotificationContext', () => ({
  useNotification: () => ({
    showNotification: vi.fn(),
    notification: { message: '', show: false }
  }),
  NotificationProvider: ({ children }) => children
}));

vi.mock('react-dnd', () => ({
  DndProvider: ({ children }) => <div data-testid="dnd-provider">{children}</div>
}));

// Mock firebase — Dashboard uses auth.onAuthStateChanged
vi.mock('./utils/firebase', () => ({
  database: {},
  auth: {
    onAuthStateChanged: vi.fn((cb) => {
      // Return unsubscribe function before calling callback
      const unsubscribe = vi.fn();
      // Call callback asynchronously to avoid ReferenceError
      Promise.resolve().then(() => cb({ uid: 'test-user' }));
      return unsubscribe;
    })
  },
  signInAnonymously: vi.fn(() => Promise.resolve({ user: { uid: 'test-user' } })),
  get: vi.fn()
}));
vi.mock('firebase/database', () => ({
  ref: vi.fn(() => ({})),
  set: vi.fn(() => Promise.resolve()),
  onValue: vi.fn(() => vi.fn())
}));

// Mock boardUtils — createBoardFromTemplate is called when ?template= is set
vi.mock('./utils/boardUtils', () => ({
  createBoardFromTemplate: vi.fn(() => Promise.resolve('template-board-123'))
}));

// Mock boardTemplates — provides template definitions
vi.mock('./data/boardTemplates', () => ({
  default: [
    {
      id: 'lean-coffee',
      name: 'Lean Coffee',
      description: 'Democratically driven meeting agenda format',
      columns: ['Topics', 'Discussing', 'Done'],
      icon: '☕',
      tags: ['discussion', 'meeting', 'agenda']
    },
    {
      id: 'big-orca',
      name: 'Big Orca',
      description: 'Comprehensive retro covering feelings, commitments, and improvements',
      columns: ['Good stuff', 'Bad stuff', 'Feelings', 'Improvements', 'Past commitments', 'New commitments'],
      icon: '🐋',
      tags: ['retrospective', 'team', 'commitments', 'feelings'],
      defaultSettings: {
        retrospectiveMode: false,
        showDisplayNames: false,
        workflowPhase: 'HEALTH_CHECK'
      }
    }
  ]
}));

describe('App Component', () => {
  const originalLocation = window.location;

  afterEach(() => {
    boardContextState.boardId = null;
    boardContextState.boardStatus = 'ready';
    // Restore location
    delete window.location;
    window.location = originalLocation;
  });

  test('renders Dashboard when no board param in URL', () => {
    render(<App />);

    // App container always rendered
    const appElement = screen.getByTestId('app-container');
    expect(appElement).toBeInTheDocument();

    // Dashboard is shown when no ?board= param
    expect(screen.getByTestId('dashboard')).toBeInTheDocument();

    // Board should NOT be rendered
    expect(screen.queryByTestId('board')).not.toBeInTheDocument();
  });

  test('renders Board when board param exists in URL', () => {
    // Set URL with board param before rendering
    delete window.location;
    window.location = { ...originalLocation, search: '?board=test-123', href: 'http://localhost/?board=test-123' };

    render(<App />);

    const appElement = screen.getByTestId('app-container');
    expect(appElement).toBeInTheDocument();

    // Board should be rendered (inside BoardGate → BoardProvider → BoardWithTracking → Board)
    expect(screen.getByTestId('board')).toBeInTheDocument();

    // Dashboard should NOT be rendered
    expect(screen.queryByTestId('dashboard')).not.toBeInTheDocument();
  });

  test.each([
    ['notFound', "This board doesn't exist"],
    ['error', 'Could not load this board']
  ])('shows a message instead of the board when its status is %s, with a way back to the dashboard', async (status, title) => {
    boardContextState.boardId = 'missing-1';
    boardContextState.boardStatus = status;
    delete window.location;
    window.location = { ...originalLocation, search: '?board=missing-1', href: 'http://localhost/?board=missing-1', pathname: '/' };
    const pushStateSpy = vi.spyOn(window.history, 'pushState').mockImplementation(() => {});

    render(<App />);

    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.queryByTestId('board')).not.toBeInTheDocument();
    expect(recentBoardsMock.addBoard).not.toHaveBeenCalledWith(expect.objectContaining({ id: 'missing-1' }));

    fireEvent.click(screen.getByRole('link', { name: 'Go to your boards' }));

    expect(pushStateSpy).toHaveBeenCalledWith({}, '', 'http://localhost/');
    expect(screen.getByTestId('dashboard')).toBeInTheDocument();
    pushStateSpy.mockRestore();
  });

  test.each(['abc/columns/x', 'a.b'])('shows Board unavailable without mounting the board provider for invalid ?board=%s', (id) => {
    delete window.location;
    window.location = { ...originalLocation, search: `?board=${id}`, href: `http://localhost/?board=${id}`, pathname: '/' };

    render(<App />);

    expect(screen.getByRole('heading', { name: "This board doesn't exist" })).toBeInTheDocument();
    expect(screen.queryByTestId('board-provider')).not.toBeInTheDocument();
    expect(screen.queryByTestId('board')).not.toBeInTheDocument();
  });

  test.each(['?board=', '?board=&template=lean-coffee'])('treats an empty board param (%s) as an invalid board, not as absent', async (search) => {
    delete window.location;
    window.location = { ...originalLocation, search, href: `http://localhost/${search}`, pathname: '/' };
    const { createBoardFromTemplate } = await import('./utils/boardUtils');
    vi.mocked(createBoardFromTemplate).mockClear();

    render(<App />);

    expect(screen.getByRole('heading', { name: "This board doesn't exist" })).toBeInTheDocument();
    expect(screen.queryByTestId('dashboard')).not.toBeInTheDocument();
    expect(screen.queryByTestId('board-provider')).not.toBeInTheDocument();
    await Promise.resolve();
    expect(createBoardFromTemplate).not.toHaveBeenCalled();
  });

  test('keeps the board unmounted and untracked until its first snapshot shows it exists', () => {
    boardContextState.boardId = 'pending-1';
    boardContextState.boardStatus = 'loading';
    delete window.location;
    window.location = { ...originalLocation, search: '?board=pending-1', href: 'http://localhost/?board=pending-1' };

    render(<App />);

    expect(screen.getByText('Loading board…')).toBeInTheDocument();
    expect(screen.queryByTestId('board')).not.toBeInTheDocument();
    expect(recentBoardsMock.addBoard).not.toHaveBeenCalledWith(expect.objectContaining({ id: 'pending-1' }));
  });

  test('creates board from template when ?template=lean-coffee and no ?board= param', async () => {
    // Set URL with template param before rendering
    delete window.location;
    window.location = { ...originalLocation, search: '?template=lean-coffee', href: 'http://localhost/?template=lean-coffee' };

    // Mock pushState so handleOpenBoard doesn't throw in jsdom
    const pushStateSpy = vi.spyOn(window.history, 'pushState').mockImplementation(() => {});

    const { createBoardFromTemplate } = await import('./utils/boardUtils');
    const createBoardMock = vi.mocked(createBoardFromTemplate);

    render(<App />);

    // App container should be rendered
    const appElement = screen.getByTestId('app-container');
    expect(appElement).toBeInTheDocument();

    // Wait for createBoardFromTemplate to have been called with the right args
    await waitFor(() => {
      expect(createBoardMock).toHaveBeenCalledWith(
        expect.objectContaining({
          columns: ['Topics', 'Discussing', 'Done'],
          templateName: 'Lean Coffee'
        })
      );
    }, { timeout: 2000 });

    // After template board is created, the app should navigate to the board
    await waitFor(() => {
      expect(screen.getByTestId('board')).toBeInTheDocument();
    }, { timeout: 2000 });

    // Dashboard should NOT be rendered after template creation
    expect(screen.queryByTestId('dashboard')).not.toBeInTheDocument();

    pushStateSpy.mockRestore();
  });

  test('tells the dashboard when ?template= board creation fails', async () => {
    delete window.location;
    window.location = { ...originalLocation, search: '?template=lean-coffee', href: 'http://localhost/?template=lean-coffee' };
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { createBoardFromTemplate } = await import('./utils/boardUtils');
    vi.mocked(createBoardFromTemplate).mockClear();
    vi.mocked(createBoardFromTemplate).mockRejectedValueOnce(new Error('write failed'));

    render(<App />);

    expect(screen.getByTestId('dashboard')).toHaveAttribute('data-template-link-failed', 'false');
    await waitFor(() => {
      expect(screen.getByTestId('dashboard')).toHaveAttribute('data-template-link-failed', 'true');
    });
    expect(createBoardFromTemplate).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('board')).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  test('creates board from template under React.StrictMode', async () => {
    delete window.location;
    window.location = { ...originalLocation, search: '?template=lean-coffee', href: 'http://localhost/?template=lean-coffee' };
    const pushStateSpy = vi.spyOn(window.history, 'pushState').mockImplementation(() => {});

    const { auth } = await import('./utils/firebase');
    const { createBoardFromTemplate } = await import('./utils/boardUtils');
    const createBoardMock = vi.mocked(createBoardFromTemplate);
    createBoardMock.mockClear();

    // Real Firebase listeners stop firing once unsubscribed
    const originalImpl = auth.onAuthStateChanged.getMockImplementation();
    auth.onAuthStateChanged.mockImplementation((cb) => {
      let active = true;
      Promise.resolve().then(() => active && cb({ uid: 'test-user' }));
      return () => { active = false; };
    });

    const { StrictMode } = await import('react');
    render(<StrictMode><App /></StrictMode>);

    await waitFor(() => {
      expect(createBoardMock).toHaveBeenCalledTimes(1);
    }, { timeout: 2000 });
    await waitFor(() => {
      expect(screen.getByTestId('board')).toBeInTheDocument();
    }, { timeout: 2000 });

    auth.onAuthStateChanged.mockImplementation(originalImpl);
    pushStateSpy.mockRestore();
  });

  test('does not crash when ?template=nonexistent-template is in URL', () => {
    // Set URL with nonexistent template param
    delete window.location;
    window.location = { ...originalLocation, search: '?template=does-not-exist', href: 'http://localhost/?template=does-not-exist' };

    render(<App />);

    // App container should be rendered
    const appElement = screen.getByTestId('app-container');
    expect(appElement).toBeInTheDocument();

    // Dashboard should be rendered (no matching template found)
    expect(screen.getByTestId('dashboard')).toBeInTheDocument();

    // Board should NOT be rendered
    expect(screen.queryByTestId('board')).not.toBeInTheDocument();
  });

  test('prioritizes ?board= param over ?template= param', () => {
    // Set URL with both board and template params
    delete window.location;
    window.location = { ...originalLocation, search: '?board=existing-123&template=lean-coffee', href: 'http://localhost/?board=existing-123&template=lean-coffee' };

    render(<App />);

    // App container should be rendered
    const appElement = screen.getByTestId('app-container');
    expect(appElement).toBeInTheDocument();

    // Board should be rendered (board param takes priority)
    expect(screen.getByTestId('board')).toBeInTheDocument();

    // Dashboard should NOT be rendered
    expect(screen.queryByTestId('dashboard')).not.toBeInTheDocument();
  });

  test('passes settingsOverrides when template has defaultSettings (big-orca)', async () => {
    // Set URL with big-orca template param
    delete window.location;
    window.location = { ...originalLocation, search: '?template=big-orca', href: 'http://localhost/?template=big-orca' };

    // Mock pushState so handleOpenBoard doesn't throw in jsdom
    const pushStateSpy = vi.spyOn(window.history, 'pushState').mockImplementation(() => {});

    const { createBoardFromTemplate } = await import('./utils/boardUtils');
    const createBoardMock = vi.mocked(createBoardFromTemplate);

    render(<App />);

    // Wait for createBoardFromTemplate to have been called with settingsOverrides
    await waitFor(() => {
      expect(createBoardMock).toHaveBeenCalledWith(
        expect.objectContaining({
          columns: ['Good stuff', 'Bad stuff', 'Feelings', 'Improvements', 'Past commitments', 'New commitments'],
          templateName: 'Big Orca',
          settingsOverrides: {
            retrospectiveMode: false,
            showDisplayNames: false,
            workflowPhase: 'HEALTH_CHECK'
          }
        })
      );
    }, { timeout: 2000 });

    // After template board is created, the app should navigate to the board
    await waitFor(() => {
      expect(screen.getByTestId('board')).toBeInTheDocument();
    }, { timeout: 2000 });

    pushStateSpy.mockRestore();
  });
});
