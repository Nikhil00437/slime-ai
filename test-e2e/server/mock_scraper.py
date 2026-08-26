"""
Mock Crawl4AI Scraper Server (Python standard library http.server)
Zero external dependencies.

Emulates the Python Crawl4AI sidecar API running on 127.0.0.1:11235.

Endpoints:
- GET /health
- POST /scrape
- POST /search
- GET /mock/stats
- POST /mock/configure
- POST /mock/reset
"""

import argparse
import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse


class MockScraperState:
    def __init__(self):
        self.lock = threading.Lock()
        self.reset()

    def reset(self):
        with self.lock:
            self.total_requests = 0
            self.scrapes_completed = 0
            self.searches_completed = 0
            self.errors_emitted = 0
            self.config = {
                "is_healthy": True,
                "status_code_override": None,
                "delay_ms": 0,
            }

    def record_request(self):
        with self.lock:
            self.total_requests += 1

    def record_scrape(self, count=1):
        with self.lock:
            self.scrapes_completed += count

    def record_search(self):
        with self.lock:
            self.searches_completed += 1

    def record_error(self):
        with self.lock:
            self.errors_emitted += 1

    def get_stats(self):
        with self.lock:
            return {
                "totalRequests": self.total_requests,
                "scrapesCompleted": self.scrapes_completed,
                "searchesCompleted": self.searches_completed,
                "errorsEmitted": self.errors_emitted,
            }


SCRAPER_STATE = MockScraperState()


class MockScraperRequestHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def send_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_cors_headers()
        self.end_headers()

    def send_json(self, status_code, data):
        payload = json.dumps(data).encode("utf-8")
        self.send_response(status_code)
        self.send_cors_headers()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def read_json_body(self):
        content_len = int(self.headers.get("Content-Length", 0))
        if content_len <= 0:
            return {}
        raw = self.rfile.read(content_len).decode("utf-8")
        try:
            return json.loads(raw)
        except Exception:
            return {"rawText": raw}

    def do_GET(self):
        parsed = urlparse(self.path)
        pathname = parsed.path
        SCRAPER_STATE.record_request()

        cfg = SCRAPER_STATE.config
        if cfg.get("delay_ms", 0) > 0:
            time.sleep(cfg["delay_ms"] / 1000.0)

        if cfg.get("status_code_override"):
            SCRAPER_STATE.record_error()
            return self.send_json(cfg["status_code_override"], {"detail": "Simulated Scraper Error"})

        if pathname == "/health":
            if not cfg.get("is_healthy", True):
                return self.send_json(503, {"status": "unhealthy", "error": "Service unavailable"})
            return self.send_json(200, {
                "status": "healthy",
                "service": "crawl4ai-api",
                "version": "1.1.0",
                "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            })

        if pathname == "/mock/stats":
            return self.send_json(200, SCRAPER_STATE.get_stats())

        return self.send_json(404, {"error": f"Not found: {pathname}"})

    def do_POST(self):
        parsed = urlparse(self.path)
        pathname = parsed.path
        SCRAPER_STATE.record_request()
        body = self.read_json_body()

        if pathname == "/mock/reset":
            SCRAPER_STATE.reset()
            return self.send_json(200, {"success": True})

        if pathname == "/mock/configure":
            with SCRAPER_STATE.lock:
                SCRAPER_STATE.config.update(body)
            return self.send_json(200, {"success": True, "config": SCRAPER_STATE.config})

        cfg = SCRAPER_STATE.config
        if cfg.get("delay_ms", 0) > 0:
            time.sleep(cfg["delay_ms"] / 1000.0)

        if cfg.get("status_code_override"):
            SCRAPER_STATE.record_error()
            return self.send_json(cfg["status_code_override"], {"detail": "Simulated Scraper Error"})

        if pathname == "/scrape":
            urls = body.get("urls", [])
            if not isinstance(urls, list) or len(urls) == 0:
                return self.send_json(422, {"detail": "urls must be a non-empty list"})

            # SSRF checking
            for u in urls:
                if isinstance(u, str):
                    low = u.lower()
                    if "localhost" in low or "127.0.0.1" in low or "169.254.169.254" in low or low.startswith("file://"):
                        return self.send_json(422, {"detail": f"Blocked SSRF attempt for url: {u}"})

            results = []
            for i, url in enumerate(urls):
                results.append({
                    "success": True,
                    "title": f"Mock Scraped Page {i+1}",
                    "url": url,
                    "content": f"# Scraped Content\n\nSuccessfully extracted content from {url}.",
                    "fit_markdown": f"Extracted content from {url}.",
                    "status_code": 200,
                    "scraped_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                })

            SCRAPER_STATE.record_scrape(len(urls))
            return self.send_json(200, {
                "success": True,
                "results": results,
                "request_id": f"req_{int(time.time()*1000)}",
                "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            })

        if pathname == "/search":
            query = body.get("query", "default")
            max_results = min(body.get("max_results", 3), 5)
            results = []
            for i in range(1, max_results + 1):
                results.append({
                    "success": True,
                    "title": f"Search Result {i} for {query}",
                    "url": f"https://example.com/search/{query}/{i}",
                    "content": f"Full content for search result {i}.",
                    "search_title": f"Search Result {i} for {query}",
                    "search_snippet": f"Snippet summary for {query} item {i}.",
                    "status_code": 200,
                    "scraped_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                })

            SCRAPER_STATE.record_search()
            return self.send_json(200, {
                "success": True,
                "query": query,
                "pages_scraped": len(results),
                "results": results,
                "request_id": f"req_{int(time.time()*1000)}",
                "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            })

        return self.send_json(404, {"error": f"Endpoint not found: {pathname}"})


def run_scraper(host="127.0.0.1", port=11235):
    server = ThreadingHTTPServer((host, port), MockScraperRequestHandler)
    print(f"[MockScraper:Python] Server running at http://{host}:{server.server_port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Mock Scraper Server")
    parser.add_argument("--host", default="127.0.0.1", help="Host interface to bind")
    parser.add_argument("--port", type=int, default=11235, help="Port to listen on")
    args = parser.parse_args()
    run_scraper(host=args.host, port=args.port)
