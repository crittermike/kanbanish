import React from 'react';

/**
 * Text-to-link conversion utilities.
 */

// URL regex for detecting HTTP/HTTPS URLs
const URL_REGEX = /https?:\/\/(?:www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b(?:[-a-zA-Z0-9()@:%_+.~#?&=/]*)/;

const TRAILING_PUNCTUATION = '.,!?:;';

const countChar = (str, char) => str.split(char).length - 1;

/**
 * Removes trailing sentence punctuation from a matched URL, plus a trailing
 * ")" that has no matching "(" in the URL.
 * @param {string} url - The matched URL
 * @returns {string} The URL without trailing punctuation
 */
function trimTrailingPunctuation(url) {
  let end = url.length;
  while (end > 0) {
    const last = url[end - 1];
    if (TRAILING_PUNCTUATION.includes(last)) {
      end -= 1;
    } else if (last === ')' && countChar(url.slice(0, end), ')') > countChar(url.slice(0, end), '(')) {
      end -= 1;
    } else {
      break;
    }
  }
  return url.slice(0, end);
}

/**
 * Converts URLs in text to clickable links.
 * @param {string} text - The text that may contain URLs
 * @returns {React.ReactNode|React.ReactNode[]} Text with URLs converted to anchor elements
 */
export function linkifyText(text) {
  if (!text || typeof text !== 'string') {
    return text;
  }

  if (!URL_REGEX.test(text)) {
    return text;
  }

  const parts = [];
  const appendText = (segment) => {
    if (!segment) {
      return;
    }
    const lastIndex = parts.length - 1;
    if (lastIndex >= 0 && typeof parts[lastIndex] === 'string') {
      parts[lastIndex] += segment;
    } else {
      parts.push(segment);
    }
  };

  const globalRegex = new RegExp(URL_REGEX.source, 'g');
  let cursor = 0;
  for (const match of text.matchAll(globalRegex)) {
    const url = trimTrailingPunctuation(match[0]);
    appendText(text.slice(cursor, match.index));
    if (url && URL_REGEX.test(url)) {
      parts.push({ url });
    } else {
      appendText(url);
    }
    cursor = match.index + url.length;
  }
  appendText(text.slice(cursor));

  return parts.map((part, index) => {
    if (typeof part === 'string') {
      return part;
    }
    return React.createElement('a', {
      key: index,
      href: part.url,
      target: '_blank',
      rel: 'noopener noreferrer',
      className: 'auto-link'
    }, part.url);
  });
}
