"""
Crawl4AI API Server (Hardened & Secured)
========================================
FastAPI server exposing crawl4ai scraping capabilities via REST API.

Security features:
- SSRF protection (private IP & cloud metadata blocking)
- API key authentication option via X-API-Token header
- Strict CORS policies (no credentials, localhost origins default)
- Rate limiting & request payload size limits
- Error trace redaction for client responses
"""

import asyncio
import hmac
import json
import logging
import os
import sys
import uuid
from datetime import datetime
from typing import Callable

# Fail fast when the operator opts into requiring auth but forgot the token;
# otherwise the scraper would start open despite SCRAPER_REQUIRE_AUTH=1.
# This must run before any third-party imports (uvicorn/fastapi/crawl4ai)
# so the refusal works even in a bare environment without dependencies.
if os.environ.get("SCRAPER_REQUIRE_AUTH") == "1" and not os.environ.get("SCRAPER_API_TOKEN"):
    print(
        "ERROR: SCRAPER_REQUIRE_AUTH=1 requires SCRAPER_API_TOKEN to be set; "
        "refusing to start with an open scraper.",
        file=sys.stderr,
    )
    sys.exit(1)

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator

# Configure logging
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("scraper")

# Rate limiting setup
try:
    from slowapi import Limiter, _rate_limit_exceeded_handler
    from slowapi.errors import RateLimitExceeded
    from slowapi.util import get_remote_address

    limiter = Limiter(key_func=get_remote_address)
    HAS_SLOWAPI = True
except ImportError:
    limiter = None
    HAS_SLOWAPI = False


def rate_limit(limit: str) -> Callable:
    """Apply a slowapi limit when available; pass through unchanged otherwise."""
    return limiter.limit(limit) if limiter else (lambda fn: fn)


# Crawl4AI imports
from crawl4ai import AsyncWebCrawler, BrowserConfig, CrawlerRunConfig, CacheMode
from crawl4ai.content_filter_strategy import PruningContentFilter
from crawl4ai.markdown_generation_strategy import DefaultMarkdownGenerator

from search_client import search_duckduckgo
from ssrf_guard import resolve_safe_url, validate_url


# Request size limiting middleware (1MB max payload)
class SizeLimitMiddleware:
    """Pure ASGI body-size cap (max 1MB).

    Buffers the request body (bounded by the cap) before calling downstream,
    so chunked bodies without Content-Length are enforced too, a malformed
    Content-Length is a 400 rather than a 500, and downstream always sees
    the exact original bytes.
    """

    def __init__(self, app, max_bytes: int = 1_048_576):
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        headers = {key.lower(): value for key, value in scope.get("headers") or []}
        declared = headers.get(b"content-length")
        if declared is not None:
            try:
                declared_len = int(declared)
            except ValueError:
                await self._send_error(send, 400, "Invalid Content-Length header")
                return
            if declared_len > self.max_bytes:
                await self._send_error(send, 413, "Request payload too large (max 1MB)")
                return

        body = b""
        complete = False
        while not complete:
            message = await receive()
            if message["type"] == "http.request":
                body += message.get("body", b"")
                if len(body) > self.max_bytes:
                    await self._send_error(send, 413, "Request payload too large (max 1MB)")
                    return
                complete = not message.get("more_body", False)
            elif message["type"] == "http.disconnect":
                return
            else:
                complete = True

        replay = [{"type": "http.request", "body": body, "more_body": False}]

        async def receive_replay():
            if replay:
                return replay.pop(0)
            return {"type": "http.disconnect"}

        await self.app(scope, receive_replay, send)

    @staticmethod
    async def _send_error(send, status: int, detail: str) -> None:
        payload = json.dumps({"detail": detail}).encode()
        await send(
            {
                "type": "http.response.start",
                "status": status,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(payload)).encode()),
                ],
            }
        )
        await send({"type": "http.response.body", "body": payload})


# Initialize FastAPI
app = FastAPI(
    title="Crawl4AI API Server",
    description="Hardened web scraping API powered by Crawl4AI",
    version="1.1.0",
)

