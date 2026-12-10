/**
 * Writes text to the clipboard. Always returns a promise, which rejects when
 * the Clipboard API is missing (e.g. non-secure contexts), throws, or denies access.
 */
export const copyText = text =>
  new Promise(resolve => resolve(navigator.clipboard.writeText(text)));
