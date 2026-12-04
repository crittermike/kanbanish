import { renderHook, act } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { useBoardBackground } from './useBoardBackground';

describe('useBoardBackground', () => {
  let updateBoardSettings;

  beforeEach(() => {
    updateBoardSettings = vi.fn();
  });

  const renderBackgroundHook = () =>
    renderHook(() => useBoardBackground({ updateBoardSettings })).result.current;

  it('setBoardBackground writes only the background ID', () => {
    const { setBoardBackground } = renderBackgroundHook();

    act(() => setBoardBackground('sunset'));

    expect(updateBoardSettings).toHaveBeenCalledTimes(1);
    expect(updateBoardSettings).toHaveBeenCalledWith({ backgroundId: 'sunset' });
  });

  it('setCustomBackground writes custom ID and CSS without a size when sizeMode is omitted', () => {
    const { setCustomBackground } = renderBackgroundHook();

    act(() => setCustomBackground('url(bg.png)'));

    expect(updateBoardSettings).toHaveBeenCalledTimes(1);
    const payload = updateBoardSettings.mock.calls[0][0];
    expect(payload).toEqual({ backgroundId: 'custom', customBackgroundCss: 'url(bg.png)' });
    expect(payload).not.toHaveProperty('customBackgroundSize');
  });

  it('setCustomBackground includes the size when sizeMode is provided', () => {
    const { setCustomBackground } = renderBackgroundHook();

    act(() => setCustomBackground('url(bg.png)', 'tile'));

    expect(updateBoardSettings).toHaveBeenCalledWith({
      backgroundId: 'custom',
      customBackgroundCss: 'url(bg.png)',
      customBackgroundSize: 'tile'
    });
  });

  it('setCustomBackgroundSize writes only the size mode', () => {
    const { setCustomBackgroundSize } = renderBackgroundHook();

    act(() => setCustomBackgroundSize('stretch'));

    expect(updateBoardSettings).toHaveBeenCalledWith({ customBackgroundSize: 'stretch' });
  });

  it('clearBackground resets the background ID and custom CSS', () => {
    const { clearBackground } = renderBackgroundHook();

    act(() => clearBackground());

    expect(updateBoardSettings).toHaveBeenCalledWith({
      backgroundId: 'none',
      customBackgroundCss: ''
    });
  });
});
