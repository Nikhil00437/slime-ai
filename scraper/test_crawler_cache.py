"""Regression tests for get_crawler caching.

- a per-request headless=False must get its own crawler (not the cached
  headless=True one)
- a failed start() must not poison the cache: the next call retries fresh

Self-contained like test_token_auth.py (stubs crawl4ai); run with
`python3 scraper/test_crawler_cache.py` (needs fastapi installed).
"""

import asyncio
import sys
import tempfile
import textwrap
from pathlib import Path


def _install_stub(root: Path) -> None:
    stub = Path(tempfile.mkdtemp(prefix="slime-crawl4ai-stub-"))
    pkg = stub / "crawl4ai"
    pkg.mkdir()
    (pkg / "__init__.py").write_text(textwrap.dedent("""
        class BrowserConfig:
            def __init__(self, **kwargs):
                self.kwargs = kwargs


        class CacheMode:
            BYPASS = "bypass"


        class CrawlerRunConfig:
            def __init__(self, **kwargs):
                self.kwargs = kwargs


        class AsyncWebCrawler:
            instances = []
            fail_next_start = False

            def __init__(self, config=None):
                self.config = config
                self.start_calls = 0
                AsyncWebCrawler.instances.append(self)

            async def start(self):
                if AsyncWebCrawler.fail_next_start:
                    AsyncWebCrawler.fail_next_start = False
                    raise RuntimeError("start boom")
                self.start_calls += 1

            async def arun(self, url, config):
                raise AssertionError("stub crawler must not be called")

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


def main() -> None:
    root = Path(__file__).resolve().parent
    _install_stub(root)

    import api_server
    from crawl4ai import AsyncWebCrawler

    async def run():
        headless_true = await api_server.get_crawler(True)
        again = await api_server.get_crawler(True)
        assert again is headless_true, "same-mode crawler should be reused"
        assert headless_true.config.kwargs["headless"] is True
        assert headless_true.start_calls == 1

        headless_false = await api_server.get_crawler(False)
        assert headless_false is not headless_true, "headless=False must get its own crawler"
        assert headless_false.config.kwargs["headless"] is False

        still_true = await api_server.get_crawler(True)
        assert still_true is headless_true

        # A failed start must not poison the cache.
        api_server.crawlers.clear()
        AsyncWebCrawler.instances.clear()
        AsyncWebCrawler.fail_next_start = True
        try:
            await api_server.get_crawler(True)
            raise AssertionError("expected start failure to propagate")
        except RuntimeError:
            pass
        assert api_server.crawlers == {}, f"failed crawler was cached: {api_server.crawlers}"
        recovered = await api_server.get_crawler(True)
        assert recovered.config.kwargs["headless"] is True
        assert recovered.start_calls == 1

    asyncio.run(run())
    print("scraper crawler cache: OK")


if __name__ == "__main__":
    main()
