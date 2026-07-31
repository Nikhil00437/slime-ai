/**
 * Lightweight markdown-to-HTML renderer for the Electron renderer.
 *
 * Pure function with no DOM dependencies — testable in vitest and safe
 * to run in the main process. Handles the subset of markdown that
 * LLM responses typically produce: fenced code blocks, inline code,
 * bold, italic, links, lists, headings, and paragraphs.
 */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isSafeLink(href: string): boolean {
  return /^(https?:\/\/|mailto:|\/)/.test(href);
}

function renderInline(text: string): string {
  // Must be applied in the right order: code first (to preserve its contents),
  // then images, links, bold, italic.
  let s = escapeHtml(text);

  // Inline code: `code`
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Images: ![alt](url) — strip src for safety, just show alt in italic
  s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<em>[image: $1]</em>');

  // Links: [text](url)
  s = s.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    (_m, text: string, url: string) =>
      isSafeLink(url)
        ? `<a href="${escapeHtml(url)}">${text}</a>`
        : text,
  );

  // Bold: **text** or __text__
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');

  // Italic: *text* or _text_
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  s = s.replace(/_([^_]+)_/g, '<em>$1</em>');

  return s;
}

export function renderMarkdown(md: string): string {
  if (!md.trim()) return '';

  const lines = md.split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    const fenceMatch = line.match(/^```(\w*)/);
    if (fenceMatch) {
      const lang = fenceMatch[1];
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing ```
      const codeContent = escapeHtml(codeLines.join('\n'));
      if (lang) {
        out.push(`<pre><code class="language-${escapeHtml(lang)}">${codeContent}</code></pre>`);
      } else {
        out.push(`<pre><code>${codeContent}</code></pre>`);
      }
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,6})\s+(.+)/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = renderInline(headingMatch[2]);
      out.push(`<h${level}>${content}</h${level}>`);
      i++;
      continue;
    }

    // Unordered list
    if (line.match(/^[-*+]\s+/)) {
      const items: string[] = [];
      while (i < lines.length && lines[i].match(/^[-*+]\s+/)) {
        const itemContent = renderInline(lines[i].replace(/^[-*+]\s+/, ''));
        items.push(`<li>${itemContent}</li>`);
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Paragraph (collect contiguous non-empty, non-special lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i] !== '' &&
      !lines[i].startsWith('```') &&
      !lines[i].startsWith('#') &&
      !lines[i].match(/^[-*+]\s+/)
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    if (paraLines.length > 0) {
      const joined = paraLines.join('\n');
      const rendered = renderInline(joined);
      out.push(`<p>${rendered.replace(/\n/g, '<br>')}</p>`);
    }

    // Empty line — skip
    if (i < lines.length && lines[i] === '') {
      i++;
    }
  }

  return out.join('\n');
}
