"""
Crawl4AI API Server
===================
FastAPI server exposing crawl4ai scraping capabilities via REST API.

Usage:
    pip install crawl4ai fastapi uvicorn duckduckgo-search
    python api_server.py

Then access:
    - GET /health - Health check
    - POST /scrape - Scrape URLs
    - POST /search - Search and scrape
"""

import asyncio
import os
import uuid
from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

# Crawl4AI imports
from crawl4ai import AsyncWebCrawler, BrowserConfig, CrawlerRunConfig, CacheMode
from crawl4ai.content_filter_strategy import PruningContentFilter
from crawl4ai.markdown_generation_strategy import DefaultMarkdownGenerator


# Initialize FastAPI
app = FastAPI(
    title="Crawl4AI API",
    description="Web scraping API powered by crawl4ai",
    version="1.0.0"
)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Request/Response Models
class ScrapeRequest(BaseModel):
    urls: list[str] = Field(..., description="List of URLs to scrape")
    delay: float = Field(default=0.5, description="Delay between requests in seconds")
    headless: bool = Field(default=True, description="Run browser in headless mode")


class ScrapeResponse(BaseModel):
    success: bool
    results: list[dict]
    request_id: str
    timestamp: str


class SearchRequest(BaseModel):
    query: str = Field(..., description="Search query")
    max_results: int = Field(default=5, description="Maximum number of results to scrape")
    delay: float = Field(default=0.5, description="Delay between requests")


class SearchResponse(BaseModel):
    success: bool
    query: str
    pages_scraped: int
    results: list[dict]
    request_id: str
    timestamp: str


# Global crawler instance
crawler: Optional[AsyncWebCrawler] = None


async def get_crawler(headless: bool = True) -> AsyncWebCrawler:
    """Get or create crawler instance."""
    global crawler
    if crawler is None:
        browser_config = BrowserConfig(
            headless=headless,
            viewport_width=1280,
            viewport_height=720,
            text_mode=False,
            verbose=False
        )
        crawler = AsyncWebCrawler(config=browser_config)
        await crawler.start()
    return crawler


async def scrape_single_url(url: str, crawler: AsyncWebCrawler) -> dict:
    """Scrape a single URL and return result."""
    run_config = CrawlerRunConfig(
        word_count_threshold=10,
        exclude_external_links=True,
        remove_overlay_elements=True,
        process_iframes=True,
        cache_mode=CacheMode.BYPASS,
        page_timeout=60000,
        markdown_generator=DefaultMarkdownGenerator(
            content_filter=PruningContentFilter(threshold=0.6),
            options={"ignore_links": False, "ignore_images": False}
        )
    )
    
    try:
        result = await crawler.arun(url=url, config=run_config)
        
        if result.success:
            return {
                "success": True,
                "title": result.metadata.get("title", "Untitled") if result.metadata else "Untitled",
                "url": url,
                "content": result.markdown.raw_markdown if result.markdown else "",
                "fit_markdown": result.markdown.fit_markdown if result.markdown else "",
                "status_code": result.status_code,
                "scraped_at": datetime.now().isoformat(timespec="seconds")
            }
        else:
            return {
                "success": False,
                "url": url,
                "error": result.error_message,
                "scraped_at": datetime.now().isoformat(timespec="seconds")
            }
    except Exception as e:
        return {
            "success": False,
            "url": url,
            "error": str(e),
            "scraped_at": datetime.now().isoformat(timespec="seconds")
        }


async def search_duckduckgo(query: str, max_results: int = 10) -> list[dict]:
    """Search DuckDuckGo for URLs."""
    try:
        from duckduckgo_search import DDGS
        
        results = []
        with DDGS() as ddgs:
            for r in ddgs.text(query, max_results=max_results):
                results.append({
                    "title": r.get("title", ""),
                    "url": r.get("href", r.get("link", "")),
                    "snippet": r.get("body", "")
                })
        return results
    except ImportError:
        # Fallback - return empty list
        return []


# API Endpoints
@app.get("/health")
async def health_check():
    """Health check endpoint."""
    return {
        "status": "healthy",
        "service": "crawl4ai-api",
        "version": "1.0.0",
        "timestamp": datetime.now().isoformat()
    }


@app.post("/scrape", response_model=ScrapeResponse)
async def scrape_urls(request: ScrapeRequest):
    """
    Scrape a list of URLs using crawl4ai.
    
    Returns structured markdown content for each URL.
    """
    if not request.urls:
        raise HTTPException(status_code=400, detail="No URLs provided")
    
    if len(request.urls) > 20:
        raise HTTPException(status_code=400, detail="Maximum 20 URLs allowed")
    
    crawler_instance = await get_crawler(request.headless)
    
    results = []
    for i, url in enumerate(request.urls, 1):
        print(f"  [{i}/{len(request.urls)}] Scraping: {url[:60]}...")
        result = await scrape_single_url(url, crawler_instance)
        results.append(result)
        
        if i < len(request.urls):
            await asyncio.sleep(request.delay)
    
    return ScrapeResponse(
        success=True,
        results=results,
        request_id=str(uuid.uuid4()),
        timestamp=datetime.now().isoformat(timespec="seconds")
    )


@app.post("/search", response_model=SearchResponse)
async def search_and_scrape(request: SearchRequest):
    """
    Search DuckDuckGo and scrape the results.
    
    Returns scraped content for each search result.
    """
    if not request.query:
        raise HTTPException(status_code=400, detail="No query provided")
    
    # Step 1: Search for URLs
    print(f"Searching for: {request.query}")
    search_results = await search_duckduckgo(request.query, request.max_results)
    
    if not search_results:
        raise HTTPException(status_code=404, detail="No search results found")
    
    print(f"Found {len(search_results)} URLs, scraping...")
    
    # Step 2: Scrape each URL
    crawler_instance = await get_crawler(request.max_results > 0)
    scraped_pages = []
    
    for i, result in enumerate(search_results, 1):
        url = result.get("url", "")
        if not url:
            continue
            
        print(f"  [{i}/{len(search_results)}] Scraping: {result.get('title', url)[:50]}...")
        
        scraped = await scrape_single_url(url, crawler_instance)
        if scraped.get("success"):
            scraped["search_title"] = result.get("title", "")
            scraped["search_snippet"] = result.get("snippet", "")
            scraped_pages.append(scraped)
        
        await asyncio.sleep(request.delay)
    
    return SearchResponse(
        success=True,
        query=request.query,
        pages_scraped=len(scraped_pages),
        results=scraped_pages,
        request_id=str(uuid.uuid4()),
        timestamp=datetime.now().isoformat(timespec="seconds")
    )


@app.on_event("shutdown")
async def shutdown_event():
    """Cleanup on shutdown."""
    global crawler
    if crawler:
        await crawler.close()
        crawler = None


if __name__ == "__main__":
    print("=" * 60)
    print("  🕷  Crawl4AI API Server")
    print("  Starting on http://localhost:11235")
    print("=" * 60)
    uvicorn.run(app, host="0.0.0.0", port=11235)