import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

// Regression guard for a real production bug: the auto-compact `useEffect`
// used to sit *inside* `sendMessage`'s body (mis-indented to look
// top-level). React throws "Invalid hook call" the moment `sendMessage`
// runs — which aborted every send before the request reached the provider
// (LM Studio never saw the POST). This test keeps hook calls out of
// `sendMessage`'s body by construction.
describe('ChatContext hook placement', () => {
  const src = readFileSync(join(import.meta.dirname, 'ChatContext.tsx'), 'utf8');

  function sendMessageBody(): string {
    const marker = 'const sendMessage = useCallback(';
    const start = src.indexOf(marker);
    expect(start).toBeGreaterThan(-1);
    const bodyStart = src.indexOf('{', start);
    expect(bodyStart).toBeGreaterThan(-1);
    // Strip template literals so `${...}` braces don't break the scan.
    const clean = src.replace(/`(?:\\.|[^`\\])*`/g, '""');
    let depth = 0;
    for (let i = bodyStart; i < clean.length; i++) {
      if (clean[i] === '{') depth++;
      else if (clean[i] === '}') {
        depth--;
        if (depth === 0) return src.slice(bodyStart, i + 1);
      }
    }
    throw new Error('sendMessage body never closes');
  }

  it('contains no React hook calls inside sendMessage', () => {
    const hookCalls = sendMessageBody().match(/\buse(?:Effect|State|Memo|Ref|Callback)\s*\(/g) || [];
    expect(hookCalls).toEqual([]);
  });
});
