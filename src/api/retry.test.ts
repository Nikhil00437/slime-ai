import { describe, it, expect, vi } from 'vitest';
import {
  getRequestTimeout,
  getRetryConfig,
  calculateRetryDelay,
  isRetryableError,
  withTimeout,
  withRetry,
  withTimeoutAndRetry,
  REQUEST_TIMEOUTS,
  RETRY_CONFIGS,
} from './retry';

describe('retry', () => {
  describe('getRequestTimeout', () => {
    it('returns provider-specific timeout', () => {
      expect(getRequestTimeout('ollama')).toBe(REQUEST_TIMEOUTS.ollama);
      expect(getRequestTimeout('anthropic')).toBe(REQUEST_TIMEOUTS.anthropic);
    });

    it('returns default for unknown provider', () => {
      expect(getRequestTimeout('unknown' as any)).toBe(60000);
    });
  });

  describe('getRetryConfig', () => {
    it('returns provider-specific config', () => {
      const cfg = getRetryConfig('ollama');
      expect(cfg).toEqual(RETRY_CONFIGS.ollama);
    });

    it('returns sensible default for unknown provider', () => {
      const cfg = getRetryConfig('unknown' as any);
      expect(cfg.maxRetries).toBeGreaterThanOrEqual(0);
      expect(cfg.baseDelayMs).toBeGreaterThan(0);
    });
  });

  describe('calculateRetryDelay', () => {
    it('grows exponentially', () => {
      const cfg = { maxRetries: 5, baseDelayMs: 1000, maxDelayMs: 100000, backoffMultiplier: 2, retryableErrors: [] };
      // Mock randomness to a fixed value
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const d0 = calculateRetryDelay(cfg, 0);
      const d1 = calculateRetryDelay(cfg, 1);
      const d2 = calculateRetryDelay(cfg, 2);
      expect(d1).toBeGreaterThan(d0);
      expect(d2).toBeGreaterThan(d1);
      vi.restoreAllMocks();
    });

    it('caps at maxDelayMs', () => {
      const cfg = { maxRetries: 20, baseDelayMs: 1000, maxDelayMs: 5000, backoffMultiplier: 10, retryableErrors: [] };
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const d = calculateRetryDelay(cfg, 10);
      expect(d).toBeLessThanOrEqual(5500); // 5000 + 10% jitter
      vi.restoreAllMocks();
    });
  });

  describe('isRetryableError', () => {
    const cfg = { maxRetries: 3, baseDelayMs: 1000, maxDelayMs: 10000, backoffMultiplier: 2, retryableErrors: [429, 500, 502, 503, 504] };

    it('detects network error strings', () => {
      expect(isRetryableError('Network request failed', cfg)).toBe(true);
      expect(isRetryableError('Timeout exceeded', cfg)).toBe(true);
      expect(isRetryableError('ECONNREFUSED', cfg)).toBe(true);
    });

    it('returns false for non-retryable strings', () => {
      expect(isRetryableError('Invalid API key', cfg)).toBe(false);
    });

    it('detects retryable HTTP codes', () => {
      expect(isRetryableError(429, cfg)).toBe(true);
      expect(isRetryableError(500, cfg)).toBe(true);
      expect(isRetryableError(503, cfg)).toBe(true);
    });

    it('retries HTTP codes embedded in provider error strings', () => {
      expect(isRetryableError('API error (429): rate limit exceeded', cfg)).toBe(true);
      expect(isRetryableError('HTTP 503 Service Unavailable', cfg)).toBe(true);
      expect(isRetryableError('API error (500): upstream failure', cfg)).toBe(true);
    });

    it('does not retry non-retryable HTTP codes embedded in messages', () => {
      expect(isRetryableError('API error (400): bad request', cfg)).toBe(false);
      expect(isRetryableError('API error (401): invalid api key', cfg)).toBe(false);
    });

    it('returns false for non-retryable HTTP codes', () => {
      expect(isRetryableError(400, cfg)).toBe(false);
      expect(isRetryableError(401, cfg)).toBe(false);
      expect(isRetryableError(404, cfg)).toBe(false);
    });
  });

  describe('withTimeout', () => {
    it('resolves with the promise value when fast enough', async () => {
      const result = await withTimeout(Promise.resolve('ok'), 1000);
      expect(result).toBe('ok');
    });

    it('clears the timer after the promise settles', async () => {
      vi.useFakeTimers();
      try {
        await expect(withTimeout(Promise.resolve('ok'), 1000)).resolves.toBe('ok');
        expect(vi.getTimerCount()).toBe(0);

        await expect(withTimeout(Promise.reject(new Error('boom')), 1000)).rejects.toThrow('boom');
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('rejects when timeout exceeded', async () => {
      const slow = new Promise(resolve => setTimeout(() => resolve('late'), 200));
      await expect(withTimeout(slow, 50)).rejects.toThrow(/timeout/i);
    });

    it('uses custom timeout error message', async () => {
      const slow = new Promise(resolve => setTimeout(() => resolve('late'), 200));
      await expect(withTimeout(slow, 50, 'Custom timeout')).rejects.toThrow('Custom timeout');
    });
  });

  describe('withRetry', () => {
    it('returns the result on first success', async () => {
      const fn = vi.fn().mockResolvedValue('ok');
      const r = await withRetry(fn, { maxRetries: 3, baseDelayMs: 1, maxDelayMs: 1, backoffMultiplier: 2, retryableErrors: [500] });
      expect(r).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('retries on retryable error then succeeds', async () => {
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('Network failure'))
        .mockResolvedValueOnce('ok');
      const r = await withRetry(fn, { maxRetries: 3, baseDelayMs: 1, maxDelayMs: 1, backoffMultiplier: 2, retryableErrors: [500] });
      expect(r).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('stops on non-retryable error', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('Invalid API key'));
      await expect(withRetry(fn, { maxRetries: 3, baseDelayMs: 1, maxDelayMs: 1, backoffMultiplier: 2, retryableErrors: [500] })).rejects.toThrow('Invalid API key');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('gives up after maxRetries attempts', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('Network 500'));
      await expect(withRetry(fn, { maxRetries: 2, baseDelayMs: 1, maxDelayMs: 1, backoffMultiplier: 2, retryableErrors: [500] })).rejects.toThrow('Network 500');
      expect(fn).toHaveBeenCalledTimes(3); // 1 initial + 2 retries
    });

    it('calls onRetry callback with attempt and error', async () => {
      const onRetry = vi.fn();
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('Network 500'))
        .mockResolvedValueOnce('ok');
      await withRetry(fn, { maxRetries: 3, baseDelayMs: 1, maxDelayMs: 1, backoffMultiplier: 2, retryableErrors: [500] }, onRetry);
      expect(onRetry).toHaveBeenCalledWith(0, expect.any(Error));
    });
  });

  describe('withTimeoutAndRetry', () => {
    it('combines timeout and retry for cloud provider', async () => {
      const fn = vi.fn().mockResolvedValue('ok');
      const r = await withTimeoutAndRetry(fn, 'anthropic');
      expect(r).toBe('ok');
    });
  });
});
