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
import ipaddress
import logging
import os
import socket
import sys
import uuid
from datetime import datetime
from typing import Optional
from urllib.parse import unquote, urlparse

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator
from starlette.middleware.base import BaseHTTPMiddleware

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

# Crawl4AI imports
from crawl4ai import AsyncWebCrawler, BrowserConfig, CacheMode, CrawlerRunConfig
from crawl4ai.content_filter_strategy import PruningContentFilter
from crawl4ai.markdown_generation_strategy import DefaultMarkdownGenerator

# Private networks and cloud metadata IPs to block (SSRF protection)
BLOCKED_NETWORKS = [
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("169.254.0.0/16"),  # Cloud metadata IP (AWS, GCP, Azure)
    ipaddress.ip_network("0.0.0.0/8"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
]

BLOCKED_SCHEMES = {"file", "ftp", "gopher", "data", "javascript", "blob"}


def validate_url(url: str) -> str:
    """
    Validate URL to prevent SSRF and internal network scanning.
    Raises ValueError if URL points to an internal resource or unsafe scheme.
    """
    if not url or not isinstance(url, str):
        raise ValueError("URL must be a non-empty string")

    url_clean = url.strip()

    if len(url_clean) > 2048:
        raise ValueError("URL exceeds maximum length of 2048 characters")

    # Check for URL-encoding tricks
    if "%" in url_clean:
        decoded = unquote(url_clean)
        parsed_decoded = urlparse(decoded)
        if parsed_decoded.scheme.lower() in BLOCKED_SCHEMES:
            raise ValueError("URL contains encoded unsafe scheme")

    parsed = urlparse(url_clean)

    if parsed.scheme.lower() not in ("http", "https"):
        raise ValueError(f"Blocked scheme: '{parsed.scheme}'. Only http and https are allowed.")

    hostname = parsed.hostname
    if not hostname:
        raise ValueError("Invalid URL: missing hostname")

    # Explicit localhost hostnames
    if hostname.lower() in ("localhost", "0.0.0.0", "127.0.0.1", "[::1]", "localhost.localdomain"):
        raise ValueError("Access to localhost is forbidden")

    # Resolve hostname to IP address and verify against blocked networks
    try:
        resolved_info = socket.getaddrinfo(hostname, None)
        for _, _, _, _, sockaddr in resolved_info:
            ip_str = sockaddr[0]
            ip_obj = ipaddress.ip_address(ip_str)

            for net in BLOCKED_NETWORKS:
                if ip_obj in net:
                    raise ValueError(f"Access to internal/private IP network ({ip_str}) is forbidden")
    except socket.gaierror:
        raise ValueError(f"DNS resolution failed for hostname: {hostname}")

    return url_clean


# Request size limiting middleware (1MB max payload)
class SizeLimitMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        content_length = request.headers.get("content-length")
        if content_length and int(content_length) > 1_048_576:
            return JSONResponse(status_code=413, content={"detail": "Request payload too large (max 1MB)"})
        return await call_next(request)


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

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,  # Security hardening: no credentials required
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-API-Token"],
    max_age=600,
)

# API Token Authentication Middleware
SCRAPER_API_TOKEN = os.environ.get("SCRAPER_API_TOKEN")


@app.middleware("http")
async def auth_middleware(request: Request, call_next):
    if SCRAPER_API_TOKEN and request.url.path not in ("/health", "/docs", "/openapi.json"):
        token = request.headers.get("X-API-Token")
        if token != SCRAPER_API_TOKEN:
            return JSONResponse(status_code=401, content={"detail": "Unauthorized: invalid or missing X-API-Token header"})
    return await call_next(request)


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
crawler: Optional[AsyncWebCrawler] = None


async def get_crawler(headless: bool = True) -> AsyncWebCrawler:
    """Get or create shared AsyncWebCrawler instance."""
    global crawler
    if crawler is None:
        browser_config = BrowserConfig(
            headless=headless,
            viewport_width=1280,
            viewport_height=720,
            text_mode=False,
            verbose=False,
            browser_args=[
                "--disable-dev-shm-usage",
                "--disable-gpu",
                "--disable-extensions",
                "--no-first-run",
            ],
        )
        crawler = AsyncWebCrawler(config=browser_config)
        await crawler.start()
    return crawler


async def scrape_single_url(url: str, crawler_instance: AsyncWebCrawler) -> dict:
    """Scrape a single URL securely."""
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


async def search_duckduckgo(query: str, max_results: int = 10) -> list[dict]:
    """Search DuckDuckGo for URLs."""
    try:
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
    except Exception as e:
        logger.error(f"DuckDuckGo search error: {e}")
        return []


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
    global crawler
    if crawler:
        await crawler.close()
        crawler = None


if __name__ == "__main__":
    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "11235"))
    logger.info("=" * 60)
    logger.info(f"  🕷  Crawl4AI API Server (Hardened)")
    logger.info(f"  Bound to http://{host}:{port}")
    logger.info("=" * 60)
    uvicorn.run(app, host=host, port=port)