import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import { get, ref } from '../utils/firebase';
import HealthCheckResults from './HealthCheckResults';

// Mock the BoardContext
vi.mock('../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));

vi.mock('../utils/firebase', () => ({
  database: {},
  get: vi.fn(),
  ref: vi.fn((_db, path) => ({ path }))
}));

describe('HealthCheckResults Component', () => {
  const mockGetHealthCheckStats = vi.fn();

  const defaultMockContext = {
    getHealthCheckStats: mockGetHealthCheckStats,
    healthCheckVotes: {},
    resetHealthCheck: vi.fn()
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useBoardContext.mockReturnValue(defaultMockContext);
  });

  test('shows "no votes" message when all questions have 0 total votes', () => {
    mockGetHealthCheckStats.mockReturnValue([
      {
        id: 'teamwork',
        label: 'Teamwork',
        description: 'How well is the team collaborating?',
        average: 0,
        distribution: [0, 0, 0, 0, 0],
        totalVotes: 0
      },
      {
        id: 'fun',
        label: 'Fun',
        description: 'How much fun are we having at work?',
        average: 0,
        distribution: [0, 0, 0, 0, 0],
        totalVotes: 0
      }
    ]);

    render(<HealthCheckResults />);

    expect(screen.getByText('No votes yet')).toBeInTheDocument();
    expect(screen.queryByTestId('health-result-teamwork')).not.toBeInTheDocument();
  });

  test('shows results with correct averages when votes exist', () => {
    mockGetHealthCheckStats.mockReturnValue([
      {
        id: 'teamwork',
        label: 'Teamwork',
        description: 'How well is the team collaborating?',
        average: 4.2,
        distribution: [0, 0, 1, 2, 2],
        totalVotes: 5
      },
      {
        id: 'fun',
        label: 'Fun',
        description: 'How much fun are we having at work?',
        average: 3.6,
        distribution: [0, 1, 1, 2, 1],
        totalVotes: 5
      }
    ]);

    render(<HealthCheckResults />);

    // Check that results are displayed
    const teamworkResult = screen.getByTestId('health-result-teamwork');
    expect(teamworkResult).toBeInTheDocument();
    
    const funResult = screen.getByTestId('health-result-fun');
    expect(funResult).toBeInTheDocument();
    
    // Check the scores are displayed
    expect(teamworkResult).toHaveTextContent('4.2');
    expect(funResult).toHaveTextContent('3.6');
  });

  test('shows overall average score', () => {
    mockGetHealthCheckStats.mockReturnValue([
      {
        id: 'teamwork',
        label: 'Teamwork',
        description: 'How well is the team collaborating?',
        average: 4.0,
        distribution: [0, 0, 2, 1, 2],
        totalVotes: 5
      },
      {
        id: 'fun',
        label: 'Fun',
        description: 'How much fun are we having at work?',
        average: 3.0,
        distribution: [0, 1, 2, 1, 1],
        totalVotes: 5
      }
    ]);

    render(<HealthCheckResults />);

    // Overall average is (4.0 + 3.0) / 2 = 3.5
    expect(screen.getByTestId('health-overall-score')).toHaveTextContent('3.5');
    expect(screen.getByText('Good')).toBeInTheDocument();
  });

  test('shows participation count', () => {
    mockGetHealthCheckStats.mockReturnValue([
      {
        id: 'teamwork',
        label: 'Teamwork',
        description: 'How well is the team collaborating?',
        average: 4.2,
        distribution: [0, 0, 1, 2, 4],
        totalVotes: 7
      },
      {
        id: 'fun',
        label: 'Fun',
        description: 'How much fun are we having at work?',
        average: 3.8,
        distribution: [0, 1, 1, 3, 2],
        totalVotes: 7
      }
    ]);

    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      healthCheckVotes: {
        teamwork: { u1: 4, u2: 5, u3: 3 },
        fun: { u1: 4, u4: 2 }
      }
    });

    const { container } = render(<HealthCheckResults />);

    const participants = container.querySelector('.health-results-participants');
    expect(participants).toHaveTextContent(/^4 participants$/);
    expect(participants.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  test('shows correct overall label for great score', () => {
    mockGetHealthCheckStats.mockReturnValue([
      {
        id: 'teamwork',
        label: 'Teamwork',
        description: 'How well is the team collaborating?',
        average: 4.8,
        distribution: [0, 0, 0, 1, 4],
        totalVotes: 5
      },
      {
        id: 'fun',
        label: 'Fun',
        description: 'How much fun are we having at work?',
        average: 4.6,
        distribution: [0, 0, 0, 2, 3],
        totalVotes: 5
      }
    ]);

    render(<HealthCheckResults />);

    // Overall average is (4.8 + 4.6) / 2 = 4.7
    expect(screen.getByTestId('health-overall-score')).toHaveTextContent('4.7');
    expect(screen.getByText('Great')).toBeInTheDocument();
  });

  test('shows correct overall label for poor score', () => {
    mockGetHealthCheckStats.mockReturnValue([
      {
        id: 'teamwork',
        label: 'Teamwork',
        description: 'How well is the team collaborating?',
        average: 2.0,
        distribution: [1, 2, 1, 0, 0],
        totalVotes: 4
      },
      {
        id: 'fun',
        label: 'Fun',
        description: 'How much fun are we having at work?',
        average: 1.8,
        distribution: [2, 1, 1, 0, 0],
        totalVotes: 4
      }
    ]);

    render(<HealthCheckResults />);

    // Overall average is (2.0 + 1.8) / 2 = 1.9
    expect(screen.getByTestId('health-overall-score')).toHaveTextContent('1.9');
    expect(screen.getByText('Poor')).toBeInTheDocument();
  });

  test('shows an inline vote distribution for each question', () => {
    mockGetHealthCheckStats.mockReturnValue([
      {
        id: 'teamwork',
        label: 'Teamwork',
        description: 'How well is the team collaborating?',
        average: 4.0,
        distribution: [1, 0, 1, 1, 2],
        totalVotes: 5
      }
    ]);

    render(<HealthCheckResults />);

    const dist = screen.getByRole('img', {
      name: 'Teamwork vote distribution: 1: 1, 2: 0, 3: 1, 4: 1, 5: 2'
    });
    expect(dist.querySelectorAll('.dist-bar')).toHaveLength(5);
    expect(dist.querySelector('[data-rating="5"]')).toHaveAttribute('title', '5: 2');
  });

  test('handles single participant correctly', () => {
    mockGetHealthCheckStats.mockReturnValue([
      {
        id: 'teamwork',
        label: 'Teamwork',
        description: 'How well is the team collaborating?',
        average: 5.0,
        distribution: [0, 0, 0, 0, 1],
        totalVotes: 1
      }
    ]);

    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      healthCheckVotes: { teamwork: { u1: 5 } }
    });

    const { container } = render(<HealthCheckResults />);

    expect(screen.getByTestId('health-result-teamwork')).toHaveTextContent('5.0');
    expect(container.querySelector('.health-results-participants')).toHaveTextContent(/^1 participant$/);
  });

  test('shows question descriptions as tooltips', () => {
    mockGetHealthCheckStats.mockReturnValue([
      {
        id: 'teamwork',
        label: 'Teamwork',
        description: 'How well is the team collaborating?',
        average: 4.0,
        distribution: [0, 0, 1, 2, 2],
        totalVotes: 5
      },
      {
        id: 'fun',
        label: 'Fun',
        description: 'How much fun are we having at work?',
        average: 3.5,
        distribution: [0, 1, 1, 2, 1],
        totalVotes: 5
      }
    ]);

    render(<HealthCheckResults />);

    expect(screen.getByText('Teamwork')).toHaveAttribute('title', 'How well is the team collaborating?');
    expect(screen.getByText('Fun')).toHaveAttribute('title', 'How much fun are we having at work?');
  });

  test('shows no data indicator for questions with zero votes when other questions have votes', () => {
    mockGetHealthCheckStats.mockReturnValue([
      {
        id: 'teamwork',
        label: 'Teamwork',
        description: 'How well is the team collaborating?',
        average: 4.0,
        distribution: [0, 0, 1, 2, 2],
        totalVotes: 5
      },
      {
        id: 'fun',
        label: 'Fun',
        description: 'How much fun are we having at work?',
        average: 0,
        distribution: [0, 0, 0, 0, 0],
        totalVotes: 0
      }
    ]);

    render(<HealthCheckResults />);

    // Should show results since at least one question has votes
    const teamworkResult = screen.getByTestId('health-result-teamwork');
    expect(teamworkResult).toBeInTheDocument();
    
    // The fun question should show "—" for no data
    const funResult = screen.getByTestId('health-result-fun');
    expect(funResult).toHaveTextContent('—');
  });

  describe('change since the previous board', () => {
    const currentStats = [
      { id: 'teamwork', label: 'Teamwork', description: '', average: 4, distribution: [0, 0, 0, 2, 0], totalVotes: 2 },
      { id: 'fun', label: 'Fun', description: '', average: 2.5, distribution: [0, 1, 1, 0, 0], totalVotes: 2 },
      { id: 'process', label: 'Process', description: '', average: 3, distribution: [0, 0, 1, 0, 0], totalVotes: 1 }
    ];

    const snapshotOf = (val) => ({ exists: () => val !== null, val: () => val });

    beforeEach(() => {
      mockGetHealthCheckStats.mockReturnValue(currentStats);
    });

    test('shows up and down changes per question and overall', async () => {
      useBoardContext.mockReturnValue({ ...defaultMockContext, previousBoardId: 'prev-board' });
      get.mockResolvedValue(snapshotOf({
        teamwork: { a: 3, b: 4 },
        fun: { a: 3, b: 4 }
      }));

      render(<HealthCheckResults />);

      const teamworkTrend = await screen.findByTestId('health-trend-teamwork');
      expect(teamworkTrend).toHaveTextContent('▲0.5');
      expect(teamworkTrend).toHaveTextContent('up 0.5 since the previous board');

      const funTrend = screen.getByTestId('health-trend-fun');
      expect(funTrend).toHaveTextContent('▼1.0');
      expect(funTrend).toHaveTextContent('down 1.0 since the previous board');

      // No votes for Process on the previous board: no indicator
      expect(screen.queryByTestId('health-trend-process')).not.toBeInTheDocument();

      // Overall: (4 + 2.5 + 3) / 3 ≈ 3.17 vs 3.5 → down 0.3
      expect(screen.getByTestId('health-overall-trend')).toHaveTextContent('down 0.3 since the previous board');

      expect(ref).toHaveBeenCalledWith({}, 'boards/prev-board/healthCheck/votes');
      expect(get).toHaveBeenCalledTimes(1);
    });

    test('omits the indicator when the change rounds to zero', async () => {
      useBoardContext.mockReturnValue({ ...defaultMockContext, previousBoardId: 'prev-board' });
      get.mockResolvedValue(snapshotOf({ teamwork: { a: 4 }, fun: { a: 1 } }));

      render(<HealthCheckResults />);

      await screen.findByTestId('health-trend-fun');
      expect(screen.queryByTestId('health-trend-teamwork')).not.toBeInTheDocument();
    });

    test('rounds a half-tenth decrease to the same size as the matching increase', async () => {
      mockGetHealthCheckStats.mockReturnValue([{ ...currentStats[0], average: 3.25 }]);
      useBoardContext.mockReturnValue({ ...defaultMockContext, previousBoardId: 'prev-board' });
      get.mockResolvedValue(snapshotOf({ teamwork: { a: 3, b: 4 } }));

      render(<HealthCheckResults />);

      expect(await screen.findByTestId('health-trend-teamwork')).toHaveTextContent('▼0.3');
    });

    test.each([
      [3.25, { a: 3, b: 3, c: 3, d: 3, e: 4 }, '▲0.1'],
      [3.4, { a: 3, b: 3, c: 3, d: 4 }, '▲0.2']
    ])('rounds a %s average against float error (%#)', async (average, previousVotes, expected) => {
      mockGetHealthCheckStats.mockReturnValue([{ ...currentStats[0], average }]);
      useBoardContext.mockReturnValue({ ...defaultMockContext, previousBoardId: 'prev-board' });
      get.mockResolvedValue(snapshotOf({ teamwork: previousVotes }));

      render(<HealthCheckResults />);

      expect(await screen.findByTestId('health-trend-teamwork')).toHaveTextContent(expected);
    });

    test('renders as before without a previous board', () => {
      useBoardContext.mockReturnValue(defaultMockContext);

      render(<HealthCheckResults />);

      expect(get).not.toHaveBeenCalled();
      expect(screen.queryByTestId('health-overall-trend')).not.toBeInTheDocument();
      expect(screen.queryByText(/since the previous board/)).not.toBeInTheDocument();
    });

    test('renders as before when the previous board has no health votes', async () => {
      useBoardContext.mockReturnValue({ ...defaultMockContext, previousBoardId: 'prev-board' });
      const pending = Promise.resolve(snapshotOf(null));
      get.mockReturnValue(pending);

      const { container } = render(<HealthCheckResults />);
      await pending;

      expect(get).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(/since the previous board/)).not.toBeInTheDocument();
      expect(container.querySelector('.health-check-bars.has-trend')).toBeNull();
    });
  });
});
