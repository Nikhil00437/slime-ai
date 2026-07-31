import { describe, it, expect } from 'vitest';
import { renderMarkdown } from '../markdown';

describe('renderMarkdown', () => {
  it('wraps plain text in a paragraph', () => {
    expect(renderMarkdown('hello')).toBe('<p>hello</p>');
  });

  it('renders **bold** text', () => {
    expect(renderMarkdown('**bold**')).toMatch(/<strong>bold<\/strong>/);
  });

  it('renders *italic* text', () => {
    expect(renderMarkdown('*italic*')).toMatch(/<em>italic<\/em>/);
  });

  it('renders inline `code`', () => {
    expect(renderMarkdown('use `code`')).toMatch(/<code>code<\/code>/);
  });

  it('renders fenced code blocks', () => {
    const md = '```\nconst x = 1;\n```';
    expect(renderMarkdown(md)).toContain('<pre><code>');
    expect(renderMarkdown(md)).toContain('const x = 1;');
  });

  it('renders fenced code blocks with language', () => {
    const md = '```js\nconst x = 1;\n```';
    expect(renderMarkdown(md)).toContain('<pre><code class="language-js">');
  });

  it('renders unordered lists', () => {
    const md = '- one\n- two\n- three';
    const html = renderMarkdown(md);
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>one</li>');
    expect(html).toContain('<li>two</li>');
    expect(html).toContain('<li>three</li>');
    expect(html).toContain('</ul>');
  });

  it('renders headings', () => {
    expect(renderMarkdown('## Hello')).toContain('<h2>Hello</h2>');
    expect(renderMarkdown('# Big')).toContain('<h1>Big</h1>');
  });

  it('renders links', () => {
    const html = renderMarkdown('[text](http://example.com)');
    expect(html).toContain('<a href="http://example.com">text</a>');
  });

  it('does not XSS via attribute injection', () => {
    const html = renderMarkdown('[x](javascript:alert(1))');
    expect(html).not.toContain('javascript:');
  });

  it('escapes HTML in regular text', () => {
    expect(renderMarkdown('<script>alert(1)</script>')).toContain('&lt;');
  });

  it('renders newlines as <br>', () => {
    expect(renderMarkdown('line1\nline2')).toContain('<br>');
  });
});
