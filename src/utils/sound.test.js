import { afterEach, describe, expect, test, vi } from 'vitest';
import { playDing } from './sound';

describe('playDing', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test('schedules both tones and closes the audio context after playback', () => {
    vi.useFakeTimers();

    const oscillator1 = {
      type: null,
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn()
    };
    const oscillator2 = {
      type: null,
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn()
    };
    const gain1 = {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn()
    };
    const gain2 = {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn()
    };
    const context = {
      currentTime: 3,
      destination: {},
      createOscillator: vi.fn()
        .mockReturnValueOnce(oscillator1)
        .mockReturnValueOnce(oscillator2),
      createGain: vi.fn().mockReturnValueOnce(gain1).mockReturnValueOnce(gain2),
      close: vi.fn()
    };
    class MockAudioContext {
      constructor() {
        return context;
      }
    }

    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    playDing();

    expect(oscillator1.type).toBe('sine');
    expect(oscillator1.frequency.setValueAtTime).toHaveBeenCalledWith(880, 3);
    expect(gain1.gain.setValueAtTime).toHaveBeenCalledWith(0.4, 3);
    expect(gain1.gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(0.001, 4.2);
    expect(oscillator1.connect).toHaveBeenCalledWith(gain1);
    expect(gain1.connect).toHaveBeenCalledWith(context.destination);
    expect(oscillator1.start).toHaveBeenCalledWith(3);
    expect(oscillator1.stop).toHaveBeenCalledWith(4.2);

    expect(oscillator2.type).toBe('sine');
    expect(oscillator2.frequency.setValueAtTime).toHaveBeenCalledWith(1760, 3);
    expect(gain2.gain.setValueAtTime).toHaveBeenCalledWith(0.15, 3);
    expect(gain2.gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(0.001, 3.8);
    expect(oscillator2.connect).toHaveBeenCalledWith(gain2);
    expect(gain2.connect).toHaveBeenCalledWith(context.destination);
    expect(oscillator2.start).toHaveBeenCalledWith(3);
    expect(oscillator2.stop).toHaveBeenCalledWith(3.8);

    expect(context.close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(context.close).toHaveBeenCalledOnce();
  });

  test('does not throw when the Web Audio API is unavailable', () => {
    vi.stubGlobal('window', {});

    expect(() => playDing()).not.toThrow();
  });
});
