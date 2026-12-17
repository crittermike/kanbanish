// Firebase keys can't contain `. # $ [ ]` or control characters, and `/` would
// address a node inside another board; whitespace never appears in real IDs.
// eslint-disable-next-line no-control-regex
const INVALID_BOARD_ID_CHARS = /[\s/.#$[\]\u0000-\u001f\u007f]/;

/**
 * Whether an ID can be used as a single `boards/{id}` path segment.
 *
 * @param {*} id - Candidate board ID
 * @returns {boolean} True for a non-empty string with no whitespace or `/ . # $ [ ]`
 */
export function isValidBoardId(id) {
  return typeof id === 'string' && id.length > 0 && !INVALID_BOARD_ID_CHARS.test(id);
}

/**
 * Extracts a board ID from user input that may be a full board URL or a bare ID.
 *
 * Accepts:
 *   - A full URL containing a `?board=<id>` query param
 *   - A protocol-less URL like `www.kanbanish.com/?board=<id>`
 *   - A bare board ID (no whitespace, not a URL)
 *
 * @param {string} input - The pasted URL or ID
 * @returns {string|null} The extracted board ID, or null if none could be found or it isn't a valid ID
 */
export function extractBoardId(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  const boardIdFromUrl = (candidate) => {
    try {
      // Not trimmed: opening `?board=%20abc%20` directly is rejected, so pasting it must be too.
      return new URL(candidate).searchParams.get('board') || null;
    } catch {
      return null;
    }
  };

  // Try to parse as a URL and read the ?board= param — first as-is, then with
  // an assumed https:// prefix for protocol-less pastes.
  const direct = boardIdFromUrl(trimmed);
  if (direct) return isValidBoardId(direct) ? direct : null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    const prefixed = boardIdFromUrl(`https://${trimmed}`);
    if (prefixed) return isValidBoardId(prefixed) ? prefixed : null;
  }

  // A bare ID can't contain whitespace, slashes, query or Firebase-reserved characters.
  if (/\?/.test(trimmed) || !isValidBoardId(trimmed)) return null;

  return trimmed;
}
