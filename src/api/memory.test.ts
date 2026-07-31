/**
 * Tests for the pure working-memory helpers in `src/api/memory.ts`.
 *
 * These helpers operate on a module-level singleton (`workingMemory`)
 * so the tests reset state via `clearWorkingMemory()` in a
 * `beforeEach` to avoid cross-test bleed. The IndexedDB-backed
 * functions are covered by the integration harness, not here.
 */
import { describe, it, expect, beforeEach } from 'vitest';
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
} from './memory';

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
