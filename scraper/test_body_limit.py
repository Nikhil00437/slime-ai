"""Regression tests for the 1MB request body cap.

Drives SizeLimitMiddleware directly as ASGI middleware with a dummy app:
- chunked (no Content-Length) bodies over the limit are rejected 413
- a malformed Content-Length is rejected 400 instead of crashing 500
- small chunked bodies pass through byte-for-byte

Self-contained like test_token_auth.py (stubs crawl4ai); run with
`python3 scraper/test_body_limit.py` (needs the scraper requirements).
"""

import asyncio
import sys
import tempfile
import textwrap
from pathlib import Path


def _install_crawl4ai_stub(root: Path) -> None:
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
            def __init__(self, config=None):
                self.config = config

            async def start(self):
                pass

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


class _DummyApp:
    def __init__(self):
        self.body = b""

    async def __call__(self, scope, receive, send):
        while True:
            message = await receive()
            if message["type"] == "http.request":
                self.body += message.get("body", b"")
                if not message.get("more_body", False):
                    break
            else:
                break
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})


def _scope(headers=None):
    return {"type": "http", "method": "POST", "headers": headers or []}


def _receive_from(messages):
    queue = list(messages)

    async def receive():
        return queue.pop(0) if queue else {"type": "http.disconnect"}

    return receive


async def _call(middleware, scope, messages):
    sent = []

    async def send(message):
        sent.append(message)

    await middleware(scope, _receive_from(messages), send)
    return sent


def main() -> None:
    root = Path(__file__).resolve().parent
    _install_crawl4ai_stub(root)

    import api_server

    async def run():
        # Chunked body over the limit (no Content-Length): must be 413 and
        # must never reach the downstream app.
        app = _DummyApp()
        mw = api_server.SizeLimitMiddleware(app)
        big = b"x" * 600_000
        sent = await _call(mw, _scope(), [
            {"type": "http.request", "body": big, "more_body": True},
            {"type": "http.request", "body": big, "more_body": False},
        ])
        assert sent[0]["status"] == 413, sent
        assert app.body == b"", "oversized body reached downstream app"

        # Malformed Content-Length: 400, not a 500 crash.
        app2 = _DummyApp()
        mw2 = api_server.SizeLimitMiddleware(app2)
        sent2 = await _call(mw2, _scope([(b"content-length", b"banana")]), [
            {"type": "http.request", "body": b"{}", "more_body": False},
        ])
        assert sent2[0]["status"] == 400, sent2

        # Small chunked body passes through intact.
        app3 = _DummyApp()
        mw3 = api_server.SizeLimitMiddleware(app3)
        sent3 = await _call(mw3, _scope(), [
            {"type": "http.request", "body": b'{"urls":', "more_body": True},
            {"type": "http.request", "body": b'["https://example.com"]}', "more_body": False},
        ])
        assert sent3[0]["status"] == 200, sent3
        assert app3.body == b'{"urls":["https://example.com"]}'

    asyncio.run(run())
    print("scraper body limit: OK")


if __name__ == "__main__":
    main()
