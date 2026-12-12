import { renderHook } from '@testing-library/react';
import { ref, set } from 'firebase/database';
import { describe, expect, it, vi } from 'vitest';
import { filterCurrentRunMarks, useDiscussedItems } from './useDiscussedItems';

vi.mock('firebase/database', () => ({
  ref: vi.fn((_db, path) => path),
  set: vi.fn(() => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve())
}));

vi.mock('../utils/firebase', () => ({ database: {} }));

describe('useDiscussedItems', () => {
  it('tags each mark with the current run', async () => {
    const { result } = renderHook(() => useDiscussedItems({ boardId: 'b1', user: { uid: 'u1' }, flowStartedAt: 500 }));

    await result.current.markItemDiscussed('card-1');

    expect(ref).toHaveBeenCalledWith({}, 'boards/b1/discussedItems/card-1');
    expect(set).toHaveBeenCalledWith('boards/b1/discussedItems/card-1', 500);
  });

  it('ignores marks left over from other runs', () => {
    expect(filterCurrentRunMarks({ a: 500, b: 400, c: true }, 500)).toEqual({ a: true });
    expect(filterCurrentRunMarks({ a: 500, c: true }, null)).toEqual({ c: true });
    expect(filterCurrentRunMarks(null, 500)).toEqual({});
  });
});
