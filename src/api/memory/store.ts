/**
 * MemoryStore — the persistence seam for the durable-memory pipeline
 * (CONTEXT.md: "Memory is layered context retention, scoped by
 * lifetime"). One interface, two adapters:
 *
 *   - `InMemoryMemoryStore` — test doubles (ADR-0002: pure modules
 *     are tested against fakes, never IndexedDB).
 *   - `indexeddb` — the production adapter, delegating to the
 *     existing battle-tested store functions in `src/api/memory.ts`.
 *
 * The extractor/auditor (extract.ts, audit.ts) only ever see this
 * interface, so a future Vault-backed store is one more adapter.
 */

import type { MemoryEntry } from '../../types';
import { loadMemory, saveMemoryEntry, deleteMemoryEntry } from '../memory';

export interface MemoryStore {
  /** All entries, newest first. */
  list(): Promise<MemoryEntry[]>;
  put(entry: MemoryEntry): Promise<void>;
  delete(id: string): Promise<void>;
}

export class InMemoryMemoryStore implements MemoryStore {
  private readonly entries = new Map<string, MemoryEntry>();

  async list(): Promise<MemoryEntry[]> {
    return [...this.entries.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  async put(entry: MemoryEntry): Promise<void> {
    this.entries.set(entry.id, entry);
  }

  async delete(id: string): Promise<void> {
    this.entries.delete(id);
  }
}

/**
 * Create a store. `backend: 'memory'` is for tests; the default
 * `'indexeddb'` wraps the existing IndexedDB-backed memory functions.
 */
export function createMemoryStore(backend: 'memory' | 'indexeddb' = 'indexeddb'): MemoryStore {
  if (backend === 'memory') return new InMemoryMemoryStore();
  return {
    list: () => loadMemory(),
    put: saveMemoryEntry,
    delete: deleteMemoryEntry,
  };
}
