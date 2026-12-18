import { render, screen, fireEvent, within } from '@testing-library/react';
import { vi } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import PollVoting from './PollVoting';

// Mock the BoardContext
vi.mock('../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));

describe('PollVoting Component', () => {
  const mockSubmitPollVote = vi.fn();
  const mockGetPollStats = vi.fn();

  const defaultMockContext = {
    userPollVote: null,
    submitPollVote: mockSubmitPollVote,
    getPollStats: mockGetPollStats,
    activeUsers: 5,
    pollVotes: {}
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPollStats.mockReturnValue({
      average: 0,
      distribution: [0, 0, 0, 0, 0],
      totalVotes: 0
    });
    useBoardContext.mockReturnValue(defaultMockContext);
  });

  test('renders poll voting interface', () => {
    render(<PollVoting />);

    expect(screen.getByText('How useful was this?')).toBeInTheDocument();
    expect(screen.getByText('Rate from 1 (not useful) to 5 (extremely useful)')).toBeInTheDocument();
    expect(screen.getByText('Click on a star to submit your rating')).toBeInTheDocument();
  });

  const getStar = rating => screen.getByRole('button', { name: new RegExp(`^${rating} out of 5`) });

  test('renders 5 labelled star buttons in a group named by the question', () => {
    render(<PollVoting />);

    const group = screen.getByRole('group', { name: 'How useful was this?' });
    const starButtons = within(group).getAllByRole('button');
    expect(starButtons).toHaveLength(5);
    expect(starButtons[2]).toHaveAccessibleName('3 out of 5: Moderately useful');
    starButtons.forEach(button => expect(button).toHaveAttribute('aria-pressed', 'false'));
  });

  test('marks only the chosen star as pressed', () => {
    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      userPollVote: 4
    });

    render(<PollVoting />);

    [1, 2, 3, 5].forEach(rating => expect(getStar(rating)).toHaveAttribute('aria-pressed', 'false'));
    expect(getStar(4)).toHaveAttribute('aria-pressed', 'true');
  });

  test('toggles between your answer and the live results', () => {
    render(<PollVoting />);
    fireEvent.click(screen.getByRole('button', { name: 'See results' }));
    expect(screen.getByText('Poll results')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Your answer' }));
    expect(screen.getByText('How useful was this?')).toBeInTheDocument();
  });

  test('submits vote when star is clicked', () => {
    render(<PollVoting />);

    fireEvent.click(getStar(3));

    expect(mockSubmitPollVote).toHaveBeenCalledWith(3);
  });

  test('shows rating description on hover', () => {
    render(<PollVoting />);

    fireEvent.mouseEnter(getStar(5));

    expect(screen.getByText('5/5')).toBeInTheDocument();
    expect(screen.getByText('Extremely useful')).toBeInTheDocument();
  });

  test('displays submitted vote status', () => {
    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      userPollVote: 4
    });

    render(<PollVoting />);

    expect(screen.getByText('✓ Your vote has been submitted: 4/5 stars')).toBeInTheDocument();
    expect(screen.getByText('You can change your vote by clicking a different star rating.')).toBeInTheDocument();
  });

  test('shows correct rating descriptions', () => {
    render(<PollVoting />);

    fireEvent.mouseEnter(getStar(1));
    expect(screen.getByText('Not useful at all')).toBeInTheDocument();

    fireEvent.mouseEnter(getStar(2));
    expect(screen.getByText('Slightly useful')).toBeInTheDocument();

    fireEvent.mouseEnter(getStar(3));
    expect(screen.getByText('Moderately useful')).toBeInTheDocument();

    fireEvent.mouseEnter(getStar(4));
    expect(screen.getByText('Very useful')).toBeInTheDocument();

    fireEvent.mouseEnter(getStar(5));
    expect(screen.getByText('Extremely useful')).toBeInTheDocument();
  });

  test('allows changing vote', () => {
    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      userPollVote: 3
    });

    render(<PollVoting />);

    fireEvent.click(getStar(5));

    expect(mockSubmitPollVote).toHaveBeenCalledWith(5);
  });

  const presentUsers = (...uids) => Object.fromEntries(uids.map(uid => [uid, { uid }]));

  test('displays voting progress indicator', () => {
    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      activeUsers: 8,
      presenceData: presentUsers('u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8'),
      pollVotes: { u1: 4, u2: 3, u3: 5, u4: 1, u5: 5 }
    });

    render(<PollVoting />);

    expect(screen.getByText('Voting Progress')).toBeInTheDocument();
    expect(screen.getByText('5 of 8 participants have voted (63%)')).toBeInTheDocument();
  });

  test('shows completion message when all participants have voted', () => {
    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      activeUsers: 5,
      presenceData: presentUsers('u1', 'u2', 'u3', 'u4', 'u5'),
      pollVotes: { u1: 4, u2: 3, u3: 5, u4: 2, u5: 4 }
    });

    render(<PollVoting />);

    expect(screen.getByText('✓ All participants have voted! Ready to view results.')).toBeInTheDocument();
  });

  test('does not show 100% or completion while one person has not answered', () => {
    const uids = Array.from({ length: 200 }, (_, i) => `u${i}`);
    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      activeUsers: 200,
      presenceData: presentUsers(...uids),
      pollVotes: Object.fromEntries(uids.slice(0, 199).map(uid => [uid, 4]))
    });

    const { container } = render(<PollVoting />);

    expect(screen.getByText('199 of 200 participants have voted (99%)')).toBeInTheDocument();
    expect(container.querySelector('.progress-fill')).toHaveStyle({ width: '99%' });
    expect(screen.queryByText('✓ All participants have voted! Ready to view results.')).not.toBeInTheDocument();
  });

  test('ignores answers from people who left the board', () => {
    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      activeUsers: 3,
      presenceData: presentUsers('u1', 'u2', 'u3'),
      pollVotes: { u1: 4, u2: 3, u3: 5, gone: 2 }
    });

    const { container } = render(<PollVoting />);

    expect(screen.getByText('3 of 3 participants have voted (100%)')).toBeInTheDocument();
    expect(container.querySelector('.progress-fill')).toHaveStyle({ width: '100%' });
    expect(screen.getByText('✓ All participants have voted! Ready to view results.')).toBeInTheDocument();
  });
});
