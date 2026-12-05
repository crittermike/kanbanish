import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import BoardHeader from './BoardHeader';

vi.mock('../context/BoardContext', () => ({
  DEFAULT_BOARD_TITLE: 'Untitled Board'
}));

vi.mock('./UserCounter', () => ({
  default: () => <div data-testid="user-counter" />
}));

const renderHeader = (props = {}) => {
  const handlers = {
    handleBoardTitleChange: vi.fn(),
    handleBoardTitleBlur: vi.fn()
  };
  render(<BoardHeader boardTitle="Sprint 42" {...handlers} {...props} />);
  return handlers;
};

describe('BoardHeader', () => {
  describe('board title input', () => {
    test('shows the board title with the default title as placeholder', () => {
      renderHeader();

      const input = screen.getByRole('textbox', { name: 'Board title' });
      expect(input).toHaveValue('Sprint 42');
      expect(input).toHaveAttribute('placeholder', 'Untitled Board');
    });

    test('calls the change and blur handlers', () => {
      const { handleBoardTitleChange, handleBoardTitleBlur } = renderHeader();
      const input = screen.getByRole('textbox', { name: 'Board title' });

      fireEvent.change(input, { target: { value: 'Sprint 43' } });
      expect(handleBoardTitleChange).toHaveBeenCalledTimes(1);
      expect(handleBoardTitleBlur).not.toHaveBeenCalled();

      fireEvent.blur(input);
      expect(handleBoardTitleBlur).toHaveBeenCalledTimes(1);
    });
  });

  describe('series pager', () => {
    test('is not rendered without onNavigateToBoard', () => {
      renderHeader({ previousBoardId: 'prev-board', nextBoardId: 'next-board' });

      expect(screen.queryByRole('group', { name: 'Board series navigation' })).not.toBeInTheDocument();
    });

    test('is rendered when onNavigateToBoard is passed', () => {
      const onNavigateToBoard = vi.fn();
      renderHeader({ previousBoardId: 'prev-board', onNavigateToBoard });

      expect(screen.getByRole('group', { name: 'Board series navigation' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Previous board in series' }));
      expect(onNavigateToBoard).toHaveBeenCalledWith('prev-board');
    });
  });

  describe('more options toggle', () => {
    test('toggles aria-expanded on each click', () => {
      renderHeader();
      const toggle = screen.getByRole('button', { name: 'More options' });

      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
    });
  });
});
