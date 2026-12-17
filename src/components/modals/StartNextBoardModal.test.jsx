import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, test, vi } from 'vitest';
import BoardActionsMenu from '../BoardActionsMenu';
import StartNextBoardModal from './StartNextBoardModal';

const columns = {
  b_actions: { title: 'Action Items', cards: {} },
  a_went: { title: 'Went well', cards: {} }
};

const Harness = ({ onStart }) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <BoardActionsMenu
        onSortChange={() => {}}
        onToggleDarkMode={() => {}}
        onStartNextBoard={() => setIsOpen(true)}
      />
      <StartNextBoardModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        columns={columns}
        onStart={onStart}
      />
    </>
  );
};

const openFromMenu = () => {
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Board actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Start next board' }));
    act(() => vi.runAllTimers());
  } finally {
    vi.useRealTimers();
  }
  return screen.getByRole('dialog', { name: 'Start next board' });
};

describe('StartNextBoardModal', () => {
  test('lists one unchecked box per column, in column order', () => {
    render(<Harness onStart={vi.fn()} />);
    openFromMenu();
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes.map(box => box.labels[0].textContent)).toEqual([
      'Copy cards from Went well',
      'Copy cards from Action Items'
    ]);
    boxes.forEach(box => expect(box).not.toBeChecked());
  });

  test('Start with nothing checked copies no columns', async () => {
    const onStart = vi.fn().mockResolvedValue(true);
    render(<Harness onStart={onStart} />);
    openFromMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(onStart).toHaveBeenCalledWith([]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  test('Start passes the checked columns', async () => {
    const onStart = vi.fn().mockResolvedValue(true);
    render(<Harness onStart={onStart} />);
    openFromMenu();
    fireEvent.click(screen.getByLabelText('Copy cards from Action Items'));
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(onStart).toHaveBeenCalledWith(['b_actions']);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  test('stays open when the board was not started', async () => {
    const onStart = vi.fn().mockResolvedValue(false);
    render(<Harness onStart={onStart} />);
    openFromMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start' })).toBeEnabled());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  test('cannot be dismissed while Start is pending', async () => {
    let finish;
    const onStart = vi.fn(() => new Promise(resolve => { finish = resolve; }));
    render(<Harness onStart={onStart} />);
    openFromMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('dialog').parentElement);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(onStart).toHaveBeenCalledTimes(1);
    await act(async () => finish(false));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('Cancel starts nothing and returns focus to the menu button', () => {
    const onStart = vi.fn();
    render(<Harness onStart={onStart} />);
    openFromMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onStart).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Board actions' })).toHaveFocus();
  });

  test('Escape closes, except during IME composition', () => {
    render(<Harness onStart={vi.fn()} />);
    openFromMenu();
    fireEvent.keyDown(document, { key: 'Escape', isComposing: true });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Board actions' })).toHaveFocus();
  });

  test('traps focus inside the dialog', () => {
    render(<Harness onStart={vi.fn()} />);
    const dialog = openFromMenu();
    const close = screen.getByRole('button', { name: 'Close' });
    expect(close).toHaveFocus();
    const start = screen.getByRole('button', { name: 'Start' });
    start.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(close).toHaveFocus();
    expect(dialog).toContainElement(document.activeElement);
  });
});
