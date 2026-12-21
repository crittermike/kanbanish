import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import { addCardsWithData } from '../utils/boardUtils';
import ResultsView from './ResultsView';

const showNotification = vi.fn();

vi.mock('../context/NotificationContext', () => ({
  useNotification: () => ({ showNotification })
}));

vi.mock('../utils/boardUtils', () => ({
  addCardsWithData: vi.fn()
}));

vi.mock('../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));

vi.mock('./Card', () => ({
  default: ({ cardId, columnId, cardData, onExpandCard }) => (
    <button onClick={() => onExpandCard(cardId, columnId)}>{cardData.content}</button>
  )
}));

vi.mock('./CardGroup', () => ({
  default: ({ groupData, columnId, onExpandCard }) => (
    <button onClick={() => onExpandCard(groupData.cardIds[0], columnId)}>{groupData.name}</button>
  )
}));

describe('ResultsView', () => {
  const baseContext = {
    workflowPhase: 'RESULTS',
    resultsViewIndex: 0,
    navigateResults: vi.fn(),
    getSortedItemsForResults: () => ([
      {
        type: 'card',
        id: 'card-1',
        columnId: 'col-1',
        votes: 5,
        data: { content: 'Highest vote card' }
      },
      {
        type: 'group',
        id: 'group-1',
        columnId: 'col-2',
        votes: 4,
        data: { name: 'Cluster', cardIds: ['card-2', 'card-3'] }
      }
    ]),
    columns: {
      'col-1': {
        title: 'Went well',
        cards: {
          'card-1': { content: 'Highest vote card' }
        }
      },
      'col-2': {
        title: 'Ideas',
        cards: {
          'card-2': { content: 'First grouped card' },
          'card-3': { content: 'Second grouped card' }
        }
      }
    }
  };

  it('opens the current card in detail view using results-order navigation', () => {
    const onExpandCard = vi.fn();

    useBoardContext.mockReturnValue(baseContext);

    render(<ResultsView onExpandCard={onExpandCard} />);

    fireEvent.click(screen.getByRole('button', { name: 'Highest vote card' }));

    expect(onExpandCard).toHaveBeenCalledWith('card-1', 'col-1', {
      cardList: [
        { cardId: 'card-1', columnId: 'col-1' },
        { cardId: 'card-2', columnId: 'col-2' },
        { cardId: 'card-3', columnId: 'col-2' }
      ],
      contextLabel: 'Discuss'
    });
  });

  it('opens the first card in the current group for detailed review', () => {
    const onExpandCard = vi.fn();

    useBoardContext.mockReturnValue({
      ...baseContext,
      getSortedItemsForResults: () => ([
        {
          type: 'group',
          id: 'group-1',
          columnId: 'col-2',
          votes: 4,
          data: { name: 'Cluster', cardIds: ['card-2', 'card-3'] }
        }
      ]),
      columns: {
        'col-2': {
          title: 'Ideas',
          cards: {
            'card-2': { content: 'First grouped card' },
            'card-3': { content: 'Second grouped card' }
          }
        }
      }
    });

    render(<ResultsView onExpandCard={onExpandCard} />);

    fireEvent.click(screen.getByRole('button', { name: 'Cluster' }));

    expect(onExpandCard).toHaveBeenCalledWith('card-2', 'col-2', {
      cardList: [
        { cardId: 'card-2', columnId: 'col-2' },
        { cardId: 'card-3', columnId: 'col-2' }
      ],
      contextLabel: 'Discuss'
    });
  });

  it('shows only navigation and the current item', () => {
    useBoardContext.mockReturnValue(baseContext);

    render(<ResultsView onExpandCard={vi.fn()} />);

    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /timer/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /detail/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Highest vote card' })).toBeInTheDocument();
    expect(screen.queryByText('Cluster')).not.toBeInTheDocument();
  });

  it('navigates results with the arrow keys', () => {
    const navigateResults = vi.fn();
    useBoardContext.mockReturnValue({ ...baseContext, navigateResults });

    render(<ResultsView onExpandCard={vi.fn()} />);

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowLeft' });

    expect(navigateResults).toHaveBeenNthCalledWith(1, 'next');
    expect(navigateResults).toHaveBeenNthCalledWith(2, 'prev');
  });

  it('ignores arrow keys while typing in an input', () => {
    const navigateResults = vi.fn();
    useBoardContext.mockReturnValue({ ...baseContext, navigateResults });

    render(
      <>
        <input aria-label="typing" />
        <ResultsView onExpandCard={vi.fn()} />
      </>
    );

    fireEvent.keyDown(screen.getByLabelText('typing'), { key: 'ArrowRight' });

    expect(navigateResults).not.toHaveBeenCalled();
  });

  it('shows the last item with working navigation when the index is past the end', () => {
    const navigateResults = vi.fn();
    useBoardContext.mockReturnValue({ ...baseContext, resultsViewIndex: 5, navigateResults, goToResult: vi.fn() });

    render(<ResultsView onExpandCard={vi.fn()} />);

    expect(screen.queryByText('Invalid result index.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cluster' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Item 2 of 2/ })).toBeInTheDocument();
    const next = screen.getByRole('button', { name: /Next/ });
    expect(next).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(next);
    expect(navigateResults).not.toHaveBeenCalled();

    const previous = screen.getByRole('button', { name: /Previous/ });
    expect(previous).toHaveAttribute('aria-disabled', 'false');
    fireEvent.click(previous);
    expect(navigateResults).toHaveBeenCalledWith('prev');
  });

  it('keeps focus on Next after it reaches the last item', () => {
    const navigateResults = vi.fn();
    useBoardContext.mockReturnValue({ ...baseContext, navigateResults, goToResult: vi.fn() });

    const { rerender } = render(<ResultsView onExpandCard={vi.fn()} />);
    const next = screen.getByRole('button', { name: /Next/ });
    next.focus();
    fireEvent.click(next);
    expect(navigateResults).toHaveBeenCalledWith('next');

    useBoardContext.mockReturnValue({ ...baseContext, resultsViewIndex: 1, navigateResults, goToResult: vi.fn() });
    rerender(<ResultsView onExpandCard={vi.fn()} />);

    expect(next).toHaveAttribute('aria-disabled', 'true');
    expect(next).toHaveFocus();
  });

  it('keeps the empty state when there are no items, whatever the index', () => {
    useBoardContext.mockReturnValue({ ...baseContext, resultsViewIndex: 3, getSortedItemsForResults: () => [] });

    render(<ResultsView onExpandCard={vi.fn()} />);

    expect(screen.getByText('No cards or groups to display in results.')).toBeInTheDocument();
    expect(screen.queryByText('Invalid result index.')).not.toBeInTheDocument();
  });

  describe('jump list', () => {
    const openList = () => {
      fireEvent.click(screen.getByRole('button', { name: /Item 1 of 2/ }));
      return screen.getByRole('list', { name: 'Discussion items' });
    };

    it('lists every item in discussion order with the current one marked', () => {
      useBoardContext.mockReturnValue({ ...baseContext, goToResult: vi.fn() });
      render(<ResultsView onExpandCard={vi.fn()} />);

      const toggle = screen.getByRole('button', { name: /Item 1 of 2/ });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');

      const list = openList();
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const entries = within(list).getAllByRole('button');
      expect(entries).toHaveLength(2);
      expect(entries[0]).toHaveTextContent('5 votes');
      expect(entries[0]).toHaveTextContent('Highest vote card');
      expect(entries[0]).toHaveAttribute('aria-current', 'true');
      expect(entries[1]).toHaveTextContent('4 votes');
      expect(entries[1]).toHaveTextContent('Cluster');
      expect(entries[1]).not.toHaveAttribute('aria-current');
      expect(entries[0]).toHaveFocus();
    });

    describe('discussed marks', () => {
      const threeItems = () => ([
        ...baseContext.getSortedItemsForResults(),
        { type: 'card', id: 'card-4', columnId: 'col-1', votes: 1, data: { content: 'Quiet card' } }
      ]);

      it('marks earlier and current items as discussed and shows progress', () => {
        const markItemDiscussed = vi.fn();
        useBoardContext.mockReturnValue({
          ...baseContext,
          getSortedItemsForResults: threeItems,
          resultsViewIndex: 2,
          discussedItems: { 'card-1': true },
          markItemDiscussed,
          goToResult: vi.fn()
        });
        render(<ResultsView onExpandCard={vi.fn()} />);

        const toggle = screen.getByRole('button', { name: 'Item 3 of 3, 2 of 3 discussed. Show all items' });
        expect(toggle).toHaveTextContent('2 of 3 discussed');
        expect(markItemDiscussed).toHaveBeenCalledWith('card-4');

        fireEvent.click(toggle);
        const entries = within(screen.getByRole('list', { name: 'Discussion items' })).getAllByRole('button');
        expect(entries[0]).toHaveAccessibleName(/Highest vote card ?, discussed$/);
        expect(entries[0]).toHaveClass('discussed');
        expect(entries[1]).not.toHaveAccessibleName(/discussed/);
        expect(entries[1]).not.toHaveClass('discussed');
        expect(entries[2]).toHaveAccessibleName(/Quiet card ?, discussed$/);
        expect(entries[2]).toHaveClass('current');
        expect(entries[2]).not.toHaveClass('discussed');
      });

      it('does not rewrite a mark that is already shared', () => {
        const markItemDiscussed = vi.fn();
        useBoardContext.mockReturnValue({
          ...baseContext,
          discussedItems: { 'card-1': true },
          markItemDiscussed,
          goToResult: vi.fn()
        });
        render(<ResultsView onExpandCard={vi.fn()} />);

        expect(screen.getByRole('button', { name: /1 of 2 discussed/ })).toBeInTheDocument();
        expect(markItemDiscussed).not.toHaveBeenCalled();
      });

      it('does not retry a mark after a rejected write rolls it back', () => {
        const markItemDiscussed = vi.fn();
        const context = { ...baseContext, discussedItems: {}, markItemDiscussed, flowStartedAt: 1, goToResult: vi.fn() };
        useBoardContext.mockReturnValue(context);
        const { rerender } = render(<ResultsView onExpandCard={vi.fn()} />);
        expect(markItemDiscussed).toHaveBeenCalledTimes(1);

        useBoardContext.mockReturnValue({ ...context, discussedItems: { 'card-1': true } });
        rerender(<ResultsView onExpandCard={vi.fn()} />);
        useBoardContext.mockReturnValue({ ...context, discussedItems: {} });
        rerender(<ResultsView onExpandCard={vi.fn()} />);

        expect(markItemDiscussed).toHaveBeenCalledTimes(1);
      });
    });

    it('jumps to the chosen item, closes, and returns focus to the counter', () => {
      const goToResult = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, goToResult });
      render(<ResultsView onExpandCard={vi.fn()} />);

      const list = openList();
      fireEvent.click(within(list).getByRole('button', { name: /Cluster/ }));

      expect(goToResult).toHaveBeenCalledWith(1);
      expect(screen.queryByRole('list', { name: 'Discussion items' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Item 1 of 2/ })).toHaveFocus();
    });

    it('supports arrow keys inside the list and closes on Escape', () => {
      const goToResult = vi.fn();
      const navigateResults = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, goToResult, navigateResults });
      render(<ResultsView onExpandCard={vi.fn()} />);

      const list = openList();
      const entries = within(list).getAllByRole('button');
      fireEvent.keyDown(entries[0], { key: 'ArrowDown' });
      expect(entries[1]).toHaveFocus();
      fireEvent.keyDown(entries[1], { key: 'Home' });
      expect(entries[0]).toHaveFocus();
      fireEvent.keyDown(entries[0], { key: 'ArrowRight' });

      expect(goToResult).not.toHaveBeenCalled();
      expect(navigateResults).not.toHaveBeenCalled();

      fireEvent.keyDown(entries[0], { key: 'Escape' });
      expect(screen.queryByRole('list', { name: 'Discussion items' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Item 1 of 2/ })).toHaveFocus();
    });

    it('closes on an outside click', () => {
      useBoardContext.mockReturnValue({ ...baseContext, goToResult: vi.fn() });
      render(<ResultsView onExpandCard={vi.fn()} />);

      openList();
      fireEvent.mouseDown(document.body);

      expect(screen.queryByRole('list', { name: 'Discussion items' })).not.toBeInTheDocument();
    });

    it('returns focus to the counter when an outside click would leave it on the document', async () => {
      useBoardContext.mockReturnValue({ ...baseContext, goToResult: vi.fn() });
      render(<ResultsView onExpandCard={vi.fn()} />);

      const list = openList();
      expect(within(list).getAllByRole('button')[0]).toHaveFocus();
      fireEvent.mouseDown(document.body);

      await waitFor(() => expect(screen.getByRole('button', { name: /Item 1 of 2/ })).toHaveFocus());
    });

    it('keeps handling Escape and navigation keys when focus is back on the counter', () => {
      const goToResult = vi.fn();
      const navigateResults = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, goToResult, navigateResults });
      render(<ResultsView onExpandCard={vi.fn()} />);

      openList();
      const counter = screen.getByRole('button', { name: /Item 1 of 2/ });
      counter.focus();
      fireEvent.keyDown(counter, { key: 'ArrowRight' });
      fireEvent.keyDown(counter, { key: 'End' });
      expect(navigateResults).not.toHaveBeenCalled();
      expect(goToResult).not.toHaveBeenCalled();

      fireEvent.keyDown(counter, { key: 'Escape' });
      expect(screen.queryByRole('list', { name: 'Discussion items' })).not.toBeInTheDocument();
    });

    it('closes when focus leaves the counter and list', () => {
      useBoardContext.mockReturnValue({ ...baseContext, goToResult: vi.fn() });
      render(<ResultsView onExpandCard={vi.fn()} />);

      const list = openList();
      const entries = within(list).getAllByRole('button');
      fireEvent.blur(entries[entries.length - 1], { relatedTarget: screen.getByRole('button', { name: /Next/ }) });

      expect(screen.queryByRole('list', { name: 'Discussion items' })).not.toBeInTheDocument();
    });
  });

  describe('Home / End', () => {
    it('jump to the first and last item', () => {
      const goToResult = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, resultsViewIndex: 1, goToResult });
      render(<ResultsView onExpandCard={vi.fn()} />);

      fireEvent.keyDown(window, { key: 'Home' });
      fireEvent.keyDown(window, { key: 'End' });

      expect(goToResult).toHaveBeenNthCalledWith(1, 0);
      expect(goToResult).toHaveBeenNthCalledWith(2, 1);
    });

    it('are ignored while typing or when a modal is open', () => {
      const goToResult = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, goToResult });
      render(
        <>
          <textarea aria-label="typing" />
          <div role="dialog" aria-modal="true" />
          <ResultsView onExpandCard={vi.fn()} />
        </>
      );

      fireEvent.keyDown(screen.getByLabelText('typing'), { key: 'End' });
      fireEvent.keyDown(window, { key: 'End' });

      expect(goToResult).not.toHaveBeenCalled();
    });

    it('are ignored with Shift (text selection)', () => {
      const goToResult = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, resultsViewIndex: 1, goToResult });
      render(<ResultsView onExpandCard={vi.fn()} />);

      fireEvent.keyDown(window, { key: 'Home', shiftKey: true });
      fireEvent.keyDown(window, { key: 'End', shiftKey: true });

      expect(goToResult).not.toHaveBeenCalled();
    });

    it('are ignored while typing in an input', () => {
      const goToResult = vi.fn();
      useBoardContext.mockReturnValue({ ...baseContext, goToResult });
      render(
        <>
          <input aria-label="typing" />
          <ResultsView onExpandCard={vi.fn()} />
        </>
      );

      fireEvent.keyDown(screen.getByLabelText('typing'), { key: 'Home' });

      expect(goToResult).not.toHaveBeenCalled();
    });
  });

  describe('action item input', () => {
    const actionContext = {
      ...baseContext,
      boardId: 'board-1',
      user: { uid: 'user-1' },
      displayName: 'Ana',
      userColor: '#fff',
      recordAction: vi.fn(),
      discardAction: vi.fn(),
      columnOrder: null,
      columns: {
        ...baseContext.columns,
        'col-3': { title: 'Action Items', cards: {} }
      }
    };
    const placeholder = 'Add an action item to Action Items…';

    it('is hidden when no column title contains "action"', () => {
      useBoardContext.mockReturnValue(baseContext);

      render(<ResultsView onExpandCard={vi.fn()} />);

      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    });

    it('adds the text as a card to the action column on Enter and clears', async () => {
      const recordAction = vi.fn();
      addCardsWithData.mockReset();
      addCardsWithData.mockImplementation((boardId, columnId, contents, user, name, color, onCards) => {
        const cards = [{ id: 'new-card', data: { content: contents[0] } }];
        onCards(cards);
        return Promise.resolve(cards);
      });
      useBoardContext.mockReturnValue({ ...actionContext, recordAction });

      render(<ResultsView onExpandCard={vi.fn()} />);

      const input = screen.getByRole('textbox', { name: placeholder });
      expect(input).toHaveAttribute('placeholder', placeholder);
      fireEvent.change(input, { target: { value: 'Fix the build' } });
      fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
      expect(addCardsWithData).not.toHaveBeenCalled();

      fireEvent.keyDown(input, { key: 'Enter' });

      expect(addCardsWithData).toHaveBeenCalledWith(
        'board-1', 'col-3', ['Fix the build'], { uid: 'user-1' }, 'Ana', '#fff', expect.any(Function)
      );
      expect(input).toHaveValue('');
      expect(recordAction).toHaveBeenCalledWith(expect.objectContaining({ description: 'Card added' }));
      expect(actionContext.navigateResults).not.toHaveBeenCalled();
    });

    it('ignores whitespace-only input', () => {
      addCardsWithData.mockReset();
      useBoardContext.mockReturnValue(actionContext);

      render(<ResultsView onExpandCard={vi.fn()} />);

      const input = screen.getByRole('textbox', { name: placeholder });
      fireEvent.change(input, { target: { value: '   ' } });
      fireEvent.keyDown(input, { key: 'Enter' });

      expect(addCardsWithData).not.toHaveBeenCalled();
    });

    it('keeps the text and shows an error toast when the save fails', async () => {
      const discardAction = vi.fn();
      addCardsWithData.mockReset();
      addCardsWithData.mockImplementation((boardId, columnId, contents, user, name, color, onCards) => {
        onCards([{ id: 'new-card', data: { content: contents[0] } }]);
        return Promise.reject(new Error('denied'));
      });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      showNotification.mockClear();
      useBoardContext.mockReturnValue({ ...actionContext, discardAction });

      render(<ResultsView onExpandCard={vi.fn()} />);

      const input = screen.getByRole('textbox', { name: placeholder });
      fireEvent.change(input, { target: { value: 'Fix the build' } });
      fireEvent.keyDown(input, { key: 'Enter' });

      await waitFor(() => expect(showNotification).toHaveBeenCalledWith('Error adding card'));
      expect(input).toHaveValue('Fix the build');
      expect(discardAction).toHaveBeenCalled();
      console.error.mockRestore();
    });

    it('keeps every failed draft when overlapping saves fail', async () => {
      const rejects = [];
      addCardsWithData.mockReset();
      addCardsWithData.mockImplementation(() => new Promise((_, reject) => rejects.push(reject)));
      vi.spyOn(console, 'error').mockImplementation(() => {});
      useBoardContext.mockReturnValue(actionContext);

      render(<ResultsView onExpandCard={vi.fn()} />);

      const input = screen.getByRole('textbox', { name: placeholder });
      fireEvent.change(input, { target: { value: 'First' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      fireEvent.change(input, { target: { value: 'Second' } });
      fireEvent.keyDown(input, { key: 'Enter' });

      rejects[0](new Error('denied'));
      await waitFor(() => expect(input).toHaveValue('First'));
      rejects[1](new Error('denied'));
      await waitFor(() => expect(input).toHaveValue('Second First'));
      console.error.mockRestore();
    });

    it('keeps the item under discussion current when the new card sorts before it', () => {
      const goToResult = vi.fn();
      const markItemDiscussed = vi.fn();
      const quietGroup = {
        type: 'group',
        id: 'group-2',
        columnId: 'col-3',
        votes: 0,
        data: { name: 'Quiet group', cardIds: [] }
      };
      const newCard = {
        type: 'card',
        id: 'new-card',
        columnId: 'col-3',
        votes: 0,
        data: { content: 'Fix the build' }
      };
      const [topCard] = baseContext.getSortedItemsForResults();
      const context = {
        ...actionContext,
        resultsViewIndex: 1,
        goToResult,
        markItemDiscussed,
        discussedItems: { 'card-1': true, 'group-2': true },
        getSortedItemsForResults: () => [topCard, quietGroup]
      };
      addCardsWithData.mockReset();
      addCardsWithData.mockImplementation((boardId, columnId, contents, user, name, color, onCards) => {
        const cards = [{ id: 'new-card', data: { content: contents[0] } }];
        onCards(cards);
        return new Promise(() => {});
      });
      useBoardContext.mockReturnValue(context);

      const { rerender } = render(<ResultsView onExpandCard={vi.fn()} />);
      const input = screen.getByRole('textbox', { name: placeholder });
      fireEvent.change(input, { target: { value: 'Fix the build' } });
      fireEvent.keyDown(input, { key: 'Enter' });

      // The new 0-vote card lands before the current 0-vote group
      useBoardContext.mockReturnValue({
        ...context,
        getSortedItemsForResults: () => [topCard, newCard, quietGroup]
      });
      rerender(<ResultsView onExpandCard={vi.fn()} />);

      expect(screen.getByRole('button', { name: 'Quiet group' })).toBeInTheDocument();
      expect(goToResult).toHaveBeenCalledWith(2);
      expect(markItemDiscussed).not.toHaveBeenCalled();

      // Once the shared index follows, the shared position is shown again
      useBoardContext.mockReturnValue({
        ...context,
        resultsViewIndex: 2,
        getSortedItemsForResults: () => [topCard, newCard, quietGroup]
      });
      rerender(<ResultsView onExpandCard={vi.fn()} />);
      expect(screen.getByRole('button', { name: 'Quiet group' })).toBeInTheDocument();
      expect(goToResult).toHaveBeenCalledTimes(1);
    });
  });
});
