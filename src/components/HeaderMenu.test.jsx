import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import HeaderMenu from './HeaderMenu';

const renderMenu = () => render(
  <div>
    <button>Outside</button>
    <HeaderMenu label="Board actions" buttonContent="Menu">
      {close => (
        <>
          <button role="menuitem">First</button>
          <button role="menuitem" disabled>Disabled</button>
          <button role="menuitem">Second</button>
          <button role="menuitem" onClick={() => close()}>Last</button>
        </>
      )}
    </HeaderMenu>
  </div>
);

const openMenu = () => {
  const button = screen.getByRole('button', { name: 'Board actions' });
  fireEvent.click(button);
  return button;
};

const item = name => screen.getByRole('menuitem', { name });

describe('HeaderMenu', () => {
  test('clicking the button toggles the menu and aria-expanded', () => {
    renderMenu();
    const button = screen.getByRole('button', { name: 'Board actions' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  test('focuses the first enabled item on open', () => {
    renderMenu();
    openMenu();
    expect(item('First')).toHaveFocus();
  });

  test('arrow keys wrap around and skip disabled items', () => {
    renderMenu();
    openMenu();
    const menu = screen.getByRole('menu');

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(item('Second')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(item('Last')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(item('First')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(item('Last')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(item('Second')).toHaveFocus();
  });

  test('Left and Right arrows are prevented and leave focus and the menu as they were', () => {
    renderMenu();
    openMenu();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });

    for (const key of ['ArrowLeft', 'ArrowRight']) {
      const notCancelled = fireEvent.keyDown(item('Second'), { key });
      expect(notCancelled).toBe(false);
      expect(item('Second')).toHaveFocus();
      expect(screen.getByRole('menu')).toBeInTheDocument();
    }
  });

  test('Home and End jump to the first and last enabled items', () => {
    renderMenu();
    openMenu();
    const menu = screen.getByRole('menu');

    fireEvent.keyDown(menu, { key: 'End' });
    expect(item('Last')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Home' });
    expect(item('First')).toHaveFocus();
  });

  test('Escape closes the menu and returns focus to the button', () => {
    renderMenu();
    const button = openMenu();

    fireEvent.keyDown(item('First'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  test('mousedown outside closes the menu, inside does not', () => {
    renderMenu();
    openMenu();

    fireEvent.mouseDown(item('Second'));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('button', { name: 'Outside' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  test('Tab closes the menu', () => {
    renderMenu();
    openMenu();

    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  test('close passed to children closes the menu and restores focus', () => {
    renderMenu();
    const button = openMenu();

    fireEvent.click(item('Last'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });
});
