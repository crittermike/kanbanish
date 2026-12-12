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

    expect(ref).toHaveBeenCalledWith({}, 'boards/b1/discussedItems/500/card-1');
    expect(set).toHaveBeenCalledWith('boards/b1/discussedItems/500/card-1', true);
  });

  it('writes marks from a run without a start time under a shared key', async () => {
    const { result } = renderHook(() => useDiscussedItems({ boardId: 'b1', user: { uid: 'u1' } }));

    await result.current.markItemDiscussed('card-1');

    expect(set).toHaveBeenCalledWith('boards/b1/discussedItems/none/card-1', true);
  });

  it('ignores marks left over from other runs', () => {
    const marks = { 500: { a: true }, 400: { a: true, b: true }, none: { c: true } };
    expect(filterCurrentRunMarks(marks, 500)).toEqual({ a: true });
    expect(filterCurrentRunMarks(marks, 400)).toEqual({ a: true, b: true });
    expect(filterCurrentRunMarks(marks, null)).toEqual({ c: true });
    expect(filterCurrentRunMarks({ 500: 500 }, 500)).toEqual({});
    expect(filterCurrentRunMarks(null, 500)).toEqual({});
  });
});
