import { render, screen, fireEvent } from '@testing-library/react';
import { getReactionDisabledMessage } from '../utils/retrospectiveModeUtils';
import CardReactions from './CardReactions';

describe('CardReactions', () => {
  const userId = 'user-1';
  let addReaction;

  beforeEach(() => {
    addReaction = vi.fn();
  });

  const renderReactions = (props = {}) =>
    render(
      <CardReactions
        reactions={{ '👍': { count: 1, users: {} } }}
        userId={userId}
        addReaction={addReaction}
        {...props}
      />
    );

  it.each([
    ['empty', {}],
    ['undefined', undefined],
    ['all zero counts', { '👍': { count: 0 }, '🎉': { count: 0 } }]
  ])('renders nothing when reactions are %s', (_label, reactions) => {
    const { container } = renderReactions({ reactions });
    expect(container).toBeEmptyDOMElement();
  });

  it('skips reactions with count <= 0 and renders the rest with counts', () => {
    renderReactions({
      reactions: {
        '👍': { count: 2, users: {} },
        '🎉': { count: 0, users: {} },
        '😢': { count: -1, users: {} },
        '❤️': { count: 1, users: {} }
      }
    });

    const buttons = screen.getAllByTestId('emoji-reaction');
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveTextContent('👍');
    expect(buttons[0]).toHaveTextContent('2');
    expect(buttons[1]).toHaveTextContent('❤️');
    expect(buttons[1]).toHaveTextContent('1');
    expect(screen.queryByText('🎉')).not.toBeInTheDocument();
    expect(screen.queryByText('😢')).not.toBeInTheDocument();
  });

  it('marks the user\'s reaction as active with singular/plural aria-labels', () => {
    renderReactions({
      reactions: {
        '👍': { count: 1, users: { [userId]: true } },
        '🎉': { count: 3, users: { 'other-user': true } }
      }
    });

    const mine = screen.getByRole('button', { name: '👍 reaction, 1 reaction, you reacted' });
    const theirs = screen.getByRole('button', { name: '🎉 reaction, 3 reactions' });
    expect(mine).toHaveClass('active');
    expect(mine).toHaveAttribute('title', 'Click to remove your reaction');
    expect(theirs).not.toHaveClass('active');
    expect(theirs).toHaveAttribute('title', 'Click to add your reaction');
  });

  it('calls addReaction with the event and emoji on click when enabled', () => {
    renderReactions();

    fireEvent.click(screen.getByTestId('emoji-reaction'));

    expect(addReaction).toHaveBeenCalledTimes(1);
    expect(addReaction).toHaveBeenCalledWith(expect.objectContaining({ type: 'click' }), '👍');
  });

  it('disables the button and ignores clicks when disabled', () => {
    renderReactions({ disabled: true, disabledReason: 'cards-not-revealed' });

    const button = screen.getByTestId('emoji-reaction');
    expect(button).toBeDisabled();
    expect(button).toHaveClass('disabled');
    expect(button).not.toHaveClass('frozen');
    expect(button).toHaveAttribute('title', getReactionDisabledMessage('cards-not-revealed'));

    fireEvent.click(button);
    expect(addReaction).not.toHaveBeenCalled();
  });

  it('adds the frozen class when disabledReason is frozen', () => {
    renderReactions({ disabled: true, disabledReason: 'frozen' });

    const button = screen.getByTestId('emoji-reaction');
    expect(button).toBeDisabled();
    expect(button).toHaveClass('frozen');
    expect(button).not.toHaveClass('disabled');
    expect(button).toHaveAttribute('title', getReactionDisabledMessage('frozen'));
  });
});
