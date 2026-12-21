import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import CardTagPicker from './CardTagPicker';

const renderPicker = (props = {}) => {
  const handlers = {
    onTagAdd: vi.fn(),
    onTagRemove: vi.fn(),
    onClose: vi.fn()
  };
  render(
    <CardTagPicker
      position={{ top: 0, left: 0 }}
      currentTags={[]}
      boardTags={[]}
      {...handlers}
      {...props}
    />
  );
  return { ...handlers, input: screen.getByRole('textbox', { name: 'Add a tag' }) };
};

describe('CardTagPicker', () => {
  it('adds the trimmed tag on Enter and clears the input', () => {
    const { onTagAdd, input } = renderPicker();
    fireEvent.change(input, { target: { value: '  bug  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onTagAdd).toHaveBeenCalledWith('bug');
    expect(input).toHaveValue('');
  });

  it.each([
    ['isComposing', { isComposing: true }],
    ['keyCode 229', { keyCode: 229 }]
  ])('does not add a tag on an IME composition Enter (%s)', (_label, composition) => {
    const { onTagAdd, input } = renderPicker();
    fireEvent.change(input, { target: { value: 'かんじ' } });
    fireEvent.keyDown(input, { key: 'Enter', ...composition });
    expect(onTagAdd).not.toHaveBeenCalled();
    expect(input).toHaveValue('かんじ');
  });

  it('ignores empty and whitespace-only input', () => {
    const { onTagAdd, input } = renderPicker();
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onTagAdd).not.toHaveBeenCalled();
  });

  it('ignores a tag the card already has', () => {
    const { onTagAdd, input } = renderPicker({ currentTags: ['bug'] });
    fireEvent.change(input, { target: { value: 'bug' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onTagAdd).not.toHaveBeenCalled();
    expect(input).toHaveValue('bug');
  });

  it('reuses the board label spelling when the typed tag matches ignoring case', () => {
    const { onTagAdd, input } = renderPicker({ boardTags: ['Bug'] });
    fireEvent.change(input, { target: { value: ' bug ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onTagAdd).toHaveBeenCalledWith('Bug');
  });

  it('ignores a tag the card already has under a different case', () => {
    const { onTagAdd, input } = renderPicker({ currentTags: ['Bug'], boardTags: ['Bug'] });
    fireEvent.change(input, { target: { value: 'BUG' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onTagAdd).not.toHaveBeenCalled();
  });

  it('caps typed tags at 20 characters', () => {
    const { onTagAdd, input } = renderPicker();
    fireEvent.change(input, { target: { value: 'a'.repeat(25) } });
    expect(input).toHaveValue('a'.repeat(20));
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onTagAdd).toHaveBeenCalledWith('a'.repeat(20));
  });

  it.each([
    ['isComposing', { isComposing: true }],
    ['keyCode 229', { keyCode: 229 }]
  ])('stays open on an IME composition Escape (%s)', (_label, composition) => {
    const { onClose, input } = renderPicker();
    fireEvent.change(input, { target: { value: 'かんじ' } });
    fireEvent.keyDown(input, { key: 'Escape', ...composition });
    expect(onClose).not.toHaveBeenCalled();
    expect(input).toHaveValue('かんじ');
  });

  it('calls onClose on Escape without letting it reach the card modal, and refocuses the opener', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const documentKeyDown = vi.fn();
    document.addEventListener('keydown', documentKeyDown);
    try {
      const { onClose, input } = renderPicker();
      expect(input).toHaveFocus();
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(documentKeyDown).not.toHaveBeenCalled();
      expect(opener).toHaveFocus();
    } finally {
      document.removeEventListener('keydown', documentKeyDown);
      opener.remove();
    }
  });

  it('closes only the picker on Escape from a tag button and refocuses the Tags button', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    const modalKeyDown = vi.fn();
    document.addEventListener('keydown', modalKeyDown);
    try {
      const { onClose } = renderPicker({ boardTags: ['bug'], anchorRef: { current: opener } });
      const tagButton = screen.getByRole('button', { name: 'bug' });
      tagButton.focus();
      fireEvent.keyDown(tagButton, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(modalKeyDown).not.toHaveBeenCalled();
      expect(opener).toHaveFocus();
    } finally {
      document.removeEventListener('keydown', modalKeyDown);
      opener.remove();
    }
  });

  it('ignores an IME composition Escape from a tag button', () => {
    const { onClose } = renderPicker({ boardTags: ['bug'] });
    fireEvent.keyDown(screen.getByRole('button', { name: 'bug' }), { key: 'Escape', isComposing: true });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('marks applied tags with aria-pressed', () => {
    renderPicker({ currentTags: ['bug'], boardTags: ['bug', 'idea'] });
    expect(screen.getByRole('button', { name: 'bug' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'idea' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('toggles board tags based on whether the card has them', () => {
    const { onTagAdd, onTagRemove } = renderPicker({
      currentTags: ['bug'],
      boardTags: ['bug', 'idea']
    });
    fireEvent.click(screen.getByRole('button', { name: 'bug' }));
    expect(onTagRemove).toHaveBeenCalledWith('bug');
    fireEvent.click(screen.getByRole('button', { name: 'idea' }));
    expect(onTagAdd).toHaveBeenCalledWith('idea');
  });

  it('filters board tags case-insensitively by substring', () => {
    const { input } = renderPicker({ boardTags: ['Bug', 'Debugging', 'Idea'] });
    fireEvent.change(input, { target: { value: 'BUG' } });
    expect(screen.getByRole('button', { name: 'Bug' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Debugging' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Idea' })).not.toBeInTheDocument();
  });

  it('shows an empty hint when there are no board tags', () => {
    renderPicker();
    expect(screen.getByText('No existing tags. Type to create one!')).toBeInTheDocument();
  });

  it('closes on mousedown outside, but not inside the picker or its opener', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    const { onClose, input } = renderPicker({ anchorRef: { current: opener } });

    fireEvent.mouseDown(input);
    fireEvent.mouseDown(opener);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
    opener.remove();
  });

  it('opens then closes when its opener is clicked twice', () => {
    const Harness = () => {
      const [open, setOpen] = React.useState(false);
      const openerRef = React.useRef(null);
      const close = React.useCallback(() => setOpen(false), []);
      return (
        <>
          <button ref={openerRef} onClick={() => setOpen(!open)}>Labels</button>
          {open && (
            <CardTagPicker
              position={{ top: 0, left: 0 }}
              onTagAdd={() => {}}
              onTagRemove={() => {}}
              onClose={close}
              anchorRef={openerRef}
            />
          )}
        </>
      );
    };
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Labels' });
    const clickOpener = () => {
      fireEvent.mouseDown(opener);
      fireEvent.click(opener);
    };

    clickOpener();
    expect(screen.getByPlaceholderText('Add a tag...')).toBeInTheDocument();

    clickOpener();
    expect(screen.queryByPlaceholderText('Add a tag...')).not.toBeInTheDocument();
  });
});
