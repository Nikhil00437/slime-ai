"""
Crawl4AI Web Scraper
=====================
A powerful web scraper using crawl4ai library with async crawling,
JavaScript support, and markdown extraction.

Usage:
    python crawl4ai_scraper.py "your search query"

Requirements:
    pip install crawl4ai fastapi uvicorn
    crawl4ai-setup
"""

import asyncio
import os
import re
import json
import argparse
from datetime import datetime
from typing import Optional

# Crawl4AI imports
from crawl4ai import AsyncWebCrawler, BrowserConfig, CrawlerRunConfig, CacheMode
from crawl4ai.content_filter_strategy import PruningContentFilter
from crawl4ai.markdown_generation_strategy import DefaultMarkdownGenerator


# Configuration
OUTPUT_DIR = "slime-ai/webscrape"
MAX_PAGES = 10
CRAWL_TIMEOUT = 60000  # 60 seconds per page


class Crawl4AIBasedScraper:
    """Web scraper using crawl4ai for advanced crawling capabilities."""
    
    def __init__(self, headless: bool = True, verbose: bool = False):
        self.headless = headless
        self.verbose = verbose
        
    def _create_browser_config(self) -> BrowserConfig:
        """Create browser configuration."""
        return BrowserConfig(
            headless=self.headless,
            viewport_width=1280,
            viewport_height=720,
            text_mode=False,  # Keep screenshots/media available
            verbose=self.verbose
        )
    
    def _create_crawl_config(self) -> CrawlerRunConfig:
        """Create crawl configuration with content filtering."""
        return CrawlerRunConfig(
            # Content filtering
            word_count_threshold=10,
            exclude_external_links=True,
            remove_overlay_elements=True,
            process_iframes=True,
            
            # Cache control
            cache_mode=CacheMode.BYPASS,
            
            # Timeout
            page_timeout=CRAWL_TIMEOUT,
            
            # Markdown generation with content filtering
            markdown_generator=DefaultMarkdownGenerator(
                content_filter=PruningContentFilter(threshold=0.6),
                options={
                    "ignore_links": False,
                    "ignore_images": False
                }
            )
        )
    
    async def scrape_url(self, url: str) -> Optional[dict]:
        """Scrape a single URL and return structured content."""
        try:
            browser_config = self._create_browser_config()
            run_config = self._create_crawl_config()
            
            async with AsyncWebCrawler(config=browser_config) as crawler:
                result = await crawler.arun(url=url, config=run_config)
                
                if result.success:
                    return {
                        "title": result.metadata.get("title", "Untitled") if result.metadata else "Untitled",
                        "url": url,
                        "content": result.markdown.raw_markdown if result.markdown else "",
                        "fit_markdown": result.markdown.fit_markdown if result.markdown else "",
                        "success": True,
                        "status_code": result.status_code,
                        "scraped_at": datetime.now().isoformat(timespec="seconds")
                    }
                else:
                    return {
                        "url": url,
                        "success": False,
                        "error": result.error_message,
                        "scraped_at": datetime.now().isoformat(timespec="seconds")
                    }
        except Exception as e:
            return {
                "url": url,
                "success": False,
                "error": str(e),
                "scraped_at": datetime.now().isoformat(timespec="seconds")
            }
    
    async def scrape_urls(self, urls: list[str], delay: float = 1.0) -> list[dict]:
        """Scrape multiple URLs with delay between requests."""
        results = []
        for i, url in enumerate(urls, 1):
            print(f"  [{i}/{len(urls)}] Crawling: {url[:60]}...")
            result = await self.scrape_url(url)
            if result:
                results.append(result)
            await asyncio.sleep(delay)  # Rate limiting
        return results


