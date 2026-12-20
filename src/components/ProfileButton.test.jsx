import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ProfileButton from './ProfileButton';

vi.mock('../utils/avatarColors', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    generateRandomName: vi.fn(() => 'Lucky Otter')
  };
});

const renderButton = (props = {}) => {
  const updateDisplayName = vi.fn();
  const updateUserColor = vi.fn();
  const utils = render(
    <ProfileButton
      showDisplayNames
      displayName="Happy Panda"
      userColor="#60a5fa"
      updateDisplayName={updateDisplayName}
      updateUserColor={updateUserColor}
      {...props}
    />
  );
  return { ...utils, updateDisplayName, updateUserColor };
};

const openPopover = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Edit your profile' }));
  return screen.getByRole('textbox', { name: 'Display name' });
};

describe('ProfileButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when showDisplayNames is false', () => {
    const { container } = renderButton({ showDisplayNames: false });
    expect(container.firstChild).toBeNull();
  });

  it('opens the Edit profile dialog and sets aria-expanded', () => {
    renderButton();
    const toggle = screen.getByRole('button', { name: 'Edit your profile' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('dialog', { name: 'Edit profile' })).not.toBeInTheDocument();

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('dialog', { name: 'Edit profile' })).toBeInTheDocument();
  });

  it('saves the trimmed name on blur', () => {
    const { updateDisplayName } = renderButton();
    const input = openPopover();

    fireEvent.change(input, { target: { value: '  Brave Fox  ' } });
    fireEvent.blur(input);

    expect(updateDisplayName).toHaveBeenCalledTimes(1);
    expect(updateDisplayName).toHaveBeenCalledWith('Brave Fox');
  });

  it('saves the name when Enter is pressed', () => {
    const { updateDisplayName } = renderButton();
    const input = openPopover();
    input.focus();

    fireEvent.change(input, { target: { value: 'Swift Hawk' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(updateDisplayName).toHaveBeenCalledWith('Swift Hawk');
  });

  it.each([
    ['isComposing', { isComposing: true }],
    ['keyCode 229', { keyCode: 229 }]
  ])('does not blur or save on an IME composition Enter (%s)', (_label, composition) => {
    const { updateDisplayName } = renderButton();
    const input = openPopover();
    input.focus();

    fireEvent.change(input, { target: { value: 'かんじ' } });
    fireEvent.keyDown(input, { key: 'Enter', ...composition });

    expect(input).toHaveFocus();
    expect(updateDisplayName).not.toHaveBeenCalled();
  });

  it('does not save an unchanged name', () => {
    const { updateDisplayName } = renderButton();
    const input = openPopover();

    fireEvent.change(input, { target: { value: ' Happy Panda ' } });
    fireEvent.blur(input);

    expect(updateDisplayName).not.toHaveBeenCalled();
  });

  it('restores the previous name when cleared and blurred', () => {
    const { updateDisplayName } = renderButton();
    const input = openPopover();

    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.blur(input);

    expect(updateDisplayName).not.toHaveBeenCalled();
    expect(input).toHaveValue('Happy Panda');
  });

  it('saves the pending name and closes on an outside mousedown', () => {
    const { updateDisplayName } = renderButton();
    const input = openPopover();

    fireEvent.change(input, { target: { value: 'Calm Owl' } });
    fireEvent.mouseDown(document.body);

    expect(updateDisplayName).toHaveBeenCalledWith('Calm Owl');
    expect(screen.queryByRole('dialog', { name: 'Edit profile' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit your profile' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps the popover open on a mousedown inside it', () => {
    const { updateDisplayName } = renderButton();
    const input = openPopover();

    fireEvent.mouseDown(input);

    expect(updateDisplayName).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Edit profile' })).toBeInTheDocument();
  });

  it('saves the pending name and closes on Escape', () => {
    const { updateDisplayName } = renderButton();
    const input = openPopover();

    fireEvent.change(input, { target: { value: 'Bold Wolf' } });
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(updateDisplayName).toHaveBeenCalledWith('Bold Wolf');
    expect(screen.queryByRole('dialog', { name: 'Edit profile' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit your profile' })).toHaveFocus();
  });

  it('saves the pending name once on Escape from the focused name input', () => {
    const { updateDisplayName } = renderButton();
    const input = openPopover();
    input.focus();

    fireEvent.change(input, { target: { value: 'Bold Wolf' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(updateDisplayName).toHaveBeenCalledTimes(1);
    expect(updateDisplayName).toHaveBeenCalledWith('Bold Wolf');
    expect(screen.getByRole('button', { name: 'Edit your profile' })).toHaveFocus();
  });

  it.each([
    ['isComposing', { isComposing: true }],
    ['keyCode 229', { keyCode: 229 }]
  ])('keeps the popover open on an IME composition Escape (%s)', (_label, composition) => {
    const { updateDisplayName } = renderButton();
    const input = openPopover();
    input.focus();

    fireEvent.change(input, { target: { value: 'かんじ' } });
    fireEvent.keyDown(input, { key: 'Escape', ...composition });

    expect(updateDisplayName).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Edit profile' })).toBeInTheDocument();
    expect(input).toHaveFocus();
  });

  it('randomizes the name', () => {
    const { updateDisplayName } = renderButton();
    const input = openPopover();

    fireEvent.click(screen.getByRole('button', { name: 'Randomize name' }));

    expect(updateDisplayName).toHaveBeenCalledWith('Lucky Otter');
    expect(input).toHaveValue('Lucky Otter');
  });

  it('selects a color swatch and marks the current color as selected', () => {
    const { updateUserColor } = renderButton();
    openPopover();

    expect(screen.queryByRole('button', { name: /#[0-9a-f]{6}/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select color Blue' })).toHaveClass('selected');
    expect(screen.getByRole('button', { name: 'Select color Red' })).not.toHaveClass('selected');
    expect(screen.getByRole('button', { name: 'Select color Blue' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Select color Red' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Select color Red' }));

    expect(updateUserColor).toHaveBeenCalledWith('#f87171');
  });
});
