import { fireEvent, render, screen } from '@testing-library/react';
import VotingControls from './VotingControls';

describe('VotingControls', () => {
  test('renders 0 with zero class when votes is undefined', () => {
    render(<VotingControls onUpvote={vi.fn()} onDownvote={vi.fn()} />);
    const count = screen.getByText('0');
    expect(count).toHaveClass('vote-count', 'zero');
  });

  test('renders the vote count without zero class', () => {
    render(<VotingControls votes={3} onUpvote={vi.fn()} onDownvote={vi.fn()} />);
    expect(screen.getByText('3')).not.toHaveClass('zero');
  });

  test('exposes the count to screen readers as "N votes"', () => {
    const { rerender } = render(<VotingControls votes={3} onUpvote={vi.fn()} onDownvote={vi.fn()} />);

    expect(screen.getByText('3 votes')).toHaveClass('visually-hidden');
    expect(screen.getByText('3')).toHaveAttribute('aria-hidden', 'true');

    rerender(<VotingControls votes={1} onUpvote={vi.fn()} onDownvote={vi.fn()} />);
    expect(screen.getByText('1 vote')).toBeInTheDocument();

    rerender(<VotingControls onUpvote={vi.fn()} onDownvote={vi.fn()} />);
    expect(screen.getByText('0 votes')).toBeInTheDocument();
  });

  test('calls handlers when enabled', () => {
    const onUpvote = vi.fn();
    const onDownvote = vi.fn();
    render(<VotingControls votes={1} onUpvote={onUpvote} onDownvote={onDownvote} />);

    fireEvent.click(screen.getByRole('button', { name: 'Upvote' }));
    fireEvent.click(screen.getByRole('button', { name: 'Downvote' }));

    expect(onUpvote).toHaveBeenCalledTimes(1);
    expect(onDownvote).toHaveBeenCalledTimes(1);
  });

  test('uses default titles when enabled', () => {
    render(<VotingControls onUpvote={vi.fn()} onDownvote={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Upvote' })).toHaveAttribute('title', 'Upvote');
    expect(screen.getByRole('button', { name: 'Downvote' })).toHaveAttribute('title', 'Downvote');
  });

  test('disabled: does not call onUpvote, hides downvote and shows reveal title', () => {
    const onUpvote = vi.fn();
    render(<VotingControls onUpvote={onUpvote} onDownvote={vi.fn()} disabled />);

    const upvote = screen.getByRole('button', { name: 'Upvote' });
    expect(upvote).toBeDisabled();
    expect(upvote).toHaveAttribute('title', 'Voting disabled until cards are revealed');
    fireEvent.click(upvote);
    expect(onUpvote).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /downvote|remove vote/i })).not.toBeInTheDocument();
  });

  test('disabled with frozen reason shows frozen title', () => {
    render(
      <VotingControls onUpvote={vi.fn()} onDownvote={vi.fn()} disabled disabledReason="frozen" />
    );
    expect(screen.getByRole('button', { name: 'Upvote' })).toHaveAttribute(
      'title',
      'Voting is frozen - no more changes allowed'
    );
  });

  test('hides downvote button when showDownvoteButton is false', () => {
    render(<VotingControls onUpvote={vi.fn()} onDownvote={vi.fn()} showDownvoteButton={false} />);
    expect(screen.getByRole('button', { name: 'Upvote' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Downvote' })).not.toBeInTheDocument();
  });

  test('shows "No votes left" when limit reached and user has not upvoted', () => {
    const onUpvote = vi.fn();
    render(<VotingControls onUpvote={onUpvote} onDownvote={vi.fn()} limitReached />);
    const upvote = screen.getByRole('button', { name: 'Upvote (no votes left)' });
    expect(upvote).toHaveAttribute('title', 'No votes left');
    expect(upvote).toBeEnabled();
    fireEvent.click(upvote);
    expect(onUpvote).toHaveBeenCalledTimes(1);
  });

  test('disabled at the vote limit keeps the "Upvote" label', () => {
    render(<VotingControls onUpvote={vi.fn()} onDownvote={vi.fn()} limitReached disabled />);
    expect(screen.getByRole('button', { name: 'Upvote' })).toBeDisabled();
  });

  test('keeps "Upvote" title when limit reached but user already upvoted', () => {
    render(<VotingControls onUpvote={vi.fn()} onDownvote={vi.fn()} limitReached userVote={1} />);
    expect(screen.getByRole('button', { name: 'Upvote' })).toHaveAttribute('title', 'Upvote');
  });

  test('aria-pressed reflects an upvote', () => {
    render(<VotingControls onUpvote={vi.fn()} onDownvote={vi.fn()} userVote={1} />);
    expect(screen.getByRole('button', { name: 'Upvote' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Downvote' })).toHaveAttribute('aria-pressed', 'false');
  });

  test('aria-pressed reflects a downvote', () => {
    render(<VotingControls onUpvote={vi.fn()} onDownvote={vi.fn()} userVote={-1} />);
    expect(screen.getByRole('button', { name: 'Upvote' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Downvote' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('downvoteRemovesVote labels the button "Remove vote" without aria-pressed', () => {
    const onDownvote = vi.fn();
    render(
      <VotingControls onUpvote={vi.fn()} onDownvote={onDownvote} downvoteRemovesVote userVote={1} />
    );
    const remove = screen.getByRole('button', { name: 'Remove vote' });
    expect(remove).toHaveAttribute('title', 'Remove vote');
    expect(remove).not.toHaveAttribute('aria-pressed');
    fireEvent.click(remove);
    expect(onDownvote).toHaveBeenCalledTimes(1);
  });
});
