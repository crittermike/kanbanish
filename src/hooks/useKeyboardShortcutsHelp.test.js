import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useKeyboardShortcutsHelp } from './useKeyboardShortcutsHelp';

const pressQuestionMark = (target = document.body, options = {}) => {
  const event = new KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true, ...options });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
};

const attach = element => {
  document.body.appendChild(element);
  return element;
};

describe('useKeyboardShortcutsHelp', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('opens on ? pressed on the document and prevents the default', () => {
    const { result } = renderHook(() => useKeyboardShortcutsHelp());
    expect(result.current.isOpen).toBe(false);

    const event = pressQuestionMark();

    expect(result.current.isOpen).toBe(true);
    expect(event.defaultPrevented).toBe(true);
  });

  it('ignores other keys', () => {
    const { result } = renderHook(() => useKeyboardShortcutsHelp());
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));
    });
    expect(result.current.isOpen).toBe(false);
  });

  it.each([
    ['Ctrl', { ctrlKey: true }],
    ['⌘', { metaKey: true }],
    ['Alt', { altKey: true }]
  ])('ignores ? with %s held', (_name, modifiers) => {
    const { result } = renderHook(() => useKeyboardShortcutsHelp());
    const event = pressQuestionMark(document.body, modifiers);
    expect(result.current.isOpen).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it.each(['input', 'textarea', 'select'])('ignores ? typed in a %s', tag => {
    const { result } = renderHook(() => useKeyboardShortcutsHelp());
    const event = pressQuestionMark(attach(document.createElement(tag)));
    expect(result.current.isOpen).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it('ignores ? typed in a contenteditable element', () => {
    const { result } = renderHook(() => useKeyboardShortcutsHelp());
    const editable = attach(document.createElement('div'));
    editable.setAttribute('contenteditable', 'true');
    // jsdom does not implement isContentEditable.
    Object.defineProperty(editable, 'isContentEditable', { value: true });

    pressQuestionMark(editable);

    expect(result.current.isOpen).toBe(false);
  });

  it('ignores ? pressed inside an open menu', () => {
    const { result } = renderHook(() => useKeyboardShortcutsHelp());
    const menu = attach(document.createElement('div'));
    menu.setAttribute('role', 'menu');
    const item = document.createElement('button');
    menu.appendChild(item);

    pressQuestionMark(item);

    expect(result.current.isOpen).toBe(false);
  });

  it('ignores ? while another modal dialog is open', () => {
    const { result } = renderHook(() => useKeyboardShortcutsHelp());
    const dialog = attach(document.createElement('div'));
    dialog.setAttribute('aria-modal', 'true');

    pressQuestionMark();

    expect(result.current.isOpen).toBe(false);
  });

  it('ignores an event that was already prevented', () => {
    const { result } = renderHook(() => useKeyboardShortcutsHelp());
    const target = attach(document.createElement('div'));
    target.addEventListener('keydown', e => e.preventDefault());

    pressQuestionMark(target);

    expect(result.current.isOpen).toBe(false);
  });

  it('open() and close() update isOpen', () => {
    const { result } = renderHook(() => useKeyboardShortcutsHelp());

    act(() => result.current.open());
    expect(result.current.isOpen).toBe(true);

    act(() => result.current.close());
    expect(result.current.isOpen).toBe(false);
  });

  it('removes the keydown listener on unmount', () => {
    const removeSpy = vi.spyOn(document, 'removeEventListener');
    const { unmount } = renderHook(() => useKeyboardShortcutsHelp());

    unmount();

    expect(removeSpy).toHaveBeenCalledWith('keydown', expect.any(Function));
    const event = pressQuestionMark();
    expect(event.defaultPrevented).toBe(false);
    removeSpy.mockRestore();
  });
});
