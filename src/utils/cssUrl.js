/**
 * Wraps a URL in a quoted CSS `url("...")` value. Quotes and backslashes are
 * escaped and newlines dropped, so spaces, parentheses or quotes in the URL
 * can't break the declaration or add extra background layers.
 *
 * @param {string} url
 * @returns {string}
 */
export const toCssUrl = (url) =>
  `url("${url.replace(/[\n\r\f]/g, '').replace(/[\\"]/g, '\\$&')}")`;
