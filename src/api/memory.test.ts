/**
 * Tests for the pure working-memory helpers in `src/api/memory.ts`.
 *
 * These helpers operate on a module-level singleton (`workingMemory`)
 * so the tests reset state via `clearWorkingMemory()` in a
 * `beforeEach` to avoid cross-test bleed. The IndexedDB-backed
 * functions are covered by the integration harness, not here.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { nonStreamChatCompletion } from './providers';
import type { Conversation } from '../types';
import {
  addToWorkingMemory,
  clearWorkingMemory,
  getContextWindow,
  getMemoryCategories,
  getWorkingMemory,
  loadMemorySettings,
  markImportant,
  removeFromWorkingMemory,
  saveMemorySettings,
  searchWorkingMemory,
  setWorkingMemorySettings,
  extractMemoryKeywords,
  startMemoryProcessor,
  stopMemoryProcessor,
  type MemorySettings,
} from './memory';

vi.mock('./providers', () => ({ nonStreamChatCompletion: vi.fn() }));

describe('memory — working memory buffer', () => {
  beforeEach(() => {
    clearWorkingMemory();
  });

  it('returns the three canonical memory categories', () => {
    expect(getMemoryCategories()).toEqual(['perpetually', 'periodically', 'ephemerally']);
  });

  it('starts empty and tracks token count after adds', () => {
    expect(getWorkingMemory().items).toEqual([]);
    addToWorkingMemory('hello world');
    const state = getWorkingMemory();
    expect(state.items).toHaveLength(1);
    expect(state.items[0].content).toBe('hello world');
    expect(state.tokenCount).toBeGreaterThan(0);
  });

  it('increments turnsAgo for prior items when a new one is added', () => {
    addToWorkingMemory('first');
    addToWorkingMemory('second');
    const items = getWorkingMemory().items;
    // Newest is at the head
    expect(items[0].content).toBe('second');
    expect(items[1].content).toBe('first');
    expect(items[1].turnsAgo).toBe(1);
  });

  it('marks a specific item as important', () => {
    addToWorkingMemory('regular');
    const id = getWorkingMemory().items[0].id;
    markImportant(id);
    expect(getWorkingMemory().items[0].important).toBe(true);
  });

  it('removes a specific item and decrements the token estimate', () => {
    addToWorkingMemory('to remove');
    const id = getWorkingMemory().items[0].id;
    const before = getWorkingMemory().tokenCount;
    removeFromWorkingMemory(id);
    expect(getWorkingMemory().items).toHaveLength(0);
    expect(getWorkingMemory().tokenCount).toBeLessThan(before);
  });

  it('builds a context window from the most recent items', () => {
    addToWorkingMemory('alpha');
    addToWorkingMemory('beta');
    const ctx = getContextWindow();
    expect(ctx.context).toContain('alpha');
    expect(ctx.context).toContain('beta');
    expect(ctx.remaining).toBeGreaterThanOrEqual(0);
  });

  it('searches the working buffer case-insensitively', () => {
    addToWorkingMemory('TypeScript is great');
    addToWorkingMemory('Python is great too');
    const results = searchWorkingMemory('typescript');
    expect(results).toHaveLength(1);
    expect(results[0].content).toContain('TypeScript');
  });

  it('keeps tokenCount in sync with serialized items after trimming', () => {
    setWorkingMemorySettings({ maxTokens: 30, autoSummarize: false });
    addToWorkingMemory('alpha beta gamma delta');
    addToWorkingMemory('one two three four');
    addToWorkingMemory('five six seven eight');

    const state = getWorkingMemory();
    expect(state.tokenCount).toBeLessThanOrEqual(state.maxTokens);
    expect(state.tokenCount).toBe(Math.ceil(JSON.stringify(state.items).length / 4));
  });

  it('keeps tokenCount in sync after removeFromWorkingMemory', () => {
    setWorkingMemorySettings({ autoSummarize: false });
    addToWorkingMemory('keep this one please');
    addToWorkingMemory('remove this one please');
    const id = getWorkingMemory().items[0].id;

    removeFromWorkingMemory(id);

    const state = getWorkingMemory();
    expect(state.tokenCount).toBe(Math.ceil(JSON.stringify(state.items).length / 4));
  });

  it('auto-summarization compacts old items into a summary', () => {
    setWorkingMemorySettings({ autoSummarize: true, summarizeAfter: 12, maxTokens: 100000 });
    addToWorkingMemory('old fact one about cats');
    addToWorkingMemory('old fact two about dogs');
    for (let i = 3; i <= 11; i++) addToWorkingMemory(`filler ${i}`);
    addToWorkingMemory('recent fact about birds');

    const items = getWorkingMemory().items;
    expect(items.length).toBeLessThan(12);
    expect(items.some((i) => i.content.startsWith('[Summary'))).toBe(true);
    expect(items.some((i) => i.content.includes('old fact one about cats'))).toBe(true);
    expect(items.some((i) => i.content.includes('old fact two about dogs'))).toBe(true);
    expect(items.some((i) => i.content === 'recent fact about birds')).toBe(true);
  });

  it('setWorkingMemorySettings merges partial settings', () => {
    setWorkingMemorySettings({ maxTokens: 1234, autoSummarize: false });
    const state = getWorkingMemory();
    expect(state.maxTokens).toBe(1234);
    expect(state.autoSummarize).toBe(false);
  });

  it('extractMemoryKeywords drops stop words and short tokens', () => {
    const keywords = extractMemoryKeywords('The quick brown fox jumps over the lazy dog');
    // Stopwords ("the", "over", "the") and 2-char-or-less words
    // ("is", "a") should be dropped; longer content words remain.
    expect(keywords).toContain('quick');
    expect(keywords).toContain('brown');
    expect(keywords).toContain('jumps');
    expect(keywords).not.toContain('the');
    expect(keywords).not.toContain('over');
  });
});

describe('memory — settings persistence', () => {
  beforeEach(() => {
    try { localStorage.removeItem('Slime_memory_settings'); } catch { /* ignore */ }
  });

  it('round-trips settings through localStorage', () => {
    const initial = loadMemorySettings();
    expect(initial.enabled).toBe(false);

    saveMemorySettings({ ...initial, enabled: true, intervalMinutes: 42 });
    const reloaded = loadMemorySettings();
    expect(reloaded.enabled).toBe(true);
    expect(reloaded.intervalMinutes).toBe(42);
  });
});

