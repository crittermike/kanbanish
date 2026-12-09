const DATE_FORMAT = { month: 'short', day: 'numeric' };
const DATE_SEPARATOR = ' – ';

/**
 * Formats a date the way template board titles show it (e.g. "Dec 2").
 *
 * @param {Date} [date] - Defaults to now
 * @returns {string}
 */
export function formatBoardDate(date = new Date()) {
  return date.toLocaleDateString(undefined, DATE_FORMAT);
}

// Matches only strings formatBoardDate can produce for some day of the year,
// so it works in any locale without guessing the format.
function isBoardDate(text) {
  const day = new Date(2024, 0, 1); // leap year, so Feb 29 is included
  for (let i = 0; i < 366; i++) {
    if (formatBoardDate(day) === text) return true;
    day.setDate(day.getDate() + 1);
  }
  return false;
}

/**
 * Replaces a trailing " – <date>" suffix (as written by createBoardFromTemplate)
 * with today's date. Titles without that suffix are returned unchanged.
 *
 * @param {string} title
 * @param {Date} [date] - Defaults to now
 * @returns {string}
 */
export function refreshBoardTitleDate(title, date = new Date()) {
  if (!title) return title;
  const index = title.lastIndexOf(DATE_SEPARATOR);
  if (index <= 0) return title;
  const suffix = title.slice(index + DATE_SEPARATOR.length);
  if (!isBoardDate(suffix)) return title;
  return `${title.slice(0, index)}${DATE_SEPARATOR}${formatBoardDate(date)}`;
}
