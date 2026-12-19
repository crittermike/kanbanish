import { render, screen, fireEvent, within } from '@testing-library/react';
import { vi } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import HealthCheckVoting from './HealthCheckVoting';

vi.mock('./HealthCheckResults', () => ({ default: () => <div data-testid="health-check-results" /> }));

// Mock the BoardContext
vi.mock('../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));

describe('HealthCheckVoting Component', () => {
  const mockSubmitHealthCheckVote = vi.fn();

  const HEALTH_CHECK_QUESTIONS = [
    { id: 'teamwork', label: 'Teamwork', description: 'How well is the team collaborating?' },
    { id: 'fun', label: 'Fun', description: 'How much fun are we having at work?' }
  ];

  const defaultMockContext = {
    userHealthCheckVotes: {},
    submitHealthCheckVote: mockSubmitHealthCheckVote,
    HEALTH_CHECK_QUESTIONS,
    activeUsers: 5,
    healthCheckVotes: {},
    presenceData: {}
  };

  const presentUsers = (...uids) => Object.fromEntries(uids.map(uid => [uid, { uid }]));

  beforeEach(() => {
    vi.clearAllMocks();
    useBoardContext.mockReturnValue(defaultMockContext);
  });

  test('renders all health check questions with labels and descriptions', () => {
    render(<HealthCheckVoting />);

    expect(screen.getByText('Teamwork')).toBeInTheDocument();
    expect(screen.getByText('How well is the team collaborating?')).toBeInTheDocument();
    expect(screen.getByText('Fun')).toBeInTheDocument();
    expect(screen.getByText('How much fun are we having at work?')).toBeInTheDocument();
  });

  test('calls submitHealthCheckVote with correct questionId and rating when clicking a rating button', () => {
    render(<HealthCheckVoting />);

    const teamworkQuestion = screen.getByTestId('health-check-question-teamwork');
    const ratingButtons = teamworkQuestion.querySelectorAll('.rating-button');
    
    // Click the 4th rating button
    fireEvent.click(ratingButtons[3]);

    expect(mockSubmitHealthCheckVote).toHaveBeenCalledWith('teamwork', 4);
  });

  test('gives each rating button an accessible name with its meaning', () => {
    render(<HealthCheckVoting />);

    const teamworkGroup = screen.getByRole('group', { name: 'Teamwork' });
    const terrible = within(teamworkGroup).getByRole('button', { name: '1 out of 5: Terrible' });
    const great = within(teamworkGroup).getByRole('button', { name: '5 out of 5: Great' });
    expect(within(screen.getByRole('group', { name: 'Fun' })).getByRole('button', { name: '3 out of 5: Okay' })).toBeInTheDocument();

    fireEvent.click(terrible);
    expect(mockSubmitHealthCheckVote).toHaveBeenCalledWith('teamwork', 1);
    fireEvent.click(great);
    expect(mockSubmitHealthCheckVote).toHaveBeenCalledWith('teamwork', 5);
  });

  test('shows how many people have voted', () => {
    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      activeUsers: 8,
      presenceData: presentUsers('user1', 'user2', 'user3', 'user4', 'user5', 'user6', 'user7', 'user8'),
      healthCheckVotes: {
        teamwork: { user1: 4, user2: 3 },
        fun: { user1: 5 }
      }
    });

    render(<HealthCheckVoting />);

    expect(screen.getByTestId('health-check-participation')).toHaveTextContent('2 of 8 voted');
  });

  test('toggles between your answers and the live results', () => {
    render(<HealthCheckVoting />);
    fireEvent.click(screen.getByRole('button', { name: 'See results' }));
    expect(screen.getByTestId('health-check-results')).toBeInTheDocument();
    expect(screen.queryByText('Teamwork')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Your answers' }));
    expect(screen.getByText('Teamwork')).toBeInTheDocument();
  });

  test('allows voting on multiple questions', () => {
    render(<HealthCheckVoting />);

    const teamworkQuestion = screen.getByTestId('health-check-question-teamwork');
    const funQuestion = screen.getByTestId('health-check-question-fun');
    
    const teamworkButtons = teamworkQuestion.querySelectorAll('.rating-button');
    const funButtons = funQuestion.querySelectorAll('.rating-button');
    
    fireEvent.click(teamworkButtons[4]); // Vote 5 on teamwork
    fireEvent.click(funButtons[2]); // Vote 3 on fun

    expect(mockSubmitHealthCheckVote).toHaveBeenCalledWith('teamwork', 5);
    expect(mockSubmitHealthCheckVote).toHaveBeenCalledWith('fun', 3);
  });

  test('allows changing vote on a question', () => {
    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      userHealthCheckVotes: {
        teamwork: 3
      }
    });

    render(<HealthCheckVoting />);

    const teamworkQuestion = screen.getByTestId('health-check-question-teamwork');
    const ratingButtons = teamworkQuestion.querySelectorAll('.rating-button');
    
    // Change vote from 3 to 5
    fireEvent.click(ratingButtons[4]);

    expect(mockSubmitHealthCheckVote).toHaveBeenCalledWith('teamwork', 5);
  });

  test('displays rating labels as tooltips', () => {
    render(<HealthCheckVoting />);

    const teamworkQuestion = screen.getByTestId('health-check-question-teamwork');
    const ratingButtons = teamworkQuestion.querySelectorAll('.rating-button');
    
    // Check that rating buttons have tooltip data attributes
    expect(ratingButtons[0]).toHaveAttribute('data-tooltip', 'Terrible');
    expect(ratingButtons[4]).toHaveAttribute('data-tooltip', 'Great');
  });

  test('highlights active buttons when question has been answered', () => {
    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      userHealthCheckVotes: {
        teamwork: 4
      }
    });

    render(<HealthCheckVoting />);

    const teamworkQuestion = screen.getByTestId('health-check-question-teamwork');
    const ratingButtons = teamworkQuestion.querySelectorAll('.rating-button');
    
    // Buttons 1-4 should be active, button 5 should not
    expect(ratingButtons[0]).toHaveClass('active');
    expect(ratingButtons[3]).toHaveClass('active');
    expect(ratingButtons[4]).not.toHaveClass('active');
  });

  test('shows zero voted when no users have voted', () => {
    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      activeUsers: 5,
      healthCheckVotes: {}
    });

    render(<HealthCheckVoting />);

    expect(screen.getByTestId('health-check-participation')).toHaveTextContent('0 of 5 voted');
  });

  test('shows all voted when every active user has voted', () => {
    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      activeUsers: 3,
      presenceData: presentUsers('user1', 'user2', 'user3'),
      healthCheckVotes: {
        teamwork: { user1: 4, user2: 3, user3: 5 },
        fun: { user1: 5, user2: 4, user3: 3 }
      }
    });

    render(<HealthCheckVoting />);

    expect(screen.getByTestId('health-check-participation')).toHaveTextContent('3 of 3 voted');
  });

  test('ignores answers from people who left the board', () => {
    useBoardContext.mockReturnValue({
      ...defaultMockContext,
      activeUsers: 3,
      presenceData: presentUsers('user1', 'user2', 'user3'),
      healthCheckVotes: {
        teamwork: { user1: 4, user2: 3, user3: 5, gone: 2 },
        fun: { gone: 1 }
      }
    });

    render(<HealthCheckVoting />);

    expect(screen.getByTestId('health-check-participation')).toHaveTextContent('3 of 3 voted');
  });

  test('does not show a results toggle', () => {
    render(<HealthCheckVoting />);
    expect(screen.queryByRole('button', { name: /view results/i })).not.toBeInTheDocument();
  });
});
