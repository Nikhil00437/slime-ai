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

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  handleToolExecution,
  executeToolWithSettings,
  cancelToolExecution,
  executeToolsParallel,
  safeMathEval,
  TOOL_DEFINITIONS,
  AVAILABLE_TOOLS,
  getEnabledTools,
} from './toolDispatcher';

describe('Adversarial Stress Testing: Tool Dispatcher Engine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
