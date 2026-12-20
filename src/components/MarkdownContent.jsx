import Markdown, { RuleType } from 'markdown-to-jsx';
import { memo, useMemo } from 'react';

/**
 * Custom link component that opens in new tab with security attrs.
 * Preserves the `auto-link` class for styling consistency.
 */
const MarkdownLink = ({ children, ...props }) => (
  <a
    {...props}
    target="_blank"
    rel="noopener noreferrer"
    className="auto-link"
  >
    {children}
  </a>
);

/**
 * Markdown rendering options for card/comment content.
 * - Links open in new tab with noopener/noreferrer
 * - Images are disabled (security + card compactness)
 * - Raw HTML is shown as text, so collaborators can't inject forms, styles, overlays or embeds
 * - iframes/scripts/etc. are voided
 * - Wrapper is a fragment to avoid extra DOM nesting
 */
const markdownOptions = {
  wrapper: 'span',
  forceWrapper: true,
  disableParsingRawHTML: true,
  overrides: {
    a: { component: MarkdownLink },
    // Void potentially dangerous elements
    img: () => null,
    iframe: () => null,
    script: () => null,
    style: () => null,
    // Keep headings but downsize them for card context
    h1: { props: { className: 'md-heading' } },
    h2: { props: { className: 'md-heading' } },
    h3: { props: { className: 'md-heading' } },
    h4: { props: { className: 'md-heading' } },
    h5: { props: { className: 'md-heading' } },
    h6: { props: { className: 'md-heading' } },
  },
};

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Wraps the matches of `regex` (one capturing group) in `text` with <mark> elements.
 */
const highlightText = (text, regex, keyPrefix) => {
  const parts = text.split(regex);
  if (parts.length === 1) {
    return text;
  }
  return parts.map((part, i) => (
    i % 2 === 1
      ? <mark key={`${keyPrefix}-${i}`} className="search-highlight">{part}</mark>
      : part
  ));
};

/**
 * Renders Markdown content as React components.
 * Supports: **bold**, *italic*, `code`, ```code blocks```, [links], - lists,
 * > blockquotes, ~~strikethrough~~
 *
 * Uses markdown-to-jsx for component-based rendering (no dangerouslySetInnerHTML).
 */
const MarkdownContent = ({ content, className = '', highlight = '' }) => {
  // Memoize the content to avoid re-parsing on every render
  const normalizedContent = useMemo(() => {
    if (!content || typeof content !== 'string') {
      return '';
    }
    return content;
  }, [content]);

  const query = typeof highlight === 'string' ? highlight.trim() : '';

  // Only text nodes are highlighted, so Markdown formatting and links render as usual
  const options = useMemo(() => {
    if (!query) {
      return markdownOptions;
    }
    const regex = new RegExp(`(${escapeRegExp(query)})`, 'gi');
    return {
      ...markdownOptions,
      renderRule: (next, node, _renderChildren, state) => (
        node.type === RuleType.text
          ? highlightText(node.text, regex, state.key ?? 'h')
          : next()
      ),
    };
  }, [query]);

  if (!normalizedContent) {
    return null;
  }

  return (
    <div className={`markdown-content ${className}`.trim()}>
      <Markdown options={options}>
        {normalizedContent}
      </Markdown>
    </div>
  );
};

export default memo(MarkdownContent);
