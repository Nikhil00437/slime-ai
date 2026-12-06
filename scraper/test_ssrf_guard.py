"""Regression tests for the scraper's SSRF guard.

Self-contained: run with `python3 scraper/test_ssrf_guard.py` or pytest.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import ssrf_guard  # noqa: E402


class _Response:
    def __init__(self, location=None):
        self.headers = {"Location": location} if location else {}

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False


class _Opener:
    def __init__(self, redirects):
        self.redirects = list(redirects)

    def open(self, _url, timeout=None):
        return _Response(self.redirects.pop(0) if self.redirects else None)


def test_ipv4_mapped_and_compatible_literals_are_blocked():
    blocked = (
        "http://[::ffff:127.0.0.1]/",
        "http://[::ffff:169.254.169.254]/latest/meta-data/",
        "http://[::127.0.0.1]/",
        "http://[::ffff:7f00:1]/",
    )
    for url in blocked:
        try:
            ssrf_guard.validate_url(url)
        except ValueError:
            continue
        raise AssertionError(f"private address was allowed: {url}")


def test_redirect_to_private_address_is_blocked():
    opener = _Opener(["http://127.0.0.1/admin"])
    try:
        ssrf_guard.resolve_safe_url("http://8.8.8.8/start", opener=opener)
    except ValueError:
        return
    raise AssertionError("redirect to loopback was allowed")


def test_public_redirect_resolves_to_final_url():
    opener = _Opener(["https://1.1.1.1/final"])
    final = ssrf_guard.resolve_safe_url("http://8.8.8.8/start", opener=opener)
    assert final == "https://1.1.1.1/final"


if __name__ == "__main__":
    for _name, _fn in sorted(globals().items()):
        if _name.startswith("test_"):
            _fn()
            print(f"{_name}: OK")
