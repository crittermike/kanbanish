import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { set, runTransaction } from 'firebase/database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBoardContext } from '../../context/BoardContext';
import { useCardOperations } from '../../hooks/useCardOperations';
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
  remove: vi.fn(() => Promise.resolve()),
  runTransaction: vi.fn((_ref, update) => Promise.resolve({
    committed: true,
    snapshot: { exists: () => update({ content: 'Server card' }) !== null }
  }))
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

  it.each(['Color', 'Labels'])('exposes whether the %s picker is open with aria-expanded', (name) => {
    // A stable setShowEmojiPicker keeps the card-change reset effect from closing the picker on rerender
    const defaultImplementation = useCardOperations.getMockImplementation();
    const operations = defaultImplementation();
    useCardOperations.mockImplementation(() => operations);
    useBoardContext.mockReturnValue({ ...baseContext, retrospectiveMode: false });
    try {
      renderModal();
      const opener = screen.getByRole('button', { name });

      expect(opener).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(opener);
      expect(opener).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(opener);
      expect(opener).toHaveAttribute('aria-expanded', 'false');
    } finally {
      useCardOperations.mockImplementation(defaultImplementation);
    }
  });

  describe('upvote at the vote limit', () => {
    const atLimit = { ...baseContext, workflowPhase: 'INTERACTIONS', getUserVoteCount: vi.fn(() => 3) };

    it('marks the upvote blocked and names it when the user has no votes left', () => {
      useBoardContext.mockReturnValue(atLimit);
      renderModal();

      const upvote = screen.getByRole('button', { name: 'Upvote (no votes left)' });
      expect(upvote).toHaveClass('blocked');
      expect(upvote).toHaveAttribute('title', 'No votes left');
      expect(upvote).toBeEnabled();
    });

    it('keeps a plain upvote when the user already voted on this card', () => {
      useBoardContext.mockReturnValue({
        ...atLimit,
        columns: {
          ...baseContext.columns,
          'col-1': {
            ...baseContext.columns['col-1'],
            cards: { ...baseContext.columns['col-1'].cards, 'card-1': { ...baseContext.columns['col-1'].cards['card-1'], voters: { 'user-1': 1 } } }
          }
        }
      });
      renderModal();

      expect(screen.getByRole('button', { name: 'Upvote' })).not.toHaveClass('blocked');
    });

    it('keeps a plain upvote when votes are left', () => {
      useBoardContext.mockReturnValue({ ...atLimit, getUserVoteCount: vi.fn(() => 2) });
      renderModal();

      expect(screen.getByRole('button', { name: 'Upvote' })).not.toHaveClass('blocked');
    });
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

  describe('down vote button', () => {
    const renderWithVotes = (overrides, ownVotes) => {
      const downvoteCard = vi.fn();
      const defaultImplementation = useCardOperations.getMockImplementation();
      useCardOperations.mockImplementation((...args) => ({ ...defaultImplementation(...args), downvoteCard }));
      useBoardContext.mockReturnValue({
        ...baseContext,
        workflowPhase: 'INTERACTIONS',
        ...overrides,
        columns: {
          ...baseContext.columns,
          'col-1': {
            ...baseContext.columns['col-1'],
            cards: {
              ...baseContext.columns['col-1'].cards,
              'card-1': {
                ...baseContext.columns['col-1'].cards['card-1'],
                voters: ownVotes ? { 'user-1': ownVotes } : {}
              }
            }
          }
        }
      });
      renderModal();
      useCardOperations.mockImplementation(defaultImplementation);
      return downvoteCard;
    };

    it('is hidden with downvotes off and no own votes', () => {
      renderWithVotes({ downvotingEnabled: false, multipleVotesAllowed: true }, 0);

      expect(screen.queryByRole('button', { name: 'Remove vote' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Downvote' })).not.toBeInTheDocument();
    });

    it('shows Remove vote with downvotes off once you have voted', () => {
      const downvoteCard = renderWithVotes({ downvotingEnabled: false, multipleVotesAllowed: true }, 2);

      const button = screen.getByRole('button', { name: 'Remove vote' });
      expect(button).toHaveAttribute('title', 'Remove vote');
      fireEvent.click(button);
      expect(downvoteCard).toHaveBeenCalledTimes(1);
    });

    it('stays Downvote with downvotes on', () => {
      renderWithVotes({ downvotingEnabled: true, multipleVotesAllowed: true }, 1);

      expect(screen.getByRole('button', { name: 'Downvote' })).toHaveAttribute('title', 'Downvote');
      expect(screen.queryByRole('button', { name: 'Remove vote' })).not.toBeInTheDocument();
    });
  });

  describe('votes row', () => {
    const renderWithCard = (card) => {
      useBoardContext.mockReturnValue({
        ...baseContext,
        columns: { ...baseContext.columns, 'col-1': { ...baseContext.columns['col-1'], cards: { 'card-1': card } } }
      });
      return renderModal();
    };

    it.each([
      [3, '3 votes'],
      [1, '1 vote'],
      [0, '0 votes']
    ])('reads a count of %i as "%s"', (votes, label) => {
      renderWithCard({ content: 'First card', votes, createdBy: 'user-1' });

      expect(screen.getByText(label)).toHaveClass('visually-hidden');
      expect(screen.getByText(String(votes), { selector: '.card-detail-sidebar-vote-count' })).toHaveAttribute('aria-hidden', 'true');
    });

    it.each([
      [{ 'user-1': 1 }, 'true', 'false'],
      [{ 'user-1': -1 }, 'false', 'true'],
      [{ 'user-2': 2 }, 'false', 'false']
    ])('reports pressed state from the user\'s own voter entry (%o)', (voters, upPressed, downPressed) => {
      renderWithCard({ content: 'First card', votes: 1, voters, createdBy: 'user-1' });

      expect(screen.getByRole('button', { name: 'Upvote' })).toHaveAttribute('aria-pressed', upPressed);
      expect(screen.getByRole('button', { name: 'Downvote' })).toHaveAttribute('aria-pressed', downPressed);
    });
  });

  describe('previous/next order with sort by votes', () => {
    // card-1 leads on total votes, all from another user; user-1 voted only on card-2
    const votedColumns = {
      'col-1': {
        title: 'Went well',
        cards: {
          'card-1': { content: 'First card', votes: 3, voters: { 'user-2': 3 }, createdBy: 'user-1' },
          'card-2': { content: 'Second card', votes: 1, voters: { 'user-1': 1 }, createdBy: 'user-2' }
        }
      }
    };

    const renderUnlisted = (workflowPhase, onNavigateCard) => {
      useBoardContext.mockReturnValue({ ...baseContext, columns: votedColumns, sortByVotes: true, workflowPhase });
      render(
        <CardDetailModal isOpen={true} onClose={vi.fn()} cardId="card-1" columnId="col-1" onNavigateCard={onNavigateCard} />
      );
    };

    it('orders by the current user\'s own votes during Vote', () => {
      const onNavigateCard = vi.fn();
      renderUnlisted('INTERACTIONS', onNavigateCard);

      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
      expect(onNavigateCard).not.toHaveBeenCalled();
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowLeft' });
      expect(onNavigateCard).toHaveBeenCalledWith('card-2', 'col-1');
    });

    it('orders by total votes in Discuss', () => {
      const onNavigateCard = vi.fn();
      renderUnlisted('RESULTS', onNavigateCard);

      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowLeft' });
      expect(onNavigateCard).not.toHaveBeenCalled();
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
      expect(onNavigateCard).toHaveBeenCalledWith('card-2', 'col-1');
    });

    it('ignores a supplied list ordered by total votes during Vote', () => {
      const onNavigateCard = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, columns: votedColumns, sortByVotes: true, workflowPhase: 'INTERACTIONS' });
      render(
        <CardDetailModal
          isOpen={true}
          onClose={vi.fn()}
          cardId="card-1"
          columnId="col-1"
          onNavigateCard={onNavigateCard}
          cardList={[{ cardId: 'card-1', columnId: 'col-1' }, { cardId: 'card-2', columnId: 'col-1' }]}
        />
      );

      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
      expect(onNavigateCard).not.toHaveBeenCalled();
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowLeft' });
      expect(onNavigateCard).toHaveBeenCalledWith('card-2', 'col-1');
    });

    it('orders cards inside a group by the current user\'s own votes during Vote', () => {
      const onNavigateCard = vi.fn();
      const groupedColumns = {
        'col-1': {
          title: 'Went well',
          cards: {
            'card-1': { ...votedColumns['col-1'].cards['card-1'], groupId: 'group-1' },
            'card-2': { ...votedColumns['col-1'].cards['card-2'], groupId: 'group-1' }
          },
          groups: { 'group-1': { name: 'Group', cardIds: ['card-1', 'card-2'] } }
        }
      };
      useBoardContext.mockReturnValue({ ...baseContext, columns: groupedColumns, sortByVotes: true, workflowPhase: 'INTERACTIONS' });
      render(
        <CardDetailModal isOpen={true} onClose={vi.fn()} cardId="card-1" columnId="col-1" onNavigateCard={onNavigateCard} />
      );

      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
      expect(onNavigateCard).not.toHaveBeenCalled();
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowLeft' });
      expect(onNavigateCard).toHaveBeenCalledWith('card-2', 'col-1');
    });
  });

  describe('previous/next order across reordered columns', () => {
    // Ranks reverse ID order: col-c, col-b, col-a
    const reorderedContext = {
      ...baseContext,
      columns: {
        'col-a': { title: 'A', cards: { 'card-a': { content: 'A card', createdBy: 'user-1' } } },
        'col-b': { title: 'B', cards: { 'card-b': { content: 'B card', createdBy: 'user-1' } } },
        'col-c': { title: 'C', cards: { 'card-c': { content: 'C card', createdBy: 'user-1' } } }
      },
      columnOrder: { 'col-c': 0, 'col-b': 1, 'col-a': 2 }
    };

    it('pages to the neighbouring columns in board order', () => {
      const onNavigateCard = vi.fn();
      useBoardContext.mockReturnValue(reorderedContext);
      render(
        <CardDetailModal isOpen={true} onClose={vi.fn()} cardId="card-b" columnId="col-b" onNavigateCard={onNavigateCard} />
      );

      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowLeft' });
      expect(onNavigateCard).toHaveBeenLastCalledWith('card-c', 'col-c');
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
      expect(onNavigateCard).toHaveBeenLastCalledWith('card-a', 'col-a');
    });

    it('has no previous card in the first reordered column', () => {
      const onNavigateCard = vi.fn();
      useBoardContext.mockReturnValue(reorderedContext);
      render(
        <CardDetailModal isOpen={true} onClose={vi.fn()} cardId="card-c" columnId="col-c" onNavigateCard={onNavigateCard} />
      );

      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowLeft' });
      expect(onNavigateCard).not.toHaveBeenCalled();
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
      expect(onNavigateCard).toHaveBeenCalledWith('card-b', 'col-b');
    });
  });

  describe('Move to', () => {
    const getMoveButton = () => screen.getByRole('button', { name: /move to/i });
    const openMoveMenu = () => {
      fireEvent.click(getMoveButton());
      return screen.getByRole('list', { name: /move card to column/i });
    };

    it('lists every other column by title in board order', () => {
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'GROUPING' });
      renderModal();

      const menu = openMoveMenu();
      const items = Array.from(menu.querySelectorAll('button'))
        .map(item => item.textContent);
      expect(items).toEqual(['Started', 'To improve']);
      expect(getMoveButton()).toHaveAttribute('aria-expanded', 'true');
    });

    it('lists columns in the board\'s reordered sequence', () => {
      useBoardContext.mockReturnValue({
        ...baseContext,
        workflowPhase: 'GROUPING',
        columnOrder: { 'col-2': 0, 'col-1': 1, 'col-0': 2 }
      });
      renderModal();

      const items = Array.from(openMoveMenu().querySelectorAll('button'))
        .map(item => item.textContent);
      expect(items).toEqual(['To improve', 'Started']);
    });

    it('closes the modal immediately and moves the card with moveCard', () => {
      const moveCard = vi.fn().mockResolvedValue();
      const onClose = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'GROUPING', moveCard });
      renderModal(onClose);

      openMoveMenu();
      fireEvent.click(screen.getByRole('button', { name: 'To improve' }));

      expect(onClose).toHaveBeenCalled();
      return waitFor(() => expect(moveCard).toHaveBeenCalledWith('card-1', 'col-1', 'col-2', null));
    });

    const addCardElement = () => {
      const card = document.createElement('div');
      card.className = 'card';
      card.dataset.cardId = 'card-1';
      const button = document.createElement('button');
      button.setAttribute('aria-label', 'Edit card');
      card.appendChild(button);
      document.body.appendChild(card);
      return { card, button };
    };

    it('focuses the moved card in its new column after a keyboard move', async () => {
      const source = addCardElement();
      const moveCard = vi.fn(() => {
        source.card.remove();
        return Promise.resolve();
      });
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'GROUPING', moveCard });
      const { unmount } = renderModal(vi.fn());

      openMoveMenu();
      fireEvent.click(screen.getByRole('button', { name: 'To improve' }), { detail: 0 });
      unmount();
      const moved = addCardElement();

      await waitFor(() => expect(moved.button).toHaveFocus());
      moved.card.remove();
    });

    it('focuses a moved card without buttons (Add step) after a keyboard move', async () => {
      const moveCard = vi.fn().mockResolvedValue();
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'CREATION', retrospectiveMode: true, moveCard });
      const { unmount } = renderModal(vi.fn());

      openMoveMenu();
      fireEvent.click(screen.getByRole('button', { name: 'To improve' }), { detail: 0 });
      unmount();
      const moved = addCardElement();
      moved.button.remove();

      await waitFor(() => expect(moved.card).toHaveFocus());
      moved.card.blur();
      expect(moved.card).not.toHaveAttribute('tabindex');
      moved.card.remove();
    });

    it('does not move focus to the moved card after a mouse move', async () => {
      const moveCard = vi.fn().mockResolvedValue();
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'GROUPING', moveCard });
      const { unmount } = renderModal(vi.fn());

      openMoveMenu();
      fireEvent.click(screen.getByRole('button', { name: 'To improve' }), { detail: 1 });
      unmount();
      const moved = addCardElement();

      await waitFor(() => expect(moveCard).toHaveBeenCalled());
      await new Promise(resolve => window.requestAnimationFrame(resolve));
      expect(moved.button).not.toHaveFocus();
      moved.card.remove();
    });

    it('reports a failed move as a notification after closing', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      mockShowNotification.mockClear();
      const moveCard = vi.fn().mockRejectedValue(new Error('permission denied'));
      const onClose = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'GROUPING', moveCard });
      renderModal(onClose);

      openMoveMenu();
      fireEvent.click(screen.getByRole('button', { name: 'To improve' }));

      expect(onClose).toHaveBeenCalled();
      await waitFor(() => expect(mockShowNotification).toHaveBeenCalledWith('Could not move the card. Please try again.'));
    });

    it('supports arrow keys in the list without paging the modal', () => {
      const onNavigateCard = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'GROUPING' });
      renderModal(vi.fn(), onNavigateCard);

      openMoveMenu();
      fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' });
      expect(screen.getByRole('button', { name: 'To improve' })).toHaveFocus();
      fireEvent.keyDown(document.activeElement, { key: 'Home' });
      expect(screen.getByRole('button', { name: 'Started' })).toHaveFocus();
      fireEvent.keyDown(document.activeElement, { key: 'End' });
      expect(screen.getByRole('button', { name: 'To improve' })).toHaveFocus();
      fireEvent.keyDown(document.activeElement, { key: 'ArrowRight' });
      fireEvent.keyDown(document.activeElement, { key: 'ArrowLeft' });

      expect(onNavigateCard).not.toHaveBeenCalled();
    });

    it('closes only the list on Escape and restores focus to its button', () => {
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'GROUPING' });
      renderModal();

      openMoveMenu();
      fireEvent.keyDown(document.activeElement, { key: 'Escape' });

      expect(screen.queryByRole('list', { name: /move card to column/i })).not.toBeInTheDocument();
      expect(getMoveButton()).toHaveFocus();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('renders the list inside the dialog and leaves Tab to the focus trap', () => {
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'GROUPING' });
      renderModal();

      const menu = openMoveMenu();
      expect(screen.getByRole('dialog')).toContainElement(menu);

      const documentKeyDown = vi.fn();
      document.addEventListener('keydown', documentKeyDown);
      fireEvent.keyDown(document.activeElement, { key: 'Tab' });
      document.removeEventListener('keydown', documentKeyDown);

      expect(documentKeyDown).toHaveBeenCalledWith(expect.objectContaining({ key: 'Tab' }));
      expect(screen.getByRole('dialog')).toContainElement(document.activeElement);
    });

    it('closes the list from its toggle button and when the current card changes', () => {
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'GROUPING' });
      const onClose = vi.fn();
      const { rerender } = render(
        <CardDetailModal
          isOpen={true}
          onClose={onClose}
          cardId="card-1"
          columnId="col-1"
          cardList={[]}
        />
      );
      openMoveMenu();
      fireEvent.click(getMoveButton());
      expect(getMoveButton()).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('list', { name: /move card to column/i })).not.toBeInTheDocument();

      openMoveMenu();
      rerender(
        <CardDetailModal
          isOpen={true}
          onClose={onClose}
          cardId="card-2"
          columnId="col-1"
          cardList={[]}
        />
      );
      expect(screen.queryByRole('list', { name: /move card to column/i })).not.toBeInTheDocument();
    });

    it('is enabled when the steps are not running', () => {
      useBoardContext.mockReturnValue({ ...baseContext, retrospectiveMode: false, workflowPhase: 'CREATION' });
      renderModal();

      expect(getMoveButton()).toBeEnabled();
    });

    it('lets the author move their own card during Add', () => {
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'CREATION' });
      renderModal();

      expect(getMoveButton()).toBeEnabled();
    });

    it('is disabled with the dragging reason outside the allowed steps', () => {
      const moveCard = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, workflowPhase: 'RESULTS', moveCard });
      renderModal();

      const button = getMoveButton();
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription('Card dragging is only allowed during the grouping phase');
      fireEvent.click(button);
      expect(screen.queryByRole('list', { name: /move card to column/i })).not.toBeInTheDocument();
      expect(moveCard).not.toHaveBeenCalled();
    });
  });

  describe('Escape during IME composition', () => {
    const composing = [
      ['isComposing', { isComposing: true }],
      ['keyCode 229', { keyCode: 229 }]
    ];

    const editableContext = { ...baseContext, retrospectiveMode: false };

    const defaultImplementation = useCardOperations.getMockImplementation();

    // A stable hook result keeps the card-change reset effect from re-running on every render
    beforeEach(() => {
      useCardOperations.mockReturnValue(defaultImplementation());
    });

    afterEach(() => {
      useCardOperations.mockImplementation(defaultImplementation);
    });

    const startEditing = () => {
      fireEvent.click(document.getElementById('card-detail-title'));
      const textarea = screen.getByRole('textbox', { name: 'Card content' });
      fireEvent.change(textarea, { target: { value: 'かんじ' } });
      return textarea;
    };

    it.each(composing)('keeps the content edit and the modal open (%s)', (_label, composition) => {
      useBoardContext.mockReturnValue(editableContext);
      const onClose = vi.fn();
      renderModal(onClose);
      const textarea = startEditing();

      fireEvent.keyDown(textarea, { key: 'Escape', ...composition });

      expect(screen.getByPlaceholderText('Enter card content...')).toHaveValue('かんじ');
      expect(onClose).not.toHaveBeenCalled();
    });

    it('cancels the content edit on a plain Escape without closing', () => {
      useBoardContext.mockReturnValue(editableContext);
      const onClose = vi.fn();
      renderModal(onClose);
      const textarea = startEditing();

      fireEvent.keyDown(textarea, { key: 'Escape' });

      expect(screen.queryByPlaceholderText('Enter card content...')).not.toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });

    it.each(composing)('does not close the modal (%s)', (_label, composition) => {
      const onClose = vi.fn();
      renderModal(onClose);

      fireEvent.keyDown(screen.getByPlaceholderText('Write a comment...'), { key: 'Escape', ...composition });

      expect(onClose).not.toHaveBeenCalled();
    });

    it('closes the modal on a plain Escape', () => {
      const onClose = vi.fn();
      renderModal(onClose);

      fireEvent.keyDown(screen.getByPlaceholderText('Write a comment...'), { key: 'Escape' });

      expect(onClose).toHaveBeenCalled();
    });
  });

  describe('adding a comment', () => {
    const defaultImplementation = useCardOperations.getMockImplementation();

    const renderWithComment = () => {
      const ops = { ...defaultImplementation(), newComment: 'かんじ', addComment: vi.fn() };
      useCardOperations.mockReturnValue(ops);
      renderModal();
      return { ops, input: screen.getByRole('textbox', { name: 'Add a comment' }) };
    };

    afterEach(() => {
      useCardOperations.mockImplementation(defaultImplementation);
    });

    it('adds the comment on Enter', () => {
      const { ops, input } = renderWithComment();

      fireEvent.keyDown(input, { key: 'Enter' });

      expect(ops.addComment).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['isComposing', { isComposing: true }],
      ['keyCode 229', { keyCode: 229 }]
    ])('does not add on Enter during IME composition (%s)', (_label, composition) => {
      const { ops, input } = renderWithComment();

      fireEvent.keyDown(input, { key: 'Enter', ...composition });

      expect(ops.addComment).not.toHaveBeenCalled();
    });
  });

  describe('deleting from the edit view', () => {
    const defaultImplementation = useCardOperations.getMockImplementation();

    const startEditingWith = (confirmed) => {
      const deleteCard = vi.fn((_e, { onConfirm } = {}) => {
        if (confirmed) {
          onConfirm?.();
        }
        // Never resolves, like a slow or offline Firebase write
        return new Promise(() => {});
      });
      const ops = { ...defaultImplementation(), deleteCard };
      useCardOperations.mockReturnValue(ops);
      useBoardContext.mockReturnValue({ ...baseContext, retrospectiveMode: false });
      const onClose = vi.fn();
      renderModal(onClose);
      fireEvent.click(document.getElementById('card-detail-title'));
      return { ops, onClose };
    };

    afterEach(() => {
      useCardOperations.mockImplementation(defaultImplementation);
    });

    it('closes as soon as the delete is confirmed, without waiting for the write', () => {
      const { ops, onClose } = startEditingWith(true);

      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

      expect(ops.deleteCard).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'click' }),
        expect.objectContaining({ onConfirm: expect.any(Function) })
      );
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('keeps the modal open when the delete is cancelled', async () => {
      const { ops, onClose } = startEditingWith(false);

      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

      await waitFor(() => expect(ops.deleteCard).toHaveBeenCalled());
      await Promise.resolve();
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByPlaceholderText('Enter card content...')).toBeInTheDocument();
    });

    const addColumnWithCard = ({ withAddCard = true } = {}) => {
      const column = document.createElement('div');
      column.className = 'column';
      const actions = document.createElement('button');
      actions.className = 'column-actions-btn';
      column.appendChild(actions);
      const card = document.createElement('div');
      card.className = 'card';
      card.dataset.cardId = 'card-1';
      card.appendChild(document.createElement('button'));
      column.appendChild(card);
      const addCard = document.createElement('button');
      addCard.className = 'add-card';
      if (withAddCard) column.appendChild(addCard);
      document.body.appendChild(column);
      return { column, card, actions, addCard };
    };

    it('focuses the column\'s Add card button once the deleted card is gone', async () => {
      const { column, card, addCard } = addColumnWithCard();
      startEditingWith(true);

      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      // The focus trap returns focus to the card's button when the dialog closes
      card.querySelector('button').focus();
      await new Promise(resolve => window.requestAnimationFrame(resolve));
      expect(addCard).not.toHaveFocus();
      card.remove();

      await waitFor(() => expect(addCard).toHaveFocus());
      column.remove();
    });

    it('focuses the Column actions button when the column has no Add card button', async () => {
      const { column, card, actions } = addColumnWithCard({ withAddCard: false });
      startEditingWith(true);

      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      card.querySelector('button').focus();
      card.remove();

      await waitFor(() => expect(actions).toHaveFocus());
      column.remove();
    });

    it('does not move focus when the delete is cancelled', async () => {
      const { column, card, addCard } = addColumnWithCard();
      startEditingWith(false);

      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      card.querySelector('button').focus();
      card.remove();
      await new Promise(resolve => window.requestAnimationFrame(resolve));

      expect(addCard).not.toHaveFocus();
      column.remove();
    });
  });

  describe('saving edits', () => {
    const defaultImplementation = useCardOperations.getMockImplementation();
    const cardPath = 'boards/board-1/columns/col-1/cards/card-1';
    const patch = values => ({ type: 'patch', path: cardPath, values });
    const appliedPatch = call => runTransaction.mock.calls[call][1]({ content: 'Server card', description: 'Server notes' });
    const originalCard = baseContext.columns['col-1'].cards['card-1'];

    // A stable hook result keeps the card-change reset effect from re-running on every render
    beforeEach(() => {
      useCardOperations.mockReturnValue(defaultImplementation());
    });

    afterEach(() => {
      useCardOperations.mockImplementation(defaultImplementation);
    });

    const renderEditable = (cardOverrides = {}) => {
      const recordAction = vi.fn();
      const card = { ...originalCard, ...cardOverrides };
      useBoardContext.mockReturnValue({
        ...baseContext,
        retrospectiveMode: false,
        recordAction,
        columns: {
          ...baseContext.columns,
          'col-1': { ...baseContext.columns['col-1'], cards: { ...baseContext.columns['col-1'].cards, 'card-1': card } }
        }
      });
      renderModal();
      return { recordAction, card };
    };

    const editText = (value) => {
      fireEvent.click(document.getElementById('card-detail-title'));
      fireEvent.change(screen.getByPlaceholderText('Enter card content...'), { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    };

    const editDescription = (value) => {
      const textarea = screen.getByRole('textbox', { name: 'Description' });
      fireEvent.change(textarea, { target: { value } });
      fireEvent.blur(textarea);
    };

    it('records an undoable edit when the card text saves', async () => {
      const { recordAction, card } = renderEditable();

      editText('Updated card');

      await waitFor(() => expect(recordAction).toHaveBeenCalledTimes(1));
      // Only the edited field is merged into the current card, never the cached card with its
      // (possibly optimistic) votes
      expect(set).not.toHaveBeenCalled();
      expect(runTransaction).toHaveBeenCalledTimes(1);
      const applyEdit = runTransaction.mock.calls[0][1];
      expect(applyEdit({ content: card.content, votes: 2 })).toEqual({ content: 'Updated card', votes: 2 });
      expect(applyEdit(null)).toBeNull();
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card edited',
        undo: [{ type: 'patch', path: cardPath, values: { content: card.content } }],
        redo: [{ type: 'patch', path: cardPath, values: { content: 'Updated card' } }]
      });
      expect(screen.queryByPlaceholderText('Enter card content...')).not.toBeInTheDocument();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('records only changed fields so undo keeps votes and comments added after the save', async () => {
      const { recordAction } = renderEditable({ displayName: 'Ann', userColor: '#123456', votes: 3 });

      editText('Updated card');

      await waitFor(() => expect(recordAction).toHaveBeenCalledTimes(1));
      const { undo, redo } = recordAction.mock.calls[0][0];
      expect(undo).toEqual([{ type: 'patch', path: cardPath, values: { content: originalCard.content } }]);
      expect(redo).toEqual([{ type: 'patch', path: cardPath, values: { content: 'Updated card' } }]);
    });

    it('shows an error, keeps the editor open and records nothing when the text save fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      runTransaction.mockRejectedValueOnce(new Error('denied'));
      const { recordAction } = renderEditable();

      editText('Updated card');

      await waitFor(() => expect(mockShowNotification).toHaveBeenCalledWith('Could not save the card. Please try again.'));
      expect(recordAction).not.toHaveBeenCalled();
      expect(screen.getByPlaceholderText('Enter card content...')).toHaveValue('Updated card');
    });

    it('locks the editor while the text save is pending', async () => {
      let resolveSave;
      runTransaction.mockImplementationOnce(() => new Promise(resolve => {
        resolveSave = () => resolve({ committed: true, snapshot: { exists: () => true } });
      }));
      renderEditable();

      editText('Updated card');

      const textarea = screen.getByPlaceholderText('Enter card content...');
      expect(textarea).toHaveAttribute('readonly');
      const savingButton = screen.getByRole('button', { name: 'Saving…' });
      expect(savingButton).toBeDisabled();
      fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true });
      expect(runTransaction).toHaveBeenCalledTimes(1);

      resolveSave();
      await waitFor(() => expect(screen.queryByPlaceholderText('Enter card content...')).not.toBeInTheDocument());
    });

    it('keeps a pending text save scoped to its card after navigating to another card', async () => {
      let resolveSave;
      runTransaction.mockImplementationOnce(() => new Promise(resolve => {
        resolveSave = () => resolve({ committed: true, snapshot: { exists: () => true } });
      }));
      const recordAction = vi.fn();
      useBoardContext.mockReturnValue({
        ...baseContext,
        retrospectiveMode: false,
        recordAction,
        columns: {
          ...baseContext.columns,
          'col-1': {
            ...baseContext.columns['col-1'],
            cards: {
              'card-1': originalCard,
              'card-2': { ...baseContext.columns['col-1'].cards['card-2'], createdBy: 'user-1' }
            }
          }
        }
      });
      const modal = (cardId) => (
        <CardDetailModal isOpen={true} onClose={vi.fn()} cardId={cardId} columnId="col-1" onNavigateCard={vi.fn()} />
      );
      const { rerender } = render(modal('card-1'));

      editText('Updated card');
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      rerender(modal('card-2'));
      fireEvent.click(document.getElementById('card-detail-title'));

      const textarea = screen.getByPlaceholderText('Enter card content...');
      expect(textarea).not.toHaveAttribute('readonly');
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();

      resolveSave();
      await waitFor(() => expect(recordAction).toHaveBeenCalledTimes(1));
      expect(screen.getByPlaceholderText('Enter card content...')).toBeInTheDocument();
    });

    it('records an undoable edit that restores the previous description', async () => {
      const { recordAction } = renderEditable({ description: 'Old notes' });

      editDescription('  New notes  ');

      await waitFor(() => expect(recordAction).toHaveBeenCalledTimes(1));
      expect(appliedPatch(0)).toEqual({ content: 'Server card', description: 'New notes' });
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card description edited',
        undo: [patch({ description: 'Old notes' })],
        redo: [patch({ description: 'New notes' })]
      });
    });

    it('undoes a first description by removing it', async () => {
      const { recordAction } = renderEditable();

      editDescription('Fresh notes');

      await waitFor(() => expect(recordAction).toHaveBeenCalledWith({
        description: 'Card description edited',
        undo: [patch({ description: null })],
        redo: [patch({ description: 'Fresh notes' })]
      }));
    });

    it('undoes a cleared description by restoring it', async () => {
      const { recordAction } = renderEditable({ description: 'Old notes' });

      editDescription('   ');

      await waitFor(() => expect(recordAction).toHaveBeenCalledWith({
        description: 'Card description edited',
        undo: [patch({ description: 'Old notes' })],
        redo: [patch({ description: null })]
      }));
      expect(appliedPatch(0)).toEqual({ content: 'Server card' });
    });

    it('locks the description while a save is pending so a later save undoes to the confirmed value', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      let rejectSave;
      runTransaction.mockImplementationOnce(() => new Promise((_, reject) => { rejectSave = reject; }));
      const { recordAction } = renderEditable({ description: 'Old notes' });
      const textarea = screen.getByRole('textbox', { name: 'Description' });

      editDescription('Notes A');
      expect(textarea).toHaveAttribute('readonly');
      expect(textarea).toHaveAttribute('aria-busy', 'true');
      editDescription('Notes B');
      expect(runTransaction).toHaveBeenCalledTimes(1);

      rejectSave(new Error('denied'));
      await waitFor(() => expect(textarea).not.toHaveAttribute('readonly'));
      expect(mockShowNotification).toHaveBeenCalledWith('Could not save the description. Please try again.');

      editDescription('Notes B');
      await waitFor(() => expect(recordAction).toHaveBeenCalledTimes(1));
      expect(recordAction).toHaveBeenCalledWith({
        description: 'Card description edited',
        undo: [patch({ description: 'Old notes' })],
        redo: [patch({ description: 'Notes B' })]
      });
    });

    it.each([
      ['save', 'New notes', { description: 'Old notes' }],
      ['clear', '', { description: 'Old notes' }]
    ])('shows an error and records nothing when the description %s fails', async (_method, value, overrides) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      runTransaction.mockRejectedValueOnce(new Error('denied'));
      const { recordAction } = renderEditable(overrides);

      editDescription(value);

      await waitFor(() => expect(mockShowNotification).toHaveBeenCalledWith('Could not save the description. Please try again.'));
      expect(recordAction).not.toHaveBeenCalled();
    });

    it.each([
      ['setting', 'New notes'],
      ['clearing', '']
    ])('does not recreate a deleted or moved card when %s its description', async (_action, value) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      let written;
      runTransaction.mockImplementationOnce(async (_ref, update) => {
        written = update(null);
        return { committed: true, snapshot: { exists: () => written !== null } };
      });
      const { recordAction } = renderEditable({ description: 'Old notes' });

      editDescription(value);

      await waitFor(() => expect(mockShowNotification).toHaveBeenCalledWith('Could not save the description. Please try again.'));
      expect(written).toBeNull();
      expect(set).not.toHaveBeenCalled();
      expect(recordAction).not.toHaveBeenCalled();
    });
  });
});
