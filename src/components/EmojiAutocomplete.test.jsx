import { act, render, screen, fireEvent } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeAll, describe, test, expect, vi } from 'vitest';
import useEmojiAutocomplete from '../hooks/useEmojiAutocomplete';
import { loadEmojiSearch } from '../utils/emojiSearch';
import EmojiAutocomplete from './EmojiAutocomplete';

const makeInputRef = () => ({
  current: {
    getBoundingClientRect: () => ({ top: 10, bottom: 30, left: 20, width: 200 })
  }
});

const suggestions = [
  { shortcode: 'smile', emoji: '😄' },
  { shortcode: 'smiley', emoji: '😃' },
  { shortcode: 'smirk', emoji: '😏' }
];

describe('EmojiAutocomplete', () => {
  test('renders nothing without suggestions, loading or error', () => {
    const { container } = render(
      <EmojiAutocomplete suggestions={[]} selectedIndex={0} onSelect={vi.fn()} inputRef={makeInputRef()} />
    );
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByTestId('emoji-autocomplete')).not.toBeInTheDocument();
  });

  test('renders nothing when the input ref is missing', () => {
    render(
      <EmojiAutocomplete suggestions={suggestions} selectedIndex={0} onSelect={vi.fn()} inputRef={{ current: null }} />
    );
    expect(screen.queryByTestId('emoji-autocomplete')).not.toBeInTheDocument();
  });

  test('renders a portaled listbox with one option per suggestion', () => {
    const { container } = render(
      <EmojiAutocomplete suggestions={suggestions} selectedIndex={0} onSelect={vi.fn()} inputRef={makeInputRef()} />
    );
    const listbox = screen.getByRole('listbox', { name: 'Emoji suggestions' });
    expect(container).not.toContainElement(listbox);
    expect(listbox.parentElement).toBe(document.body);

    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(3);
    suggestions.forEach(({ shortcode, emoji }, i) => {
      expect(options[i]).toHaveTextContent(emoji);
      expect(options[i]).toHaveTextContent(`:${shortcode}:`);
    });
  });

  test('marks only the option at selectedIndex as selected', () => {
    render(
      <EmojiAutocomplete suggestions={suggestions} selectedIndex={1} onSelect={vi.fn()} inputRef={makeInputRef()} />
    );
    const options = screen.getAllByRole('option');
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
    expect(options[1]).toHaveClass('selected');
    [options[0], options[2]].forEach(option => {
      expect(option).toHaveAttribute('aria-selected', 'false');
      expect(option).not.toHaveClass('selected');
    });
  });

  test('mouseDown on an option selects it and prevents default', () => {
    const onSelect = vi.fn();
    render(
      <EmojiAutocomplete suggestions={suggestions} selectedIndex={0} onSelect={onSelect} inputRef={makeInputRef()} />
    );
    const notPrevented = fireEvent.mouseDown(screen.getAllByRole('option')[2]);
    expect(onSelect).toHaveBeenCalledWith(2);
    expect(notPrevented).toBe(false);
  });

  test('shows a loading status when there are no suggestions', () => {
    render(
      <EmojiAutocomplete suggestions={[]} selectedIndex={0} onSelect={vi.fn()} inputRef={makeInputRef()} loading />
    );
    const status = screen.getByRole('status', { name: 'Emoji suggestions' });
    expect(status).toHaveTextContent('Loading emojis...');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  test('shows an error alert with a Reload button', () => {
    render(
      <EmojiAutocomplete suggestions={[]} selectedIndex={0} onSelect={vi.fn()} inputRef={makeInputRef()} error />
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Emoji search unavailable');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  describe('repositioning', () => {
    const makeMovableRef = () => {
      let rect = { top: 10, bottom: 30, left: 20, width: 200 };
      return {
        ref: { current: { getBoundingClientRect: () => rect } },
        move: next => { rect = next; }
      };
    };

    test('follows the input when an ancestor scrolls or the window resizes', () => {
      const { ref, move } = makeMovableRef();
      render(
        <EmojiAutocomplete suggestions={suggestions} selectedIndex={0} onSelect={vi.fn()} inputRef={ref} />
      );
      const popup = screen.getByTestId('emoji-autocomplete');
      expect(popup).toHaveStyle({ top: '34px', left: '20px' });

      move({ top: 100, bottom: 120, left: 50, width: 200 });
      const column = document.createElement('div');
      document.body.appendChild(column);
      act(() => { fireEvent.scroll(column); });
      expect(popup).toHaveStyle({ top: '124px', left: '50px' });
      column.remove();

      move({ top: 200, bottom: 220, left: 80, width: 200 });
      act(() => { window.dispatchEvent(new Event('resize')); });
      expect(popup).toHaveStyle({ top: '224px', left: '80px' });
    });

    test('adds listeners only while open and removes them on close and unmount', () => {
      const addSpy = vi.spyOn(window, 'addEventListener');
      const removeSpy = vi.spyOn(window, 'removeEventListener');
      const ref = makeInputRef();
      const tracked = spy => spy.mock.calls.filter(([type]) => type === 'scroll' || type === 'resize');

      const { rerender, unmount } = render(
        <EmojiAutocomplete suggestions={[]} selectedIndex={0} onSelect={vi.fn()} inputRef={ref} />
      );
      expect(tracked(addSpy)).toHaveLength(0);

      rerender(<EmojiAutocomplete suggestions={suggestions} selectedIndex={0} onSelect={vi.fn()} inputRef={ref} />);
      expect(tracked(addSpy)).toEqual([
        ['scroll', expect.any(Function), true],
        ['resize', expect.any(Function)]
      ]);

      rerender(<EmojiAutocomplete suggestions={[]} selectedIndex={0} onSelect={vi.fn()} inputRef={ref} />);
      expect(tracked(removeSpy)).toEqual([
        ['scroll', tracked(addSpy)[0][1], true],
        ['resize', tracked(addSpy)[1][1]]
      ]);

      rerender(<EmojiAutocomplete suggestions={suggestions} selectedIndex={0} onSelect={vi.fn()} inputRef={ref} />);
      unmount();
      expect(tracked(removeSpy)).toHaveLength(4);
      expect(tracked(addSpy)).toHaveLength(4);

      addSpy.mockRestore();
      removeSpy.mockRestore();
    });
  });
});

describe('EmojiAutocomplete with useEmojiAutocomplete', () => {
  beforeAll(() => loadEmojiSearch());

  const Harness = ({ multiline = false }) => {
    const [value, setValue] = useState('');
    const ref = useRef(null);
    const emojiAC = useEmojiAutocomplete(value, setValue, ref, { multiline });
    const Field = multiline ? 'textarea' : 'input';
    return (
      <>
        <Field
          ref={ref}
          {...emojiAC.inputAriaProps}
          aria-label="Text"
          value={value}
          onChange={e => {
            setValue(e.target.value);
            emojiAC.onChange();
          }}
          onKeyDown={emojiAC.onKeyDown}
        />
        <EmojiAutocomplete
          suggestions={emojiAC.suggestions}
          selectedIndex={emojiAC.selectedIndex}
          onSelect={emojiAC.onSelect}
          inputRef={ref}
          listboxId={emojiAC.listboxId}
          getOptionId={emojiAC.getOptionId}
          announcement={emojiAC.announcement}
        />
      </>
    );
  };

  test('makes a single-line input a combobox that controls the listbox and moves aria-activedescendant', async () => {
    render(<Harness />);
    const input = screen.getByRole('combobox', { name: 'Text' });
    expect(input).toHaveAttribute('aria-autocomplete', 'list');
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).not.toHaveAttribute('aria-activedescendant');

    fireEvent.change(input, { target: { value: ':sm' } });

    const listbox = await screen.findByRole('listbox', { name: 'Emoji suggestions' });
    const options = screen.getAllByRole('option');
    expect(options.length).toBeGreaterThan(1);
    expect(listbox.id).toBeTruthy();
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(input).toHaveAttribute('aria-controls', listbox.id);
    expect(input).toHaveAttribute('aria-activedescendant', options[0].id);
    expect(new Set(options.map(o => o.id)).size).toBe(options.length);

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input).toHaveAttribute('aria-activedescendant', options[1].id);
    expect(options[1]).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).not.toHaveAttribute('aria-activedescendant');
    expect(input).not.toHaveAttribute('aria-controls');
  });

  test('gives each autocomplete its own listbox id', async () => {
    render(<><Harness /><Harness /></>);
    const [a, b] = screen.getAllByRole('combobox', { name: 'Text' });
    fireEvent.change(a, { target: { value: ':sm' } });
    fireEvent.change(b, { target: { value: ':sm' } });
    const listboxes = await screen.findAllByRole('listbox');
    expect(listboxes).toHaveLength(2);
    expect(listboxes[0].id).not.toBe(listboxes[1].id);
    expect(a.getAttribute('aria-controls')).not.toBe(b.getAttribute('aria-controls'));
  });

  test('keeps a textarea a textbox without aria-expanded and announces the suggestion count', async () => {
    render(<Harness multiline />);
    const input = screen.getByRole('textbox', { name: 'Text' });
    const status = screen.getByRole('status');
    expect(input).toHaveAttribute('aria-autocomplete', 'list');
    expect(input).not.toHaveAttribute('aria-expanded');
    expect(status).toHaveTextContent('');

    fireEvent.change(input, { target: { value: ':sm' } });

    const listbox = await screen.findByRole('listbox', { name: 'Emoji suggestions' });
    const options = screen.getAllByRole('option');
    expect(input).not.toHaveAttribute('aria-expanded');
    expect(input).toHaveAttribute('aria-controls', listbox.id);
    expect(input).toHaveAttribute('aria-activedescendant', options[0].id);
    expect(status).toHaveTextContent(`${options.length} emoji suggestions available`);

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input).not.toHaveAttribute('aria-controls');
    expect(status).toHaveTextContent('');
  });
});
