/**
 * Tests for the memory audit (src/api/memory/audit.ts).
 */
import { describe, it, expect, vi } from 'vitest';
import {
  fingerprint,
  fnv1a,
  auditMemories,
  maybeAuditMemories,
  type AuditDeps,
} from './audit';
import { createMemoryStore, type MemoryStore } from './store';
import type { MemoryEntry } from '../../types';

const entry = (id: string, content: string): MemoryEntry => ({
  id, content, category: 'periodically', createdAt: 1, lastAccessed: 1,
});

function makeDeps(overrides: Partial<AuditDeps> = {}): { deps: AuditDeps; store: MemoryStore; llm: ReturnType<typeof vi.fn> } {
  const store = createMemoryStore('memory');
  const kv = new Map<string, string>();
  const deps: AuditDeps = {
    store,
    llm: vi.fn(async () => '[]'),
    kv: { get: (k) => kv.get(k) ?? null, set: (k, v) => { kv.set(k, v); } },
    generateId: () => `id-${Math.random().toString(36).slice(2)}`,
    now: () => 1_000,
    ...overrides,
  };
  return { deps, store, llm: deps.llm as ReturnType<typeof vi.fn> };
}

describe('fnv1a + fingerprint', () => {
  it('hashes deterministically and order-independently', () => {
    const a = [entry('1', 'alpha'), entry('2', 'beta')];
    const b = [entry('2', 'beta'), entry('1', 'alpha')];
    expect(fingerprint(a)).toBe(fingerprint(b));
    expect(fnv1a('hello')).toBe(fnv1a('hello'));
    expect(fnv1a('hello')).not.toBe(fnv1a('world'));
  });
});

describe('auditMemories', () => {
  it('skips (no LLM call) when the fingerprint is unchanged', async () => {
    const { deps, store, llm } = makeDeps({ llm: vi.fn(async () => JSON.stringify(['1'])) });
    await store.put(entry('1', 'alpha'));
    await auditMemories(deps);
    expect(llm).toHaveBeenCalledTimes(1);
    llm.mockClear();
    await auditMemories(deps);
    expect(llm).not.toHaveBeenCalled();
  });

  it('deletes entries the LLM did not keep', async () => {
    const { deps, store } = makeDeps({ llm: vi.fn(async () => JSON.stringify(['keep-1'])) });
    await store.put(entry('keep-1', 'keep me'));
    await store.put(entry('junk-2', 'duplicate junk'));
    const outcome = await auditMemories(deps);
    expect(outcome).toEqual({ before: 2, after: 1 });
    expect((await store.list()).map(e => e.id)).toEqual(['keep-1']);
  });

  it('refuses to run when the LLM would remove more than 50%', async () => {
    const { deps, store } = makeDeps({ llm: vi.fn(async () => '[]') });
    await store.put(entry('a', 'x'));
    await store.put(entry('b', 'y'));
    await store.put(entry('c', 'z'));
    const outcome = await auditMemories(deps);
    expect(outcome.unsafe).toBe(true);
    expect((await store.list()).length).toBe(3);
  });

  it('is conservative when the LLM response is unparsable', async () => {
    const { deps, store } = makeDeps({ llm: vi.fn(async () => 'I am not json') });
    await store.put(entry('a', 'x'));
    const outcome = await auditMemories(deps);
    expect(outcome.skipped).toBe(true);
    expect((await store.list()).length).toBe(1);
  });
});

describe('maybeAuditMemories', () => {
  it('returns null until the Nth call, then audits', async () => {
    const { deps, store } = makeDeps();
    await store.put(entry('a', 'x'));
    for (let i = 1; i <= 4; i++) {
      expect(await maybeAuditMemories(deps)).toBeNull();
    }
    const outcome = await maybeAuditMemories(deps);
    expect(outcome).not.toBeNull();
  });
});
