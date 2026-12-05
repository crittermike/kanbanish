import { describe, expect, it } from 'vitest';
import { getDefaultGroupName } from './groupName';

describe('getDefaultGroupName', () => {
  it('uses the first non-empty line of the card', () => {
    expect(getDefaultGroupName('\n\nDeploys are slow\nsecond line')).toBe('Deploys are slow');
  });

  it('strips markdown markers', () => {
    expect(getDefaultGroupName('## **Flaky** `tests`')).toBe('Flaky tests');
    expect(getDefaultGroupName('- [ ] Fix CI')).toBe('Fix CI');
  });

  it('strips numbered list markers', () => {
    expect(getDefaultGroupName('1. Fix the deploy')).toBe('Fix the deploy');
    expect(getDefaultGroupName('2) Fix the deploy')).toBe('Fix the deploy');
  });

  it('strips blockquote markers with or without a space', () => {
    expect(getDefaultGroupName('>quote')).toBe('quote');
    expect(getDefaultGroupName('>>nested quote')).toBe('nested quote');
    expect(getDefaultGroupName('> > - Fix CI')).toBe('Fix CI');
  });

  it('keeps text that only looks like markdown', () => {
    expect(getDefaultGroupName('Use [x] checkbox syntax')).toBe('Use [x] checkbox syntax');
    expect(getDefaultGroupName('-5% revenue')).toBe('-5% revenue');
  });

  it('truncates long text', () => {
    const name = getDefaultGroupName('a'.repeat(60));
    expect(name).toHaveLength(40);
    expect(name.endsWith('…')).toBe(true);
  });

  it('falls back when there is no text', () => {
    expect(getDefaultGroupName('')).toBe('New Group');
    expect(getDefaultGroupName(undefined)).toBe('New Group');
    expect(getDefaultGroupName('***')).toBe('New Group');
  });
});
