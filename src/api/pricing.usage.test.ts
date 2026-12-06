import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamChatCompletion } from './providers';
import { calculateMessageCost } from './pricing';

describe('pricing/usage end-to-end', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('normalizes a provider usage that omits total_tokens and prices the tokens', async () => {
    const sse = [
      'data: {"choices":[{"delta":{"content":"Hello"}}]}',
      '',
      'data: {"usage":{"prompt_tokens":1000,"completion_tokens":500}}',
      '',
      'data: [DONE]',
      '',
      '',
    ].join('\n');

    const encoder = new TextEncoder();
    const chunks = [encoder.encode(sse)];
    let index = 0;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      body: {
        getReader: () => ({
          read: async () =>
            index < chunks.length
              ? { done: false, value: chunks[index++] }
              : { done: true, value: undefined },
        }),
      },
    })) as unknown as typeof fetch;

    let usage: { inputTokens: number; outputTokens: number; totalTokens: number } | undefined;
    await streamChatCompletion(
      'openai',
      'https://api.example.com',
      'gpt-4o',
      [],
      'system',
      0.7,
      100,
      'test-key',
      {
        onChunk: () => {},
        onComplete: (u) => {
          usage = u;
        },
        onError: () => {},
      }
    );

    expect(usage).toEqual({ inputTokens: 1000, outputTokens: 500, totalTokens: 1500 });
    expect(calculateMessageCost('openai', 'gpt-4o', usage)).toBeCloseTo(0.0125, 6);
  });
});