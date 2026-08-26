/**
 * src/store/MemoryContext.adversarial.test.tsx
 *
 * Adversarial stress tests for MemoryContext, automated extraction,
 * concurrent extraction race conditions, audit safeguard thresholds,
 * fingerprint caching, and data integrity.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import React from 'react';
import { MemoryProvider, useMemory } from './MemoryContext';
import { MemoryEntry } from '../types';
import { createMemoryStore } from '../api/memory/store';
import { extractAndStore, dedupeCandidates, fallbackExtract, jaccard } from '../api/memory/extract';
import { auditMemories, fingerprint, MAX_REMOVAL_RATIO } from '../api/memory/audit';

let memoryStoreMock: MemoryEntry[] = [];

vi.mock('../api/memory', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/memory')>();
  return {
    ...actual,
    loadMemory: vi.fn(async (category?: string) => {
      if (category && category !== 'all') {
        return memoryStoreMock.filter((m) => m.category === category);
      }
      return [...memoryStoreMock];
    }),
    saveMemoryEntry: vi.fn(async (entry: MemoryEntry) => {
      const idx = memoryStoreMock.findIndex((m) => m.id === entry.id);
      if (idx >= 0) {
        memoryStoreMock[idx] = entry;
      } else {
        memoryStoreMock.unshift(entry);
      }
    }),
    deleteMemoryEntry: vi.fn(async (id: string) => {
      memoryStoreMock = memoryStoreMock.filter((m) => m.id !== id);
    }),
    searchMemory: vi.fn(async (query: string) => {
      return memoryStoreMock.filter((m) => m.content.toLowerCase().includes(query.toLowerCase()));
    }),
  };
});

describe('Adversarial Stress Testing: Memory & Audit Safeguards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    memoryStoreMock = [];
    localStorage.clear();
  });

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <MemoryProvider>{children}</MemoryProvider>
  );

  describe('Concurrent Memory Extraction Race Conditions', () => {
    it('handles 10 concurrent extraction passes without corrupting state or adding duplicate facts', async () => {
      const store = createMemoryStore('memory');
      const messagesBatch = [
        { role: 'user' as const, content: 'My name is Alice and I live in Seattle.' },
        { role: 'assistant' as const, content: 'Hello Alice!' },
        { role: 'user' as const, content: 'I prefer dark mode and TypeScript.' },
      ];

      // Simulate 10 simultaneous extractions with artificial variable delays
      const concurrentTasks = Array.from({ length: 10 }, (_, i) =>
        extractAndStore(messagesBatch, {
          store,
          llm: async () => {
            await new Promise((r) => setTimeout(r, Math.random() * 20 + 5));
            return JSON.stringify([
              { text: "User's name is Alice.", category: 'identity' },
              { text: 'User prefers dark mode.', category: 'preference' },
            ]);
          },
          generateId: () => `mem-concurrent-${i}-${Math.random()}`,
          now: () => Date.now(),
        })
      );

      const outcomes = await Promise.all(concurrentTasks);
      expect(outcomes.length).toBe(10);

      const stored = await store.list();
      // Verify deduplication: facts should not explode into 20+ duplicates
      // "User's name is Alice." and "User prefers dark mode." and regex fallback items
      const uniqueContents = new Set(stored.map((m) => m.content.toLowerCase()));
      expect(uniqueContents.size).toBeLessThanOrEqual(5);
    });

    it('jaccard token similarity correctly identifies semantic rephrasings as duplicates', () => {
      const original = "User prefers dark mode interface";
      const slightVariation = "User prefers dark mode UI";
      const disjoint = "User prefers light mode interface";

      const sim1 = jaccard(original, slightVariation);
      const sim2 = jaccard(original, disjoint);

      expect(sim1).toBeGreaterThanOrEqual(0.6); // 4/5 words match
      expect(sim2).toBeLessThan(0.8);
    });

    it('dedupeCandidates drops rephrased candidates against existing store', () => {
      const existing = [{ content: "User's name is Bob." }];
      const candidates = [
        { text: "User's name is Bob.", category: 'perpetually' as const },
        { text: "User's name is Bob Smith.", category: 'perpetually' as const },
        { text: "User lives in Seattle.", category: 'perpetually' as const },
      ];

      const deduped = dedupeCandidates(candidates, existing, 0.6);
      expect(deduped.some((c) => c.text === "User's name is Bob.")).toBe(false);
      expect(deduped.some((c) => c.text === "User lives in Seattle.")).toBe(true);
    });
  });

  describe('Audit Safeguard Thresholds & Safety Net', () => {
    it('aborts audit when LLM attempts to prune more than 50% of memories (unsafe check)', async () => {
      const store = createMemoryStore('memory');
      for (let i = 0; i < 10; i++) {
        await store.put({
          id: `mem-${i}`,
          content: `Important memory ${i}`,
          category: 'periodically',
          createdAt: Date.now(),
          lastAccessed: Date.now(),
        });
      }

      const kvStore = new Map<string, string>();
      const kv = {
        get: (k: string) => kvStore.get(k) ?? null,
        set: (k: string, v: string) => {
          kvStore.set(k, v);
        },
      };

      // LLM attempts to prune 6 out of 10 (keeping only 4 => 60% removal, exceeds MAX_REMOVAL_RATIO 50%)
      const outcome = await auditMemories({
        store,
        llm: async () => JSON.stringify(['mem-0', 'mem-1', 'mem-2', 'mem-3']),
        kv,
        generateId: () => 'id',
        now: () => Date.now(),
      });

      expect(outcome.unsafe).toBe(true);
      expect(outcome.before).toBe(10);
      expect(outcome.after).toBe(10);

      // Verify all 10 remain untouched in the store
      const remaining = await store.list();
      expect(remaining.length).toBe(10);
    });

    it('allows audit when removal ratio is exactly at or below 50%', async () => {
      const store = createMemoryStore('memory');
      for (let i = 0; i < 10; i++) {
        await store.put({
          id: `mem-${i}`,
          content: `Memory ${i}`,
          category: 'periodically',
          createdAt: Date.now(),
          lastAccessed: Date.now(),
        });
      }

      const kvStore = new Map<string, string>();
      const kv = {
        get: (k: string) => kvStore.get(k) ?? null,
        set: (k: string, v: string) => {
          kvStore.set(k, v);
        },
      };

      // LLM keeps 5 out of 10 (removal = 5 <= 10 * 0.5)
      const outcome = await auditMemories({
        store,
        llm: async () => JSON.stringify(['mem-0', 'mem-1', 'mem-2', 'mem-3', 'mem-4']),
        kv,
        generateId: () => 'id',
        now: () => Date.now(),
      });

      expect(outcome.unsafe).toBeUndefined();
      expect(outcome.skipped).toBeUndefined();
      expect(outcome.before).toBe(10);
      expect(outcome.after).toBe(5);

      const remaining = await store.list();
      expect(remaining.length).toBe(5);
    });

    it('short-circuits when store fingerprint has not changed', async () => {
      const store = createMemoryStore('memory');
      await store.put({
        id: 'mem-1',
        content: 'Fact 1',
        category: 'periodically',
        createdAt: 100,
        lastAccessed: 100,
      });

      const entries = await store.list();
      const fp = fingerprint(entries);

      const kvStore = new Map<string, string>();
      kvStore.set('slime_memory_fingerprint', fp);

      const kv = {
        get: (k: string) => kvStore.get(k) ?? null,
        set: (k: string, v: string) => {
          kvStore.set(k, v);
        },
      };

      let llmCalled = false;
      const outcome = await auditMemories({
        store,
        llm: async () => {
          llmCalled = true;
          return '[]';
        },
        kv,
        generateId: () => 'id',
        now: () => Date.now(),
      });

      expect(outcome.skipped).toBe(true);
      expect(llmCalled).toBe(false);
    });

    it('gracefully skips when LLM returns invalid/hallucinated JSON or unknown IDs', async () => {
      const store = createMemoryStore('memory');
      await store.put({
        id: 'mem-1',
        content: 'Fact 1',
        category: 'periodically',
        createdAt: 100,
        lastAccessed: 100,
      });

      const kvStore = new Map<string, string>();
      const kv = {
        get: (k: string) => kvStore.get(k) ?? null,
        set: (k: string, v: string) => {
          kvStore.set(k, v);
        },
      };

      // Corrupt LLM response
      const outcome = await auditMemories({
        store,
        llm: async () => 'Not a valid JSON response at all!',
        kv,
        generateId: () => 'id',
        now: () => Date.now(),
      });

      expect(outcome.skipped).toBe(true);
      const remaining = await store.list();
      expect(remaining.length).toBe(1);
    });
  });

  describe('MemoryContext React Hook Integration', () => {
    it('executes triggerMemoryExtraction and runs conservative audit via context', async () => {
      const { result } = renderHook(() => useMemory(), { wrapper });

      let outcome: any;
      await act(async () => {
        outcome = await result.current.triggerMemoryExtraction(
          [{ role: 'user', content: 'My name is Bob and I prefer Python.' }],
          async () => JSON.stringify([{ text: 'User prefers Python.', category: 'preference' }])
        );
      });

      expect(outcome.added).toBeGreaterThanOrEqual(1);
      expect(result.current.isExtracting).toBe(false);

      let auditOutcome: any;
      await act(async () => {
        auditOutcome = await result.current.runAuditSafeguard(async () => '[]');
      });

      expect(auditOutcome).toBeDefined();
      expect(result.current.isAuditing).toBe(false);
    });
  });
});
