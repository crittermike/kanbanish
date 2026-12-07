import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import DisplayNamePrompt from './DisplayNamePrompt';

vi.mock('../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));

vi.mock('../utils/avatarColors', async importOriginal => ({
  ...(await importOriginal()),
  generateRandomName: () => 'Happy Panda',
  getRandomColor: () => '#f87171'
}));

const updateDisplayName = vi.fn();
const updateUserColor = vi.fn();

const renderPrompt = (overrides = {}) => {
  useBoardContext.mockReturnValue({
    boardId: 'board-1',
    displayName: '',
    showDisplayNames: true,
    prefsLoaded: true,
    updateDisplayName,
    updateUserColor,
    ...overrides
  });
  return render(<DisplayNamePrompt />);
};

const nameInput = () => screen.getByLabelText('Display name');
const joinButton = () => screen.getByRole('button', { name: 'Join Board' });

describe('DisplayNamePrompt', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('opens when on a board with no display name, names shown and prefs loaded', () => {
    renderPrompt();

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(nameInput()).toHaveValue('Happy Panda');
  });

  it.each([
    ['there is no board', { boardId: null }],
    ['a display name is already set', { displayName: 'Alice' }],
    ['display names are hidden', { showDisplayNames: false }],
    ['preferences have not loaded', { prefsLoaded: false }]
  ])('stays closed when %s', (_label, overrides) => {
    renderPrompt(overrides);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('saves the trimmed name and selected color on Join Board, then closes', () => {
    renderPrompt();

    fireEvent.change(nameInput(), { target: { value: '  Bob  ' } });
    fireEvent.click(joinButton());

    expect(updateDisplayName).toHaveBeenCalledWith('Bob');
    expect(updateUserColor).toHaveBeenCalledWith('#f87171');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('disables Join Board and ignores Enter when the name is whitespace only', () => {
    renderPrompt();

    fireEvent.change(nameInput(), { target: { value: '   ' } });
    expect(joinButton()).toBeDisabled();

    fireEvent.keyDown(nameInput(), { key: 'Enter' });

    expect(updateDisplayName).not.toHaveBeenCalled();
    expect(updateUserColor).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it.each([
    ['isComposing', { isComposing: true }],
    ['keyCode 229', { keyCode: 229 }]
  ])('does not submit on an IME composition Enter (%s)', (_label, composition) => {
    renderPrompt();

    fireEvent.change(nameInput(), { target: { value: 'かんじ' } });
    fireEvent.keyDown(nameInput(), { key: 'Enter', ...composition });

    expect(updateDisplayName).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('marks the clicked color swatch as pressed and submits that color', () => {
    renderPrompt();

    const blue = screen.getByRole('button', { name: 'Select color #60a5fa' });
    expect(blue).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(blue);

    expect(blue).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Select color #f87171' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(joinButton());

    expect(updateUserColor).toHaveBeenCalledWith('#60a5fa');
  });

  it('submits the current values when Escape is pressed', () => {
    renderPrompt();

    fireEvent.change(nameInput(), { target: { value: 'Carol' } });
    fireEvent.keyDown(nameInput(), { key: 'Escape' });

    expect(updateDisplayName).toHaveBeenCalledWith('Carol');
    expect(updateUserColor).toHaveBeenCalledWith('#f87171');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('submits the current values when the overlay is clicked', () => {
    const { container } = renderPrompt();

    fireEvent.click(screen.getByRole('button', { name: 'Select color #34d399' }));
    fireEvent.click(container.querySelector('.modal-overlay'));

    expect(updateDisplayName).toHaveBeenCalledWith('Happy Panda');
    expect(updateUserColor).toHaveBeenCalledWith('#34d399');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not submit when clicking inside the dialog', () => {
    renderPrompt();

    fireEvent.click(screen.getByRole('dialog'));

    expect(updateDisplayName).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
