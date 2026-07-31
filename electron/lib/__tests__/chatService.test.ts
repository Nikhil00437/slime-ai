import { describe, it, expect, vi } from 'vitest';
import { runChat } from '../chatService';
import type { ChatMessage, ProviderType } from '../../../src/types';

vi.mock('../../../src/api/providers', () => ({
  streamChatCompletion: vi.fn(),
}));

import { streamChatCompletion } from '../../../src/api/providers';

const streamChatCompletionMock = streamChatCompletion as unknown as ReturnType<typeof vi.fn>;

function baseMessages(): ChatMessage[] {
  return [
    { id: 'm1', role: 'user', content: 'hi', model: '', provider: 'ollama' as ProviderType, timestamp: 1 },
  ];
}

describe('runChat', () => {
  it('forwards request fields to streamChatCompletion', async () => {
    streamChatCompletionMock.mockResolvedValueOnce(undefined);
    const onChunk = vi.fn();
    const onDone = vi.fn();
    const onError = vi.fn();

    await runChat(
      {
        provider: 'ollama',
        baseUrl: 'http://localhost:11434',
        modelId: 'llama3:8b',
        messages: baseMessages(),
        systemPrompt: 'You are helpful',
        temperature: 0.7,
        maxTokens: 1024,
      },
      { onChunk, onDone, onError },
    );

    expect(streamChatCompletionMock).toHaveBeenCalledTimes(1);
    const args = streamChatCompletionMock.mock.calls[0];
    expect(args[0]).toBe('ollama');
    expect(args[1]).toBe('http://localhost:11434');
    expect(args[2]).toBe('llama3:8b');
    expect(args[4]).toBe('You are helpful');
    expect(args[5]).toBe(0.7);
    expect(args[6]).toBe(1024);
  });

  it('invokes onChunk and onDone from the provider callbacks', async () => {
    streamChatCompletionMock.mockImplementationOnce(async (_p, _b, _m, _msgs, _s, _t, _mt, _k, cb) => {
      cb?.onChunk('hello');
      cb?.onComplete({ inputTokens: 1, outputTokens: 2, totalTokens: 3 });
    });
    const onChunk = vi.fn();
    const onDone = vi.fn();
    const onError = vi.fn();

    await runChat(
      {
        provider: 'ollama',
        baseUrl: 'http://localhost:11434',
        modelId: 'llama3:8b',
        messages: baseMessages(),
        systemPrompt: '',
        temperature: 0.7,
        maxTokens: 1024,
      },
      { onChunk, onDone, onError },
    );

    expect(onChunk).toHaveBeenCalledWith('hello');
    expect(onDone).toHaveBeenCalledWith({ inputTokens: 1, outputTokens: 2, totalTokens: 3 });
    expect(onError).not.toHaveBeenCalled();
  });

  it('routes provider errors to onError', async () => {
    streamChatCompletionMock.mockImplementationOnce(async (_p, _b, _m, _msgs, _s, _t, _mt, _k, cb) => {
      cb?.onError('boom');
    });
    const onError = vi.fn();
    await runChat(
      {
        provider: 'ollama',
        baseUrl: 'http://localhost:11434',
        modelId: 'llama3:8b',
        messages: baseMessages(),
        systemPrompt: '',
        temperature: 0.7,
        maxTokens: 1024,
      },
      { onChunk: vi.fn(), onDone: vi.fn(), onError },
    );
    expect(onError).toHaveBeenCalledWith('boom');
  });
});
