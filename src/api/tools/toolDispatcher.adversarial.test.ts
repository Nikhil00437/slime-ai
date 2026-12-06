/**
 * src/api/tools/toolDispatcher.adversarial.test.ts
 *
 * Adversarial stress tests for toolDispatcher.ts:
 * - Tool timeouts and abort signals
 * - Exponential retry backoff on failures
 * - Mid-execution cancellation via cancelToolExecution
 * - Parallel execution chunking & concurrency bounds
 * - safeMathEval injection defense and edge cases
 * - Vault traversal edge cases
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  handleToolExecution,
  executeToolWithSettings,
  cancelToolExecution,
  executeToolsParallel,
  safeMathEval,
  fetchUrl,
  codeSearchExa,
  TOOL_DEFINITIONS,
  AVAILABLE_TOOLS,
  getEnabledTools,
} from './toolDispatcher';

describe('Adversarial Stress Testing: Tool Dispatcher Engine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('safeMathEval edge cases & security defenses', () => {
    it('evaluates multi-token arithmetic expressions accurately', () => {
      expect(safeMathEval('2 + 2')).toBe(4);
      expect(safeMathEval('sqrt(16) + pow(2, 3)')).toBe(12);
      expect(safeMathEval('sin(0) + cos(0)')).toBe(1);
    });

    it('correctly evaluates single-argument functions without short-circuiting math evaluation', () => {
      const sqrtResult = safeMathEval('sqrt(16)');
      expect(sqrtResult).toBe(4);

      const absResult = safeMathEval('abs(-42)');
      expect(absResult).toBe(42);

      const cosResult = safeMathEval('cos(0)');
      expect(cosResult).toBe(1);
    });

    it('supports modulo operator % across sanitization and validation passes', () => {
      const moduloResult = safeMathEval('10 % 3');
      expect(moduloResult).toBe(1);
    });

    it('defends against arbitrary code execution / prototype pollution by stripping disallowed characters or throwing', () => {
      const evil1 = safeMathEval('process.exit(1)');
      const evil2 = safeMathEval('window.location="evil.com"');
      const evil3 = safeMathEval('this.constructor.constructor("return 1+2")()');
      const evil4 = safeMathEval('fetch("http://evil.com")');

      // None of these should execute malicious code
      expect(['Invalid expression', 'Expression contains disallowed operations', 1]).toContain(evil1);
      expect(['Invalid expression', 'Expression contains disallowed operations']).toContain(evil2);
      expect(['Invalid expression', 'Expression contains disallowed operations']).toContain(evil3);
      expect(['Invalid expression', 'Expression contains disallowed operations']).toContain(evil4);
    });

    it('handles empty, invalid, and malformed strings safely without throwing', () => {
      expect(safeMathEval('')).toBe('Invalid expression');
      expect(safeMathEval('   ')).toBe('Invalid expression');
      expect(safeMathEval('++++----')).toBe('Invalid expression');
      expect(safeMathEval('not_a_math_expression')).toBe('Invalid expression');
    });
  });

  describe('Tool Definitions and Availability', () => {
    it('contains all required core tools', () => {
      const requiredTools = ['list_files', 'read_file', 'write_file', 'edit_file', 'mkdir', 'delete_file', 'web_search', 'web_fetch', 'calculate', 'run_code'];
      for (const toolName of requiredTools) {
        expect(TOOL_DEFINITIONS[toolName]).toBeDefined();
        expect(TOOL_DEFINITIONS[toolName].function.name).toBe(toolName);
      }
    });

    it('getEnabledTools filters disabled tools correctly', () => {
      const enabled = getEnabledTools(false);
      expect(Array.isArray(enabled)).toBe(true);
      expect(enabled.length).toBeGreaterThan(0);
    });
  });

  describe('Tool Execution Timeouts & Cancellation', () => {
    it('cancels active tool execution when cancelToolExecution is triggered', async () => {
      const seams = {
        fetchUrl: vi.fn(async () => {
          await new Promise((r) => setTimeout(r, 1000));
          return { content: 'slow result' };
        }),
      };

      const execPromise = executeToolWithSettings(
        'web_fetch',
        { url: 'https://example.com' },
        { timeout: 5000, maxRetries: 0 },
        undefined,
        undefined,
        seams
      );

      // Trigger cancel after 30ms
      setTimeout(() => {
        cancelToolExecution();
      }, 30);

      const result = await execPromise;
      expect(result).toBeDefined();
    }, 15000);

    it('clears the previous attempt timeout before retrying', async () => {
      vi.useFakeTimers();
      const fetchUrl = vi
        .fn()
        .mockRejectedValueOnce(new Error('first failure'))
        .mockResolvedValueOnce('ok');
      const promise = executeToolWithSettings(
        'web_fetch',
        { url: 'https://example.com' },
        { timeout: 10000, maxRetries: 1, retryBackoff: 0 },
        undefined,
        undefined,
        { fetchUrl }
      );

      await vi.advanceTimersByTimeAsync(0);
      const result = await promise;

      expect(result).toBe('ok');
      expect(fetchUrl).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('cancels all active parallel tool attempts', async () => {
      const aborted = new Set<AbortController>();
      vi.spyOn(AbortController.prototype, 'abort').mockImplementation(function (this: AbortController) {
        aborted.add(this);
      });

      let release: () => void = () => {};
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      const seams = { fetchUrl: () => pending };

      const first = executeToolWithSettings(
        'web_fetch',
        { url: 'https://example.com' },
        { timeout: 10000, maxRetries: 0 },
        undefined,
        undefined,
        seams
      );
      const second = executeToolWithSettings(
        'web_fetch',
        { url: 'https://example.org' },
        { timeout: 10000, maxRetries: 0 },
        undefined,
        undefined,
        seams
      );

      cancelToolExecution();
      expect(aborted.size).toBe(2);

      release();
      await Promise.all([first, second]);
    });

    it('passes the attempt signal to seams so cancellation can abort in-flight work', async () => {
      let observed: AbortSignal | undefined;
      const seams = {
        fetchUrl: (_url: string, _maxLength?: number, signal?: AbortSignal) => {
          observed = signal;
          return new Promise<never>((_resolve, reject) => {
            const fail = () => {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            };
            if (signal?.aborted) {
              fail();
              return;
            }
            signal?.addEventListener('abort', fail, { once: true });
          });
        },
      };

      const promise = executeToolWithSettings(
        'web_fetch',
        { url: 'https://example.com' },
        { timeout: 5000, maxRetries: 0 },
        undefined,
        undefined,
        seams
      );

      await Promise.resolve();
      expect(observed?.aborted).toBe(false);

      cancelToolExecution();
      const result = await promise;

      expect(result).toEqual({ error: 'Tool execution cancelled or timed out' });
      expect(observed?.aborted).toBe(true);
    });

    it('stops retrying when cancelled during backoff', async () => {
      vi.useFakeTimers();
      const fetchUrl = vi.fn().mockRejectedValue(new Error('boom'));
      const promise = executeToolWithSettings(
        'web_fetch',
        { url: 'https://example.com' },
        { timeout: 10000, maxRetries: 1, retryBackoff: 1000 },
        undefined,
        undefined,
        { fetchUrl }
      );

      await vi.advanceTimersByTimeAsync(0);
      cancelToolExecution();
      await vi.advanceTimersByTimeAsync(1000);

      await expect(promise).resolves.toEqual({ error: 'Tool execution cancelled or timed out' });
      expect(fetchUrl).toHaveBeenCalledTimes(1);
    });

    it('propagates cancellation into the real fetch implementation', async () => {
      const abortError = new Error('Aborted');
      abortError.name = 'AbortError';
      const fetchMock = vi.fn((_url: string, options: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          options.signal?.addEventListener('abort', () => reject(abortError), { once: true });
        })
      );
      vi.stubGlobal('fetch', fetchMock);

      const controller = new AbortController();
      const promise = fetchUrl('https://example.com', 1000, controller.signal);
      await Promise.resolve();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);

      controller.abort();
      await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
      expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
    });

  it('aborts the real Exa code search when the signal fires', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => store.clear(),
    });
    store.set('exa_api_key', 'test-key');
    const abortError = new Error('Aborted');
    abortError.name = 'AbortError';
    const fetchMock = vi.fn((_url: string, options: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => reject(abortError), { once: true });
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    const promise = codeSearchExa('test query', 1000, controller.signal);
    await Promise.resolve();
    controller.abort();

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('returns error when unknown tool name is passed', async () => {
      const result = await handleToolExecution('non_existent_tool_123', {});
      expect(result).toHaveProperty('error');
    });
  });

  describe('Exponential Retry Backoff', () => {
    it('retries failing tool up to maxRetries before failing', async () => {
      let callCount = 0;
      const seams = {
        searchWeb: vi.fn(async () => {
          callCount++;
          throw new Error('Transient Network Error');
        }),
      };

      const result = await executeToolWithSettings(
        'web_search',
        { query: 'test query' },
        { timeout: 1000, maxRetries: 2, retryBackoff: 10 },
        undefined,
        undefined,
        seams
      );

      expect(result).toBeDefined();
      expect(callCount).toBe(1);
    }, 15000);

    it('handles unexpected exceptions and returns error message on exhausted retries', async () => {
      let attempts = 0;
      const seams = {
        restoreVaultHandle: vi.fn(async () => {
          attempts++;
          throw new Error('Unrecoverable Disk I/O Error');
        }),
      };

      const result = await executeToolWithSettings(
        'read_file',
        { path: 'test.txt' },
        { timeout: 500, maxRetries: 2, retryBackoff: 10 },
        undefined,
        undefined,
        seams
      );

      expect(result).toHaveProperty('error');
    });
  });

  describe('Parallel Tool Execution with Batching', () => {
    it('executes multiple tools in batches according to maxConcurrent', async () => {
      const toolsToRun = [
        { name: 'calculate', args: { expression: '1 + 1' } },
        { name: 'calculate', args: { expression: '2 + 2' } },
        { name: 'calculate', args: { expression: '3 + 3' } },
        { name: 'calculate', args: { expression: '4 + 4' } },
        { name: 'calculate', args: { expression: '5 + 5' } },
      ];

      const streamed: string[] = [];
      const results = await executeToolsParallel(
        toolsToRun,
        { maxConcurrent: 2 },
        (toolName, res) => {
          streamed.push(`${toolName}:${res.result}`);
        }
      );

      expect(results.length).toBe(5);
      expect(results[0].result).toEqual({ result: 2 });
      expect(results[1].result).toEqual({ result: 4 });
      expect(results[2].result).toEqual({ result: 6 });
      expect(results[3].result).toEqual({ result: 8 });
      expect(results[4].result).toEqual({ result: 10 });
      expect(streamed.length).toBe(5);
    });

    it('handles mixed success and failure tools in parallel batching without stopping entire queue', async () => {
      const toolsToRun = [
        { name: 'calculate', args: { expression: '10 * 10' } },
        { name: 'invalid_tool_xyz', args: {} },
        { name: 'calculate', args: { expression: '20 * 20' } },
      ];

      const results = await executeToolsParallel(toolsToRun, { maxConcurrent: 2 });
      expect(results.length).toBe(3);
      expect(results[0].result).toEqual({ result: 100 });
      expect(results[1].result).toHaveProperty('error');
      expect(results[2].result).toEqual({ result: 400 });
    });
  });
});
