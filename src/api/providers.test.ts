/**
 * Tests for the model-detect helpers in `src/api/providers.ts`.
 *
 * The detect functions are thin wrappers over `fetch` that massage
 * provider-specific response shapes into the canonical `ModelInfo`
 * shape. We stub `fetch` and assert the URL was hit and the
 * mapping is correct.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  detectOllamaModels,
  detectLMStudioModels,
} from './providers';

const originalFetch = globalThis.fetch;

function mockJsonResponse(body: unknown, ok = true): Response {
  return {
    ok,
    status: ok ? 200 : 500,
    json: async () => body,
  } as unknown as Response;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('providers — detectOllamaModels', () => {
  it('hits /api/tags and maps the response to ModelInfo[]', async () => {
    const fetchMock = vi.fn(async () => mockJsonResponse({
      models: [
        { name: 'llama3:8b', details: { parameter_size: '8B' } },
        { name: 'mistral:7b' },
      ],
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const models = await detectOllamaModels('http://localhost:11434');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://localhost:11434/api/tags');
    expect(models).toHaveLength(2);
    expect(models[0]).toMatchObject({
      id: 'llama3:8b',
      name: 'llama3:8b',
      provider: 'ollama',
      parameters: '8B',
      capabilities: { text: true, image: false, audio: false, video: false, fileUpload: false },
    });
    expect(models[1].parameters).toBe('');
  });

  it('returns [] when the fetch fails or is non-OK', async () => {
    globalThis.fetch = vi.fn(async () => mockJsonResponse({}, false)) as unknown as typeof fetch;
    expect(await detectOllamaModels('http://bad:11434')).toEqual([]);

    globalThis.fetch = vi.fn(async () => { throw new Error('network down'); }) as unknown as typeof fetch;
    expect(await detectOllamaModels('http://bad:11434')).toEqual([]);
  });
});

describe('providers — detectLMStudioModels', () => {
  it('hits /v1/models and maps the OpenAI-style data array', async () => {
    const fetchMock = vi.fn(async () => mockJsonResponse({
      data: [
        { id: 'qwen2.5-7b', name: 'Qwen 2.5 7B' },
      ],
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const models = await detectLMStudioModels('http://localhost:1234');
    expect(models).toHaveLength(1);
    expect(models[0]).toMatchObject({
      id: 'qwen2.5-7b',
      name: 'Qwen 2.5 7B',
      provider: 'lmstudio',
    });
  });

  it('falls back to /models and /api/models when /v1/models fails', async () => {
    let call = 0;
    const fetchMock = vi.fn(async (url: string) => {
      call++;
      if (url.endsWith('/v1/models')) return mockJsonResponse({}, false);
      if (url.endsWith('/models')) {
        return mockJsonResponse([{ id: 'm1', name: 'M1' }]);
      }
      return mockJsonResponse({}, false);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const models = await detectLMStudioModels('http://localhost:1234');
    expect(call).toBeGreaterThanOrEqual(2);
    expect(models).toHaveLength(1);
    expect(models[0].id).toBe('m1');
  });

  it('strips trailing slashes from the base URL before constructing endpoints', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/v1/models')) return mockJsonResponse({ data: [{ id: 'm', name: 'M' }] });
      return mockJsonResponse({}, false);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await detectLMStudioModels('http://localhost:1234/');
    const [firstUrl] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(firstUrl).toBe('http://localhost:1234/v1/models');
  });
});

describe('providers — streamChatCompletion reasoning wrapping', () => {
  it('wraps reasoning_content / reasoning SSE chunks into <think>...</think>', async () => {
    const sseLines = [
      'data: {"choices":[{"delta":{"reasoning_content":"Thinking about user request..."}}]}',
      'data: {"choices":[{"delta":{"reasoning_content":" Still analyzing."}}]}',
      'data: {"choices":[{"delta":{"content":"Hello! How can I help?"}}]}',
      'data: [DONE]',
    ].join('\n\n');

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(sseLines));
        controller.close();
      },
    });

    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      body: stream,
    })) as unknown as typeof fetch;

    let accumulated = '';
    const { streamChatCompletion } = await import('./providers');

    await streamChatCompletion(
      'openrouter',
      'http://localhost:1234',
      'test-model',
      [{ id: '1', role: 'user', content: 'hello', model: 'test-model', provider: 'openrouter', timestamp: Date.now() }],
      '',
      0.7,
      1000,
      'key',
      {
        onChunk: (chunk) => {
          accumulated += chunk;
        },
        onComplete: () => {},
        onError: () => {},
      }
    );

    expect(accumulated).toBe(
      '<think>Thinking about user request... Still analyzing.</think>Hello! How can I help?'
    );
  });

  it('aborts the stream when the inactivity watchdog fires', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    globalThis.fetch = vi.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch;

    const { streamChatCompletion } = await import('./providers');
    const callbacks = { onChunk: vi.fn(), onComplete: vi.fn(), onError: vi.fn() };

    const pending = streamChatCompletion(
      'openai',
      'http://localhost:1234',
      'test-model',
      [{ id: '1', role: 'user', content: 'hello', model: 'test-model', provider: 'openai', timestamp: Date.now() }],
      '',
      0.7,
      1000,
      'key',
      callbacks,
      undefined,
      undefined,
      controller.signal,
      controller,
    );

    await vi.advanceTimersByTimeAsync(10000);

    expect(controller.signal.aborted).toBe(true);
    expect(callbacks.onError).toHaveBeenCalledWith(expect.stringContaining('inactivity'));
    void pending;
  });

  it('forwards the abort signal to the streaming request', async () => {
    const controller = new AbortController();
    const sseLines =
      'data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n';
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(sseLines));
        c.close();
      },
    });
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: true, body: stream }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { streamChatCompletion } = await import('./providers');
    const callbacks = { onChunk: vi.fn(), onComplete: vi.fn(), onError: vi.fn() };

    await streamChatCompletion(
      'openrouter',
      'http://localhost:1234',
      'test-model',
      [{ id: '1', role: 'user', content: 'hello', model: 'test-model', provider: 'openrouter', timestamp: Date.now() }],
      '',
      0.7,
      1000,
      'key',
      callbacks,
      undefined,
      undefined,
      controller.signal,
    );

    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.signal).toBe(controller.signal);
    expect(callbacks.onError).not.toHaveBeenCalled();
  });
});
