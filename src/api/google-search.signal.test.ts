import { afterEach, describe, expect, it, vi } from 'vitest';
import { googleFetch, googleSearch } from './google-search';

describe('google search/fetch cancellation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('aborts the Google CSE request when the signal fires', async () => {
    const abortError = new Error('Aborted');
    abortError.name = 'AbortError';
    const fetchMock = vi.fn((_url: RequestInfo | URL, options?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(abortError), { once: true });
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    const promise = googleSearch('test query', 5, controller.signal);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it('aborts the direct and proxy fetches when the signal fires', async () => {
    const abortError = new Error('Aborted');
    abortError.name = 'AbortError';
    const fetchMock = vi.fn((_url: RequestInfo | URL, options?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(abortError), { once: true });
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    const promise = googleFetch('https://example.com', 1000, controller.signal);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());

    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });
});