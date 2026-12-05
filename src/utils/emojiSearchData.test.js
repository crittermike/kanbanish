import { describe, expect, it } from 'vitest';
import { getLabel, search } from './emojiSearchData';

const THUMBS_UP = search('thumbsup')[0].emoji;

describe('emojiSearchData search', () => {
  it.each([[''], ['   '], [null], [undefined]])('returns [] for empty query %j', query => {
    expect(search(query)).toEqual([]);
  });

  it('returns [] when limit is zero or negative', () => {
    expect(search('smile', 0)).toEqual([]);
    expect(search('smile', -1)).toEqual([]);
  });

  it('caps the result length at limit', () => {
    expect(search('face').length).toBeGreaterThan(3);
    expect(search('face', 3)).toHaveLength(3);
  });

  it('ranks an exact shortcode or name match first', () => {
    expect(search('thumbsup')[0]).toMatchObject({ label: 'thumbs up', rank: 0 });
    expect(search('tada')[0]).toMatchObject({ emoji: '🎉', rank: 0 });
    expect(search('grinning face')[0]).toMatchObject({ emoji: '😀', rank: 0 });
  });

  it.each([
    ['thumbs', THUMBS_UP, 1, 'prefix'],
    ['popper', '🎉', 2, 'word prefix'],
    ['rinning', '😀', 3, 'substring'],
    ['smiling', '😀', 4, 'tag only']
  ])('scores %j for %s at rank %i (%s)', (query, emoji, rank) => {
    expect(search(query).find(result => result.emoji === emoji)).toMatchObject({ rank });
  });

  it.each(['thumbs up', 'thumbs_up', 'thumbs-up', '  Thumbs Up  '])(
    'treats spaces, underscores and hyphens alike (%j)',
    query => {
      expect(search(query)[0]).toMatchObject({ emoji: THUMBS_UP, rank: 0 });
    }
  );

  it('ranks name and shortcode matches above tag-only matches', () => {
    const results = search('party');
    const firstTagOnly = results.findIndex(result => result.rank >= 4);
    expect(results[0].rank).toBeLessThan(4);
    expect(firstTagOnly).toBeGreaterThan(0);
    expect(results.slice(firstTagOnly).every(result => result.rank >= 4)).toBe(true);
    // "celebration" only appears in tags.
    expect(search('celebration').every(result => result.rank >= 4)).toBe(true);
  });

  it('returns emojis whose words match different terms, after single-term matches', () => {
    const results = search('cat grinning');
    const grinningCat = results.find(result => result.emoji === '😺');
    expect(grinningCat).toBeDefined();
    expect(Number.isFinite(grinningCat.rank)).toBe(false);
    expect(results.at(-1).rank).toBe(grinningCat.rank);
  });

  it('returns no results when a word matches nothing', () => {
    expect(search('cat zzzqqq')).toEqual([]);
  });

  it('finds an emoji by its own character at rank 0', () => {
    expect(search('🎉')[0]).toMatchObject({ emoji: '🎉', rank: 0 });
    expect(search(` ${THUMBS_UP} `)[0]).toMatchObject({ emoji: THUMBS_UP, rank: 0 });
  });

  it('matches emojis with or without a trailing variation selector', () => {
    expect(THUMBS_UP).toBe('\u{1F44D}\uFE0F');
    expect(search('\u{1F44D}')[0]).toMatchObject({ emoji: THUMBS_UP, rank: 0 });
    expect(search('\u{1F389}\uFE0F')[0]).toMatchObject({ emoji: '🎉', rank: 0 });
  });

  it('returns the shortcode alias that best matches the query', () => {
    expect(search('thumbsup')[0].shortcode).toBe('thumbsup');
    expect(search('+1')[0].shortcode).toBe('+1');
    expect(search('tada')[0].shortcode).toBe('tada');
    expect(search('party')[0]).toMatchObject({ emoji: '🎉', shortcode: 'party' });
  });

  it('falls back to the default shortcode when no alias matches', () => {
    const result = search('celebration').find(entry => entry.emoji === '🥳');
    expect(result.shortcode).toBe('partying_face');
  });
});

describe('emojiSearchData getLabel', () => {
  it('returns the label for a known emoji', () => {
    expect(getLabel('🎉')).toBe('party popper');
    expect(getLabel(THUMBS_UP)).toBe('thumbs up');
  });

  it('ignores a variation selector on either side', () => {
    expect(getLabel('\u{1F44D}')).toBe('thumbs up');
    expect(getLabel('\u{1F389}\uFE0F')).toBe('party popper');
  });

  it('returns the input for an unknown string', () => {
    expect(getLabel('not-an-emoji')).toBe('not-an-emoji');
  });
});
