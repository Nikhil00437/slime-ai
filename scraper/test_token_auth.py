import os
import sys
import tempfile
import textwrap
from pathlib import Path
from types import SimpleNamespace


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
    os.environ["SCRAPER_API_TOKEN"] = "test-token"
    os.environ["SCRAPER_REQUIRE_AUTH"] = "1"

    import api_server

    api_server.validate_url = lambda url: url
    api_server.resolve_safe_url = lambda url: url

    from fastapi.testclient import TestClient

    headers = {"Origin": "http://localhost:5173"}
    with TestClient(api_server.app) as client:
        assert client.get("/health").status_code == 200

        response = client.post("/scrape", json={"urls": ["https://example.com"]}, headers=headers)
        assert response.status_code == 401, response.text
        assert response.headers.get("access-control-allow-origin") == "http://localhost:5173", response.headers

        response = client.post(
            "/scrape",
            json={"urls": ["https://example.com"]},
            headers={**headers, "X-API-Token": "***"},
        )
        assert response.status_code == 401
        assert response.headers.get("access-control-allow-origin") == "http://localhost:5173"

        response = client.options(
            "/scrape",
            headers={
                **headers,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type,x-api-token",
            },
        )
        assert response.status_code == 200, response.text
        assert response.headers.get("access-control-allow-origin") == "http://localhost:5173"

        response = client.post(
            "/scrape",
            json={"urls": ["https://example.com"]},
            headers={**headers, "X-API-Token": "test-token"},
        )
        assert response.status_code == 200, response.text
        data = response.json()
        assert data["success"] is True
        assert data["results"][0]["success"] is True
        assert data["results"][0]["fit_markdown"] == "fit"

    print("scraper token auth/CORS test: OK")


if __name__ == "__main__":
    main()