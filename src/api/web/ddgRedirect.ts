/**
 * Resolve a DuckDuckGo `/l/?uddg=...` redirect URL to its destination.
 *
 * DDG's HTML search results page wraps every external link in a
 * `/l/?uddg=<urlencoded-target>` redirect (so the click is logged
 * server-side). The URLs the user sees in the page source are the
 * redirects, not the destinations. Most parsers that grab the `href`
 * attribute end up with a `duckduckgo.com/l/?uddg=...` URL and a
 * clickable-but-broken result list.
 *
 * This function:
 *   1. Normalizes protocol-relative (`//...`) and root-relative (`/...`)
 *      URLs to full https URLs against the `html.duckduckgo.com` host.
 *   2. If the URL is a `/l/` redirect on a `duckduckgo.com` host, extracts
 *      the `uddg` query parameter and returns the destination.
 *   3. Otherwise, returns the URL unchanged.
 *
 * Ported from `services/search/providers.py::_resolve_ddg_redirect`.
 * Pure: no I/O.
 */

function isDdgHost(host: string | null | undefined): boolean {
  if (!host) return false;
  const lower = host.toLowerCase();
  return lower === 'duckduckgo.com' || lower.endsWith('.duckduckgo.com');
}

export function resolveDdgRedirect(raw: string): string {
  if (!raw) return raw;
  let resolved = raw;
  if (resolved.startsWith('//')) {
    resolved = 'https:' + resolved;
  } else if (resolved.startsWith('/')) {
    resolved = 'https://html.duckduckgo.com' + resolved;
  }
  try {
    const parsed = new URL(resolved);
    // Only follow /l/ redirects on duckduckgo.com hosts.
    if (isDdgHost(parsed.hostname) && parsed.pathname.replace(/\/$/, '') === '/l') {
      const uddg = parsed.searchParams.get('uddg');
      if (uddg) {
        try {
          // DDG double-encodes the uddg value; decodeURIComponent
          // handles both single- and double-encoded forms safely.
          return decodeURIComponent(uddg);
        } catch {
          return uddg;
        }
      }
    }
  } catch {
    // Malformed URL — pass through unchanged.
  }
  return resolved;
}
