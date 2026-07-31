/**
 * IndexedDB-backed implementation of {@link ContentCache}.
 *
 * Production adapter for the browser. Same contract as
 * {@link InMemoryContentCache}, but stores entries in a dedicated
 * IndexedDB database (`slime-ai-content-cache`) so the cache
 * survives page reloads and is shared across tabs.
 *
 * Storage shape:
 *
 *   - Database: `slime-ai-content-cache`, version 1
 *   - Object store: `entries` (keyPath: `url`)
 *   - Indexes:
 *     - `by_fetchedAt` (unique: false) — for LRU eviction
 *     - `by_expiresAt` (unique: false) — for cleanup sweeps
 *
 * Lazy expiry still happens on `get()` (so a stale entry is
 * invisible to callers without waiting for a sweep). LRU
 * eviction happens on `set()` when the entry count exceeds
 * `maxEntries` (default 1000).
 */

import type {
  CachedContent,
  CacheMetrics,
  ContentCache,
  ContentCacheOptions,
} from './contentCache';
import { DEFAULT_MAX_ENTRIES, DEFAULT_TTL_MS } from './contentCache';

const DB_NAME = 'slime-ai-content-cache';
const DB_VERSION = 1;
const STORE_NAME = 'entries';
const INDEX_FETCHED = 'by_fetchedAt';
const INDEX_EXPIRES = 'by_expiresAt';

/** Raw row shape stored in IndexedDB. Mirrors {@link CachedContent}. */
interface ContentRow {
  url: string;
  body: string;
  contentType?: string;
  fetchedAt: number;
  expiresAt: number;
}

export class IndexedDBContentCache implements ContentCache {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;
  private readonly dbName: string;
  // In-memory hit/miss/eviction counters. Counters are cheap and
  // would not benefit from persistence across reloads — the cache
  // is meant to make the *current session* faster.
  private hitsCount = 0;
  private missesCount = 0;
  private evictionsCount = 0;

  constructor(options: ContentCacheOptions = {}, dbName: string = DB_NAME) {
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.now = options.now ?? Date.now;
    this.dbName = dbName;
    if (this.ttlMs < 1) {
      throw new Error(`IndexedDBContentCache: ttlMs must be >= 1, got ${this.ttlMs}`);
    }
    if (this.maxEntries < 1) {
      throw new Error(`IndexedDBContentCache: maxEntries must be >= 1, got ${this.maxEntries}`);
    }
  }

  private getDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(this.dbName, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'url' });
          store.createIndex(INDEX_FETCHED, 'fetchedAt', { unique: false });
          store.createIndex(INDEX_EXPIRES, 'expiresAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
      req.onblocked = () => reject(new Error('IndexedDB open blocked by another connection'));
    });
    return this.dbPromise;
  }

  async get(url: string): Promise<CachedContent | null> {
    let db: IDBDatabase;
    try {
      db = await this.getDb();
    } catch (err) {
      this.missesCount += 1;
      console.warn('[IndexedDBContentCache] get() db open failed:', err);
      return null;
    }
    return new Promise<CachedContent | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(url);
      req.onsuccess = () => {
        const row = req.result as ContentRow | undefined;
        if (!row) {
          this.missesCount += 1;
          resolve(null);
          return;
        }
        if (this.now() >= row.expiresAt) {
          // Lazy eviction: remove the stale row in a follow-up tx.
          void this.delete(url);
          this.missesCount += 1;
          resolve(null);
          return;
        }
        this.hitsCount += 1;
        const { url: u, body, contentType, fetchedAt, expiresAt } = row;
        resolve({ url: u, body, contentType, fetchedAt, expiresAt });
      };
      req.onerror = () => {
        this.missesCount += 1;
        console.warn('[IndexedDBContentCache] get() failed:', req.error);
        resolve(null);
      };
    });
  }

  async set(url: string, body: string, contentType?: string, ttlMs?: number): Promise<void> {
    const effectiveTtl = ttlMs ?? this.ttlMs;
    if (effectiveTtl < 1) {
      throw new Error(`IndexedDBContentCache: set() ttlMs must be >= 1, got ${effectiveTtl}`);
    }
    const fetchedAt = this.now();
    const row: ContentRow = {
      url,
      body,
      contentType,
      fetchedAt,
      expiresAt: fetchedAt + effectiveTtl,
    };
    let db: IDBDatabase;
    try {
      db = await this.getDb();
    } catch (err) {
      console.warn('[IndexedDBContentCache] set() db open failed:', err);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB put failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB put aborted'));
    });
    // LRU eviction: best-effort, run after the put resolves. If it
    // fails (quota, etc.) we don't want to fail the set() call.
    try {
      await this.evictIfFull(db);
    } catch (err) {
      console.warn('[IndexedDBContentCache] LRU eviction failed:', err);
    }
  }

  async delete(url: string): Promise<void> {
    let db: IDBDatabase;
    try {
      db = await this.getDb();
    } catch {
      return;
    }
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(url);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve(); // best-effort
      tx.onabort = () => resolve();
    });
  }

  async clear(): Promise<void> {
    let db: IDBDatabase;
    try {
      db = await this.getDb();
    } catch {
      return;
    }
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  }

  async size(): Promise<number> {
    let db: IDBDatabase;
    try {
      db = await this.getDb();
    } catch {
      return 0;
    }
    return new Promise<number>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(0);
    });
  }

  metrics(): CacheMetrics {
    return {
      hits: this.hitsCount,
      misses: this.missesCount,
      evictions: this.evictionsCount,
    };
  }

  async cleanup(): Promise<number> {
    let db: IDBDatabase;
    try {
      db = await this.getDb();
    } catch {
      return 0;
    }
    const current = this.now();
    const toDelete: string[] = [];
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const idx = tx.objectStore(STORE_NAME).index(INDEX_EXPIRES);
      // IDBKeyRange.upperBound is inclusive by default; we want
      // entries with expiresAt <= current.
      const range = IDBKeyRange.upperBound(current, true);
      const req = idx.openKeyCursor(range);
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          toDelete.push(cursor.primaryKey as string);
          cursor.continue();
        } else {
          resolve();
        }
      };
      req.onerror = () => resolve();
    });
    if (toDelete.length === 0) return 0;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const url of toDelete) {
        store.delete(url);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    this.evictionsCount += toDelete.length;
    return toDelete.length;
  }

  private async evictIfFull(db: IDBDatabase): Promise<void> {
    const count = await new Promise<number>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(0);
    });
    if (count <= this.maxEntries) return;
    // Find the oldest by fetchedAt. IDB cursors walk the index in
    // ascending order, so the first cursor = oldest. We delete
    // (count - maxEntries) entries to get back to the cap.
    const excess = count - this.maxEntries;
    const oldest: string[] = [];
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const idx = tx.objectStore(STORE_NAME).index(INDEX_FETCHED);
      const req = idx.openKeyCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor && oldest.length < excess) {
          oldest.push(cursor.primaryKey as string);
          cursor.continue();
        } else {
          resolve();
        }
      };
      req.onerror = () => resolve();
    });
    if (oldest.length === 0) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const url of oldest) {
        store.delete(url);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    this.evictionsCount += oldest.length;
  }
}
