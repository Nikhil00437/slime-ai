"""SSRF defenses for the scraper, with no third-party dependencies.

Kept separate from ``api_server`` so the security-critical URL checks can be
tested without installing crawl4ai/FastAPI.
"""

import ipaddress
import socket
import urllib.error
import urllib.request
from typing import Optional
from urllib.parse import unquote, urljoin, urlparse

BLOCKED_NETWORKS = [
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("169.254.0.0/16"),
    ipaddress.ip_network("0.0.0.0/8"),
    ipaddress.ip_network("100.64.0.0/10"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
]

BLOCKED_SCHEMES = {"file", "ftp", "gopher", "data", "javascript", "blob"}


def validate_url(url: str) -> str:
    """Validate a URL against SSRF targets; raise ValueError when unsafe."""
    if not url or not isinstance(url, str):
        raise ValueError("URL must be a non-empty string")

    url_clean = url.strip()
    if len(url_clean) > 2048:
        raise ValueError("URL exceeds maximum length of 2048 characters")

    if "%" in url_clean:
        parsed_decoded = urlparse(unquote(url_clean))
        if parsed_decoded.scheme.lower() in BLOCKED_SCHEMES:
            raise ValueError("URL contains encoded unsafe scheme")

    parsed = urlparse(url_clean)
    if parsed.scheme.lower() not in ("http", "https"):
        raise ValueError(f"Blocked scheme: '{parsed.scheme}'. Only http and https are allowed.")

    hostname = parsed.hostname
    if not hostname:
        raise ValueError("Invalid URL: missing hostname")
    if hostname.lower() in ("localhost", "0.0.0.0", "127.0.0.1", "[::1]", "localhost.localdomain"):
        raise ValueError("Access to localhost is forbidden")

    try:
        resolved_info = socket.getaddrinfo(hostname, None)
    except socket.gaierror as exc:
        raise ValueError(f"DNS resolution failed for hostname: {hostname}") from exc

    for _, _, _, _, sockaddr in resolved_info:
        ip = ipaddress.ip_address(sockaddr[0])
        # IPv4-mapped (::ffff:127.0.0.1) and compatible (::127.0.0.1)
        # literals would otherwise never match the IPv4 blocklist.
        candidates = [ip]
        if isinstance(ip, ipaddress.IPv6Address) and ip.packed[:10] == b"\x00" * 10:
            # Covers both ::ffff:a.b.c.d and ::a.b.c.d (Python's
            # .sixtofour is not populated for the latter on all versions).
            candidates.append(ipaddress.IPv4Address(ip.packed[12:16]))
        for candidate in candidates:
            for net in BLOCKED_NETWORKS:
                if candidate in net:
                    raise ValueError(f"Access to internal/private IP network ({candidate}) is forbidden")

    return url_clean


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def resolve_safe_url(url: str, opener: Optional[urllib.request.OpenerDirector] = None) -> str:
    """Follow redirects *before* the browser fetches, validating every hop.

    ``opener`` is injectable for tests; production uses a no-redirect opener
    so each Location header is checked by ``validate_url``.
    """
    current = validate_url(url)
    opener = opener or urllib.request.build_opener(_NoRedirect())

    for _ in range(6):
        location: Optional[str] = None
        try:
            with opener.open(current, timeout=10) as response:
                location = response.headers.get("Location")
                if not location:
                    return current
        except urllib.error.HTTPError as exc:
            if exc.code not in (301, 302, 303, 307, 308):
                return current
            location = exc.headers.get("Location")
            if not location:
                return current
        current = validate_url(urljoin(current, location))
    raise ValueError("Too many redirects")
