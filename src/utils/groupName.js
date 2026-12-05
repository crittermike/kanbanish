const DEFAULT_GROUP_NAME_LENGTH = 40;
// Leading headings, blockquotes, bullet/numbered list markers and task boxes
// (blockquotes need no space after `>`; the others do)
const LEADING_MARKERS = /^\s*(?:>\s*|(?:#+|[-*+]|\d+[.)]|\[[ x]\])(?:\s+|$))*/i;

// First line of the card's text, stripped of markdown markers and truncated
export const getDefaultGroupName = content => {
  const firstLine = (content || '')
    .split('\n')
    .map(line => line.replace(LEADING_MARKERS, '').replace(/[*_`~]/g, '').trim())
    .find(Boolean);
  if (!firstLine) {
    return 'New Group';
  }
  return firstLine.length > DEFAULT_GROUP_NAME_LENGTH
    ? `${firstLine.slice(0, DEFAULT_GROUP_NAME_LENGTH - 1).trimEnd()}…`
    : firstLine;
};
