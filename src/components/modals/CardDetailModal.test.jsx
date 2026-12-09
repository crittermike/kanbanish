import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

  describe('Group with…', () => {
    const groupingColumns = {
      ...baseContext.columns,
      'col-1': {
        title: 'Went well',
        cards: {
          'card-1': { content: 'First card', createdBy: 'user-1', created: 1, groupId: 'group-a' },
          'card-2': { content: '## Second card\nmore', createdBy: 'user-2', created: 2 },
          'card-3': { content: 'Third card', createdBy: 'user-2', created: 3, groupId: 'group-b' },
          'card-4': { content: 'Fourth card', createdBy: 'user-2', created: 4, groupId: 'group-a' }
        },
        groups: {
          'group-a': { name: 'Current group', created: 5, cardIds: ['card-1', 'card-4'] },
          'group-b': { name: 'Other group', created: 6, cardIds: ['card-3'] }
        }
      },
      'col-2': { title: 'To improve', cards: { 'card-9': { content: 'Elsewhere', created: 9 } } }
    };
    const groupingContext = overrides => ({
      ...baseContext,
      workflowPhase: 'GROUPING',
      columns: groupingColumns,
      moveCard: vi.fn().mockResolvedValue(),
      groupCardWithCard: vi.fn().mockResolvedValue('new-group'),
      ...overrides
    });
    const getGroupButton = () => screen.getByRole('button', { name: /group with/i });
    const openGroupMenu = () => {
      fireEvent.click(getGroupButton());
      return screen.getByRole('list', { name: /group card with/i });
    };

    it('lists other groups and ungrouped cards in this column only', () => {
      useBoardContext.mockReturnValue(groupingContext());
      renderModal();

      const items = Array.from(openGroupMenu().querySelectorAll('button')).map(item => item.textContent);
      expect(items).toEqual(['Group: Other group', 'Second card']);
    });

    it('adds the card to a chosen group with moveCard and keeps the dialog open', async () => {
      const context = groupingContext();
      useBoardContext.mockReturnValue(context);
      const onClose = vi.fn();
      renderModal(onClose);

      openGroupMenu();
      fireEvent.click(screen.getByRole('button', { name: 'Group: Other group' }));

      await waitFor(() => expect(context.moveCard).toHaveBeenCalledWith('card-1', 'col-1', 'col-1', 'group-b'));
      expect(context.groupCardWithCard).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
      expect(getGroupButton()).toHaveFocus();
    });

    it('groups with a chosen card using its default name in one undoable operation', async () => {
      const context = groupingContext();
      useBoardContext.mockReturnValue(context);
      renderModal();

      openGroupMenu();
      fireEvent.click(screen.getByRole('button', { name: 'Second card' }));

      await waitFor(() => expect(context.groupCardWithCard)
        .toHaveBeenCalledWith('col-1', 'card-1', 'card-2', 'Second card', 2));
      expect(context.moveCard).not.toHaveBeenCalled();
    });

    it('reports a failed group creation', async () => {
      const context = groupingContext({ groupCardWithCard: vi.fn().mockRejectedValue(new Error('denied')) });
      useBoardContext.mockReturnValue(context);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      renderModal();

      openGroupMenu();
      fireEvent.click(screen.getByRole('button', { name: 'Second card' }));

      await waitFor(() => expect(mockShowNotification)
        .toHaveBeenCalledWith('Could not group the card. Please try again.'));
    });

    it('creates a group directly when the card is not grouped yet', async () => {
      const columns = {
        ...groupingColumns,
        'col-1': {
          ...groupingColumns['col-1'],
          cards: { ...groupingColumns['col-1'].cards, 'card-1': { content: 'First card', createdBy: 'user-1', created: 1 } }
        }
      };
      const context = groupingContext({ columns });
      useBoardContext.mockReturnValue(context);
      renderModal();

      const items = Array.from(openGroupMenu().querySelectorAll('button')).map(item => item.textContent);
      expect(items).toEqual(['Group: Other group', 'Group: Current group', 'Second card']);
      fireEvent.click(screen.getByRole('button', { name: 'Second card' }));

      await waitFor(() => expect(context.groupCardWithCard)
        .toHaveBeenCalledWith('col-1', 'card-1', 'card-2', 'Second card', 2));
      expect(context.moveCard).not.toHaveBeenCalled();
    });

    it('restores focus to the grouped card\'s opener after closing', async () => {
      const context = groupingContext();
      useBoardContext.mockReturnValue(context);
      const { unmount } = renderModal();

      openGroupMenu();
      fireEvent.click(screen.getByRole('button', { name: 'Second card' }));
      await waitFor(() => expect(context.groupCardWithCard).toHaveBeenCalled());
      unmount();

      const card = document.createElement('div');
      card.className = 'card';
      card.dataset.cardId = 'card-1';
      const opener = document.createElement('button');
      opener.className = 'card-details-opener';
      card.append(document.createElement('button'), opener);
      document.body.appendChild(card);

      await waitFor(() => expect(opener).toHaveFocus());
      card.remove();
    });

    it('falls back to the group header when the grouped card is in a collapsed group', async () => {
      const context = groupingContext();
      useBoardContext.mockReturnValue(context);
      const { unmount } = renderModal();

      openGroupMenu();
      fireEvent.click(screen.getByRole('button', { name: 'Group: Other group' }));
      await waitFor(() => expect(context.moveCard).toHaveBeenCalled());
      // The board now has the card in group-a (from the context), rendered collapsed
      unmount();

      const group = document.createElement('div');
      group.className = 'card-group';
      group.dataset.groupId = 'group-a';
      const header = document.createElement('div');
      header.className = 'card-group-header';
      header.tabIndex = 0;
      group.appendChild(header);
      document.body.appendChild(group);

      await waitFor(() => expect(header).toHaveFocus());
      group.remove();
    });

    it('keeps focus on Group with… when grouping leaves no other targets', async () => {
      const columns = {
        ...groupingColumns,
        'col-1': {
          title: 'Went well',
          cards: {
            'card-1': { content: 'First card', createdBy: 'user-1', created: 1 },
            'card-2': { content: 'Second card', createdBy: 'user-2', created: 2 }
          }
        }
      };
      const context = groupingContext({ columns });
      useBoardContext.mockReturnValue(context);
      const { rerender } = renderModal();

      openGroupMenu();
      fireEvent.click(screen.getByRole('button', { name: 'Second card' }));
      await waitFor(() => expect(context.groupCardWithCard).toHaveBeenCalled());

      useBoardContext.mockReturnValue(groupingContext({
        columns: {
          ...columns,
          'col-1': {
            ...columns['col-1'],
            cards: {
              'card-1': { ...columns['col-1'].cards['card-1'], groupId: 'new-group' },
              'card-2': { ...columns['col-1'].cards['card-2'], groupId: 'new-group' }
            },
            groups: { 'new-group': { name: 'Second card', created: 2, cardIds: ['card-1', 'card-2'] } }
          }
        }
      }));
      rerender(
        <CardDetailModal
          isOpen={true}
          onClose={vi.fn()}
          cardId="card-1"
          columnId="col-1"
          onNavigateCard={vi.fn()}
          cardList={[
            { cardId: 'card-1', columnId: 'col-1' },
            { cardId: 'card-2', columnId: 'col-1' }
          ]}
          contextLabel="Discuss"
        />
      );

      const button = getGroupButton();
      expect(button).toHaveFocus();
      expect(button).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(button);
      expect(screen.queryByRole('list', { name: /group card with/i })).not.toBeInTheDocument();
    });

    it('supports arrow keys and closes only the list on Escape, restoring focus', () => {
      const onNavigateCard = vi.fn();
      useBoardContext.mockReturnValue(groupingContext());
      renderModal(vi.fn(), onNavigateCard);

      openGroupMenu();
      expect(screen.getByRole('button', { name: 'Group: Other group' })).toHaveFocus();
      fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' });
      expect(screen.getByRole('button', { name: 'Second card' })).toHaveFocus();
      fireEvent.keyDown(document.activeElement, { key: 'ArrowRight' });
      fireEvent.keyDown(document.activeElement, { key: 'Escape' });

      expect(onNavigateCard).not.toHaveBeenCalled();
      expect(screen.queryByRole('list', { name: /group card with/i })).not.toBeInTheDocument();
      expect(getGroupButton()).toHaveFocus();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it.each([
      ['outside a run', { retrospectiveMode: false, workflowPhase: 'CREATION' }],
      ['during Add', { workflowPhase: 'CREATION' }],
      ['during Vote', { workflowPhase: 'INTERACTIONS' }]
    ])('is hidden %s', (_label, overrides) => {
      useBoardContext.mockReturnValue(groupingContext(overrides));
      renderModal();

      expect(screen.queryByRole('button', { name: /group with/i })).not.toBeInTheDocument();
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
      const textarea = screen.getByPlaceholderText('Enter card content...');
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
      return { ops, input: screen.getByPlaceholderText('Write a comment...') };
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
});
