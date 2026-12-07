"""DuckDuckGo search for the scraper API.

The duckduckgo-search client is synchronous network I/O. Running it inline
in an async endpoint stalls the event loop (and therefore /health and every
other request), so the blocking call runs in a worker thread via
``asyncio.to_thread`` with an overall timeout. Kept dependency-light (the
duckduckgo import is lazy) so the non-blocking behaviour is testable
without the full server stack installed.
"""

import asyncio
import logging
import re
from typing import Optional
from urllib.parse import parse_qs, urlparse

from ssrf_guard import validate_url

logger = logging.getLogger("scraper")


def _search_sync(query: str, max_results: int) -> list[dict]:
    from duckduckgo_search import DDGS

    results = []
    with DDGS() as ddgs:
        for r in ddgs.text(query, max_results=max_results):
            raw_url = r.get("href", r.get("link", ""))
            try:
                safe_url = validate_url(raw_url)
                results.append({"title": r.get("title", ""), "url": safe_url, "snippet": r.get("body", "")})
            except ValueError:
                continue  # Skip unsafe search result URLs
    return results


def parse_ddg_html_markdown(content: str, max_results: int) -> list[dict]:
    """Extract result links from a scraped DuckDuckGo HTML results page.

    Result links are `uddg` redirects; decode them to the real target and
    drop DuckDuckGo-internal navigation links.
    """
    results: list[dict] = []
    seen: set[str] = set()
    for title, url in re.findall(r"\[([^\]]+)\]\((https?://[^)]+)\)", content or ""):
        parsed = urlparse(url)
        if parsed.hostname and parsed.hostname.endswith("duckduckgo.com"):
            uddg = parse_qs(parsed.query).get("uddg")
            if not uddg:
                continue
            url = uddg[0]
        if url in seen:
            continue
        seen.add(url)
        results.append({"title": title.strip(), "url": url, "snippet": ""})
        if len(results) >= max_results:
            break
    return results


async def search_duckduckgo(query: str, max_results: int = 10, timeout: Optional[float] = 30) -> list[dict]:
    """Search DuckDuckGo for safe URLs without blocking the event loop."""
    try:
        return await asyncio.wait_for(
            asyncio.to_thread(_search_sync, query, max_results),
            timeout=timeout,
        )
    except Exception as e:
        logger.error(f"DuckDuckGo search error: {e}")
        return []
