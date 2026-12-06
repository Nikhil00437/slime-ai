import { afterEach, describe, expect, it, vi } from 'vitest';
import { webSearch } from './searchTool';

describe('webSearch cancellation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('aborts the in-flight provider request when the signal fires', async () => {
    const abortError = new Error('Aborted');
    abortError.name = 'AbortError';
    const fetchMock = vi.fn((_url: RequestInfo | URL, options?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(abortError), { once: true });
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    const promise = webSearch('test signal', {
      settings: { provider: 'ddg' },
      signal: controller.signal,
    });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });
});