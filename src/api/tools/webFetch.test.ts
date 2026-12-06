import { describe, it, expect, vi, afterEach } from 'vitest';
import { handleToolExecution } from './toolDispatcher';
import { googleFetch } from '../google-search';

describe('web_fetch SSRF', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('blocks a cloud-metadata URL without making any request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('secret', { status: 200 }));

    const result = await handleToolExecution('web_fetch', {
      url: 'http://169.254.169.254/latest/meta-data/',
    });

    expect(result).toEqual({ error: expect.stringContaining('blocked') });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    'http://[::ffff:169.254.169.254]/latest/meta-data/',
    'http://[::ffff:127.0.0.1]/',
    'http://localhost./',
    'http://10.0.0.1/',
  ])('blocks %s without fetching', async (url) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('secret', { status: 200 }));

    const result = await handleToolExecution('web_fetch', { url });

    expect(result).toEqual({ error: expect.stringContaining('blocked') });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('still fetches a public URL', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(`<html><body>${'x'.repeat(200)}</body></html>`, {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
    );

    const result = await handleToolExecution('web_fetch', { url: 'https://example.com/' });

    expect(result).not.toHaveProperty('error');
  });

  it('googleFetch refuses a private URL without fetching', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const result = await googleFetch('http://[::ffff:169.254.169.254]/latest/meta-data/');

    expect(result.content).toBe('');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});