import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { isAddCardShortcutOn } from '../../hooks/useAddCardShortcut';
import { useKeyboardShortcutsHelp } from '../../hooks/useKeyboardShortcutsHelp';
import { isSearchShortcutOn } from '../../hooks/useSearchFilter';
import { isStepShortcutsOn } from '../../hooks/useStepShortcuts';
import BoardActionsMenu from '../BoardActionsMenu';
import KeyboardShortcutsModal from './KeyboardShortcutsModal';

const Harness = ({ withMenu = false }) => {
  const { isOpen, open, close } = useKeyboardShortcutsHelp();
  return (
    <>
      <button onClick={open}>Opener</button>
      {withMenu && (
        <BoardActionsMenu
          onSortChange={() => {}}
          onToggleDarkMode={() => {}}
          onOpenShortcuts={open}
        />
      )}
      <input aria-label="Card text" />
      <div contentEditable aria-label="Rich text" suppressContentEditableWarning />
      <KeyboardShortcutsModal isOpen={isOpen} onClose={close} />
    </>
  );
};

const pressQuestionMark = target => fireEvent.keyDown(target, { key: '?', shiftKey: true });

describe('KeyboardShortcutsModal', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('pressing ? on the board opens the dialog with every shortcut', () => {
    render(<Harness />);
    pressQuestionMark(document.body);

    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getAllByText('Search the board')).toHaveLength(2);
    expect(screen.getByText('/', { selector: 'dt kbd' })).toBeInTheDocument();
    [
      'Add a card', 'Toggle the filter panel', 'Undo',
      'Save', 'Cancel or close', 'Previous card', 'Next card',
      'First item (Discuss)', 'Last item (Discuss)',
    ].forEach(text => expect(screen.getByText(text)).toBeInTheDocument());
    expect(screen.getAllByText('Redo').length).toBeGreaterThan(0);
  });

  test.each(['Card text', 'Rich text'])('typing ? in %s does not open the dialog', label => {
    render(<Harness />);
    const field = screen.getByLabelText(label);
    if (label === 'Rich text') {
      Object.defineProperty(field, 'isContentEditable', { value: true });
    }
    pressQuestionMark(field);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('Esc closes the dialog and returns focus to the previously focused element', () => {
    vi.useFakeTimers();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Opener' });
    opener.focus();
    pressQuestionMark(opener);
    act(() => vi.runAllTimers());
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();

    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    vi.useRealTimers();
  });

  test('opening from Board actions returns focus to the menu button on close', () => {
    vi.useFakeTimers();
    render(<Harness withMenu />);
    const trigger = screen.getByRole('button', { name: 'Board actions' });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Keyboard shortcuts' }));
    act(() => vi.runAllTimers());
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();

    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    vi.useRealTimers();
  });

  test('? is ignored while a header menu is open', () => {
    vi.useFakeTimers();
    render(<Harness withMenu />);
    const trigger = screen.getByRole('button', { name: 'Board actions' });
    fireEvent.click(trigger);
    act(() => vi.runAllTimers());
    const item = screen.getAllByRole('menuitem')[0];
    item.focus();
    pressQuestionMark(item);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  test('the scrollable shortcut list is reachable by keyboard', () => {
    render(<KeyboardShortcutsModal isOpen onClose={() => {}} />);
    const list = screen.getByRole('region', { name: 'Shortcut list' });
    expect(list).toHaveAttribute('tabindex', '0');
    expect(list).toHaveClass('modal-body');
  });

  test('board shortcuts do not reach document or window listeners while open', () => {
    const documentListener = vi.fn();
    const windowListener = vi.fn();
    document.addEventListener('keydown', documentListener);
    window.addEventListener('keydown', windowListener);
    const onClose = vi.fn();
    render(<KeyboardShortcutsModal isOpen onClose={onClose} />);

    const close = screen.getByRole('button', { name: 'Close' });
    fireEvent.keyDown(close, { key: 'f', ctrlKey: true });
    fireEvent.keyDown(close, { key: 'z', metaKey: true });
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    fireEvent.keyDown(close, { key: 'Escape' });
    expect(documentListener).not.toHaveBeenCalled();
    expect(windowListener).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(close, { key: 'Tab' });
    expect(documentListener).toHaveBeenCalledTimes(1);

    document.removeEventListener('keydown', documentListener);
    window.removeEventListener('keydown', windowListener);
  });

  test('the close button and an overlay click close the dialog', () => {
    render(<Harness />);
    pressQuestionMark(document.body);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    pressQuestionMark(document.body);
    fireEvent.click(screen.getByRole('dialog').parentElement);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('the N shortcut can be turned off and the choice persists', () => {
    localStorage.clear();
    const { unmount } = render(<KeyboardShortcutsModal isOpen onClose={() => {}} />);
    const toggle = screen.getByRole('checkbox', { name: 'Use N to add a card' });
    expect(toggle).toBeChecked();

    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(isAddCardShortcutOn()).toBe(false);
    unmount();

    render(<KeyboardShortcutsModal isOpen onClose={() => {}} />);
    const reopened = screen.getByRole('checkbox', { name: 'Use N to add a card' });
    expect(reopened).not.toBeChecked();
    fireEvent.click(reopened);
    expect(isAddCardShortcutOn()).toBe(true);
  });

  test('lists the step shortcuts and they can be turned off', () => {
    localStorage.clear();
    render(<KeyboardShortcutsModal isOpen onClose={() => {}} />);
    expect(screen.getByText('Previous step')).toBeInTheDocument();
    expect(screen.getByText('Next step')).toBeInTheDocument();

    const toggle = screen.getByRole('checkbox', { name: 'Use [ and ] to change steps' });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(isStepShortcutsOn()).toBe(false);
    fireEvent.click(toggle);
    expect(isStepShortcutsOn()).toBe(true);
  });

  test('the / shortcut can be turned off and the choice persists', () => {
    localStorage.clear();
    const { unmount } = render(<KeyboardShortcutsModal isOpen onClose={() => {}} />);
    const toggle = screen.getByRole('checkbox', { name: 'Use / to search the board' });
    expect(toggle).toBeChecked();

    fireEvent.click(toggle);
    expect(isSearchShortcutOn()).toBe(false);
    expect(isAddCardShortcutOn()).toBe(true);
    unmount();

    render(<KeyboardShortcutsModal isOpen onClose={() => {}} />);
    const reopened = screen.getByRole('checkbox', { name: 'Use / to search the board' });
    expect(reopened).not.toBeChecked();
    fireEvent.click(reopened);
    expect(isSearchShortcutOn()).toBe(true);
  });

  test('turning the N shortcut off still works when localStorage cannot save', () => {
    localStorage.clear();
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    render(<KeyboardShortcutsModal isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Use N to add a card' }));
    expect(isAddCardShortcutOn()).toBe(false);

    setItem.mockRestore();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Use N to add a card' }));
    expect(isAddCardShortcutOn()).toBe(true);
  });

  test.each([
    ['MacIntel', '⌘'],
    ['Win32', 'Ctrl'],
  ])('uses the right modifier on %s', (platform, mod) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('');
    render(<KeyboardShortcutsModal isOpen onClose={() => {}} />);
    expect(screen.getAllByText(mod).length).toBeGreaterThan(0);
  });

  test.each([
    ['Win32', 2],
    ['MacIntel', 1],
  ])('Ctrl+Y redo row on %s', (platform, redoRows) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('');
    render(<KeyboardShortcutsModal isOpen onClose={() => {}} />);
    expect(screen.getAllByText('Redo')).toHaveLength(redoRows);
    const keys = screen.queryAllByText('Y', { selector: 'kbd' });
    expect(keys).toHaveLength(redoRows - 1);
  });
});
