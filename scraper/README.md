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