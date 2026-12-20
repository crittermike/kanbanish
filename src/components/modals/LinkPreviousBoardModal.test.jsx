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

  test('uses the singular for a board with one card', () => {
    renderModal();
    expect(screen.getByText('1 card')).toBeInTheDocument();
    expect(screen.getByText('5 cards')).toBeInTheDocument();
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

  test('pressing Enter in the input links the pasted board', async () => {
    onLink.mockResolvedValue(true);
    renderModal();
    fireEvent.change(input(), { target: { value: 'https://www.kanbanish.com/?board=abc' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(onLink).toHaveBeenCalledTimes(1);
    expect(onLink).toHaveBeenCalledWith('abc');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  test('Enter during IME composition does not link', () => {
    renderModal();
    fireEvent.change(input(), { target: { value: 'abc' } });
    fireEvent.keyDown(input(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input(), { key: 'Enter', keyCode: 229 });
    expect(onLink).not.toHaveBeenCalled();
  });

  test('Enter with nothing entered or selected shows the validation notification', () => {
    renderModal();
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(showNotification).toHaveBeenCalledWith('Enter a board link or pick a recent board');
    expect(onLink).not.toHaveBeenCalled();
  });

  test('Enter does nothing while a link is already being submitted', async () => {
    let resolveLink;
    onLink.mockReturnValue(new Promise(resolve => { resolveLink = resolve; }));
    renderModal();
    fireEvent.change(input(), { target: { value: 'abc' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(screen.getByRole('button', { name: /Link board/ })).toBeDisabled());
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(onLink).toHaveBeenCalledTimes(1);
    resolveLink(true);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  test.each([
    ['Cancel', () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['×', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
    ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['an outside click', () => fireEvent.click(screen.getByRole('presentation'))]
  ])('reopens empty after closing with %s', (_name, close) => {
    const closeModal = vi.fn();
    const { rerender } = renderModal({ onClose: closeModal });
    fireEvent.change(input(), { target: { value: 'abc' } });
    close();
    expect(closeModal).toHaveBeenCalledTimes(1);

    rerender(<LinkPreviousBoardModal isOpen={false} onClose={closeModal} currentBoardId="current" onLink={onLink} />);
    rerender(<LinkPreviousBoardModal isOpen={true} onClose={closeModal} currentBoardId="current" onLink={onLink} />);
    expect(input()).toHaveValue('');
  });

  test('reopens with no recent board selected after a successful link', async () => {
    onLink.mockResolvedValue(true);
    const { rerender } = renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Older Board/ }));
    clickLink();
    await waitFor(() => expect(onClose).toHaveBeenCalled());

    rerender(<LinkPreviousBoardModal isOpen={false} onClose={onClose} currentBoardId="current" onLink={onLink} />);
    rerender(<LinkPreviousBoardModal isOpen={true} onClose={onClose} currentBoardId="current" onLink={onLink} />);
    expect(screen.getByRole('button', { name: /Older Board/ })).toHaveAttribute('aria-pressed', 'false');
    expect(input()).toHaveValue('');
  });

  test('×, Escape and outside clicks do not close the dialog while a link is saving', async () => {
    let resolveLink;
    onLink.mockReturnValue(new Promise(resolve => { resolveLink = resolve; }));
    renderModal();
    fireEvent.change(input(), { target: { value: 'abc' } });
    clickLink();
    await waitFor(() => expect(screen.getByRole('button', { name: /Link board/ })).toBeDisabled());

    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('presentation'));
    expect(onClose).not.toHaveBeenCalled();

    resolveLink(false);
    await waitFor(() =>
      expect(showNotification).toHaveBeenCalledWith(expect.stringContaining("Couldn't link that board"))
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
