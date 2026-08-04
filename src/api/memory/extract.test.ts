/**
 * Tests for the durable-memory extraction pipeline
 * (src/api/memory/extract.ts + store.ts).
 */
import { describe, it, expect, vi } from 'vitest';
import {
  CONTEXT_WINDOW,
  EXTRACT_SYSTEM_PROMPT,
  fallbackExtract,
  parseExtractResponse,
  jaccard,
  dedupeCandidates,
  extractAndStore,
  type MemoryCandidate,
} from './extract';
import { createMemoryStore, type MemoryStore } from './store';
import type { MemoryEntry } from '../../types';

const user = (content: string) => ({ role: 'user' as const, content });
const assistant = (content: string) => ({ role: 'assistant' as const, content });

describe('fallbackExtract', () => {
  it('extracts identity facts from user messages', () => {
    const candidates = fallbackExtract([user('Hi, my name is Nikhil and I live in Berlin.')]);
    expect(candidates).toContainEqual({ text: "User's name is Nikhil.", category: 'perpetually' });
    expect(candidates).toContainEqual({ text: 'User lives in Berlin.', category: 'perpetually' });
  });

  it('extracts preference facts as periodic', () => {
    expect(fallbackExtract([user('I prefer dark mode interfaces')])).toContainEqual({
      text: 'User prefers dark mode interfaces.',
      category: 'periodically',
    });
  });

  it('does not extract facts stated by the assistant', () => {
    expect(fallbackExtract([assistant('my name is NotTheUser')])).toEqual([]);
  });

  it('returns [] when nothing matches', () => {
    expect(fallbackExtract([user('What is 2 + 2?')])).toEqual([]);
  });
});

describe('parseExtractResponse', () => {
  it('parses a valid JSON array and maps categories', () => {
    const out = parseExtractResponse(
      '[{"text": "User is a developer", "category": "identity"}, {"text": "Likes Go", "category": "preference"}, {"text": "PERPETUALLY tagged", "category": "PERPETUALLY"}]',
    );
    expect(out).toEqual([
      { text: 'User is a developer', category: 'perpetually' },
      { text: 'Likes Go', category: 'periodically' },
      { text: 'PERPETUALLY tagged', category: 'perpetually' },
    ]);
  });

  it('survives markdown fences and stray prose', () => {
    const out = parseExtractResponse('Sure! Here you go:\n```json\n[{"text": "x", "category": "fact"}]\n```');
    expect(out).toEqual([{ text: 'x', category: 'periodically' }]);
  });

  it('returns [] for invalid responses', () => {
    expect(parseExtractResponse('no json here')).toEqual([]);
    expect(parseExtractResponse('{"not": "an array"}')).toEqual([]);
    expect(parseExtractResponse('[]')).toEqual([]);
  });
});

describe('jaccard + dedupeCandidates', () => {
  it('scores identical texts 1 and disjoint texts 0', () => {
    expect(jaccard('my name is nikhil', 'my name is nikhil')).toBe(1);
    expect(jaccard('alpha beta', 'gamma delta')).toBe(0);
  });

  it('drops candidates that duplicate existing entries', () => {
    const existing = [{ content: "User's name is Nikhil." } as MemoryEntry];
    const out = dedupeCandidates(
      [{ text: "User's name is Nikhil.", category: 'perpetually' }],
      existing,
    );
    expect(out).toEqual([]);
  });

  it('drops near-duplicates above the Jaccard threshold', () => {
    const existing = [{ content: 'User lives in Berlin' } as MemoryEntry];
    const out = dedupeCandidates([{ text: 'User lives in berlin', category: 'perpetually' }], existing);
    expect(out).toEqual([]);
  });

  it('keeps distinct candidates and dedupes within the batch', () => {
    const a: MemoryCandidate = { text: 'User likes Go', category: 'periodically' };
    const b: MemoryCandidate = { text: 'User likes Rust', category: 'periodically' };
    const out = dedupeCandidates([a, a, b], []);
    expect(out).toEqual([a, b]);
  });
});

describe('extractAndStore', () => {
  const store = (): MemoryStore => createMemoryStore('memory');
  let id = 0;
  const deps = (llm: (p: string) => Promise<string>, s: MemoryStore) => ({
    store: s,
    llm: vi.fn(llm),
    generateId: () => `id-${++id}`,
    now: () => 1_000,
  });

  it('persists LLM candidates deduped against existing entries', async () => {
    const s = store();
    await s.put({
      id: 'old', content: "User's name is Nikhil.", category: 'perpetually',
      createdAt: 1, lastAccessed: 1,
    });
    const outcome = await extractAndStore(
      [user('I like Go'), assistant('Noted!')],
      deps(async () => JSON.stringify([
        { text: "User's name is Nikhil.", category: 'identity' }, // dup → dropped
        { text: 'User likes Go', category: 'preference' },
      ]), s),
    );
    expect(outcome.added).toBe(1);
    const all = await s.list();
    expect(all.map(e => e.content)).toEqual(['User likes Go', "User's name is Nikhil."]);
  });

  it('falls back to regex extraction when the LLM call throws', async () => {
    const s = store();
    const outcome = await extractAndStore(
      [user('my name is Nikhil')],
      deps(async () => { throw new Error('provider down'); }, s),
    );
    expect(outcome.usedFallbackOnly).toBe(true);
    const all = await s.list();
    expect(all.map(e => e.content)).toEqual(["User's name is Nikhil."]);
  });

  it('uses the regex fallback when the LLM returns no candidates', async () => {
    const s = store();
    const outcome = await extractAndStore(
      [user('my name is Nikhil')],
      deps(async () => '[]', s),
    );
    expect(outcome.added).toBe(1);
    expect(outcome.usedFallbackOnly).toBe(false);
  });

  it('stores nothing when nothing is extractable', async () => {
    const s = store();
    const outcome = await extractAndStore(
      [user('What is 2 + 2?'), assistant('4')],
      deps(async () => '[]', s),
    );
    expect(outcome.added).toBe(0);
    expect(await s.list()).toEqual([]);
  });
});

describe('EXTRACT_SYSTEM_PROMPT + CONTEXT_WINDOW', () => {
  it('documents the extraction rules and window', () => {
    expect(EXTRACT_SYSTEM_PROMPT).toContain('JSON');
    expect(CONTEXT_WINDOW).toBeGreaterThanOrEqual(4);
  });
});
