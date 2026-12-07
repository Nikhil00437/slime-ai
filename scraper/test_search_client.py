"""Regression tests: DuckDuckGo search must not block the event loop.

Self-contained: run with `python3 scraper/test_search_client.py` or pytest.
"""

import asyncio
import sys
import threading
import time
import types
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import search_client  # noqa: E402


class _FakeDDGS:
    def __init__(self, gate):
        self.gate = gate

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def text(self, _query, max_results=10):
        self.gate.wait(timeout=10)
        return [
            {"title": "ok", "href": "http://8.8.8.8/page", "body": "snip"},
            {"title": "bad", "href": "http://127.0.0.1/admin", "body": ""},
        ][:max_results]


def _install_fake(gate):
    module = types.ModuleType("duckduckgo_search")
    module.DDGS = lambda: _FakeDDGS(gate)  # type: ignore[attr-defined]
    sys.modules["duckduckgo_search"] = module


def test_search_does_not_block_event_loop():
    async def run():
        gate = threading.Event()
        _install_fake(gate)
        beats = 0

        async def heartbeat():
            nonlocal beats
            while True:
                beats += 1
                await asyncio.sleep(0.01)

        beat_task = asyncio.create_task(heartbeat())
        search_task = asyncio.create_task(search_client.search_duckduckgo("q", 10))
        try:
            await asyncio.sleep(0.2)
            assert beats > 5, f"event loop stalled (beats={beats})"
        finally:
            gate.set()
            result = await search_task
            beat_task.cancel()
        assert result == [{"title": "ok", "url": "http://8.8.8.8/page", "snippet": "snip"}]

    asyncio.run(run())


def test_search_times_out_and_returns_empty():
    async def run():
        gate = threading.Event()
        _install_fake(gate)
        started = time.monotonic()
        try:
            result = await search_client.search_duckduckgo("q", 10, timeout=0.2)
        finally:
            gate.set()
        assert result == []
        assert time.monotonic() - started < 2

    asyncio.run(run())


if __name__ == "__main__":
    for _name, _fn in sorted(globals().items()):
        if _name.startswith("test_"):
            _fn()
            print(f"{_name}: OK")
