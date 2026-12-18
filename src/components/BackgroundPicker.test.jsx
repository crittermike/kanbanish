import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import BOARD_BACKGROUNDS from '../data/boardBackgrounds';
import BackgroundPicker from './BackgroundPicker';

const byCategory = (category) =>
  BOARD_BACKGROUNDS.filter(bg => bg.category === category && bg.id !== 'none');

const renderPicker = (props = {}) => {
  const handlers = {
    onSelectBackground: vi.fn(),
    onSetCustomBackground: vi.fn(),
    onSetCustomBackgroundSize: vi.fn()
  };
  const { container } = render(<BackgroundPicker currentBackgroundId="none" {...handlers} {...props} />);
  return { ...handlers, container };
};

const openCustomTab = () => fireEvent.click(screen.getByRole('tab', { name: 'Custom' }));

describe('BackgroundPicker', () => {
  describe('category tabs', () => {
    test('selects the first category by default and shows its backgrounds', () => {
      renderPicker();

      expect(screen.getByRole('tab', { name: 'Colors' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: 'Gradients' })).toHaveAttribute('aria-selected', 'false');

      const grid = screen.getByRole('tabpanel', { name: 'Colors' });
      const solids = byCategory('solid');
      expect(within(grid).getAllByRole('button')).toHaveLength(solids.length);
      expect(within(grid).getByRole('button', { name: solids[0].name })).toBeInTheDocument();
    });

    test('clicking a tab switches the selected tab and grid contents', () => {
      renderPicker();

      fireEvent.click(screen.getByRole('tab', { name: 'Gradients' }));

      expect(screen.getByRole('tab', { name: 'Gradients' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: 'Colors' })).toHaveAttribute('aria-selected', 'false');

      const grid = screen.getByRole('tabpanel', { name: 'Gradients' });
      const gradients = byCategory('gradient');
      expect(within(grid).getAllByRole('button')).toHaveLength(gradients.length);
      expect(within(grid).getByRole('button', { name: gradients[0].name })).toBeInTheDocument();
      expect(within(grid).queryByRole('button', { name: byCategory('solid')[0].name })).not.toBeInTheDocument();
    });

    test('only the selected tab is in the Tab order', () => {
      renderPicker();

      expect(screen.getByRole('tab', { name: 'Colors' })).toHaveAttribute('tabIndex', '0');
      for (const name of ['Gradients', 'Mesh', 'Custom']) {
        expect(screen.getByRole('tab', { name })).toHaveAttribute('tabIndex', '-1');
      }

      fireEvent.click(screen.getByRole('tab', { name: 'Mesh' }));

      expect(screen.getByRole('tab', { name: 'Mesh' })).toHaveAttribute('tabIndex', '0');
      expect(screen.getByRole('tab', { name: 'Colors' })).toHaveAttribute('tabIndex', '-1');
    });

    test('ArrowRight and ArrowLeft select and focus the next/previous tab, wrapping at the ends', () => {
      renderPicker();
      const tab = (name) => screen.getByRole('tab', { name });

      fireEvent.keyDown(tab('Colors'), { key: 'ArrowRight' });
      expect(tab('Gradients')).toHaveAttribute('aria-selected', 'true');
      expect(tab('Gradients')).toHaveFocus();
      expect(screen.getByRole('tabpanel', { name: 'Gradients' })).toBeInTheDocument();

      fireEvent.keyDown(tab('Gradients'), { key: 'ArrowLeft' });
      expect(tab('Colors')).toHaveAttribute('aria-selected', 'true');
      expect(tab('Colors')).toHaveFocus();

      fireEvent.keyDown(tab('Colors'), { key: 'ArrowLeft' });
      expect(tab('Custom')).toHaveAttribute('aria-selected', 'true');
      expect(tab('Custom')).toHaveFocus();
      expect(screen.getByRole('tabpanel', { name: 'Custom' })).toBeInTheDocument();

      fireEvent.keyDown(tab('Custom'), { key: 'ArrowRight' });
      expect(tab('Colors')).toHaveAttribute('aria-selected', 'true');
      expect(tab('Colors')).toHaveFocus();
    });

    test('Home and End select and focus the first/last tab', () => {
      renderPicker();
      const tab = (name) => screen.getByRole('tab', { name });

      fireEvent.keyDown(tab('Colors'), { key: 'End' });
      expect(tab('Custom')).toHaveAttribute('aria-selected', 'true');
      expect(tab('Custom')).toHaveFocus();

      fireEvent.keyDown(tab('Custom'), { key: 'Home' });
      expect(tab('Colors')).toHaveAttribute('aria-selected', 'true');
      expect(tab('Colors')).toHaveFocus();
    });

    test('other keys do not change the selected tab', () => {
      renderPicker();

      fireEvent.keyDown(screen.getByRole('tab', { name: 'Colors' }), { key: 'ArrowDown' });

      expect(screen.getByRole('tab', { name: 'Colors' })).toHaveAttribute('aria-selected', 'true');
    });

    test('links each tab to the panel and the panel to the selected tab', () => {
      renderPicker();
      const panel = screen.getByRole('tabpanel');

      for (const tab of screen.getAllByRole('tab')) {
        expect(tab.id).toBeTruthy();
        expect(tab).toHaveAttribute('aria-controls', panel.id);
      }
      expect(panel).toHaveAttribute('aria-labelledby', screen.getByRole('tab', { name: 'Colors' }).id);

      fireEvent.click(screen.getByRole('tab', { name: 'Custom' }));

      expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', screen.getByRole('tab', { name: 'Custom' }).id);
    });
  });

  describe('swatches', () => {
    test('never shows the none (Default) background as a swatch', () => {
      const none = BOARD_BACKGROUNDS.find(bg => bg.id === 'none');
      renderPicker();

      const grid = screen.getByRole('tabpanel', { name: 'Colors' });
      expect(within(grid).queryByTitle(none.name)).not.toBeInTheDocument();
      expect(within(grid).queryByRole('button', { name: new RegExp(`^${none.name}`) })).not.toBeInTheDocument();
    });

    test('clicking a swatch calls onSelectBackground with its id', () => {
      const target = byCategory('solid')[1];
      const { onSelectBackground } = renderPicker();

      fireEvent.click(screen.getByRole('button', { name: target.name }));

      expect(onSelectBackground).toHaveBeenCalledWith(target.id);
    });

    test('marks the current background as selected', () => {
      const [selected, other] = byCategory('solid');
      renderPicker({ currentBackgroundId: selected.id });

      const selectedButton = screen.getByRole('button', { name: `${selected.name} (selected)` });
      expect(selectedButton).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('button', { name: other.name })).toHaveAttribute('aria-pressed', 'false');
    });
  });

  describe('custom tab', () => {
    test('disables Apply for empty or whitespace input', () => {
      renderPicker();
      openCustomTab();

      const apply = screen.getByRole('button', { name: 'Apply' });
      expect(apply).toBeDisabled();

      fireEvent.change(screen.getByRole('textbox', { name: 'Custom background image URL' }), { target: { value: '   ' } });
      expect(apply).toBeDisabled();
    });

    test('applies a trimmed URL and clears the input', () => {
      const { onSetCustomBackground } = renderPicker();
      openCustomTab();

      const input = screen.getByPlaceholderText('Paste image URL...');
      // type="url" inputs strip surrounding whitespace before onChange sees it;
      // switch to text so the component's own trimming is what gets exercised.
      input.setAttribute('type', 'text');
      fireEvent.change(input, { target: { value: '  https://x/y.png  ' } });
      const apply = screen.getByRole('button', { name: 'Apply' });
      expect(apply).toBeEnabled();

      fireEvent.click(apply);

      expect(onSetCustomBackground).toHaveBeenCalledWith('url("https://x/y.png")');
      expect(input).toHaveValue('');
    });

    test('pressing Enter applies a trimmed URL and clears the input', () => {
      const { onSetCustomBackground } = renderPicker();
      openCustomTab();

      const input = screen.getByPlaceholderText('Paste image URL...');
      input.setAttribute('type', 'text');
      fireEvent.change(input, { target: { value: '  https://x/y.png  ' } });
      fireEvent.keyDown(input, { key: 'Enter' });

      expect(onSetCustomBackground).toHaveBeenCalledWith('url("https://x/y.png")');
      expect(input).toHaveValue('');
    });

    test('quotes a URL with spaces and parentheses so it stays one url() image', () => {
      const { onSetCustomBackground } = renderPicker();
      openCustomTab();

      const input = screen.getByPlaceholderText('Paste image URL...');
      input.setAttribute('type', 'text');
      fireEvent.change(input, { target: { value: 'https://example.com/a b (1).png' } });
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

      const value = onSetCustomBackground.mock.calls[0][0];
      expect(value).toBe('url("https://example.com/a b (1).png")');
      // One quoted CSS string: no unescaped quote or newline inside it
      expect(value).toMatch(/^url\("(?:[^"\\\n\r\f]|\\.)*"\)$/);
    });

    test('escapes quotes and backslashes so the URL cannot close the string early', () => {
      const { onSetCustomBackground } = renderPicker();
      openCustomTab();

      const input = screen.getByPlaceholderText('Paste image URL...');
      input.setAttribute('type', 'text');
      fireEvent.change(input, { target: { value: 'https://x/a"), url(https://evil/b\\c.png' } });
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

      expect(onSetCustomBackground).toHaveBeenCalledWith(
        'url("https://x/a\\"), url(https://evil/b\\\\c.png")'
      );
    });

    test('pressing Enter in a blank input does nothing', () => {
      const { onSetCustomBackground } = renderPicker();
      openCustomTab();

      const input = screen.getByPlaceholderText('Paste image URL...');
      input.setAttribute('type', 'text');
      fireEvent.keyDown(input, { key: 'Enter' });
      fireEvent.change(input, { target: { value: '   ' } });
      fireEvent.keyDown(input, { key: 'Enter' });

      expect(onSetCustomBackground).not.toHaveBeenCalled();
    });

    test.each([
      ['isComposing', { isComposing: true }],
      ['keyCode 229', { keyCode: 229 }]
    ])('ignores Enter during IME composition (%s)', (_label, eventInit) => {
      const { onSetCustomBackground } = renderPicker();
      openCustomTab();

      const input = screen.getByPlaceholderText('Paste image URL...');
      fireEvent.change(input, { target: { value: 'https://x/y.png' } });
      fireEvent.keyDown(input, { key: 'Enter', ...eventInit });

      expect(onSetCustomBackground).not.toHaveBeenCalled();
      expect(input).toHaveValue('https://x/y.png');
    });

    test('marks only the current size option as pressed', () => {
      renderPicker({
        currentBackgroundId: 'custom',
        customBackgroundCss: 'url(https://x/y.png)',
        customBackgroundSize: 'stretch'
      });
      openCustomTab();

      expect(screen.getByRole('button', { name: 'Stretch' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('button', { name: 'Tile' })).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByRole('button', { name: 'Cover' })).toHaveAttribute('aria-pressed', 'false');
    });

    test('shows sizing controls and preview for an active custom background', () => {
      const { onSetCustomBackgroundSize, container } = renderPicker({
        currentBackgroundId: 'custom',
        customBackgroundCss: 'url(https://x/y.png)'
      });
      openCustomTab();

      expect(screen.queryByText('No custom background')).not.toBeInTheDocument();
      expect(screen.getByText('Image sizing')).toBeInTheDocument();
      expect(container.querySelector('.bg-picker-custom-preview-image')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Tile' }));
      fireEvent.click(screen.getByRole('button', { name: 'Cover' }));
      fireEvent.click(screen.getByRole('button', { name: 'Stretch' }));

      expect(onSetCustomBackgroundSize.mock.calls).toEqual([['tile'], ['cover'], ['stretch']]);
    });

    test.each([
      ['tile', 'auto', 'repeat', 'top left'],
      ['cover', 'cover', 'no-repeat', 'center'],
      ['stretch', '100% 100%', 'no-repeat', 'center']
    ])('sizes the preview for %s', (size, backgroundSize, backgroundRepeat, backgroundPosition) => {
      const { container } = renderPicker({
        currentBackgroundId: 'custom',
        customBackgroundCss: 'url(https://x/y.png)',
        customBackgroundSize: size
      });
      openCustomTab();

      expect(container.querySelector('.bg-picker-custom-preview-image')).toHaveStyle({
        backgroundSize,
        backgroundRepeat,
        backgroundPosition
      });
    });

    test('hides sizing controls when the custom background is not active', () => {
      renderPicker({ currentBackgroundId: 'ocean', customBackgroundCss: 'url(https://x/y.png)' });
      openCustomTab();

      expect(screen.queryByRole('button', { name: 'Tile' })).not.toBeInTheDocument();
      expect(screen.getByText('No custom background')).toBeInTheDocument();
    });

    test('hides sizing controls when no custom CSS is set', () => {
      renderPicker({ currentBackgroundId: 'custom' });
      openCustomTab();

      expect(screen.queryByRole('button', { name: 'Tile' })).not.toBeInTheDocument();
      expect(screen.getByText('No custom background')).toBeInTheDocument();
    });
  });
});
