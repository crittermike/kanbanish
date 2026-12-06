import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import BoardActionsMenu from './BoardActionsMenu';

const renderMenu = (props = {}) => {
  const handlers = {
    onSortChange: vi.fn(),
    onShare: vi.fn(),
    onExportBoard: vi.fn(),
    onStartNextBoard: vi.fn(),
    onOpenLinkPrevious: vi.fn(),
    onUnlinkSeries: vi.fn(),
    onToggleDarkMode: vi.fn(),
    onOpenShortcuts: vi.fn(),
  };
  render(<BoardActionsMenu showSort sortByVotes={false} inSeries={false} darkMode={false} {...handlers} {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Board actions' }));
  return handlers;
};

describe('BoardActionsMenu', () => {
  test('"Remove from series" is hidden when not in a series', () => {
    renderMenu();
    expect(screen.queryByRole('menuitem', { name: 'Remove from series' })).not.toBeInTheDocument();
  });

  test('"Remove from series" calls onUnlinkSeries and closes the menu', () => {
    const handlers = renderMenu({ inSeries: true });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove from series' }));
    expect(handlers.onUnlinkSeries).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  test.each([false, true])('Dark mode reflects darkMode=%s, toggles it and keeps the menu open', (darkMode) => {
    const handlers = renderMenu({ darkMode });
    const toggle = screen.getByRole('menuitemcheckbox', { name: 'Dark mode' });
    expect(toggle).toHaveAttribute('aria-checked', String(darkMode));

    fireEvent.click(toggle);
    expect(handlers.onToggleDarkMode).toHaveBeenCalledWith(!darkMode);
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  test('clicking the already-selected sort option closes without calling onSortChange', () => {
    const handlers = renderMenu({ sortByVotes: true });
    const selected = screen.getByRole('menuitemradio', { name: 'Most votes' });
    expect(selected).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(selected);
    expect(handlers.onSortChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  test.each([
    ['Copy board link', 'onShare'],
    ['Export board', 'onExportBoard'],
    ['Start next board', 'onStartNextBoard'],
    ['Link to previous board', 'onOpenLinkPrevious'],
    ['Keyboard shortcuts', 'onOpenShortcuts'],
  ])('"%s" calls %s and closes the menu', (label, handler) => {
    const handlers = renderMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: label }));
    expect(handlers[handler]).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});
