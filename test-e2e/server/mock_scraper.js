/**
 * Mock Crawl4AI Scraper Server (Node.js)
 * 
 * Emulates the Python Crawl4AI sidecar API running on 127.0.0.1:11235.
 * 
 * Endpoints:
 * - GET /health
 * - POST /scrape
 * - POST /search
 * - GET /mock/stats
 * - POST /mock/configure
 * - POST /mock/reset
 */

import http from 'node:http';
import { URL } from 'node:url';

export class MockScraperServer {
  constructor(options = {}) {
    this.port = options.port || 11235;
    this.host = options.host || '127.0.0.1';
    this.server = null;

    this.stats = {
      totalRequests: 0,
      scrapesCompleted: 0,
      searchesCompleted: 0,
      errorsEmitted: 0,
    };

    this.config = {
      isHealthy: true,
      statusCodeOverride: null,
      delayMs: 0,
    };
  }

  resetStats() {
    this.stats = {
      totalRequests: 0,
      scrapesCompleted: 0,
      searchesCompleted: 0,
      errorsEmitted: 0,
    };
    this.config = {
      isHealthy: true,
      statusCodeOverride: null,
      delayMs: 0,
    };
  }

  async start() {
    return new Promise((resolve, reject) => {
      this.server = http.createServer(async (req, res) => {
        await this.handleRequest(req, res);
      });

      this.server.on('error', (err) => {
        reject(err);
      });

      this.server.listen(this.port, this.host, () => {
        const addr = this.server.address();
        this.port = typeof addr === 'object' && addr ? addr.port : this.port;
        resolve({ host: this.host, port: this.port, url: `http://${this.host}:${this.port}` });
      });
    });
  }

  async stop() {
    return new Promise((resolve) => {
      if (!this.server) return resolve();
      this.server.close(() => {
        this.server = null;
        resolve();
      });
    });
  }

  getUrl() {
    return `http://${this.host}:${this.port}`;
  }

  async handleRequest(req, res) {
    this.stats.totalRequests++;
    const parsedUrl = new URL(req.url, `http://${req.headers.host || `${this.host}:${this.port}`}`);
    const pathname = parsedUrl.pathname;
    const method = req.method?.toUpperCase() || 'GET';

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');

    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (this.config.delayMs > 0) {
      await new Promise((r) => setTimeout(r, this.config.delayMs));
    }

    let body = null;
    if (method === 'POST') {
      body = await this.readRequestBody(req);
    }

    // 1. Health Check
    if (pathname === '/health') {
      if (!this.config.isHealthy) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'unhealthy', error: 'Service unavailable' }));
        return;
      }
      return this.jsonResponse(res, 200, {
        status: 'healthy',
        service: 'crawl4ai-api',
        version: '1.1.0',
        timestamp: new Date().toISOString(),
      });
    }

    // 2. Mock Control
    if (pathname === '/mock/stats') {
      return this.jsonResponse(res, 200, this.stats);
    }

    if (pathname === '/mock/reset' && method === 'POST') {
      this.resetStats();
      return this.jsonResponse(res, 200, { success: true });
    }

    if (pathname === '/mock/configure' && method === 'POST') {
      if (body) {
        Object.assign(this.config, body);
      }
      return this.jsonResponse(res, 200, { success: true, config: this.config });
    }

    if (this.config.statusCodeOverride) {
      this.stats.errorsEmitted++;
      res.writeHead(this.config.statusCodeOverride, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ detail: 'Simulated Scraper Error' }));
      return;
    }

    if (pathname === '/mock/configure' && method === 'POST') {
      if (body) {
        Object.assign(this.config, body);
      }
      return this.jsonResponse(res, 200, { success: true, config: this.config });
    }

    // 3. POST /scrape
    if (pathname === '/scrape' && method === 'POST') {
      const urls = body?.urls || [];
      if (!Array.isArray(urls) || urls.length === 0) {
        res.writeHead(422, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ detail: 'urls must be a non-empty list' }));
        return;
      }

      // Check SSRF blocked domains
      for (const u of urls) {
        if (typeof u !== 'string') continue;
        const low = u.toLowerCase();
        if (
          low.includes('localhost') ||
          low.includes('127.0.0.1') ||
          low.includes('[::1]') ||
          low.includes('0.0.0.0') ||
          low.includes('169.254.169.254') ||
          low.startsWith('file://')
        ) {
          res.writeHead(422, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ detail: `Blocked SSRF attempt for url: ${u}` }));
          return;
        }
      }

      const results = urls.map((url, idx) => ({
        success: true,
        title: `Mock Scraped Page ${idx + 1}`,
        url,
        content: `# Page Title\n\nExtracted clean markdown content from ${url}.\n\n- Key feature 1\n- Key feature 2`,
        fit_markdown: `Extracted clean markdown content from ${url}.`,
        status_code: 200,
        scraped_at: new Date().toISOString(),
      }));

      this.stats.scrapesCompleted += urls.length;
      return this.jsonResponse(res, 200, {
        success: true,
        results,
        request_id: `req_${Date.now()}`,
        timestamp: new Date().toISOString(),
      });
    }

    // 4. POST /search
    if (pathname === '/search' && method === 'POST') {
      const query = body?.query || 'default';
      const maxResults = body?.max_results || 3;

      const results = [];
      for (let i = 1; i <= Math.min(maxResults, 5); i++) {
        results.push({
          success: true,
          title: `Result ${i} for ${query}`,
          url: `https://example.com/search/${encodeURIComponent(query)}/${i}`,
          content: `Search result content ${i} for query "${query}".`,
          search_title: `Result ${i} for ${query}`,
          search_snippet: `Snippet snippet snippet for ${query}...`,
          status_code: 200,
          scraped_at: new Date().toISOString(),
        });
      }

      this.stats.searchesCompleted++;
      return this.jsonResponse(res, 200, {
        success: true,
        query,
        pages_scraped: results.length,
        results,
        request_id: `req_${Date.now()}`,
        timestamp: new Date().toISOString(),
      });
    }

    return this.jsonResponse(res, 404, { error: `Not found: ${pathname}` });
  }

  async readRequestBody(req) {
    return new Promise((resolve) => {
      let data = '';
      req.on('data', (chunk) => {
        data += chunk;
      });
      req.on('end', () => {
        if (!data) return resolve({});
        try {
          resolve(JSON.parse(data));
        } catch {
          resolve({ rawText: data });
        }
      });
      req.on('error', () => resolve({}));
    });
  }

  jsonResponse(res, statusCode, data) {
    res.writeHead(statusCode, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  }
}

// CLI Execution Support
if (process.argv[1] && process.argv[1].endsWith('mock_scraper.js')) {
  const portArg = process.argv.indexOf('--port');
  const port = portArg !== -1 && process.argv[portArg + 1] ? parseInt(process.argv[portArg + 1], 10) : 11235;
  const hostArg = process.argv.indexOf('--host');
  const host = hostArg !== -1 && process.argv[hostArg + 1] ? process.argv[hostArg + 1] : '127.0.0.1';

  const server = new MockScraperServer({ port, host });
  server.start().then((info) => {
    console.log(`[MockScraper] Server running at ${info.url}`);
  }).catch((err) => {
    console.error('[MockScraper] Failed to start server:', err);
    process.exit(1);
  });
}
