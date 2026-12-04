import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import TemplateLink from './TemplateLink';

const template = { id: 'retro', name: 'Retrospective' };

const renderLink = (props = {}) => {
  const onSelect = vi.fn();
  render(
    <TemplateLink template={template} onSelect={onSelect} {...props}>
      Retrospective
    </TemplateLink>
  );
  return { onSelect, link: screen.getByRole('link', { name: 'Retrospective' }) };
};

describe('TemplateLink', () => {
  it('links to the template URL', () => {
    const { link } = renderLink();
    expect(link).toHaveAttribute('href', '?template=retro');
    expect(link).not.toHaveAttribute('aria-disabled');
  });

  it('creates the board in place on a plain left click', () => {
    const { onSelect, link } = renderLink();
    const notPrevented = fireEvent.click(link, { button: 0 });
    expect(notPrevented).toBe(false);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(template);
  });

  it.each([
    ['middle click', { button: 1 }],
    ['right click', { button: 2 }],
    ['meta click', { button: 0, metaKey: true }],
    ['ctrl click', { button: 0, ctrlKey: true }],
    ['shift click', { button: 0, shiftKey: true }],
    ['alt click', { button: 0, altKey: true }]
  ])('leaves a %s to the browser', (_label, init) => {
    const { onSelect, link } = renderLink();
    const notPrevented = fireEvent.click(link, init);
    expect(notPrevented).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('prevents navigation without selecting when disabled', () => {
    const { onSelect, link } = renderLink({ disabled: true });
    expect(link).toHaveAttribute('aria-disabled', 'true');
    const notPrevented = fireEvent.click(link, { button: 0 });
    expect(notPrevented).toBe(false);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
