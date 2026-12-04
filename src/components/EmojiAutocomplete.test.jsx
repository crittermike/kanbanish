import { render, screen, fireEvent } from '@testing-library/react';
import { describe, test, expect, vi } from 'vitest';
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
});
