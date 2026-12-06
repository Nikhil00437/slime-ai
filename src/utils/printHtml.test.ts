import { describe, it, expect } from 'vitest';
import { buildPrintDocument, escapeHtml } from './printHtml';

describe('printHtml', () => {
  it('escapes titles and content so markup cannot execute', () => {
    const html = buildPrintDocument(
      '<img src=x onerror=alert(1)>',
      '<script>alert(2)</script><svg onload=alert(3)></svg>',
    );

    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>alert(2)');
    expect(html).not.toContain('<svg onload=alert(3)');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&lt;script&gt;alert(2)&lt;/script&gt;');
    expect(html).toContain('&lt;svg onload=alert(3)&gt;');
  });

  it('escapes quotes and ampersands', () => {
    expect(escapeHtml(`a & b "c" 'd' <e>`)).toBe(
      'a &amp; b &quot;c&quot; &#39;d&#39; &lt;e&gt;',
    );
  });
});