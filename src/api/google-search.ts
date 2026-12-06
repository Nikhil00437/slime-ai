/**
 * Search API - Direct fetch with CORS handling
 */

import { isPublicHttpUrl } from './web/ssrfGuard';

const CORS_PROXIES = [
  (url: string) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
  (url: string) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url: string) => `https://corsproxy.org/?${encodeURIComponent(url)}`,
];

function combineSignals(...signals: Array<AbortSignal | undefined>): AbortSignal {
  const active = signals.filter((signal): signal is AbortSignal => Boolean(signal));
  if (active.length === 0) return new AbortController().signal;
  if (active.length === 1) return active[0];

  const controller = new AbortController();
  for (const signal of active) {
    if (signal.aborted) {
      controller.abort();
      break;
    }
    signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  return controller.signal;
}

/**
 * Fetch search results via direct Google CSE
 */
export async function googleSearch(query: string, numResults = 10, signal?: AbortSignal): Promise<any[]> {
  if (!query || typeof query !== 'string') return [];

  const controller = new AbortController();
  const fetchSignal = combineSignals(controller.signal, signal);
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    const cseUrl = `https://cse.google.com/cse?cx=031f85cf6daa24759&q=${encodeURIComponent(query)}`;
    const res = await fetch(cseUrl, { signal: fetchSignal, headers: { 'User-Agent': 'Mozilla/5.0' } });
    clearTimeout(timeoutId);
    if (res.ok) {
      const html = await res.text();
      return parseSearchResults(html, numResults);
    }
  } catch (e) {
    clearTimeout(timeoutId);
    // A caller cancellation must not be mistaken for a provider failure.
    if (signal?.aborted) throw e;
    console.log('[Search] Error:', e);
  }

  return [];
}

/**
 * Fetch webpage content with CORS proxy fallback
 */
export async function googleFetch(url: string, maxLength = 15000, signal?: AbortSignal): Promise<{ content: string; url: string; source: string }> {
  if (!url) return { content: '', url: '', source: '' };

  // Never hand a private/loopback/link-local target to a CORS proxy: the
  // proxy fetches it server-side and would return the internal body.
  if (!isPublicHttpUrl(url)) {
    return { content: '', url, source: 'blocked' };
  }

  const tryFetch = async (target: string, outerSignal?: AbortSignal): Promise<{ content: string; url: string; source: string } | null> => {
    const controller = new AbortController();
    const fetchSignal = combineSignals(controller.signal, outerSignal);
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(target, {
        signal: fetchSignal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const html = await res.text();
        const text = html.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
          .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, maxLength);
        return { content: text, url, source: target === url ? 'direct' : 'proxy' };
      }
    } catch (e) {
      clearTimeout(timeoutId);
      // A caller cancellation must not be mistaken for a provider failure.
      if (outerSignal?.aborted) throw e;
      console.log('[Fetch] Error:', e);
    }
    return null;
  };

  // Try direct first
  const direct = await tryFetch(url, signal);
  if (direct) return direct;

  // Try CORS proxies
  for (const proxyFn of CORS_PROXIES) {
    const proxyUrl = proxyFn(url);
    const result = await tryFetch(proxyUrl, signal);
    if (result) return result;
  }

  return { content: '', url, source: '' };
}

function parseSearchResults(html: string, limit: number): any[] {
  const results: any[] = [];
  const seen = new Set<string>();
  const regex = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([^<]+)<\/a>/gi;
  let match, count = 0;
  while ((match = regex.exec(html)) !== null && count < limit) {
    const url = match[1];
    const title = match[2].replace(/<[^>]+>/g, '').trim();
    if (url?.startsWith('http') && title && !seen.has(url) &&
        !url.includes('google') && !url.includes('youtube') && title.length < 200) {
      seen.add(url);
      results.push({ title, url, snippet: '', source: 'search' });
      count++;
    }
  }
  return results;
}