/**
 * Escape text for safe interpolation into an HTML document.
 *
 * The print-to-PDF export opens a window from the app origin and writes a
 * full document into it. Any unescaped conversation title or message body
 * therefore runs with the app's origin (and its stored API keys), so all
 * dynamic values must be HTML-escaped before they are embedded.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Build the standalone HTML document used by the browser print-to-PDF
 * export. The body is a single <pre> block because the export is a text
 * dump of the conversation, not a renderer: markdown stays visible as
 * text and any HTML in it is shown literally instead of executing.
 */
export function buildPrintDocument(title: string, content: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head><body><pre>${escapeHtml(content)}</pre></body></html>`;
}