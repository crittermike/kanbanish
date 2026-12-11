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
});
