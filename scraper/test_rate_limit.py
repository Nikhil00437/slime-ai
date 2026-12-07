"""Regression test: /scrape is rate limited per client.

Self-contained like test_token_auth.py: stubs crawl4ai, runs via
`python3 scraper/test_rate_limit.py` (needs fastapi/slowapi installed).
"""

import sys
import tempfile
import textwrap
from pathlib import Path


def main() -> None:
    root = Path(__file__).resolve().parent
    stub = Path(tempfile.mkdtemp(prefix="slime-crawl4ai-stub-"))
    pkg = stub / "crawl4ai"
    pkg.mkdir()
    (pkg / "__init__.py").write_text(textwrap.dedent("""
        from types import SimpleNamespace


        class BrowserConfig:
            def __init__(self, **kwargs):
                self.kwargs = kwargs


        class CacheMode:
            BYPASS = "bypass"


        class CrawlerRunConfig:
            def __init__(self, **kwargs):
                self.kwargs = kwargs


        class AsyncWebCrawler:
            def __init__(self, config=None):
                self.config = config

            async def start(self):
                pass

            async def arun(self, url, config):
                return SimpleNamespace(
                    success=True,
                    metadata={"title": "T"},
                    markdown=SimpleNamespace(raw_markdown="raw", fit_markdown="fit"),
                    status_code=200,
                )

            async def close(self):
                pass
    """))
    (pkg / "content_filter_strategy.py").write_text(
        "class PruningContentFilter:\n    def __init__(self, **kwargs):\n        self.kwargs = kwargs\n"
    )
    (pkg / "markdown_generation_strategy.py").write_text(
        "class DefaultMarkdownGenerator:\n    def __init__(self, **kwargs):\n        self.kwargs = kwargs\n"
    )

    sys.path.insert(0, str(stub))
    sys.path.insert(0, str(root))

    import api_server

    api_server.validate_url = lambda url: url
    api_server.resolve_safe_url = lambda url: url

    from fastapi.testclient import TestClient

    headers = {"Origin": "http://localhost:5173"}
    statuses = []
    with TestClient(api_server.app) as client:
        for _ in range(61):
            response = client.post(
                "/scrape",
                json={"urls": ["https://example.com"]},
                headers=headers,
            )
            statuses.append(response.status_code)

    assert statuses[:60] == [200] * 60, statuses
    assert statuses[60] == 429, f"expected rate limit on request 61, got {statuses[60]}"
    print("scraper rate limit: OK")


if __name__ == "__main__":
    main()
