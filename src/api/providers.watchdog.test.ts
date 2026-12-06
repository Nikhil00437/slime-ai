import { describe, it, expect, vi, afterEach } from 'vitest';
import { streamChatCompletion } from './providers';
import type { ProviderType } from '../types';

const message = {
  id: '1',
  role: 'user' as const,
  content: 'hi',
  model: 'llama3',
  provider: 'ollama' as const,
  timestamp: Date.now(),
};

const flush = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

describe('stream inactivity watchdog', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('stays alive when chunks keep arriving, even past the 10 second mark', async () => {
    vi.useFakeTimers();

    const gates: Array<(value: ReadableStreamReadResult<Uint8Array>) => void> = [];
    const encoder = new TextEncoder();
    let reads = 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        reads += 1;
        if (reads > 2) {
          controller.close();
          return;
        }
        const gate = new Promise<ReadableStreamReadResult<Uint8Array>>((resolve) => {
          gates.push(resolve);
        });
        const result = await gate;
        controller.enqueue(result.value!);
      },
    });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 200 })));

    const controller = new AbortController();
    const errors: string[] = [];
    const chunks: string[] = [];
    let completed = false;

    const pending = streamChatCompletion(
      'ollama' as ProviderType,
      'http://localhost:11434',
      'llama3',
      [message],
      '',
      0.7,
      100,
      undefined,
      {
        onChunk: (text) => chunks.push(text),
        onComplete: () => { completed = true; },
        onError: (err) => errors.push(err),
      },
      undefined,
      undefined,
      controller.signal,
      controller,
    );

    await flush();
    expect(gates).toHaveLength(1);

    // First chunk arrives at t=5s: the watchdog deadline moves to t=15s.
    vi.advanceTimersByTime(5_000);
    gates[0]!({ done: false, value: encoder.encode('{"message":{"content":"a"}}\n') });
    await flush();
    expect(chunks).toEqual(['a']);

    // t=10s: only 5s of inactivity, so the stream must not be aborted.
    vi.advanceTimersByTime(5_000);

    gates[1]!({ done: false, value: encoder.encode('{"message":{"content":"b"},"done":true}\n') });
    await pending;

    expect(chunks).toEqual(['a', 'b']);
    expect(completed).toBe(true);
    expect(errors).toEqual([]);
    expect(controller.signal.aborted).toBe(false);
  });
});
