const DATE_FORMAT = { month: 'short', day: 'numeric' };
const DATE_SEPARATOR = ' – ';

// Years of known board dates checked before the target date. Non-Gregorian
// calendars (Persian, Hebrew, Islamic, ...) only produce some dates in certain
// years, and their leap cycles repeat within this span.
const LOOKBACK_YEARS = 30;

/**
 * Formats a date the way template board titles show it (e.g. "Dec 2").
 *
 * @param {Date} [date] - Defaults to now
 * @param {string} [locale] - Defaults to the user's locale
 * @returns {string}
 */
export function formatBoardDate(date = new Date(), locale = undefined) {
  return date.toLocaleDateString(locale, DATE_FORMAT);
}

const boardDateCache = new Map();

// Every string formatBoardDate can produce in the locale between LOOKBACK_YEARS
// before and one year after `date`, so matching works in any locale and
// calendar without guessing the format.
function getBoardDates(date, locale) {
  const formatter = new Intl.DateTimeFormat(locale, DATE_FORMAT);
  const { locale: resolvedLocale, calendar } = formatter.resolvedOptions();
  const endYear = date.getFullYear() + 1;
  const key = `${resolvedLocale}|${calendar}|${endYear}`;
  if (!boardDateCache.has(key)) {
    const dates = new Set();
    const day = new Date(endYear - LOOKBACK_YEARS, 0, 1);
    const end = new Date(endYear + 1, 0, 1);
    while (day < end) {
      dates.add(formatter.format(day));
      day.setDate(day.getDate() + 1);
    }
    boardDateCache.set(key, dates);
  }
  return boardDateCache.get(key);
}

/**
 * Replaces a trailing " – <date>" suffix (as written by createBoardFromTemplate)
 * with today's date. Titles without that suffix are returned unchanged.
 *
 * @param {string} title
 * @param {Date} [date] - Defaults to now
 * @param {string} [locale] - Defaults to the user's locale
 * @returns {string}
 */
export function refreshBoardTitleDate(title, date = new Date(), locale = undefined) {
  if (!title) return title;
  const index = title.lastIndexOf(DATE_SEPARATOR);
  if (index <= 0) return title;
  const suffix = title.slice(index + DATE_SEPARATOR.length);
  if (!getBoardDates(date, locale).has(suffix)) return title;
  return `${title.slice(0, index)}${DATE_SEPARATOR}${formatBoardDate(date, locale)}`;
}
