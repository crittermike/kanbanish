import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useBoardContext } from '../../context/BoardContext';
import CardDetailModal from './CardDetailModal';

vi.mock('../../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));

const mockShowNotification = vi.fn();
vi.mock('../../context/NotificationContext', () => ({
  useNotification: () => ({ showNotification: mockShowNotification })
}));

vi.mock('../../hooks/useCardOperations', () => ({
  useCardOperations: vi.fn(() => ({
    showEmojiPicker: false,
    newComment: '',
    emojiPickerPosition: { top: 0, left: 0 },
    setShowEmojiPicker: vi.fn(),
    setNewComment: vi.fn(),
    setEmojiPickerPosition: vi.fn(),
    upvoteCard: vi.fn(),
    downvoteCard: vi.fn(),
    hasUserReactedWithEmoji: vi.fn(() => false),
    addReaction: vi.fn(),
    addComment: vi.fn(),
    editComment: vi.fn(),
    deleteComment: vi.fn(),
    isCardAuthor: vi.fn(() => true),
    isCommentAuthor: vi.fn(() => true),
    setCardColor: vi.fn(),
    setCardTags: vi.fn()
  }))
}));

vi.mock('../../hooks/useFocusTrap', () => ({
  useFocusTrap: vi.fn()
}));

vi.mock('../../utils/firebase', () => ({
  database: {}
}));

vi.mock('firebase/database', () => ({
  ref: vi.fn(),
  set: vi.fn(() => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve())
}));

vi.mock('../CardTimerControls', () => ({
  default: () => <div>Timer controls</div>
}));

vi.mock('../CardColorPicker', () => ({
  default: () => null
}));

vi.mock('../CardReactions', () => ({
  default: () => <div>Reactions list</div>
}));

vi.mock('../CardTagPicker', () => ({
  default: () => null
}));

vi.mock('../Comments', () => ({
  default: () => <div>Comments</div>
}));

vi.mock('../EmojiPicker', () => ({
  default: () => null
}));

vi.mock('../MarkdownContent', () => ({
  default: ({ content }) => <div>{content}</div>
}));

vi.mock('../VotingControls', () => ({
  default: () => <div>Votes</div>
}));

vi.mock('../../utils/avatarColors', () => ({
  getInitials: vi.fn(() => 'AN')
}));

describe('CardDetailModal', () => {
  const updateBoardSettings = vi.fn();

  const baseContext = {
    boardId: 'board-1',
    user: { uid: 'user-1' },
    columns: {
      'col-1': {
        title: 'Went well',
        cards: {
          'card-1': {
            content: 'First card',
            reactions: {},
            comments: {},
            votes: 3,
            createdBy: 'user-1'
          },
          'card-2': {
            content: 'Second card',
            reactions: {},
            comments: {},
            votes: 1,
            createdBy: 'user-2'
          }
        }
      },
      'col-0': { title: 'Started', cards: {} },
      'col-2': { title: 'To improve', cards: {} }
    },
    moveCard: vi.fn(),
    votingEnabled: true,
    downvotingEnabled: true,
    multipleVotesAllowed: false,
    votesPerUser: 3,
    getUserVoteCount: vi.fn(() => 0),
    retrospectiveMode: true,
    workflowPhase: 'RESULTS',
    recordAction: vi.fn(),
    undo: vi.fn(),
    boardTags: [],
    presenceData: {},
    displayName: '',
    userColor: '',
    sortByVotes: false,
    detailNavigationHintsDismissed: false,
    updateBoardSettings
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useBoardContext.mockReturnValue(baseContext);
  });

  const renderModal = (onClose = vi.fn(), onNavigateCard = vi.fn()) => render(
    <CardDetailModal
      isOpen={true}
      onClose={onClose}
      cardId="card-1"
      columnId="col-1"
      onNavigateCard={onNavigateCard}
      cardList={[
        { cardId: 'card-1', columnId: 'col-1' },
        { cardId: 'card-2', columnId: 'col-1' }
      ]}
      contextLabel="Discuss"
    />
  );

  it('keeps reactions available during retro results review', () => {
    renderModal();

    expect(screen.getByRole('button', { name: /add reaction/i })).toBeInTheDocument();
  });

  it('persists review-tip dismissal per board', () => {
    renderModal();

    fireEvent.click(screen.getByRole('button', { name: /dismiss review tips/i }));

    expect(updateBoardSettings).toHaveBeenCalledWith({ detailNavigationHintsDismissed: true });
  });

  it('hides the review tip banner after the board setting is dismissed', () => {
    useBoardContext.mockReturnValue({
      ...baseContext,
      detailNavigationHintsDismissed: true
    });

    renderModal();

    expect(screen.queryByText(/use ← and → to review cards/i)).not.toBeInTheDocument();
  });

  describe('Move to', () => {
    const getMoveSelect = () => screen.getByRole('combobox', { name: /move card to column/i });

    it('lists every other column by title in board order', () => {
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'GROUPING' });
      renderModal();

      const options = Array.from(getMoveSelect().querySelectorAll('option:not([disabled])'))
        .map(option => option.textContent);
      expect(options).toEqual(['Started', 'To improve']);
    });

    it('closes the modal immediately and moves the card with moveCard', () => {
      const moveCard = vi.fn().mockResolvedValue();
      const onClose = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'GROUPING', moveCard });
      renderModal(onClose);

      fireEvent.change(getMoveSelect(), { target: { value: 'col-2' } });

      expect(onClose).toHaveBeenCalled();
      return waitFor(() => expect(moveCard).toHaveBeenCalledWith('card-1', 'col-1', 'col-2', null));
    });

    it('reports a failed move as a notification after closing', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      mockShowNotification.mockClear();
      const moveCard = vi.fn().mockRejectedValue(new Error('permission denied'));
      const onClose = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'GROUPING', moveCard });
      renderModal(onClose);

      fireEvent.change(getMoveSelect(), { target: { value: 'col-2' } });

      expect(onClose).toHaveBeenCalled();
      await waitFor(() => expect(mockShowNotification).toHaveBeenCalledWith('Could not move the card. Please try again.'));
    });

    it('does not page to another card when arrow keys are used in the picker', () => {
      const onNavigateCard = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'GROUPING' });
      renderModal(vi.fn(), onNavigateCard);

      fireEvent.keyDown(getMoveSelect(), { key: 'ArrowRight' });
      fireEvent.keyDown(getMoveSelect(), { key: 'ArrowLeft' });

      expect(onNavigateCard).not.toHaveBeenCalled();
    });

    it('is enabled when the steps are not running', () => {
      useBoardContext.mockReturnValue({ ...baseContext, retrospectiveMode: false, workflowPhase: 'CREATION' });
      renderModal();

      expect(getMoveSelect()).toBeEnabled();
    });

    it('lets the author move their own card during Add', () => {
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'CREATION' });
      renderModal();

      expect(getMoveSelect()).toBeEnabled();
    });

    it('is disabled with the dragging reason outside the allowed steps', () => {
      const moveCard = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'RESULTS', moveCard });
      renderModal();

      const select = getMoveSelect();
      expect(select).toBeDisabled();
      expect(select).toHaveAccessibleDescription('Card dragging is only allowed during the grouping phase');
      fireEvent.change(select, { target: { value: 'col-2' } });
      expect(moveCard).not.toHaveBeenCalled();
    });
  });
});