describe('memory processor timers', () => {
  const settings: MemorySettings = {
    enabled: true,
    intervalMinutes: 60,
    modelId: 'test-model',
    provider: 'openai',
    baseUrl: 'http://localhost:1234',
    apiKey: 'test-key',
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.9);
  });

  afterEach(() => {
    stopMemoryProcessor();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not start the interval when stopped before the first tick', async () => {
    const intervalSpy = vi.spyOn(window, 'setInterval');

    startMemoryProcessor(() => [], settings);
    stopMemoryProcessor();

    // The first tick is offset up to half the interval; advance past it.
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);

    expect(intervalSpy).not.toHaveBeenCalled();
  });

  it('aborts the in-flight memory completion when stopped', async () => {
    const pending = new Promise<{
      content: string;
      usage: { inputTokens: number; outputTokens: number; totalTokens: number };
    }>(() => {});
    vi.mocked(nonStreamChatCompletion).mockReturnValue(pending);

    const conversations = [{
      id: 'c1',
      title: 'Test',
      messages: [{
        id: 'm1',
        role: 'user',
        content: 'remember this',
        timestamp: Date.now(),
        model: 'test-model',
        provider: 'openai',
      }],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: 'test-model',
      provider: 'openai',
    }] as Conversation[];

    startMemoryProcessor(() => conversations, settings);
    await vi.advanceTimersByTimeAsync(2_000_000);
    await vi.advanceTimersByTimeAsync(0);

    expect(nonStreamChatCompletion).toHaveBeenCalledTimes(1);
    const options = vi.mocked(nonStreamChatCompletion).mock.calls[0].at(-1) as { signal?: AbortSignal };
    expect(options?.signal?.aborted).toBe(false);

    stopMemoryProcessor();
    expect(options?.signal?.aborted).toBe(true);
  });
});
