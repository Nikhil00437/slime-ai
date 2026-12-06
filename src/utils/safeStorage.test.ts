import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  safeGetItem,
  safeSetItem,
  safeRemoveItem,
  safeGetJSON,
  isStorageAvailable,
  getStorageInfo,
} from './safeStorage';

describe('safeStorage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('safeGetItem', () => {
    it('returns null for missing key', () => {
      expect(safeGetItem('missing')).toBeNull();
    });

    it('returns raw string for non-JSON values', () => {
      localStorage.setItem('raw', 'plain text');
      expect(safeGetItem('raw')).toBe('plain text');
    });

    it('round-trips JSON-looking strings as strings', () => {
      safeSetItem('json-string', '{"a":1}');
      expect(safeGetItem('json-string')).toBe('{"a":1}');

      safeSetItem('array-string', '[1,2,3]');
      expect(safeGetItem('array-string')).toBe('[1,2,3]');
    });

    it('parses JSON-looking values automatically', () => {
      localStorage.setItem('json', '{"a":1}');
      expect(safeGetItem('json')).toEqual({ a: 1 });
    });

    it('parses array-looking values', () => {
      localStorage.setItem('arr', '[1,2,3]');
      expect(safeGetItem('arr')).toEqual([1, 2, 3]);
    });

    it('returns null and logs warn on parse error', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      localStorage.setItem('broken', '{invalid');
      expect(safeGetItem('broken')).toBeNull();
      expect(warnSpy).toHaveBeenCalled();
    });

    it('returns null when localStorage throws', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('storage disabled');
      });
      expect(safeGetItem('x')).toBeNull();
      expect(warnSpy).toHaveBeenCalled();
    });
  });

  describe('safeSetItem', () => {
    it('serializes objects to JSON', () => {
      expect(safeSetItem('k', { a: 1 })).toBe(true);
      expect(localStorage.getItem('k')).toBe('{"a":1}');
    });

    it('stores strings as-is', () => {
      expect(safeSetItem('k', 'hello')).toBe(true);
      expect(localStorage.getItem('k')).toBe('hello');
    });

    it('returns false on quota exceeded', () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        // Use a plain Error shaped like a DOMException so the code path checks `name`
        const e = new Error('quota') as Error & { name: string };
        e.name = 'QuotaExceededError';
        throw e;
      });
      expect(safeSetItem('k', 'v')).toBe(false);
    });

    it('returns false on other storage errors', () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('disabled');
      });
      expect(safeSetItem('k', 'v')).toBe(false);
    });
  });

  describe('safeRemoveItem', () => {
    it('removes a key', () => {
      localStorage.setItem('k', 'v');
      expect(safeRemoveItem('k')).toBe(true);
      expect(localStorage.getItem('k')).toBeNull();
    });

    it('returns false and logs on error', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
        throw new Error('fail');
      });
      expect(safeRemoveItem('k')).toBe(false);
      expect(warnSpy).toHaveBeenCalled();
    });
  });

  describe('safeGetJSON', () => {
    it('returns fallback for missing key', () => {
      const fallback = { default: true };
      expect(safeGetJSON('missing', fallback)).toBe(fallback);
    });

    it('parses stored JSON', () => {
      localStorage.setItem('k', JSON.stringify({ a: 1 }));
      expect(safeGetJSON('k', { a: 0 })).toEqual({ a: 1 });
    });

    it('returns fallback for invalid JSON', () => {
      localStorage.setItem('k', 'not json');
      expect(safeGetJSON('k', 'fallback')).toBe('fallback');
    });
  });

  describe('isStorageAvailable', () => {
    it('returns true when localStorage is functional', () => {
      expect(isStorageAvailable()).toBe(true);
    });

    it('returns false when setItem throws', () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('disabled');
      });
      expect(isStorageAvailable()).toBe(false);
    });
  });

  describe('getStorageInfo', () => {
    it('returns used bytes and available status', () => {
      localStorage.setItem('a', 'hello');
      localStorage.setItem('b', 'world');
      const info = getStorageInfo();
      expect(info.available).toBe(true);
      expect(info.used).toBeGreaterThan(0);
    });
  });
});
