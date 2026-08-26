import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MarkdownRenderer } from './MarkdownRenderer';

describe('MarkdownRenderer', () => {
  it('renders standard markdown text and headings', () => {
    const content = `# Hello World

This is **bold** text.`;
    render(<MarkdownRenderer content={content} />);
    expect(screen.getByText('Hello World')).toBeInTheDocument();
    expect(screen.getByText('bold')).toBeInTheDocument();
  });

  it('renders a code block with language and copy button', () => {
    const code = '```python\nprint("hello")\n```';
    render(<MarkdownRenderer content={code} />);
    expect(screen.getByText('Python')).toBeInTheDocument();
    expect(screen.getByText('Copy')).toBeInTheDocument();
  });

  it('renders Run button for runnable languages like javascript and typescript', () => {
    const jsCode = '```javascript\nconsole.log("hello world");\n```';
    render(<MarkdownRenderer content={jsCode} />);
    expect(screen.getByText('Run')).toBeInTheDocument();
  });

  it('does not render Run button for non-runnable languages like python or css', () => {
    const pyCode = '```python\nprint("hello")\n```';
    render(<MarkdownRenderer content={pyCode} />);
    expect(screen.queryByText('Run')).toBeNull();
  });

  it('renders blockquote callout with rounded card styling', () => {
    const blockquote = '> This is a critical note in a callout.';
    render(<MarkdownRenderer content={blockquote} />);
    const quote = screen.getByText(/This is a critical note in a callout/i);
    expect(quote).toBeInTheDocument();
    const blockquoteEl = quote.closest('blockquote');
    expect(blockquoteEl).toBeInTheDocument();
    expect(blockquoteEl?.className).toContain('rounded-xl');
    expect(blockquoteEl?.className).toContain('border-dark-800/80');
  });

  it('renders markdown tables with proper headers and data', () => {
    const tableMd = `| Feature | Status |
| --- | --- |
| TTS | Complete |
| Memory | Verified |`;
    render(<MarkdownRenderer content={tableMd} />);
    expect(screen.getByText('Feature')).toBeInTheDocument();
    expect(screen.getByText('Status')).toBeInTheDocument();
    expect(screen.getByText('TTS')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
  });
});

