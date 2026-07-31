import { describe, it, expect } from 'vitest';
import 'fake-indexeddb/auto';
import { IndexedDBContentCache } from './contentCacheIndexedDB';
import type { ContentCacheOptions } from './contentCache';

describe('IndexedDBContentCache', () => {
  // Use a fresh DB per test so they don't bleed into each other.
  let counter = 0;
  const make = (opts: ContentCacheOptions = {}) =>
    new IndexedDBContentCache(opts, `slime-ai-test-cache-${++counter}`);

  // Re-derive DEFAULT_TTL_MS without polluting the test surface
  // with a direct import.
  const DEFAULT_TTL = 2 * 60 * 60 * 1000;

  describe('basic get/set', () => {
    it('returns null for an unknown URL', async () => {
      const cache = make();
      expect(await cache.get('https://example.com')).toBeNull();
    });

    it('returns the body after set', async () => {
      const cache = make();
      await cache.set('https://example.com', 'hello world');
      const entry = await cache.get('https://example.com');
      expect(entry?.body).toBe('hello world');
      expect(entry?.url).toBe('https://example.com');
    });

    it('preserves the contentType when provided', async () => {
      const cache = make();
      await cache.set('https://example.com', '<h1>x</h1>', 'text/html');
      expect((await cache.get('https://example.com'))?.contentType).toBe('text/html');
    });

    it('overwrites an existing entry on subsequent set', async () => {
      const cache = make();
      await cache.set('https://example.com', 'v1');
      await cache.set('https://example.com', 'v2');
      expect((await cache.get('https://example.com'))?.body).toBe('v2');
    });
  });

  describe('TTL', () => {
    it('returns the entry before it expires', async () => {
      let now = 1_000_000;
      const cache = make({ now: () => now });
      await cache.set('https://a', 'body');
      now += DEFAULT_TTL - 1;
      expect(await cache.get('https://a')).not.toBeNull();
    });

    it('returns null after the entry has expired (lazy eviction)', async () => {
      let now = 1_000_000;
      const cache = make({ now: () => now });
      await cache.set('https://a', 'body');
      now += DEFAULT_TTL + 1;
      expect(await cache.get('https://a')).toBeNull();
    });

    it('respects a custom TTL passed to set', async () => {
      let now = 1_000_000;
      const cache = make({ now: () => now, ttlMs: 1000 });
      await cache.set('https://a', 'body');
      now += 1001;
      expect(await cache.get('https://a')).toBeNull();
    });
  });

  describe('size, delete, clear', () => {
    it('size() reports 0 for an empty cache', async () => {
      expect(await make().size()).toBe(0);
    });

    it('size() reports the number of entries', async () => {
      const cache = make();
      await cache.set('https://a', 'A');
      await cache.set('https://b', 'B');
      await cache.set('https://c', 'C');
      expect(await cache.size()).toBe(3);
    });

    it('delete() removes a single entry', async () => {
      const cache = make();
      await cache.set('https://a', 'A');
      await cache.set('https://b', 'B');
      await cache.delete('https://a');
      expect(await cache.get('https://a')).toBeNull();
      expect((await cache.get('https://b'))?.body).toBe('B');
    });

    it('clear() removes all entries', async () => {
      const cache = make();
      await cache.set('https://a', 'A');
      await cache.set('https://b', 'B');
      await cache.clear();
      expect(await cache.size()).toBe(0);
    });
  });

  describe('metrics', () => {
    it('counts a miss when the URL is unknown', async () => {
      const cache = make();
      await cache.get('https://nope');
      expect(cache.metrics().misses).toBe(1);
    });

    it('counts a hit when the entry is found and unexpired', async () => {
      const cache = make();
      await cache.set('https://a', 'body');
      await cache.get('https://a');
      expect(cache.metrics().hits).toBe(1);
    });
  });

  describe('LRU eviction', () => {
    it('evicts the oldest entry by fetchedAt when over maxEntries', async () => {
      let now = 1_000_000;
      const cache = make({ now: () => now, maxEntries: 2 });
      await cache.set('https://a', 'A');
      now += 1000;
      await cache.set('https://b', 'B');
      now += 1000;
      await cache.set('https://c', 'C'); // evicts 'a'
      expect(await cache.get('https://a')).toBeNull();
      expect((await cache.get('https://b'))?.body).toBe('B');
      expect((await cache.get('https://c'))?.body).toBe('C');
      expect(cache.metrics().evictions).toBe(1);
    });
  });

  describe('cleanup', () => {
    it('removes only expired entries', async () => {
      let now = 1_000_000;
      const cache = make({ now: () => now });
      await cache.set('https://a', 'A');
      now += 1_000_000;
      await cache.set('https://b', 'B');
      now += 7_000_000; // 'a' expired, 'b' not
      const removed = await cache.cleanup();
      expect(removed).toBe(1);
      expect(await cache.get('https://a')).toBeNull();
      expect((await cache.get('https://b'))?.body).toBe('B');
    });
  });
});

// (DEFAULT_TTL is defined inside describe to keep it close to its use.)
