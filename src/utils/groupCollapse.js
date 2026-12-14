const STORAGE_KEY_PREFIX = 'kanbanish-group-expanded-';

// Per-board, per-device map of groupId -> expanded. Read and written per call so
// several groups toggling on the same board never overwrite each other's state.
const readMap = (boardId) => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY_PREFIX + boardId));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

/**
 * Returns the saved expanded state for a group, or `fallback` when nothing valid is saved.
 */
export const getStoredGroupExpanded = (boardId, groupId, fallback) => {
  if (!boardId || !groupId) return fallback;
  const value = readMap(boardId)[groupId];
  return typeof value === 'boolean' ? value : fallback;
};

export const storeGroupExpanded = (boardId, groupId, expanded) => {
  if (!boardId || !groupId) return;
  try {
    const map = readMap(boardId);
    map[groupId] = expanded;
    localStorage.setItem(STORAGE_KEY_PREFIX + boardId, JSON.stringify(map));
  } catch {
    // localStorage full or unavailable — silently ignore
  }
};
