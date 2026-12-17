import { describe, it, expect } from 'vitest';
import { extractBoardId, isValidBoardId } from './boardLink';

describe('extractBoardId', () => {
  it('extracts the id from a full board URL', () => {
    expect(extractBoardId('https://www.kanbanish.com/?board=abc123')).toBe('abc123');
  });

  it('extracts the id when other query params are present', () => {
    expect(extractBoardId('https://www.kanbanish.com/?theme=dark&board=abc123')).toBe('abc123');
  });

  it('extracts the id from a protocol-less URL', () => {
    expect(extractBoardId('www.kanbanish.com/?board=abc123')).toBe('abc123');
  });

  it('extracts the id from a localhost URL with a port', () => {
    expect(extractBoardId('http://localhost:3000/?board=abc123')).toBe('abc123');
  });

  it('accepts a bare board id', () => {
    expect(extractBoardId('abc123')).toBe('abc123');
  });

  it('trims surrounding whitespace from a bare id', () => {
    expect(extractBoardId('  abc123  ')).toBe('abc123');
  });

  it('returns null for a URL without a board param', () => {
    expect(extractBoardId('https://www.kanbanish.com/')).toBeNull();
  });

  it('returns null for input with internal whitespace', () => {
    expect(extractBoardId('abc 123')).toBeNull();
  });

  it('returns null for path-like input without a board param', () => {
    expect(extractBoardId('kanbanish.com/some/path')).toBeNull();
  });

  it('returns null for empty or non-string input', () => {
    expect(extractBoardId('')).toBeNull();
    expect(extractBoardId('   ')).toBeNull();
    expect(extractBoardId(null)).toBeNull();
    expect(extractBoardId(undefined)).toBeNull();
    expect(extractBoardId(42)).toBeNull();
  });

  it('rejects a URL whose board param is not a single path segment', () => {
    expect(extractBoardId('https://www.kanbanish.com/?board=abc/columns')).toBeNull();
    expect(extractBoardId('https://www.kanbanish.com/?board=a.b')).toBeNull();
    expect(extractBoardId('www.kanbanish.com/?board=abc%2Fcolumns%2Fx')).toBeNull();
  });

  it('rejects a URL whose board param has surrounding whitespace', () => {
    expect(extractBoardId('https://www.kanbanish.com/?board=%20abc%20')).toBeNull();
    expect(extractBoardId('www.kanbanish.com/?board=abc+')).toBeNull();
  });

  it('rejects a bare id with Firebase-reserved characters', () => {
    expect(extractBoardId('a.b')).toBeNull();
    expect(extractBoardId('a$b')).toBeNull();
    expect(extractBoardId('a[b]')).toBeNull();
  });
});

describe('isValidBoardId', () => {
  it('accepts generated and push-style ids', () => {
    expect(isValidBoardId('abc123XYZ')).toBe(true);
    expect(isValidBoardId('-NabC_d-12')).toBe(true);
  });

  it.each(['', 'a/b', 'a.b', 'a#b', 'a$b', 'a[b', 'a]b', 'a b', 'a\u0001b', null, undefined, 42])(
    'rejects %j',
    (id) => {
      expect(isValidBoardId(id)).toBe(false);
    }
  );
});