class WebSearchAndScrape:
    """Complete search and scrape workflow using crawl4ai."""
    
    def __init__(self, output_dir: str = OUTPUT_DIR):
        self.scraper = Crawl4AIBasedScraper(headless=True, verbose=False)
        self.output_dir = output_dir
        os.makedirs(output_dir, exist_ok=True)
    
    async def search_duckduckgo(self, query: str, max_results: int = MAX_PAGES) -> list[dict]:
        """Search DuckDuckGo and return results."""
        from duckduckgo_search import DDGS
        
        results = []
        try:
            with DDGS() as ddgs:
                for r in ddgs.text(query, max_results=max_results):
                    results.append({
                        "title": r.get("title", ""),
                        "url": r.get("href", r.get("link", "")),
                        "snippet": r.get("body", "")
                    })
        except ImportError:
            print("duckduckgo-search not available, using fallback...")
            # Fallback to direct search via crawl4ai on search engine results
            search_url = f"https://duckduckgo.com/html/?q={query}"
            result = await self.scraper.scrape_url(search_url)
            if result and result.get("success"):
                # Parse results from the page
                content = result.get("fit_markdown", "")
                # This is a simplified fallback
                results.append({
                    "title": f"Search results for: {query}",
                    "url": search_url,
                    "snippet": "See search results page"
                })
        
        return results
    
    async def search_and_scrape(self, query: str, max_results: int = MAX_PAGES) -> dict:
        """Complete search and scrape workflow."""
        print(f"Searching for: {query}")
        
        # Step 1: Search for URLs
        search_results = await self.search_duckduckgo(query, max_results)
        
        if not search_results:
            return {"success": False, "error": "No search results found"}
        
        print(f"Found {len(search_results)} URLs to scrape")
        
        # Step 2: Scrape each URL
        scraped_pages = []
        for i, result in enumerate(search_results, 1):
            url = result.get("url", "")
            if not url:
                continue
                
            print(f"  [{i}/{len(search_results)}] Scraping: {result.get('title', url)[:50]}...")
            
            scraped = await self.scraper.scrape_url(url)
            if scraped and scraped.get("success"):
                scraped["snippet"] = result.get("snippet", "")
                scraped["title"] = result.get("title", scraped.get("title", "Untitled"))
                scraped_pages.append(scraped)
            
            await asyncio.sleep(0.5)  # Rate limiting
        
        # Step 3: Save to file
        output_file = self._save_results(scraped_pages, query)
        
        return {
            "success": True,
            "query": query,
            "pages_scraped": len(scraped_pages),
            "output_file": output_file,
            "results": scraped_pages
        }
    
    def _save_results(self, pages: list[dict], query: str) -> str:
        """Save scraped pages to markdown file."""
        timestamp = datetime.now().strftime("%Y-%m-%dT%H-%M-%S")
        safe_query = re.sub(r"[^A-Za-z0-9_-]+", "_", query).strip("_")
        filename = f"{safe_query}_{timestamp}.md"
        filepath = os.path.join(self.output_dir, filename)
        
        with open(filepath, "w", encoding="utf-8") as f:
            f.write(f"# Search: \"{query}\"\n\n")
            f.write(f"- **Date:** {datetime.now().isoformat()}\n")
            f.write(f"- **Pages scraped:** {len(pages)}\n\n---\n\n")
            
            for i, page in enumerate(pages, 1):
                f.write(f"## {i}. {page.get('title', 'Untitled')}\n\n")
                f.write(f"**URL:** <{page.get('url', '')}>\n\n")
                f.write(f"**Scraped at:** {page.get('scraped_at', 'N/A')}\n\n")
                f.write(f"### Content\n\n")
                content = page.get("fit_markdown", page.get("content", ""))
                f.write(content[:50000] if len(content) > 50000 else content)
                f.write("\n\n---\n\n")
        
        print(f"\nSaved to: {filepath}")
        return filepath


async def main():
    """Main entry point for CLI usage."""
    parser = argparse.ArgumentParser(description="Crawl4AI Web Scraper")
    parser.add_argument("query", help="Search query", nargs="?")
    parser.add_argument("--urls", nargs="+", help="Specific URLs to scrape")
    parser.add_argument("--max", type=int, default=MAX_PAGES, help="Max results")
    parser.add_argument("--output", default=OUTPUT_DIR, help="Output directory")
    parser.add_argument("--headless", action="store_true", default=True, help="Run in headless mode")
    parser.add_argument("--visible", action="store_false", dest="headless", help="Show browser")
    
    args = parser.parse_args()
    
    if not args.query and not args.urls:
        parser.print_help()
        return
    
    scraper = WebSearchAndScrape(output_dir=args.output)
    
    if args.urls:
        # Scrape specific URLs
        print(f"Scraping {len(args.urls)} URLs...")
        results = await scraper.scraper.scrape_urls(args.urls)
        for r in results:
            print(f"\n{'='*60}")
            print(f"Title: {r.get('title', 'Untitled')}")
            print(f"URL: {r.get('url')}")
            print(f"Content preview: {r.get('fit_markdown', r.get('content', ''))[:300]}...")
    else:
        # Search and scrape
        result = await scraper.search_and_scrape(args.query, args.max)
        if result.get("success"):
            print(f"\n{'='*60}")
            print(f"Successfully scraped {result['pages_scraped']} pages!")
            print(f"Output: {result['output_file']}")
        else:
            print(f"Error: {result.get('error')}")


if __name__ == "__main__":
    asyncio.run(main())