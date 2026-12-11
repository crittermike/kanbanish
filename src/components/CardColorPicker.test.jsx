import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import CardColorPicker from './CardColorPicker';

const COLOR_NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink', 'Gray'];

const renderPicker = (props = {}) => {
  const onColorSelect = vi.fn();
  const onClose = vi.fn();
  const utils = render(
    <CardColorPicker
      position={{ top: 10, left: 20 }}
      onColorSelect={onColorSelect}
      onClose={onClose}
      currentColor={null}
      {...props}
    />
  );
  return { ...utils, onColorSelect, onClose };
};

describe('CardColorPicker', () => {
  it('renders a "No color" button and 8 color buttons in document.body at the given position', () => {
    const { container } = renderPicker();
    const picker = document.body.querySelector('.card-color-picker');

    expect(picker).toBeInTheDocument();
    expect(container.contains(picker)).toBe(false);
    expect(picker.parentElement).toBe(document.body);
    expect(picker).toHaveStyle({ top: '10px', left: '20px' });
    expect(screen.getByRole('button', { name: 'No color' })).toBeInTheDocument();
    COLOR_NAMES.forEach(name => {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    });
    expect(screen.getAllByRole('button')).toHaveLength(9);
  });

  it('selects a color and then closes', () => {
    const { onColorSelect, onClose } = renderPicker();

    fireEvent.click(screen.getByRole('button', { name: 'Blue' }));

    expect(onColorSelect).toHaveBeenCalledWith('#58a6ff');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onColorSelect.mock.invocationCallOrder[0]).toBeLessThan(onClose.mock.invocationCallOrder[0]);
  });

  it('clears the color with "No color" and then closes', () => {
    const { onColorSelect, onClose } = renderPicker({ currentColor: '#f85149' });

    fireEvent.click(screen.getByRole('button', { name: 'No color' }));

    expect(onColorSelect).toHaveBeenCalledWith(null);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onColorSelect.mock.invocationCallOrder[0]).toBeLessThan(onClose.mock.invocationCallOrder[0]);
  });

  it('marks the current color as selected', () => {
    renderPicker({ currentColor: '#2ea043' });

    expect(screen.getByRole('button', { name: 'Green' })).toHaveClass('selected');
    expect(screen.getByRole('button', { name: 'No color' })).not.toHaveClass('selected');
    expect(screen.getByRole('button', { name: 'Red' })).not.toHaveClass('selected');
  });

  it('marks "No color" as selected when there is no current color', () => {
    renderPicker({ currentColor: '' });

    expect(screen.getByRole('button', { name: 'No color' })).toHaveClass('selected');
    COLOR_NAMES.forEach(name => {
      expect(screen.getByRole('button', { name })).not.toHaveClass('selected');
    });
  });

  it('exposes the current color with aria-pressed', () => {
    renderPicker({ currentColor: '#2ea043' });

    expect(screen.getByRole('button', { name: 'Green' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Red' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'No color' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('moves focus to the selected swatch when it opens', () => {
    renderPicker({ currentColor: '#58a6ff' });
    expect(screen.getByRole('button', { name: 'Blue' })).toHaveFocus();
  });

  it('moves focus to "No color" when it opens without a color', () => {
    renderPicker();
    expect(screen.getByRole('button', { name: 'No color' })).toHaveFocus();
  });

  it('keeps Tab and Shift+Tab cycling through the swatches', () => {
    const modalKeyDown = vi.fn();
    render(
      <div onKeyDown={modalKeyDown}>
        <CardColorPicker position={{ top: 0, left: 0 }} onColorSelect={vi.fn()} onClose={vi.fn()} currentColor="#6b7280" />
      </div>
    );
    const gray = screen.getByRole('button', { name: 'Gray' });
    expect(gray).toHaveFocus();

    fireEvent.keyDown(gray, { key: 'Tab' });
    expect(screen.getByRole('button', { name: 'No color' })).toHaveFocus();

    fireEvent.keyDown(document.activeElement, { key: 'Tab', shiftKey: true });
    expect(gray).toHaveFocus();
    fireEvent.keyDown(gray, { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('button', { name: 'Pink' })).toHaveFocus();

    fireEvent.keyDown(document.activeElement, { key: 'ArrowLeft' });
    expect(screen.getByRole('button', { name: 'Purple' })).toHaveFocus();
    expect(modalKeyDown).not.toHaveBeenCalled();
  });

  it.each([
    ['selecting a color', () => fireEvent.click(screen.getByRole('button', { name: 'Blue' }))],
    ['pressing Escape', () => fireEvent.keyDown(document.activeElement, { key: 'Escape' })]
  ])('returns focus to the opener after %s', (_label, act) => {
    const opener = document.createElement('button');
    opener.textContent = 'Color';
    document.body.appendChild(opener);
    try {
      opener.focus();
      const { onClose } = renderPicker();
      expect(opener).not.toHaveFocus();

      act();

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(opener).toHaveFocus();
    } finally {
      opener.remove();
    }
  });

  it('returns focus to the anchor even when it was not focused on open', () => {
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    try {
      renderPicker({ anchorRef: { current: anchor } });
      expect(anchor).not.toHaveFocus();

      fireEvent.click(screen.getByRole('button', { name: 'Blue' }));

      expect(anchor).toHaveFocus();
    } finally {
      anchor.remove();
    }
  });

  it('closes on a mousedown outside the picker', () => {
    const { onClose } = renderPicker();

    fireEvent.mouseDown(document.body);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close on a mousedown inside the picker', () => {
    const { onClose } = renderPicker();

    fireEvent.mouseDown(screen.getByRole('button', { name: 'Blue' }));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not close on a mousedown inside its opener', () => {
    const opener = document.createElement('button');
    const icon = document.createElement('span');
    opener.appendChild(icon);
    document.body.appendChild(opener);
    const { onClose } = renderPicker({ anchorRef: { current: opener } });

    fireEvent.mouseDown(icon);

    expect(onClose).not.toHaveBeenCalled();
    opener.remove();
  });

  it('opens then closes when its opener is clicked twice', () => {
    const Harness = () => {
      const [open, setOpen] = React.useState(false);
      const openerRef = React.useRef(null);
      const close = React.useCallback(() => setOpen(false), []);
      return (
        <>
          <button ref={openerRef} onClick={() => setOpen(!open)}>Color</button>
          {open && (
            <CardColorPicker
              position={{ top: 0, left: 0 }}
              onColorSelect={() => {}}
              onClose={close}
              anchorRef={openerRef}
            />
          )}
        </>
      );
    };
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Color' });
    const clickOpener = () => {
      fireEvent.mouseDown(opener);
      fireEvent.click(opener);
    };

    clickOpener();
    expect(screen.getByRole('button', { name: 'No color' })).toBeInTheDocument();

    clickOpener();
    expect(screen.queryByRole('button', { name: 'No color' })).not.toBeInTheDocument();
  });

  it('closes on Escape from the focused opener without letting the card modal see it', () => {
    const modalKeyDown = vi.fn();
    const documentKeyDown = vi.fn();
    document.addEventListener('keydown', documentKeyDown);
    try {
      const onClose = vi.fn();
      render(
        <div onKeyDown={modalKeyDown}>
          <button className="color-action">Color</button>
          <CardColorPicker position={{ top: 0, left: 0 }} onColorSelect={vi.fn()} onClose={onClose} />
        </div>
      );
      const opener = screen.getByRole('button', { name: 'Color' });
      opener.focus();

      fireEvent.keyDown(opener, { key: 'Escape' });

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(modalKeyDown).not.toHaveBeenCalled();
      expect(documentKeyDown).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', documentKeyDown);
    }
  });

  it.each([
    ['isComposing', { isComposing: true }],
    ['keyCode 229', { keyCode: 229 }]
  ])('ignores Escape during IME composition (%s)', (_label, composition) => {
    const { onClose } = renderPicker();
    fireEvent.keyDown(document.body, { key: 'Escape', ...composition });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('ignores other keys', () => {
    const { onClose } = renderPicker();
    fireEvent.keyDown(document.body, { key: 'a' });
    expect(onClose).not.toHaveBeenCalled();
  });
});
