import { describe, it, expect } from 'vitest';
import {
  InMemoryContentCache,
  createContentCache,
  DEFAULT_TTL_MS,
  DEFAULT_MAX_ENTRIES,
} from './contentCache';

describe('InMemoryContentCache', () => {
  describe('basic get/set', () => {
    it('returns null for an unknown URL', async () => {
      const cache = new InMemoryContentCache();
      expect(await cache.get('https://example.com')).toBeNull();
    });

    it('returns the body after set', async () => {
      const cache = new InMemoryContentCache();
      await cache.set('https://example.com', 'hello world');
      const entry = await cache.get('https://example.com');
      expect(entry).not.toBeNull();
      expect(entry?.body).toBe('hello world');
      expect(entry?.url).toBe('https://example.com');
    });

    it('preserves the contentType when provided', async () => {
      const cache = new InMemoryContentCache();
      await cache.set('https://example.com', '<h1>x</h1>', 'text/html');
      const entry = await cache.get('https://example.com');
      expect(entry?.contentType).toBe('text/html');
    });

    it('stores the URL alongside the body', async () => {
      const cache = new InMemoryContentCache();
      await cache.set('https://example.com', 'body');
      const entry = await cache.get('https://example.com');
      expect(entry?.url).toBe('https://example.com');
    });
  });

  describe('TTL', () => {
    it('uses 2h as the default TTL', () => {
      expect(DEFAULT_TTL_MS).toBe(2 * 60 * 60 * 1000);
    });

    it('returns the entry before it expires', async () => {
      let now = 1_000_000;
      const cache = new InMemoryContentCache({ now: () => now });
      await cache.set('https://a', 'body');
      now += 2 * 60 * 60 * 1000 - 1; // just shy of expiry
      expect(await cache.get('https://a')).not.toBeNull();
    });

    it('returns null after the entry has expired (lazy eviction)', async () => {
      let now = 1_000_000;
      const cache = new InMemoryContentCache({ now: () => now });
      await cache.set('https://a', 'body');
      now += 2 * 60 * 60 * 1000 + 1; // past expiry
      expect(await cache.get('https://a')).toBeNull();
    });

    it('respects a custom TTL passed to set', async () => {
      let now = 1_000_000;
      const cache = new InMemoryContentCache({ now: () => now, ttlMs: 1000 });
      await cache.set('https://a', 'body');
      now += 1001;
      expect(await cache.get('https://a')).toBeNull();
    });

    it('does not delete expired entries from size() until cleanup() is called', async () => {
      let now = 1_000_000;
      const cache = new InMemoryContentCache({ now: () => now });
      await cache.set('https://a', 'body');
      now += 10_000_000;
      expect(await cache.size()).toBe(1); // still counted
      await cache.cleanup();
      expect(await cache.size()).toBe(0); // now removed
    });
  });

  describe('size, delete, clear', () => {
    it('size() reports 0 for an empty cache', async () => {
      const cache = new InMemoryContentCache();
      expect(await cache.size()).toBe(0);
    });

    it('size() reports the number of entries', async () => {
      const cache = new InMemoryContentCache();
      await cache.set('https://a', 'A');
      await cache.set('https://b', 'B');
      await cache.set('https://c', 'C');
      expect(await cache.size()).toBe(3);
    });

    it('delete() removes a single entry', async () => {
      const cache = new InMemoryContentCache();
      await cache.set('https://a', 'A');
      await cache.set('https://b', 'B');
      await cache.delete('https://a');
      expect(await cache.get('https://a')).toBeNull();
      expect(await cache.get('https://b')).not.toBeNull();
    });

    it('delete() is a no-op for an unknown URL', async () => {
      const cache = new InMemoryContentCache();
      await cache.delete('https://nope');
      expect(await cache.size()).toBe(0);
    });

    it('clear() removes all entries', async () => {
      const cache = new InMemoryContentCache();
      await cache.set('https://a', 'A');
      await cache.set('https://b', 'B');
      await cache.clear();
      expect(await cache.size()).toBe(0);
      expect(await cache.get('https://a')).toBeNull();
    });
  });

  describe('metrics', () => {
    it('starts at zero hits and misses', async () => {
      const cache = new InMemoryContentCache();
      expect(cache.metrics()).toEqual({ hits: 0, misses: 0, evictions: 0 });
    });

    it('counts a miss when the URL is unknown', async () => {
      const cache = new InMemoryContentCache();
      await cache.get('https://nope');
      expect(cache.metrics().misses).toBe(1);
    });

    it('counts a miss when the entry has expired', async () => {
      let now = 1_000_000;
      const cache = new InMemoryContentCache({ now: () => now });
      await cache.set('https://a', 'body');
      now += 10_000_000;
      await cache.get('https://a');
      expect(cache.metrics().misses).toBe(1);
    });

    it('counts a hit when the entry is found and unexpired', async () => {
      const cache = new InMemoryContentCache();
      await cache.set('https://a', 'body');
      await cache.get('https://a');
      expect(cache.metrics().hits).toBe(1);
    });
  });

  describe('LRU eviction', () => {
    it('uses 1000 as the default maxEntries', () => {
      expect(DEFAULT_MAX_ENTRIES).toBe(1000);
    });

    it('evicts the oldest entry by fetchedAt when over maxEntries', async () => {
      let now = 1_000_000;
      const cache = new InMemoryContentCache({ now: () => now, maxEntries: 2 });
      await cache.set('https://a', 'A'); // fetched at 1_000_000
      now += 1000;
      await cache.set('https://b', 'B'); // fetched at 1_001_000
      now += 1000;
      await cache.set('https://c', 'C'); // fetched at 1_002_000, evicts 'a'
      expect(await cache.get('https://a')).toBeNull();
      expect(await cache.get('https://b')).not.toBeNull();
      expect(await cache.get('https://c')).not.toBeNull();
      expect(cache.metrics().evictions).toBe(1);
    });

    it('does not evict when at or below maxEntries', async () => {
      const cache = new InMemoryContentCache({ maxEntries: 3 });
      await cache.set('https://a', 'A');
      await cache.set('https://b', 'B');
      await cache.set('https://c', 'C');
      expect(await cache.get('https://a')).not.toBeNull();
      expect(cache.metrics().evictions).toBe(0);
    });
  });

  describe('cleanup', () => {
    it('removes only expired entries and leaves live ones alone', async () => {
      let now = 1_000_000;
      const cache = new InMemoryContentCache({ now: () => now });
      // 'a' fetched at 1_000_000, expires at 8_200_000
      await cache.set('https://a', 'A');
      now += 1_000_000;
      // 'b' fetched at 2_000_000, expires at 9_200_000 (1h later than 'a')
      await cache.set('https://b', 'B');
      now += 7_000_000; // now = 9_000_000: 'a' expired, 'b' not
      await cache.cleanup();
      expect(await cache.get('https://a')).toBeNull();
      expect(await cache.get('https://b')).not.toBeNull();
    });

    it('counts each expired removal as an eviction', async () => {
      let now = 1_000_000;
      const cache = new InMemoryContentCache({ now: () => now });
      await cache.set('https://a', 'A');
      await cache.set('https://b', 'B');
      now += 10_000_000;
      await cache.cleanup();
      expect(cache.metrics().evictions).toBe(2);
    });
  });
});

describe('createContentCache', () => {
  it('returns an InMemoryContentCache when backend is "memory"', () => {
    const cache = createContentCache('memory');
    expect(cache).toBeInstanceOf(InMemoryContentCache);
  });

  it('returns an InMemoryContentCache by default in environments without IndexedDB', () => {
    // jsdom (vitest default env) does not provide indexedDB
    const cache = createContentCache();
    expect(cache).toBeInstanceOf(InMemoryContentCache);
  });
});
