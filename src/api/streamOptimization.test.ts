import { describe, it, expect, vi, beforeEach } from 'vitest';
import { streamChatCompletion, checkProviderHealth, detectOmniRouteModels, detectNvidiaModels } from './providers';
import { ProviderType } from '../types';

describe('Stream Optimization & Edge Case Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('correctly handles high-frequency stream chunks and reasoning_content (DeepSeek/Nemotron)', async () => {
    const mockSSEStream = new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder();
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"reasoning_content":"Thinking about query..."}}]}\n\n'));
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Hello world!"}}]}\n\n'));
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":" How can I help?"}}],"usage":{"prompt_tokens":15,"completion_tokens":25,"total_tokens":40}}\n\n'));
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });

    const mockResponse = new Response(mockSSEStream, { status: 200 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));

    const chunks: string[] = [];
    let completedUsage: any = null;

    await streamChatCompletion(
      'omniroute' as ProviderType,
      'http://localhost:20128/v1',
      'omniroute-default',
      [{ id: '1', role: 'user', content: 'Hi', model: 'test', provider: 'omniroute', timestamp: Date.now() }],
      'System prompt',
      0.7,
      1000,
      undefined,
      {
        onChunk: (text) => chunks.push(text),
        onComplete: (usage) => { completedUsage = usage; },
        onError: (err) => { throw new Error(err); },
      }
    );

    expect(chunks).toEqual([
      '<think>Thinking about query...',
      '</think>Hello world!',
      ' How can I help?',
    ]);
    expect(completedUsage).toEqual({
      inputTokens: 15,
      outputTokens: 25,
      totalTokens: 40,
    });
  });

  it('correctly handles split SSE buffer chunks across network boundaries', async () => {
    const mockSSEStream = new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder();
        // Send partial JSON split across chunks
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Chunk '));
        controller.enqueue(encoder.encode('1..."}}]}\n\ndata: {"choices":[{"delta":{"content":"Chunk 2"}}]}\n\n[DONE]\n\n'));
        controller.close();
      },
    });

    const mockResponse = new Response(mockSSEStream, { status: 200 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));

    const chunks: string[] = [];

    await streamChatCompletion(
      'nvidia' as ProviderType,
      'https://integrate.api.nvidia.com/v1',
      'nvidia/llama-3.1-nemotron-70b-instruct',
      [{ id: '1', role: 'user', content: 'Test', model: 'test', provider: 'nvidia', timestamp: Date.now() }],
      '',
      0.7,
      1000,
      'nvapi-test-key',
      {
        onChunk: (text) => chunks.push(text),
        onComplete: () => {},
        onError: (err) => { throw new Error(err); },
      }
    );

    expect(chunks.join('')).toBe('Chunk 1...Chunk 2');
  });

  it('detects OmniRoute models at custom base URL http://localhost:20128/v1', async () => {
    const mockModels = {
      data: [
        { id: 'llama-3-8b-instruct', name: 'Llama 3 8B', context_window: 8192 },
        { id: 'deepseek-r1-distill', name: 'DeepSeek R1 Distill', context_window: 64000 },
      ],
    };

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(mockModels), { status: 200 })));

    const models = await detectOmniRouteModels('http://localhost:20128/v1');

    expect(models.length).toBe(2);
    expect(models[0].id).toBe('llama-3-8b-instruct');
    expect(models[0].provider).toBe('omniroute');
    expect(models[1].id).toBe('deepseek-r1-distill');
  });

  it('checks health for OmniRoute and NVIDIA API endpoints', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 200 })));

    const omniHealthy = await checkProviderHealth('omniroute', 'http://localhost:20128/v1');
    expect(omniHealthy).toBe(true);

    const nvidiaHealthy = await checkProviderHealth('nvidia', 'https://integrate.api.nvidia.com/v1', 'nvapi-key');
    expect(nvidiaHealthy).toBe(true);
  });
});
