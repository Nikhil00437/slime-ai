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
  { network: 0x64400000, broadcast: 0x647fffff },
];

/** IPv4 address in dotted-quad form. */
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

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
 * Expand a literal IPv6 address (optionally with a trailing dotted-quad
 * tail) into eight 16-bit groups. Returns null if the input is not a
 * valid IPv6 address. Handles zone IDs (`fe80::1%eth0`) by ignoring the
 * zone, and embedded IPv4 (`::ffff:127.0.0.1`, `2001:db8::192.0.2.1`).
 */
function expandIpv6(addr: string): number[] | null {
  let s = addr.toLowerCase().trim();
  const zone = s.indexOf('%');
  if (zone !== -1) s = s.slice(0, zone);

  const v4Tail = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (v4Tail) {
    const v4 = parseIpv4(v4Tail[1]);
    if (v4 === null) return null;
    const high = ((v4 >>> 16) & 0xffff).toString(16);
    const low = (v4 & 0xffff).toString(16);
    s = `${s.slice(0, v4Tail.index)}${high}:${low}`;
  }

  const halves = s.split('::');
  if (halves.length > 2) return null;

  const parseGroup = (part: string): number[] => {
    if (part === '') return [];
    return part.split(':').map((group) => {
      if (!/^[0-9a-f]{1,4}$/.test(group)) return NaN;
      return parseInt(group, 16);
    });
  };

  const left = parseGroup(halves[0]);
  const right = halves.length === 2 ? parseGroup(halves[1]) : [];
  if (left.some((n) => !Number.isFinite(n)) || right.some((n) => !Number.isFinite(n))) {
    return null;
  }

  if (halves.length === 2) {
    const missing = 8 - left.length - right.length;
    if (missing < 0) return null;
    return [...left, ...Array<number>(missing).fill(0), ...right];
  }
  if (left.length !== 8) return null;
  return left;
}

/**
 * Test whether an IPv6 address (already unwrapped from `[...]`) is in
 * a private/reserved range we block:
 *   - `::` and `::1` — unspecified / loopback
 *   - `fc00::/7` — unique local (fc.. and fd..)
 *   - `fe80::/10` — link-local
 *   - `::ffff:0:0/96` — IPv4-mapped (the tail is checked as IPv4)
 *   - `::/96` — IPv4-compatible (the tail is checked as IPv4)
 *
 * Anything outside these (public v6) is allowed.
 */
function isBlockedIpv6(addr: string): boolean {
  const groups = expandIpv6(addr);
  if (groups === null) {
    // Fail closed on anything that looks like IPv6 but cannot be parsed.
    return addr.includes(':');
  }

  if (groups.every((g) => g === 0)) return true; // ::
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true; // ::1

  // Unique local (fc00::/7)
  if ((groups[0] & 0xfe00) === 0xfc00) return true;
  // Link-local (fe80::/10)
  if ((groups[0] & 0xffc0) === 0xfe80) return true;

  const embeddedV4 = (high: number, low: number) =>
    isBlockedIpv4((((high & 0xffff) << 16) | (low & 0xffff)) >>> 0);

  // IPv4-mapped (::ffff:0:0/96)
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return embeddedV4(groups[6], groups[7]);
  }
  // IPv4-compatible (::/96), excluding :: and ::1 handled above
  if (groups.slice(0, 6).every((g) => g === 0) && groups[5] === 0) {
    return embeddedV4(groups[6], groups[7]);
  }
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
    // DNS root trailing dot: "localhost." still resolves to localhost.
    const lower = host.toLowerCase().replace(/\.+$/, '');
    if (!lower) return false;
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
