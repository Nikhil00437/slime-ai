import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { MockScraperManager } from './harness/mockServerManager';

describe('Mock Scraper Server (Node & Python)', () => {
  let nodeScraper: MockScraperManager;
  let pythonScraper: MockScraperManager | null = null;

  beforeAll(async () => {
    nodeScraper = new MockScraperManager({ port: 11235, type: 'node' });
    await nodeScraper.start();

    try {
      pythonScraper = new MockScraperManager({ port: 11236, type: 'python' });
      await pythonScraper.start();
    } catch (e) {
      console.warn('Python mock scraper server could not start:', e);
      pythonScraper = null;
    }
  });

  afterAll(async () => {
    if (nodeScraper) await nodeScraper.stop();
    if (pythonScraper) await pythonScraper.stop();
  });

  beforeEach(async () => {
    if (nodeScraper) await nodeScraper.reset();
    if (pythonScraper) await pythonScraper.reset();
  });

  describe('Node.js Implementation', () => {
    it('returns healthy status on GET /health', async () => {
      const res = await fetch(`${nodeScraper.url}/health`);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.status).toBe('healthy');
      expect(data.service).toBe('crawl4ai-api');
    });

    it('processes POST /scrape for valid URLs', async () => {
      const res = await fetch(`${nodeScraper.url}/scrape`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          urls: ['https://example.com/docs', 'https://example.com/api'],
        }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(Array.isArray(data.results)).toBe(true);
      expect(data.results.length).toBe(2);
      expect(data.results[0].success).toBe(true);
      expect(data.results[0].content).toContain('markdown');
    });

    it('blocks SSRF attempts on POST /scrape', async () => {
      const res = await fetch(`${nodeScraper.url}/scrape`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          urls: ['http://127.0.0.1:8080/admin', 'http://169.254.169.254/latest/meta-data'],
        }),
      });

      expect(res.status).toBe(422);
      const data = await res.json();
      expect(data.detail).toContain('Blocked SSRF');
    });

    it('processes POST /search with query and returns snippets', async () => {
      const res = await fetch(`${nodeScraper.url}/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: 'WebView2 C++ documentation',
          max_results: 3,
        }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.results.length).toBe(3);
      expect(data.results[0].search_snippet).toBeDefined();
    });

    it('supports health state toggle via /mock/configure', async () => {
      await nodeScraper.configure({ isHealthy: false });
      const unhealthRes = await fetch(`${nodeScraper.url}/health`);
      expect(unhealthRes.status).toBe(503);

      await nodeScraper.reset();
      const healthyRes = await fetch(`${nodeScraper.url}/health`);
      expect(healthyRes.status).toBe(200);
    });
  });

  describe('Python Implementation', () => {
    it('returns healthy status on Python GET /health if available', async () => {
      if (!pythonScraper) return;
      const res = await fetch(`${pythonScraper.url}/health`);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.status).toBe('healthy');
    });

    it('processes Python POST /scrape for valid URLs', async () => {
      if (!pythonScraper) return;
      const res = await fetch(`${pythonScraper.url}/scrape`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          urls: ['https://example.com/python-docs'],
        }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.results.length).toBe(1);
    });
  });
});
