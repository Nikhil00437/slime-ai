/**
 * Content cache — port of `odysseus/src/search/cache.py`.
 *
 * Web pages fetched by `WebScraper`, the future `web_fetch` tool,
 * and the research pipeline are often revisited within the same
 * session (the LLM asks the search tool to re-pull a source it's
 * already seen, or a research loop iterates on the same URL across
 * 2-3 agent turns). Without a cache, each revisit is a fresh HTTP
 * round-trip — and the LLM has to wait.
 *
 * The cache is a key-value store keyed by URL. Entries carry their
 * own `expiresAt` so we can do **lazy eviction** on `get()` (no
 * background timer needed) and a single `cleanup()` sweep for
 * garbage collection. When the cache is full, the oldest entry by
 * `fetchedAt` is evicted (LRU).
 *
 * Two adapters are provided:
 *
 *   - {@link InMemoryContentCache} — fast, deterministic, used in
 *     tests and as a fallback when IndexedDB is unavailable
 *     (jsdom, SSR, private windows).
 *   - {@link IndexedDBContentCache} — production adapter backed by
 *     the browser's IndexedDB. Defined in `contentCacheIndexedDB.ts`
 *     so the pure module stays framework-free.
 *
 * Ported from `odysseus/src/search/cache.py::CONTENT_CACHE_DIR` /
 * `cleanup_cache`. Pure: no React, no I/O in the public surface
 * beyond the adapter's own storage backend.
 */

/** Default time-to-live for a cache entry. Matches Odysseus (2 hours). */
export const DEFAULT_TTL_MS = 2 * 60 * 60 * 1000;

/** Default maximum number of entries before LRU eviction kicks in. */
export const DEFAULT_MAX_ENTRIES = 1000;

import { IndexedDBContentCache } from './contentCacheIndexedDB';

/**
 * A single cache entry. `expiresAt` is precomputed at `set()` time
 * so `get()` does not need to know the cache's current TTL to
 * decide freshness.
 */
export interface CachedContent {
  url: string;
  body: string;
  contentType?: string;
  fetchedAt: number;
  expiresAt: number;
}

/**
 * Read-only view of cache health, useful for tests and future
 * observability. `evictions` counts both LRU and expired-cleanup
 * removals, matching Odysseus's `cache_metrics` shape.
 */
export interface CacheMetrics {
  hits: number;
  misses: number;
  evictions: number;
}

/**
 * Configuration for the cache. All fields are optional; defaults
 * are exported as `DEFAULT_TTL_MS` and `DEFAULT_MAX_ENTRIES`.
 *
 * `now` is injected so tests can advance the clock deterministically
 * without sleeping.
 */
export interface ContentCacheOptions {
  ttlMs?: number;
  maxEntries?: number;
  now?: () => number;
}

/**
 * The seam between the cache's pure logic and its storage backend.
 * Adapters (InMemory, IndexedDB, …) implement this interface.
 */
export interface ContentCache {
  /** Returns the entry if it exists and is not expired; null otherwise. */
  get(url: string): Promise<CachedContent | null>;
  /** Stores `body` for `url`, overwriting any existing entry. */
  set(url: string, body: string, contentType?: string, ttlMs?: number): Promise<void>;
  /** Removes the entry for `url`. No-op if it does not exist. */
  delete(url: string): Promise<void>;
  /** Removes all entries. */
  clear(): Promise<void>;
  /** Returns the current number of entries (may include expired ones). */
  size(): Promise<number>;
  /** Returns a snapshot of the cache's hit/miss/eviction counters. */
  metrics(): CacheMetrics;
  /** Sweeps expired entries and returns the number of evictions. */
  cleanup(): Promise<number>;
}

/**
 * Pure in-process cache. Used in tests and as a fallback in
 * environments without IndexedDB.
 */
export class InMemoryContentCache implements ContentCache {
  private readonly store: Map<string, CachedContent> = new Map();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;
  private hitsCount = 0;
  private missesCount = 0;
  private evictionsCount = 0;

  constructor(options: ContentCacheOptions = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.now = options.now ?? Date.now;
    if (this.ttlMs < 1) {
      throw new Error(`InMemoryContentCache: ttlMs must be >= 1, got ${this.ttlMs}`);
    }
    if (this.maxEntries < 1) {
      throw new Error(`InMemoryContentCache: maxEntries must be >= 1, got ${this.maxEntries}`);
    }
  }

  async get(url: string): Promise<CachedContent | null> {
    const entry = this.store.get(url);
    if (!entry) {
      this.missesCount += 1;
      return null;
    }
    if (this.now() >= entry.expiresAt) {
      // Lazy eviction: drop the expired entry now so future calls
      // don't see it.
      this.store.delete(url);
      this.missesCount += 1;
      return null;
    }
    this.hitsCount += 1;
    return entry;
  }

  async set(url: string, body: string, contentType?: string, ttlMs?: number): Promise<void> {
    const fetchedAt = this.now();
    const effectiveTtl = ttlMs ?? this.ttlMs;
    if (effectiveTtl < 1) {
      throw new Error(`InMemoryContentCache: set() ttlMs must be >= 1, got ${effectiveTtl}`);
    }
    const entry: CachedContent = {
      url,
      body,
      contentType,
      fetchedAt,
      expiresAt: fetchedAt + effectiveTtl,
    };
    this.store.set(url, entry);
    this.evictIfFull();
  }

  async delete(url: string): Promise<void> {
    this.store.delete(url);
  }

  async clear(): Promise<void> {
    this.store.clear();
  }

  async size(): Promise<number> {
    return this.store.size;
  }

  metrics(): CacheMetrics {
    return {
      hits: this.hitsCount,
      misses: this.missesCount,
      evictions: this.evictionsCount,
    };
  }

  async cleanup(): Promise<number> {
    const current = this.now();
    let removed = 0;
    for (const [url, entry] of this.store) {
      if (current >= entry.expiresAt) {
        this.store.delete(url);
        removed += 1;
      }
    }
    this.evictionsCount += removed;
    return removed;
  }

  private evictIfFull(): void {
    if (this.store.size <= this.maxEntries) return;
    // Find the oldest entry by fetchedAt. Map preserves insertion
    // order, but we want the absolute oldest, so we scan.
    let oldestKey: string | null = null;
    let oldestAt = Number.POSITIVE_INFINITY;
    for (const [key, entry] of this.store) {
      if (entry.fetchedAt < oldestAt) {
        oldestAt = entry.fetchedAt;
        oldestKey = key;
      }
    }
    if (oldestKey !== null) {
      this.store.delete(oldestKey);
      this.evictionsCount += 1;
    }
  }
}

/**
 * Factory: returns a {@link ContentCache} backed by the requested
 * storage. The default (`'indexeddb'`) falls back to the in-memory
 * implementation in environments without IndexedDB (node test
 * runs, SSR, private windows).
 *
 * The IndexedDB adapter is statically imported — the import is a
 * class definition with no I/O, and the database only opens on
 * the first `get`/`set` call, so the import is safe in all envs.
 */
export function createContentCache(
  backend: 'memory' | 'indexeddb' = 'indexeddb',
): ContentCache {
  if (backend === 'memory') {
    return new InMemoryContentCache();
  }
  if (typeof indexedDB === 'undefined') {
    return new InMemoryContentCache();
  }
  return new IndexedDBContentCache();
}