app.add_middleware(SizeLimitMiddleware)

if HAS_SLOWAPI and limiter:
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# CORS middleware (no wildcard credentials, strict local origins)
allowed_origins_env = os.getenv("ALLOWED_ORIGINS")
if allowed_origins_env:
    allowed_origins = [o.strip() for o in allowed_origins_env.split(",") if o.strip()]
else:
    allowed_origins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:11235",
    ]

# API Token Authentication Middleware
SCRAPER_API_TOKEN = os.environ.get("SCRAPER_API_TOKEN")


@app.middleware("http")
async def auth_middleware(request: Request, call_next):
    if SCRAPER_API_TOKEN and request.url.path not in ("/health", "/docs", "/openapi.json"):
        token = request.headers.get("X-API-Token")
        if not hmac.compare_digest(token or "", SCRAPER_API_TOKEN):
            return JSONResponse(status_code=401, content={"detail": "Unauthorized: invalid or missing X-API-Token header"})
    return await call_next(request)


# CORS must wrap the auth middleware so 401s and preflights still receive the
# CORS headers; adding it last makes it the outermost middleware.
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,  # Security hardening: no credentials required
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-API-Token"],
    max_age=600,
)


# Input Validation Models
class ScrapeRequest(BaseModel):
    urls: list[str] = Field(..., min_length=1, max_length=20, description="List of URLs to scrape (max 20)")
    delay: float = Field(default=0.5, ge=0.1, le=10.0, description="Delay between requests in seconds")
    headless: bool = Field(default=True, description="Run browser in headless mode")

    @field_validator("urls")
    @classmethod
    def validate_all_urls(cls, urls: list[str]) -> list[str]:
        validated = []
        for url in urls:
            validated.append(validate_url(url))
        return validated


class ScrapeResponse(BaseModel):
    success: bool
    results: list[dict]
    request_id: str
    timestamp: str


class SearchRequest(BaseModel):
    query: str = Field(..., max_length=500, description="Search query string (max 500 chars)")
    max_results: int = Field(default=5, ge=1, le=20, description="Maximum number of results to scrape (1-20)")
    delay: float = Field(default=0.5, ge=0.1, le=10.0, description="Delay between requests in seconds")


class SearchResponse(BaseModel):
    success: bool
    query: str
    pages_scraped: int
    results: list[dict]
    request_id: str
    timestamp: str


# Concurrency control & Crawler state
BROWSER_SEMAPHORE = asyncio.Semaphore(3)  # Limit to 3 concurrent browser instances
crawlers: dict[bool, AsyncWebCrawler] = {}
CRAWLER_LOCK = asyncio.Lock()


async def get_crawler(headless: bool = True) -> AsyncWebCrawler:
    """Get or create the shared AsyncWebCrawler for this headless mode.

    One crawler per mode: a cached headless instance must never silently
    serve a headless=False request (or vice versa). Only successfully
    started instances enter the cache, so a failed start() is retried
    fresh on the next call instead of poisoning every later request.
    """
    existing = crawlers.get(headless)
    if existing is not None:
        return existing
    async with CRAWLER_LOCK:
        existing = crawlers.get(headless)
        if existing is not None:
            return existing
        browser_config = BrowserConfig(
            headless=headless,
            viewport_width=1280,
            viewport_height=720,
            text_mode=False,
            verbose=False,
            extra_args=[
                "--disable-dev-shm-usage",
                "--disable-gpu",
                "--disable-extensions",
                "--no-first-run",
            ],
        )
        instance = AsyncWebCrawler(config=browser_config)
        try:
            await instance.start()
        except Exception:
            try:
                await instance.close()
            except Exception:
                pass
            raise
        crawlers[headless] = instance
        return instance


