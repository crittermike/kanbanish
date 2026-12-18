import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import PollResults from './PollResults';

// Mock the BoardContext
vi.mock('../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));

describe('PollResults Component', () => {
  const mockGetPollStats = vi.fn();

  const defaultMockContext = {
    getPollStats: mockGetPollStats
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useBoardContext.mockReturnValue(defaultMockContext);
  });

  test('renders poll results header', () => {
    mockGetPollStats.mockReturnValue({
      average: 4.2,
      distribution: [0, 1, 2, 3, 1],
      totalVotes: 7
    });

    render(<PollResults />);

    expect(screen.getByText('Poll results')).toBeInTheDocument();
    expect(screen.getByText('7 participants')).toBeInTheDocument();
  });

  test('displays overall score without an effectiveness label', () => {
    mockGetPollStats.mockReturnValue({
      average: 4.2,
      distribution: [0, 1, 2, 3, 1],
      totalVotes: 7
    });

    render(<PollResults />);

    expect(screen.getByText('4.2')).toBeInTheDocument();
    expect(screen.getByText('5.0')).toBeInTheDocument();
    expect(screen.queryByText('Very Effective')).not.toBeInTheDocument();
  });

  test('renders a half star for a 4.5 average', () => {
    mockGetPollStats.mockReturnValue({
      average: 4.5,
      distribution: [0, 0, 0, 1, 1],
      totalVotes: 2
    });

    const { container } = render(<PollResults />);

    const fills = [...container.querySelectorAll('.stars-display .star-slot')]
      .map(slot => slot.getAttribute('data-fill'));
    expect(fills).toEqual(['1', '1', '1', '1', '0.5']);
  });

  test('shows vote distribution chart', () => {
    mockGetPollStats.mockReturnValue({
      average: 3.5,
      distribution: [1, 1, 2, 2, 1],
      totalVotes: 7
    });

    render(<PollResults />);

    expect(screen.getByText('Vote Distribution')).toBeInTheDocument();

    // Check that different chart elements exist using getAllByText for duplicate percentages
    expect(screen.getAllByText('(14.3%)')).toHaveLength(3); // 3 ratings have 14.3%
    expect(screen.getAllByText('(28.6%)')).toHaveLength(2); // 2 ratings have 28.6%
  });

  test('displays no votes message when no data', () => {
    mockGetPollStats.mockReturnValue({
      average: 0,
      distribution: [0, 0, 0, 0, 0],
      totalVotes: 0
    });

    render(<PollResults />);

    expect(screen.getByText('No votes have been submitted yet.')).toBeInTheDocument();
    expect(screen.getByText('Participants need to complete the poll phase first.')).toBeInTheDocument();
  });

  describe('Response Rate', () => {
    const stats = { average: 4, distribution: [0, 0, 0, 1, 0], totalVotes: 1 };
    const renderWith = context => {
      mockGetPollStats.mockReturnValue(stats);
      useBoardContext.mockReturnValue({ ...defaultMockContext, ...context });
      render(<PollResults />);
      return screen.getByText('Response Rate').nextSibling;
    };
    const present = { a: {}, b: {}, c: {}, d: {} };

    test('shows the share of people present who answered', () => {
      expect(renderWith({ pollVotes: { a: 4 }, presenceData: present, activeUsers: 4 })).toHaveTextContent('25%');
    });

    test('shows 100% once everyone present has answered', () => {
      expect(renderWith({
        pollVotes: { a: 4, b: 3, c: 5, d: 2 }, presenceData: present, activeUsers: 4
      })).toHaveTextContent('100%');
    });

    test('rounds down so it never shows 100% while someone has not answered', () => {
      const votes = {};
      const people = {};
      for (let i = 0; i < 200; i++) {
        people[`u${i}`] = {};
        if (i < 199) votes[`u${i}`] = 3;
      }
      expect(renderWith({ pollVotes: votes, presenceData: people, activeUsers: 200 })).toHaveTextContent('99%');
    });

    test('shows an exact percentage without floating-point loss', () => {
      const votes = {};
      const people = {};
      for (let i = 0; i < 50; i++) {
        people[`u${i}`] = {};
        if (i < 29) votes[`u${i}`] = 3;
      }
      expect(renderWith({ pollVotes: votes, presenceData: people, activeUsers: 50 })).toHaveTextContent('58%');
    });

    test('ignores answers from people no longer on the board', () => {
      expect(renderWith({
        pollVotes: { a: 4, gone: 5 }, presenceData: { a: {}, b: {} }, activeUsers: 2
      })).toHaveTextContent('50%');
    });

    test('shows a dash when nobody is present', () => {
      expect(renderWith({ pollVotes: { a: 4 }, presenceData: {}, activeUsers: 0 })).toHaveTextContent('—');
    });
  });
});
