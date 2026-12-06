import { describe, it, expect, afterEach, vi } from 'vitest';
import { nonStreamChatCompletion } from './providers';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.useRealTimers();
});

describe('nonStreamChatCompletion cancellation', () => {
  it('rejects when the caller signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    const fetchMock = vi.fn((_url: string, init?: RequestInit) => new Promise<void>((_resolve, reject) => {
      if (init?.signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
      }
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      nonStreamChatCompletion(
        'openai',
        'http://localhost:1234',
        'test-model',
        [],
        'system',
        0.7,
        100,
        'test-key',
        undefined,
        { signal: controller.signal },
      ),
    ).rejects.toThrow();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('aborts when the internal timeout elapses', async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn((_url: string, init?: RequestInit) => new Promise<void>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const promise = nonStreamChatCompletion(
      'openai',
      'http://localhost:1234',
      'test-model',
      [],
      'system',
      0.7,
      100,
      'test-key',
      undefined,
      { timeoutMs: 20 },
    );
    const assertion = expect(promise).rejects.toThrow();

    await vi.advanceTimersByTimeAsync(30);
    await assertion;

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('nonStreamChatCompletion usage', () => {
  it('returns the normalized usage from an OpenAI response', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        id: 'chatcmpl-1',
        choices: [{ message: { content: 'Hello' }, index: 0 }],
        usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 },
      }),
      text: async () => '',
    })) as unknown as typeof fetch;

    const result = await nonStreamChatCompletion(
      'openai',
      'http://localhost:1234',
      'test-model',
      [],
      'system',
      0.7,
      100,
      'test-key',
    );

    expect(result.content).toBe('Hello');
    expect(result.usage).toEqual({ inputTokens: 7, outputTokens: 3, totalTokens: 10 });
  });

  it('computes the total when the provider omits total_tokens', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        id: 'chatcmpl-1',
        choices: [{ message: { content: 'Hi' }, index: 0 }],
        usage: { prompt_tokens: 4, completion_tokens: 6 },
      }),
      text: async () => '',
    })) as unknown as typeof fetch;

    const result = await nonStreamChatCompletion(
      'openai',
      'http://localhost:1234',
      'test-model',
      [],
      'system',
      0.7,
      100,
      'test-key',
    );

    expect(result.usage.totalTokens).toBe(10);
  });
});