import { describe, it, expect } from 'vitest';
import { formatBoardDate, refreshBoardTitleDate } from './boardTitle';

describe('refreshBoardTitleDate', () => {
  it('replaces a Persian leap-day suffix that never occurs in a Gregorian leap year', () => {
    const leapDay = formatBoardDate(new Date(2025, 2, 20), 'fa-IR');
    const today = new Date(2026, 11, 9);

    expect(refreshBoardTitleDate(`Retro – ${leapDay}`, today, 'fa-IR'))
      .toBe(`Retro – ${formatBoardDate(today, 'fa-IR')}`);
  });
});
