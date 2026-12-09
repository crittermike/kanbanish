import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { vi, describe, test, beforeEach, expect } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import Board from './Board';

vi.mock('../context/BoardContext');
vi.mock('../context/NotificationContext', () => ({
  useNotification: () => ({
    showNotification: vi.fn(),
    notification: { message: '', show: false }
  }),
  NotificationProvider: ({ children }) => children
}));
vi.mock('./modals/ExportBoardModal', () => ({ default: () => null }));
vi.mock('firebase/database', () => ({
  ref: vi.fn(),
  set: vi.fn().mockResolvedValue(),
  onValue: vi.fn(),
  off: vi.fn(),
  remove: vi.fn()
}));
vi.mock('../utils/firebase', () => ({
  database: {},
  auth: { onAuthStateChanged: vi.fn() },
  signInAnonymously: vi.fn()
}));

// Render each card with the dimming Board asks for, so the test sees what the real columns would
vi.mock('./ColumnsContainer', () => ({
  default: ({ columns, isFiltering, matchingCardIds }) => (
    <div>
      {Object.values(columns).flatMap(column =>
        Object.keys(column.cards || {}).map(cardId => (
          <div
            key={cardId}
            data-testid={`card-${cardId}`}
            data-dimmed={String(Boolean(isFiltering && matchingCardIds && !matchingCardIds.has(cardId)))}
          />
        ))
      )}
    </div>
  )
}));

describe('Board search with hidden cards', () => {
  const baseContext = {
    boardId: 'test-board-123',
    boardRef: {},
    boardTitle: 'Test Board',
    setBoardTitle: vi.fn(),
    columns: {
      a_col1: {
        title: 'Went well',
        cards: {
          mine: { content: 'Our standups', createdBy: 'me' },
          theirs: { content: 'Secret delivery worry', createdBy: 'someone-else' }
        }
      }
    },
    sortByVotes: false,
    setSortByVotes: vi.fn(),
    votingEnabled: true,
    updateVotingEnabled: vi.fn(),
    downvotingEnabled: true,
    updateDownvotingEnabled: vi.fn(),
    multipleVotesAllowed: false,
    updateMultipleVotesAllowed: vi.fn(),
    votesPerUser: 3,
    updateVotesPerUser: vi.fn(),
    retrospectiveMode: true,
    workflowPhase: 'CREATION',
    resetAllVotes: vi.fn().mockReturnValue(true),
    updateBoardTitle: vi.fn(),
    getUserVoteCount: vi.fn().mockReturnValue(0),
    getTotalVotes: vi.fn().mockReturnValue(0),
    getTotalVotesRemaining: vi.fn().mockReturnValue(0),
    getUsersAddingCardsInColumn: vi.fn().mockReturnValue([]),
    getAllUsersAddingCards: vi.fn().mockReturnValue([]),
    user: { uid: 'me' },
    timerData: null,
    boardOwner: null,
    isOwner: false
  };

  const renderBoard = () => (
    <DndProvider backend={HTML5Backend}>
      <Board />
    </DndProvider>
  );

  beforeEach(() => {
    vi.clearAllMocks();
    window.history.pushState = vi.fn();
  });

  test('does not match other people\'s hidden cards during Add, and matches them after reveal', () => {
    useBoardContext.mockReturnValue(baseContext);
    const { rerender } = render(renderBoard());

    fireEvent.click(screen.getByRole('button', { name: 'Search cards' }));
    fireEvent.change(screen.getByPlaceholderText('Search cards...'), { target: { value: 'delivery' } });

    expect(screen.getByTestId('card-theirs')).toHaveAttribute('data-dimmed', 'true');
    expect(screen.getByTestId('card-mine')).toHaveAttribute('data-dimmed', 'true');

    useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'GROUPING' });
    rerender(renderBoard());

    expect(screen.getByTestId('card-theirs')).toHaveAttribute('data-dimmed', 'false');
    expect(screen.getByTestId('card-mine')).toHaveAttribute('data-dimmed', 'true');
  });
});
