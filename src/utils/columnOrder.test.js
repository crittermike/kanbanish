import { describe, it, expect } from 'vitest';
import { getMovedColumnOrders, getNextColumnOrder, sortColumnEntries } from './columnOrder';

const ids = columns => sortColumnEntries(columns).map(([id]) => id);

describe('sortColumnEntries', () => {
  it('falls back to ID order when no column has an order', () => {
    expect(ids({ c_3: {}, a_1: {}, b_2: {} })).toEqual(['a_1', 'b_2', 'c_3']);
  });

  it('sorts by order, ignoring IDs', () => {
    expect(ids({ a_1: { order: 2 }, b_2: { order: 0 }, c_3: { order: 1 } })).toEqual(['b_2', 'c_3', 'a_1']);
  });

  it('puts unordered columns before ordered ones and breaks ties by ID', () => {
    expect(ids({ z_new: { order: 0 }, b_2: {}, a_1: {}, y_new: { order: 0 } })).toEqual(['a_1', 'b_2', 'y_new', 'z_new']);
  });

  it('puts columns in the columnOrder map first by rank, ignoring deleted IDs', () => {
    const columns = { a_1: {}, b_2: {}, c_3: {}, x_new: { order: 9 } };
    const columnOrder = { c_3: 0, gone: 1, a_1: 2, b_2: 3 };
    expect(sortColumnEntries(columns, columnOrder).map(([id]) => id)).toEqual(['c_3', 'a_1', 'b_2', 'x_new']);
  });

  it('handles missing columns', () => {
    expect(sortColumnEntries(undefined)).toEqual([]);
  });
});

describe('getNextColumnOrder', () => {
  it('uses the column count when no orders exist', () => {
    expect(getNextColumnOrder({})).toBe(0);
    expect(getNextColumnOrder({ a_1: {}, b_2: {} })).toBe(2);
  });

  it('goes past the highest existing order', () => {
    expect(getNextColumnOrder({ a_1: { order: 7 }, b_2: { order: 1 } })).toBe(8);
  });
});

describe('getMovedColumnOrders', () => {
  const columns = { a_1: {}, b_2: {}, c_3: {} };

  it('swaps a column with its right or left neighbour', () => {
    expect(getMovedColumnOrders(columns, null, 'a_1', 'right')).toEqual({ b_2: 0, a_1: 1, c_3: 2 });
    expect(getMovedColumnOrders(columns, null, 'c_3', 'left')).toEqual({ a_1: 0, c_3: 1, b_2: 2 });
  });

  it('starts from the current columnOrder', () => {
    expect(getMovedColumnOrders(columns, { c_3: 0, a_1: 1, b_2: 2 }, 'b_2', 'left')).toEqual({ c_3: 0, b_2: 1, a_1: 2 });
  });

  it('returns null at the ends or for an unknown column', () => {
    expect(getMovedColumnOrders(columns, null, 'a_1', 'left')).toBeNull();
    expect(getMovedColumnOrders(columns, null, 'c_3', 'right')).toBeNull();
    expect(getMovedColumnOrders(columns, null, 'missing', 'right')).toBeNull();
  });
});
