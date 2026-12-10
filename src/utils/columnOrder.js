/**
 * Column ordering helpers.
 *
 * Moving a column writes the whole ordering as one `columnOrder` map
 * (columnId → rank) on the board, so concurrent moves can't interleave and a
 * stale move can't recreate a deleted column. Ranked columns come first, by
 * rank; IDs in the map whose column no longer exists are ignored.
 *
 * Columns not in the map fall back to their optional numeric `order` (set when
 * a column is added). Columns with neither (boards created before reordering
 * existed) keep their ID order and come before columns with an `order`, so
 * existing boards keep their layout and an added column lands last.
 */

const hasOrder = column => typeof column?.order === 'number' && Number.isFinite(column.order);

const getRank = (columnOrder, columnId) => {
  const rank = columnOrder?.[columnId];
  return typeof rank === 'number' && Number.isFinite(rank) ? rank : null;
};

/**
 * Compares two [columnId, columnData] entries for display order.
 *
 * @param {Object} [columnOrder] - The board's columnId → rank map
 */
export function compareColumnEntries([idA, colA], [idB, colB], columnOrder) {
  const rankA = getRank(columnOrder, idA);
  const rankB = getRank(columnOrder, idB);
  if (rankA !== null && rankB !== null && rankA !== rankB) {
    return rankA - rankB;
  }
  if ((rankA === null) !== (rankB === null)) {
    return rankA === null ? 1 : -1;
  }
  const aOrdered = hasOrder(colA);
  const bOrdered = hasOrder(colB);
  if (aOrdered && bOrdered && colA.order !== colB.order) {
    return colA.order - colB.order;
  }
  if (aOrdered !== bOrdered) {
    return aOrdered ? 1 : -1;
  }
  return idA.localeCompare(idB);
}

/**
 * Returns the board's columns as [columnId, columnData] entries in display order.
 *
 * @param {Object} columns - Column data keyed by column ID
 * @param {Object} [columnOrder] - The board's columnId → rank map
 * @returns {Array<[string, Object]>}
 */
export function sortColumnEntries(columns, columnOrder) {
  return Object.entries(columns || {}).sort((a, b) => compareColumnEntries(a, b, columnOrder));
}

/**
 * Returns an `order` value that places a new column after all existing ones.
 *
 * @param {Object} columns - Column data keyed by column ID
 * @returns {number}
 */
export function getNextColumnOrder(columns) {
  const entries = Object.values(columns || {});
  const orders = entries.filter(hasOrder).map(column => column.order);
  return orders.length ? Math.max(...orders) + 1 : entries.length;
}

/**
 * Computes the board's new `columnOrder` map after moving one column a step
 * left or right (swapping it with its neighbour).
 *
 * @param {Object} columns - Column data keyed by column ID
 * @param {Object} [columnOrder] - The board's current columnId → rank map
 * @param {string} columnId - The column to move
 * @param {'left'|'right'} direction
 * @returns {Object|null} Map of columnId → rank for every column, or null if the move isn't possible
 */
export function getMovedColumnOrders(columns, columnOrder, columnId, direction) {
  const ids = sortColumnEntries(columns, columnOrder).map(([id]) => id);
  const index = ids.indexOf(columnId);
  const target = direction === 'left' ? index - 1 : direction === 'right' ? index + 1 : -1;
  if (index === -1 || target < 0 || target >= ids.length) {
    return null;
  }
  [ids[index], ids[target]] = [ids[target], ids[index]];
  return Object.fromEntries(ids.map((id, order) => [id, order]));
}
