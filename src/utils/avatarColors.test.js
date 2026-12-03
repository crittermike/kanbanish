import { describe, expect, it } from 'vitest';
import { getInitials } from './avatarColors';

describe('getInitials', () => {
  it('returns a fallback for empty names', () => {
    expect(getInitials('')).toBe('?');
    expect(getInitials('   ')).toBe('?');
  });

  it('trims surrounding whitespace from single-word names', () => {
    expect(getInitials('  Alex ')).toBe('AL');
    expect(getInitials('Alex')).toBe('AL');
  });

  it('uses the first initials of multi-word names', () => {
    expect(getInitials('  Alex   Morgan  ')).toBe('AM');
  });
});
