import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import UserCounter from './UserCounter';

// Mock the BoardContext
vi.mock('../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));

describe('UserCounter Component', () => {
  it('renders user count when board is loaded', () => {
    useBoardContext.mockReturnValue({
      activeUsers: 3,
      boardId: 'test-board-id'
    });

    render(<UserCounter />);

    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByTitle('3 users viewing this board')).toBeInTheDocument();
  });

  it('renders singular form for one user', () => {
    useBoardContext.mockReturnValue({
      activeUsers: 1,
      boardId: 'test-board-id'
    });

    render(<UserCounter />);

    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByTitle('1 user viewing this board')).toBeInTheDocument();
  });

  it('does not render when no board is loaded', () => {
    useBoardContext.mockReturnValue({
      activeUsers: 2,
      boardId: null
    });

    const { container } = render(<UserCounter />);

    expect(container.firstChild).toBeNull();
  });

  it('handles zero users', () => {
    useBoardContext.mockReturnValue({
      activeUsers: 0,
      boardId: 'test-board-id'
    });

    render(<UserCounter />);

    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByTitle('0 users viewing this board')).toBeInTheDocument();
  });

  describe('keyboard and screen reader access', () => {
    const presenceData = {
      u1: { uid: 'u1', displayName: 'Alice', color: '#f00' },
      u2: { uid: 'u2', displayName: 'Bob', color: '#0f0' }
    };

    const renderWithUsers = () => {
      useBoardContext.mockReturnValue({
        activeUsers: 2,
        boardId: 'test-board-id',
        presenceData
      });
      render(<UserCounter />);
      return screen.getByRole('button', { name: '2 users viewing this board' });
    };

    it('renders a focusable button with an accessible name and collapsed state', () => {
      const button = renderWithUsers();

      expect(button).toHaveAttribute('type', 'button');
      expect(button).toHaveAttribute('aria-expanded', 'false');
      button.focus();
      expect(button).toHaveFocus();
    });

    it('opens the user list when activated and reflects it in aria-expanded', () => {
      const button = renderWithUsers();

      fireEvent.click(button);

      expect(button).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByText('Alice')).toBeInTheDocument();
      expect(screen.getByText('Bob')).toBeInTheDocument();
      expect(button.getAttribute('aria-controls')).toBe(
        document.querySelector('.user-counter-popover').id
      );
    });

    it('closes on Escape and returns focus to the counter', () => {
      const button = renderWithUsers();
      fireEvent.click(button);
      screen.getByText('Alice').focus();

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(screen.queryByText('Alice')).not.toBeInTheDocument();
      expect(button).toHaveAttribute('aria-expanded', 'false');
      expect(button).toHaveFocus();
    });

    it('still closes on an outside click', () => {
      const button = renderWithUsers();
      fireEvent.click(button);

      fireEvent.mouseDown(document.body);

      expect(screen.queryByText('Alice')).not.toBeInTheDocument();
      expect(button).toHaveAttribute('aria-expanded', 'false');
    });

    it('does not close when clicking inside the popover', () => {
      const button = renderWithUsers();
      fireEvent.click(button);

      fireEvent.mouseDown(screen.getByText('Alice'));
      fireEvent.click(screen.getByText('Alice'));

      expect(screen.getByText('Alice')).toBeInTheDocument();
    });
  });
  describe('Vote step progress', () => {
    const presenceData = {
      u1: { uid: 'u1', displayName: 'Alice' },
      u2: { uid: 'u2', displayName: 'Bob' }
    };

    const renderOpen = (overrides = {}) => {
      const votes = { u1: 3, u2: 1, gone: 3, ...overrides.votes };
      useBoardContext.mockReturnValue({
        activeUsers: 2,
        boardId: 'test-board-id',
        presenceData,
        retrospectiveMode: true,
        workflowPhase: 'INTERACTIONS',
        votingEnabled: true,
        votesPerUser: 3,
        getUserVoteCount: uid => votes[uid] || 0,
        ...overrides.context
      });
      const utils = render(<UserCounter />);
      fireEvent.click(screen.getByRole('button', { name: '2 users viewing this board' }));
      return utils;
    };

    it('counts present people who used all their votes, ignoring absent voters', () => {
      renderOpen();
      expect(screen.getByText('1 of 2 done voting')).toBeInTheDocument();
    });

    it('updates when the last person uses their final vote', () => {
      renderOpen({ votes: { u2: 3 } });
      expect(screen.getByText('2 of 2 done voting')).toBeInTheDocument();
    });

    it.each([
      ['outside the Vote step', { workflowPhase: 'GROUPING' }],
      ['when the steps are not running', { retrospectiveMode: false }],
      ['when voting is disabled', { votingEnabled: false }],
      ['with unlimited votes', { votesPerUser: 0 }]
    ])('is not shown %s', (_label, context) => {
      renderOpen({ context });
      expect(screen.getByText('Alice')).toBeInTheDocument();
      expect(screen.queryByText(/done voting/)).not.toBeInTheDocument();
    });
  });
});
