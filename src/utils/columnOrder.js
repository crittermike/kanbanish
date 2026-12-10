/**
 * Column ordering helpers.
 *
 * Columns may carry an optional numeric `order`. Columns without one (boards
 * created before reordering existed) keep their ID order and come before
 * ordered columns, so existing boards keep their layout and a column added to
 * them with an `order` lands last.
 */

const hasOrder = column => typeof column?.order === 'number' && Number.isFinite(column.order);

/**
 * Compares two [columnId, columnData] entries for display order.
 */
export function compareColumnEntries([idA, colA], [idB, colB]) {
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
 * @returns {Array<[string, Object]>}
 */
export function sortColumnEntries(columns) {
  return Object.entries(columns || {}).sort(compareColumnEntries);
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
 * Computes new `order` values for every column after moving one column a step
 * left or right (swapping it with its neighbour).
 *
 * @param {Object} columns - Column data keyed by column ID
 * @param {string} columnId - The column to move
 * @param {'left'|'right'} direction
 * @returns {Object|null} Map of columnId → order, or null if the move isn't possible
 */
export function getMovedColumnOrders(columns, columnId, direction) {
  const ids = sortColumnEntries(columns).map(([id]) => id);
  const index = ids.indexOf(columnId);
  const target = direction === 'left' ? index - 1 : direction === 'right' ? index + 1 : -1;
  if (index === -1 || target < 0 || target >= ids.length) {
    return null;
  }
  [ids[index], ids[target]] = [ids[target], ids[index]];
  return Object.fromEntries(ids.map((id, order) => [id, order]));
}
