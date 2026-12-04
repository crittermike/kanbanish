import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi, describe, test, expect, beforeEach } from 'vitest';
import LinkPreviousBoardModal from './LinkPreviousBoardModal';

const showNotification = vi.fn();
let recentBoards = [];

vi.mock('../../context/NotificationContext', () => ({
  useNotification: () => ({ showNotification })
}));

vi.mock('../../hooks/useRecentBoards', () => ({
  useRecentBoards: () => ({ recentBoards })
}));

describe('LinkPreviousBoardModal', () => {
  const onClose = vi.fn();
  const onLink = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    recentBoards = [
      { id: 'current', title: 'Current Board', cardCount: 3 },
      { id: 'older', title: 'Older Board', cardCount: 5 },
      { id: 'oldest', title: 'Oldest Board', cardCount: 1 }
    ];
  });

  const renderModal = (props = {}) =>
    render(
      <LinkPreviousBoardModal
        isOpen={true}
        onClose={onClose}
        currentBoardId="current"
        onLink={onLink}
        {...props}
      />
    );

  const input = () => screen.getByLabelText('Paste a board link or ID');
  const clickLink = () => fireEvent.click(screen.getByRole('button', { name: /Link board/ }));

  test('renders nothing when closed', () => {
    renderModal({ isOpen: false });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('recent board list excludes the current board', () => {
    renderModal();
    expect(screen.getByRole('button', { name: /Older Board/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Oldest Board/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Current Board/ })).not.toBeInTheDocument();
  });

  test('shows a notification when nothing is entered or selected', () => {
    renderModal();
    clickLink();
    expect(showNotification).toHaveBeenCalledWith('Enter a board link or pick a recent board');
    expect(onLink).not.toHaveBeenCalled();
  });

  test('refuses to link a board to itself', () => {
    renderModal();
    fireEvent.change(input(), { target: { value: 'current' } });
    clickLink();
    expect(showNotification).toHaveBeenCalledWith("A board can't be linked to itself");
    expect(onLink).not.toHaveBeenCalled();
  });

  test('links the board from a pasted URL and closes on success', async () => {
    onLink.mockResolvedValue(true);
    renderModal();
    fireEvent.change(input(), { target: { value: 'https://www.kanbanish.com/?board=abc' } });
    clickLink();
    expect(onLink).toHaveBeenCalledWith('abc');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(showNotification).not.toHaveBeenCalled();
  });

  test('shows the loop/missing-board notification when linking fails', async () => {
    onLink.mockResolvedValue(false);
    renderModal();
    fireEvent.change(input(), { target: { value: 'abc' } });
    clickLink();
    await waitFor(() =>
      expect(showNotification).toHaveBeenCalledWith(expect.stringContaining("Couldn't link that board"))
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  test('shows an error notification when linking throws', async () => {
    onLink.mockRejectedValue(new Error('boom'));
    renderModal();
    fireEvent.change(input(), { target: { value: 'abc' } });
    clickLink();
    await waitFor(() =>
      expect(showNotification).toHaveBeenCalledWith('Something went wrong linking the board')
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  test('typing in the input clears a selected recent board', () => {
    renderModal();
    const recent = screen.getByRole('button', { name: /Older Board/ });
    fireEvent.click(recent);
    expect(recent).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(input(), { target: { value: 'x' } });
    expect(recent).toHaveAttribute('aria-pressed', 'false');
  });
});
