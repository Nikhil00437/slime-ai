"""Real crawl4ai smoke: exercises the actual crawler, not the auth stub.

CI installs scraper/requirements.txt and Playwright Chromium, then runs this.
Locally, the same:
  pip install -r scraper/requirements.txt
  playwright install chromium
  pytest -q scraper/test_real_crawl.py
"""
import asyncio

import pytest

pytest.importorskip("crawl4ai", reason="crawl4ai not installed (real crawl smoke)")

from crawl4ai_scraper import Crawl4AIBasedScraper  # noqa: E402


def test_real_crawl_example_com():
    scraper = Crawl4AIBasedScraper(headless=True, verbose=False)
    result = asyncio.run(scraper.scrape_url("https://example.com"))

    assert result["success"] is True, result
    assert result["fit_markdown"] or result["content"], result
    assert result["status_code"] == 200, result
