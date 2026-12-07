import { afterEach, describe, expect, it, vi } from 'vitest';
import { scrapePage, scrapePageWithCrawl4AI } from './WebScraper';

describe('scrapePageWithCrawl4AI', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends the configured API token as X-API-Token', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _options?: RequestInit) => ({
      ok: true,
      json: async () => ({
        results: [{ success: true, title: 'T', fit_markdown: 'C' }],
      }),
    }));
    vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch);

    const result = await scrapePageWithCrawl4AI(
      'https://example.com',
      undefined,
      'http://localhost:11235',
      'test-token'
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/scrape');
    const headers = new Headers(options?.headers);
    expect(headers.get('X-API-Token')).toBe('test-token');
    expect(result).toEqual({ title: 'T', content: 'C' });
  });

  it('omits the token header when no token is configured', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _options?: RequestInit) => ({
      ok: true,
      json: async () => ({
        results: [{ success: true, title: 'T', fit_markdown: 'C' }],
      }),
    }));
    vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch);

    await scrapePageWithCrawl4AI('https://example.com', undefined, 'http://localhost:11235');

    const [, options] = fetchMock.mock.calls[0];
    const headers = new Headers(options?.headers);
    expect(headers.get('X-API-Token')).toBeNull();
  });

  it('does not start the fetch when the signal is already aborted', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    controller.abort();

    await expect(
      scrapePageWithCrawl4AI('https://example.com', controller.signal, 'http://localhost:11235', 'test-token')
    ).rejects.toThrow('Scrape cancelled');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('removes the abort listener after a successful scrape', async () => {
    const listeners: Array<() => void> = [];
    const addEventListener = vi.fn((_type: string, listener: () => void) => {
      listeners.push(listener);
    });
    const removeEventListener = vi.fn();
    const signal = {
      aborted: false,
      addEventListener,
      removeEventListener,
    } as unknown as AbortSignal;
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ results: [{ success: true, title: 'T', fit_markdown: 'C' }] }),
    })));

    await scrapePageWithCrawl4AI('https://example.com', signal, 'http://localhost:11235', 'test-token');

    expect(addEventListener).toHaveBeenCalledTimes(1);
    expect(removeEventListener).toHaveBeenCalledWith('abort', listeners[0]);
  });

  it('removes the abort listener when the scrape fails', async () => {
    const listeners: Array<() => void> = [];
    const addEventListener = vi.fn((_type: string, listener: () => void) => {
      listeners.push(listener);
    });
    const removeEventListener = vi.fn();
    const signal = {
      aborted: false,
      addEventListener,
      removeEventListener,
    } as unknown as AbortSignal;
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500 })));

    await expect(
      scrapePageWithCrawl4AI('https://example.com', signal, 'http://localhost:11235', 'test-token')
    ).rejects.toThrow('Crawl4AI API failed: 500');

    expect(removeEventListener).toHaveBeenCalledWith('abort', listeners[0]);
  });

  it('rejects immediately when the scrape signal is already aborted', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      text: async () => 'should not be fetched',
    }));
    vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch);

    const controller = new AbortController();
    controller.abort();

    await expect(
      scrapePage('https://example.com/aborted-at-entry', controller.signal)
    ).rejects.toThrow('Scrape cancelled');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});