async def scrape_single_url(url: str, crawler_instance: AsyncWebCrawler) -> dict:
    """Scrape a single URL securely."""
    # Resolve and re-validate every redirect hop before handing the URL to the
    # browser; the crawler otherwise follows 302s straight into internal IPs.
    url = resolve_safe_url(url)
    run_config = CrawlerRunConfig(
        word_count_threshold=10,
        exclude_external_links=True,
        remove_overlay_elements=True,
        process_iframes=True,
        cache_mode=CacheMode.BYPASS,
        page_timeout=30000,
        markdown_generator=DefaultMarkdownGenerator(
            content_filter=PruningContentFilter(threshold=0.6),
            options={"ignore_links": False, "ignore_images": False},
        ),
    )

    try:
        async with BROWSER_SEMAPHORE:
            result = await crawler_instance.arun(url=url, config=run_config)

        if result.success:
            return {
                "success": True,
                "title": result.metadata.get("title", "Untitled") if result.metadata else "Untitled",
                "url": url,
                "content": result.markdown.raw_markdown if result.markdown else "",
                "fit_markdown": result.markdown.fit_markdown if result.markdown else "",
                "status_code": result.status_code,
                "scraped_at": datetime.now().isoformat(timespec="seconds"),
            }
        else:
            return {
                "success": False,
                "url": url,
                "error": "Failed to scrape page content.",
                "scraped_at": datetime.now().isoformat(timespec="seconds"),
            }
    except Exception as e:
        logger.exception(f"Internal error scraping URL '{url}'")
        return {
            "success": False,
            "url": url,
            "error": "Internal scraper error.",
            "scraped_at": datetime.now().isoformat(timespec="seconds"),
        }


# Endpoints
@app.get("/health")
async def health_check():
    """Health check endpoint."""
    return {
        "status": "healthy",
        "service": "crawl4ai-api",
        "version": "1.1.0",
        "timestamp": datetime.now().isoformat(),
    }


@app.post("/scrape", response_model=ScrapeResponse)
@rate_limit("60/minute")
async def scrape_urls(request_data: ScrapeRequest, request: Request):
    """Scrape a list of URLs using crawl4ai."""
    crawler_instance = await get_crawler(request_data.headless)

    results = []
    for i, url in enumerate(request_data.urls, 1):
        logger.info(f"[{i}/{len(request_data.urls)}] Scraping: {url[:60]}")
        result = await scrape_single_url(url, crawler_instance)
        results.append(result)

        if i < len(request_data.urls):
            await asyncio.sleep(request_data.delay)

    return ScrapeResponse(
        success=True,
        results=results,
        request_id=str(uuid.uuid4()),
        timestamp=datetime.now().isoformat(timespec="seconds"),
    )


@app.post("/search", response_model=SearchResponse)
@rate_limit("30/minute")
async def search_and_scrape(request_data: SearchRequest, request: Request):
    """Search DuckDuckGo and scrape the results."""
    logger.info(f"Searching for: '{request_data.query}'")
    search_results = await search_duckduckgo(request_data.query, request_data.max_results)

    if not search_results:
        raise HTTPException(status_code=404, detail="No valid search results found")

    crawler_instance = await get_crawler(True)
    scraped_pages = []

    for i, result in enumerate(search_results, 1):
        url = result.get("url", "")
        if not url:
            continue

        scraped = await scrape_single_url(url, crawler_instance)
        if scraped.get("success"):
            scraped["search_title"] = result.get("title", "")
            scraped["search_snippet"] = result.get("snippet", "")
            scraped_pages.append(scraped)

        await asyncio.sleep(request_data.delay)

    return SearchResponse(
        success=True,
        query=request_data.query,
        pages_scraped=len(scraped_pages),
        results=scraped_pages,
        request_id=str(uuid.uuid4()),
        timestamp=datetime.now().isoformat(timespec="seconds"),
    )


@app.on_event("shutdown")
async def shutdown_event():
    """Cleanup crawler resources on shutdown."""
    for instance in list(crawlers.values()):
        try:
            await instance.close()
        except Exception:
            pass
    crawlers.clear()


if __name__ == "__main__":
    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "11235"))
    logger.info("=" * 60)
    logger.info(f"  🕷  Crawl4AI API Server (Hardened)")
    logger.info(f"  Bound to http://{host}:{port}")
    logger.info("=" * 60)
    uvicorn.run(app, host=host, port=port)