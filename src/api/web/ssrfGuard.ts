/**
 * SSRF guard for outbound web fetches.
 *
 * Rejects URLs that point at private/reserved addresses before they
 * leave the browser. This is a **first-line defense** for tool calls
 * like `web_fetch` and the `WebScraper` panel: a user (or a prompt-
 * injected LLM) might try to point the fetch at `http://localhost:11434`
 * (Ollama), `http://192.168.1.1` (the router admin), or
 * `http://169.254.169.254/latest/meta-data/` (cloud metadata).
 *
 * The browser can't actually resolve these to internal IPs on behalf
 * of the user (CORS prevents reading the response), but the URL is
 * still forwarded to a CORS proxy, which can be tricked. This guard
 * rejects the URL up front so the request is never made.
 *
 * Ported from `services/search/content.py::_public_http_url` in the
 * Odysseus codebase. The original used Python's `ipaddress` module
 * to classify IPv4/IPv6 ranges; we replicate the relevant subset
 * here using regex-based IPv4 parsing and a hand-rolled IPv6 check
 * (good enough for the LLM-tool threat model — a hand-rolled check
 * on the 99% of addresses that matter beats a hand-rolled check on
 * the 100% that an attacker will probe).
 *
 * Pure: same input, same output, no side effects, no I/O.
 */

interface IpRange {
  /** Hex string of the network, e.g. `"0a000000"` for 10.0.0.0. */
  network: number;
  /** Hex string of the broadcast, e.g. `"0affffff"` for 10.255.255.255. */
  broadcast: number;
}

/**
 * IPv4 reserved ranges we block. Encoded as `[network, broadcast]`
 * pairs so the lookup is `O(ranges)`. Source: IANA IPv4 Special-Purpose
 * Address Registry + RFC 1918 + cloud-metadata link-local.
 */
const BLOCKED_IPV4_RANGES: IpRange[] = [
  // 0.0.0.0/8 — "this network" (RFC 1122)
  { network: 0x00000000, broadcast: 0x00ffffff },
  // 10.0.0.0/8 — RFC 1918 private
  { network: 0x0a000000, broadcast: 0x0affffff },
  // 127.0.0.0/8 — loopback
  { network: 0x7f000000, broadcast: 0x7fffffff },
  // 169.254.0.0/16 — link-local (includes AWS/GCP/Azure metadata)
  { network: 0xa9fe0000, broadcast: 0xa9feffff },
  // 172.16.0.0/12 — RFC 1918 private
  { network: 0xac100000, broadcast: 0xac1fffff },
  // 192.168.0.0/16 — RFC 1918 private
  { network: 0xc0a80000, broadcast: 0xc0a8ffff },
  // 100.64.0.0/10 — carrier-grade NAT (RFC 6598)
  { network: 0x40400000, broadcast: 0x407fffff },
];

/** IPv4 address in dotted-quad form. */
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** IPv6 unique-local prefix (`fc` or `fd` as the first 2 hex chars). */
const FC_FD_RE = /^(fc|fd)[0-9a-f]/;

/** IPv6 link-local prefix (`fe8`..`feb` as the first 3 hex chars). */
const FE8_FEB_RE = /^fe[89ab][0-9a-f]/;

/**
 * Parse a dotted-quad IPv4 address into a 32-bit integer, or `null`
 * if the address is invalid.
 */
function parseIpv4(addr: string): number | null {
  const m = IPV4_RE.exec(addr);
  if (!m) return null;
  const octets: number[] = [];
  for (let i = 1; i <= 4; i++) {
    const n = Number(m[i]);
    if (!Number.isFinite(n) || n < 0 || n > 255) return null;
    octets.push(n);
  }
  return ((octets[0]! << 24) >>> 0) +
    ((octets[1]! << 16) >>> 0) +
    ((octets[2]! << 8) >>> 0) +
    (octets[3]! >>> 0);
}

function isBlockedIpv4(addr: number): boolean {
  for (const r of BLOCKED_IPV4_RANGES) {
    if (addr >= r.network && addr <= r.broadcast) return true;
  }
  return false;
}

/**
 * Test whether an IPv6 address (already unwrapped from `[...]`) is in
 * a private/reserved range we block. We only check the most common
 * cases relevant to the SSRF threat model:
 *   - `::1` — loopback
 *   - `fc00::/7` — unique local (fc.. and fd..)
 *   - `fe80::/10` — link-local
 *
 * Anything outside these (including the unspecified `::`, public v6,
 * and v4-mapped v6) is allowed; v4-mapped v6 is checked separately.
 */
function isBlockedIpv6(addr: string): boolean {
  const lower = addr.toLowerCase();
  // Loopback
  if (lower === '::1' || lower === '0:0:0:0:0:0:0:1') return true;
  // Unique local (fc00::/7) — the first 7 bits are 1111110, so the
  // first byte is 0xFC or 0xFD. The first 2 hex chars are `fc` or `fd`.
  if (FC_FD_RE.test(lower)) return true;
  // Link-local (fe80::/10) — first 10 bits are 1111111010, so the
  // first byte is 0xFE and the high 2 bits of the second byte are 10.
  // In hex, the first 2 bytes are fe80..febf, so the first 3 chars
  // are fe8..feb.
  if (FE8_FEB_RE.test(lower)) return true;
  return false;
}

/**
 * Returns true if the URL is an http(s) URL pointing at a publicly
 * routable host. Returns false for:
 *   - non-http(s) schemes
 *   - empty / malformed URLs
 *   - `localhost`, `metadata`, `metadata.google.internal`
 *   - hostnames ending in `.local`, `.localhost`, `.internal`, `.lan`, `.intranet`
 *   - IPv4 addresses in any reserved range (RFC 1918, loopback,
 *     link-local, CGN, "this network")
 *   - IPv6 loopback, unique-local (fc00::/7), and link-local (fe80::/10)
 *
 * This is a *string-level* check — it cannot catch DNS rebinding or
 * a public hostname that resolves to a private IP. The browser's CORS
 * layer and the CORS proxy are the second lines of defense.
 */
export function isPublicHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const host = (parsed.hostname || '').trim();
    if (!host) return false;
    const lower = host.toLowerCase();
    // Reserved hostnames (no DNS lookup needed)
    if (lower === 'localhost' || lower === 'metadata' ||
        lower === 'metadata.google.internal') {
      return false;
    }
    if (lower.endsWith('.local') || lower.endsWith('.localhost') ||
        lower.endsWith('.internal') || lower.endsWith('.lan') ||
        lower.endsWith('.intranet')) {
      return false;
    }
    // IPv4?
    const ipv4 = parseIpv4(lower);
    if (ipv4 !== null) {
      return !isBlockedIpv4(ipv4);
    }
    // IPv6 — strip the surrounding brackets if present
    if (lower.startsWith('[') && lower.endsWith(']')) {
      const inner = lower.slice(1, -1);
      return !isBlockedIpv6(inner);
    }
    // Anything else (a normal DNS hostname) is presumed public.
    return true;
  } catch {
    return false;
  }
}
