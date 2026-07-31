/**
 * Search API - Direct fetch with CORS handling
 */

const CORS_PROXIES = [
  (url: string) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
  (url: string) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url: string) => `https://corsproxy.org/?${encodeURIComponent(url)}`,
];

/**
 * Fetch search results via direct Google CSE
 */
export async function googleSearch(query: string, numResults = 10): Promise<any[]> {
  if (!query || typeof query !== 'string') return [];

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    const cseUrl = `https://cse.google.com/cse?cx=031f85cf6daa24759&q=${encodeURIComponent(query)}`;
    const res = await fetch(cseUrl, { signal: controller.signal, headers: { 'User-Agent': 'Mozilla/5.0' } });
    clearTimeout(timeoutId);
    if (res.ok) {
      const html = await res.text();
      return parseSearchResults(html, numResults);
    }
  } catch (e) {
    clearTimeout(timeoutId);
    console.log('[Search] Error:', e);
  }

  return [];
}

/**
 * Fetch webpage content with CORS proxy fallback
 */
export async function googleFetch(url: string, maxLength = 15000): Promise<{ content: string; url: string; source: string }> {
  if (!url) return { content: '', url: '', source: '' };

  const tryFetch = async (fetchUrl: string): Promise<{ content: string; url: string; source: string } | null> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(fetchUrl, {
        signal: controller.signal,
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
        return { content: text, url, source: fetchUrl === url ? 'direct' : 'proxy' };
      }
    } catch (e) {
      clearTimeout(timeoutId);
      console.log('[Fetch] Error:', e);
    }
    return null;
  };

  // Try direct first
  const direct = await tryFetch(url);
  if (direct) return direct;

  // Try CORS proxies
  for (const proxyFn of CORS_PROXIES) {
    const proxyUrl = proxyFn(url);
    const result = await tryFetch(proxyUrl);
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