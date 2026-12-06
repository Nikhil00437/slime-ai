import { describe, it, expect, afterEach, vi } from 'vitest';
import { streamChatCompletion } from './providers';
import type { ProviderType } from '../types';

const originalFetch = globalThis.fetch;
const encoder = new TextEncoder();

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

function streamFrom(parts: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(encoder.encode(part));
      controller.close();
    },
  });
}

function runStream(provider: ProviderType, body: ReadableStream<Uint8Array>) {
  const chunks: string[] = [];
  let usage: unknown;
  const errors: string[] = [];
  globalThis.fetch = vi.fn(async () => new Response(body, { status: 200 })) as unknown as typeof fetch;

  return {
    chunks,
    get usage() { return usage; },
    errors,
    done: streamChatCompletion(
      provider,
      'http://localhost:1234',
      'test-model',
      [{ id: '1', role: 'user', content: 'hi', model: 'test', provider, timestamp: Date.now() }],
      '',
      0.7,
      100,
      'key',
      {
        onChunk: (text) => chunks.push(text),
        onComplete: (u) => { usage = u; },
        onError: (err) => errors.push(err),
      },
    ),
  };
}

describe('provider SSE buffering', () => {
  it('reassembles Anthropic data lines split across network reads', async () => {
    const run = runStream('anthropic', streamFrom([
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hel',
      'lo"}}\n\nevent: message_stop\ndata: {"type":"message_stop","usage":{"input_tokens":3,"output_tokens":5}}\n\n',
    ]));
    await run.done;

    expect(run.chunks.join('')).toBe('Hello');
    expect(run.usage).toEqual({ inputTokens: 3, outputTokens: 5, totalTokens: 8 });
    expect(run.errors).toEqual([]);
  });

  it('reports an Anthropic stream failure without completing the turn', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"type":"content_block_delta","delta":{"text":"partial"}}\n\n'));
        controller.error(new Error('boom'));
      },
    });
    globalThis.fetch = vi.fn(async () => new Response(body, { status: 200 })) as unknown as typeof fetch;
    const errors: string[] = [];
    let completed = false;

    await streamChatCompletion(
      'anthropic',
      'http://localhost:1234',
      'test-model',
      [{ id: '1', role: 'user', content: 'hi', model: 'test', provider: 'anthropic', timestamp: Date.now() }],
      '',
      0.7,
      100,
      'key',
      { onChunk: () => {}, onComplete: () => { completed = true; }, onError: (err) => errors.push(err) },
    );

    expect(errors).toEqual(['boom']);
    expect(completed).toBe(false);
  });

  it('reassembles Gemini data lines split across network reads', async () => {
    const run = runStream('gemini', streamFrom([
      'data: {"candidates":[{"content":{"parts":[{"text":"Hel',
      'lo"}]}}]}\n\n',
    ]));
    await run.done;

    expect(run.chunks.join('')).toBe('Hello');
    expect(run.errors).toEqual([]);
  });
});
