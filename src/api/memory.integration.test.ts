import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nonStreamChatCompletion } from './providers';
import type { Conversation } from '../types';
import { loadMemory, startMemoryProcessor, stopMemoryProcessor, type MemorySettings } from './memory';

vi.mock('./providers', () => ({ nonStreamChatCompletion: vi.fn() }));

describe('memory processor IndexedDB integration', () => {
  const settings: MemorySettings = {
    enabled: true,
    intervalMinutes: 60,
    modelId: 'test-model',
    provider: 'openai',
    baseUrl: '',
    apiKey: ''
  };

  beforeEach(() => {
    stopMemoryProcessor();
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    stopMemoryProcessor();
    vi.restoreAllMocks();
  });

  it('scans conversations, summarizes via the model, and writes the entry to IndexedDB', async () => {
    vi.mocked(nonStreamChatCompletion).mockResolvedValue({
      content: '[{"content":"User prefers dark mode","category":"PERPETUALLY"}]',
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
    });

    const conversations: Conversation[] = [
      {
        id: 'c1',
        title: 'Test',
        messages: [
          {
            id: 'm1',
            role: 'user',
            content: 'I prefer dark mode',
            timestamp: Date.now(),
            model: 'test-model',
            provider: 'openai',
          },
        ],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        modelId: 'test-model',
        provider: 'openai',
      },
    ];

    startMemoryProcessor(() => conversations, settings);

    await vi.waitFor(async () => {
      const entries = await loadMemory();
      expect(entries).toHaveLength(1);
    });

    const entries = await loadMemory();
    expect(entries[0].content).toBe('User prefers dark mode');
    expect(entries[0].category).toBe('perpetually');
    expect(nonStreamChatCompletion).toHaveBeenCalledTimes(1);
  });
});