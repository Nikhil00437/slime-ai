# Crawl4AI Web Scraper

A powerful web scraping solution using crawl4ai library integrated with the Slime-AI frontend.

## Features

- **Crawl4AI Integration**: Advanced async web crawling with JavaScript support
- **FastAPI Server**: REST API for easy frontend integration
- **DuckDuckGo Search**: Built-in web search capability
- **Markdown Output**: Clean markdown extraction from scraped pages

## Installation

1. Install Python dependencies:
```bash
pip install -r requirements.txt
```

2. Run the setup command to install browser dependencies:
```bash
crawl4ai-setup
```

## Usage

### Option 1: API Server (Recommended for Frontend)

Start the API server:
```bash
python api_server.py
```

The server will start on `http://localhost:11235`

#### API Endpoints:

- `GET /health` - Health check
- `POST /scrape` - Scrape specific URLs
- `POST /search` - Search and scrape

Example:
```bash
curl -X POST http://localhost:11235/search \
  -H "Content-Type: application/json" \
  -d '{"query": "machine learning", "max_results": 5}'
```

### Option 2: Direct Python Script

Run the scraper directly from command line:
```bash
# Search and scrape
python crawl4ai_scraper.py "your search query"

# Scrape specific URLs
python crawl4ai_scraper.py --urls https://example.com https://example.org
```

## Frontend Integration

The frontend automatically detects if the Crawl4AI API server is running and provides a toggle to switch between Jina AI and Crawl4AI scrapers.

To use:
1. Start the API server: `python api_server.py`
2. The frontend will show "Crawl4AI ✓" when connected
3. Use the toggle to switch scraping methods

### API token enforcement

Set `SCRAPER_API_TOKEN` to require the `X-API-Token` header on `/scrape` and `/search` (health/docs stay open). Set the `SCRAPER_REQUIRE_AUTH` option (to `1`) as well to fail fast at startup if the token is missing.

### Remote deployment

The server binds to 127.0.0.1:11235 by default. To expose it:
1. Set `SCRAPER_API_TOKEN` to a long random value and `SCRAPER_REQUIRE_AUTH=1`.
2. Bind `HOST=0.0.0.0` and terminate TLS at a reverse proxy (Caddy/nginx); forward the `X-API-Token` header and set `ALLOWED_ORIGINS` to the app origin.
3. Point the client at the public URL: set the Crawl4AI API URL in Settings (`crawl4aiUrl`, default `http://localhost:11235`) to the public base URL of the server.
4. `/health` and `/docs` remain unauthenticated by design; everything else requires the token.

## Troubleshooting

If you encounter issues:

1. Run the diagnostic tool:
```bash
crawl4ai-doctor
```

2. Check that Playwright is installed:
```bash
playwright install chromium
```

3. For headless issues, try running with visible browser:
```bash
python crawl4ai_scraper.py --visible "your query"
```

## Architecture

- `crawl4ai_scraper.py` - Standalone CLI scraper
- `api_server.py` - FastAPI server for REST API
- `requirements.txt` - Python dependencies

## CI and real crawl

`scraper/test_real_crawl.py` runs a real crawl4ai request (not the auth stub) and is
the smoke that validates `crawl4ai_scraper.py` end to end. It needs crawl4ai and
Playwright Chromium:
```bash
pip install -r requirements.txt
playwright install chromium
pytest -q test_real_crawl.py
```
CI installs the same dependencies and runs the real-crawl test in the
`test-scraper` job. `docker-build` builds `scraper/Dockerfile` and then runs the
image and hits `/scrape` with the API token, validating the deployment artifact.