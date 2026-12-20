import { render, screen } from '@testing-library/react';
import { describe, test, expect } from 'vitest';
import MarkdownContent from './MarkdownContent';

describe('MarkdownContent', () => {
  test('renders plain text', () => {
    render(<MarkdownContent content="Hello world" />);
    expect(screen.getByText('Hello world')).toBeInTheDocument();
  });

  test('renders bold text', () => {
    render(<MarkdownContent content="This is **bold** text" />);
    const bold = screen.getByText('bold');
    expect(bold.tagName).toBe('STRONG');
  });

  test('renders italic text', () => {
    render(<MarkdownContent content="This is *italic* text" />);
    const italic = screen.getByText('italic');
    expect(italic.tagName).toBe('EM');
  });

  test('renders inline code', () => {
    render(<MarkdownContent content="Use `console.log()` for debugging" />);
    const code = screen.getByText('console.log()');
    expect(code.tagName).toBe('CODE');
  });

  test('renders code blocks', () => {
    render(<MarkdownContent content={'```\nconst x = 1;\n```'} />);
    const codeBlock = screen.getByText('const x = 1;');
    expect(codeBlock.tagName).toBe('CODE');
    expect(codeBlock.closest('pre')).toBeInTheDocument();
  });

  test('renders links with correct attributes', () => {
    render(<MarkdownContent content="Visit [Example](https://example.com)" />);
    const link = screen.getByRole('link', { name: 'Example' });
    expect(link).toHaveAttribute('href', 'https://example.com');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveClass('auto-link');
  });

  test('renders bare URLs as links', () => {
    render(<MarkdownContent content="Check https://example.com for info" />);
    const link = screen.getByRole('link', { name: 'https://example.com' });
    expect(link).toHaveAttribute('href', 'https://example.com');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveClass('auto-link');
  });

  test.each([
    ['See https://example.com.', 'https://example.com'],
    ['Docs (https://example.com/a) here', 'https://example.com/a'],
    ['Is it https://example.com/page?', 'https://example.com/page'],
    ['Wow https://example.com!', 'https://example.com'],
  ])('excludes trailing punctuation from bare URL in %j', (content, url) => {
    const { container } = render(<MarkdownContent content={content} />);
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', url);
    expect(link.textContent).toBe(url);
    expect(container).toHaveTextContent(content);
  });

  test('renders unordered lists', () => {
    render(<MarkdownContent content={'- Item 1\n- Item 2\n- Item 3'} />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(screen.getByText('Item 1')).toBeInTheDocument();
    expect(screen.getByText('Item 2')).toBeInTheDocument();
    expect(screen.getByText('Item 3')).toBeInTheDocument();
  });

  test('renders ordered lists', () => {
    render(<MarkdownContent content={'1. First\n2. Second\n3. Third'} />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(3);
  });

  test('renders blockquotes', () => {
    render(<MarkdownContent content="> This is a quote" />);
    const blockquote = screen.getByText('This is a quote').closest('blockquote');
    expect(blockquote).toBeInTheDocument();
  });

  test('renders strikethrough', () => {
    render(<MarkdownContent content="This is ~~deleted~~ text" />);
    const del = screen.getByText('deleted');
    expect(del.tagName).toBe('DEL');
  });

  test('renders headings', () => {
    render(<MarkdownContent content="# Heading 1" />);
    const heading = screen.getByText('Heading 1');
    expect(heading.tagName).toBe('H1');
  });

  test('voids img tags for security', () => {
    const { container } = render(<MarkdownContent content="![alt](https://evil.com/xss.png)" />);
    expect(container.querySelector('img')).not.toBeInTheDocument();
  });

  test.each([
    ['<form action="https://evil.example"><input type=password placeholder="Re-enter password"><button>Go</button></form>', 'form, input, button'],
    ['<link rel="stylesheet" href="https://e.example/x.css">', 'link'],
    ['<div style="position:fixed;inset:0;background:red">overlay</div>', '[style]'],
    ['<audio src="https://e.example/a.mp3" autoplay></audio>', 'audio'],
    ['<object data="https://e.example/x"></object>', 'object'],
    ['<embed src="https://e.example/x">', 'embed'],
  ])('shows raw HTML %j as text instead of rendering it', (content, selector) => {
    const { container } = render(<MarkdownContent content={content} />);
    expect(container.querySelector(selector)).not.toBeInTheDocument();
    expect(container.querySelector('.markdown-content')).toHaveTextContent(content);
  });

  test('returns null for empty content', () => {
    const { container } = render(<MarkdownContent content="" />);
    expect(container.querySelector('.markdown-content')).not.toBeInTheDocument();
  });

  test('returns null for null content', () => {
    const { container } = render(<MarkdownContent content={null} />);
    expect(container.querySelector('.markdown-content')).not.toBeInTheDocument();
  });

  test('applies custom className', () => {
    const { container } = render(<MarkdownContent content="Test" className="custom-class" />);
    expect(container.querySelector('.markdown-content.custom-class')).toBeInTheDocument();
  });

  test('renders markdown-content wrapper class', () => {
    const { container } = render(<MarkdownContent content="Test" />);
    expect(container.querySelector('.markdown-content')).toBeInTheDocument();
  });

  test('renders mixed markdown content', () => {
    const content = '**Bold** and *italic* with `code` and a [link](https://example.com)';
    render(<MarkdownContent content={content} />);

    expect(screen.getByText('Bold').tagName).toBe('STRONG');
    expect(screen.getByText('italic').tagName).toBe('EM');
    expect(screen.getByText('code').tagName).toBe('CODE');
    expect(screen.getByRole('link', { name: 'link' })).toHaveAttribute('href', 'https://example.com');
  });

  describe('search highlight', () => {
    test('wraps case-insensitive matches in <mark>', () => {
      const { container } = render(<MarkdownContent content="Fix the Deploy and deploy again" highlight=" DEPLOY " />);
      const marks = container.querySelectorAll('mark.search-highlight');
      expect([...marks].map(mark => mark.textContent)).toEqual(['Deploy', 'deploy']);
      expect(container.textContent).toBe('Fix the Deploy and deploy again');
    });

    test('keeps Markdown formatting and links while highlighting inside them', () => {
      const { container } = render(<MarkdownContent content={'**bold term** and [a term](https://example.com)\nnext line'} highlight="term" />);
      expect(container.querySelector('strong mark.search-highlight')).toHaveTextContent('term');
      const link = screen.getByRole('link', { name: 'a term' });
      expect(link).toHaveAttribute('href', 'https://example.com');
      expect(link.querySelector('mark')).toHaveTextContent('term');
    });

    test('treats regex characters in the query literally', () => {
      const { container } = render(<MarkdownContent content="Costs (a+b) here" highlight="(a+b)" />);
      expect(container.querySelector('mark')).toHaveTextContent('(a+b)');
    });

    test('renders the same output as without highlight for an empty or blank query', () => {
      const content = 'Some **bold** [link](https://example.com)';
      const plain = render(<MarkdownContent content={content} />).container.innerHTML;
      expect(render(<MarkdownContent content={content} highlight="" />).container.innerHTML).toBe(plain);
      expect(render(<MarkdownContent content={content} highlight="   " />).container.innerHTML).toBe(plain);
      expect(document.querySelector('mark')).toBeNull();
    });
  });
});
