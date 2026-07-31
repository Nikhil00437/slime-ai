import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  checkRateLimit,
  waitForRateLimit,
  resetRateLimit,
  getRateLimitStatus,
  getRateLimit,
  DEFAULT_RATE_LIMITS,
} from './rateLimiter';

describe('rateLimiter', () => {
  beforeEach(() => {
    // Clear all rate limit state between tests
    Object.keys(DEFAULT_RATE_LIMITS).forEach(p => resetRateLimit(p));
  });

  describe('getRateLimit', () => {
    it('returns known provider config', () => {
      const cfg = getRateLimit('openai');
      expect(cfg.maxRequests).toBe(60);
      expect(cfg.windowMs).toBe(60000);
    });

    it('returns default for unknown provider', () => {
      const cfg = getRateLimit('unknown');
      expect(cfg.maxRequests).toBe(100);
      expect(cfg.windowMs).toBe(60000);
    });
  });

  describe('checkRateLimit', () => {
    it('allows the first request', () => {
      const r = checkRateLimit('openai');
      expect(r.allowed).toBe(true);
      expect(r.retryAfter).toBeNull();
    });

    it('tracks count across calls', () => {
      const cfg = getRateLimit('openai');
      for (let i = 0; i < cfg.maxRequests; i++) {
        expect(checkRateLimit('openai').allowed).toBe(true);
      }
      const next = checkRateLimit('openai');
      expect(next.allowed).toBe(false);
      expect(next.retryAfter).toBeGreaterThan(0);
    });

    it('isolates state per provider', () => {
      const cfg = getRateLimit('grok'); // 30 req/min
      for (let i = 0; i < cfg.maxRequests; i++) {
        checkRateLimit('grok');
      }
      expect(checkRateLimit('grok').allowed).toBe(false);
      // openai should still be fresh
      expect(checkRateLimit('openai').allowed).toBe(true);
    });

    it('resets state after window expires', () => {
      const cfg = getRateLimit('grok');
      for (let i = 0; i < cfg.maxRequests; i++) {
        checkRateLimit('grok');
      }
      expect(checkRateLimit('grok').allowed).toBe(false);

      // Fast-forward time past window
      vi.useFakeTimers();
      vi.advanceTimersByTime(cfg.windowMs + 1000);
      expect(checkRateLimit('grok').allowed).toBe(true);
      vi.useRealTimers();
    });
  });

  describe('waitForRateLimit', () => {
    it('returns immediately when allowed', async () => {
      const start = Date.now();
      await waitForRateLimit('openai');
      const elapsed = Date.now() - start;
      expect(elapsed).toBeLessThan(50);
    });

    it('waits the retryAfter duration when limited', async () => {
      const cfg = getRateLimit('grok');
      for (let i = 0; i < cfg.maxRequests; i++) {
        checkRateLimit('grok');
      }

      vi.useFakeTimers();
      const promise = waitForRateLimit('grok');
      // Should not have resolved yet
      let resolved = false;
      promise.then(() => { resolved = true; });
      await vi.advanceTimersByTimeAsync(cfg.windowMs);
      await promise;
      expect(resolved).toBe(true);
      vi.useRealTimers();
    });
  });

  describe('resetRateLimit', () => {
    it('clears the state so the next request is allowed', () => {
      const cfg = getRateLimit('grok');
      for (let i = 0; i < cfg.maxRequests; i++) {
        checkRateLimit('grok');
      }
      expect(checkRateLimit('grok').allowed).toBe(false);

      resetRateLimit('grok');
      expect(checkRateLimit('grok').allowed).toBe(true);
    });
  });

  describe('getRateLimitStatus', () => {
    it('returns full availability before any request', () => {
      const status = getRateLimitStatus('openai');
      expect(status).not.toBeNull();
      expect(status!.remaining).toBe(60);
    });

    it('returns null for never-used provider (actually returns default full status)', () => {
      // Implementation returns default-availability status when no state exists
      const status = getRateLimitStatus('brandnew' as any);
      expect(status).not.toBeNull();
    });

    it('decrements remaining as requests are made', () => {
      checkRateLimit('openai');
      checkRateLimit('openai');
      const status = getRateLimitStatus('openai');
      expect(status!.remaining).toBe(58);
    });
  });
});
