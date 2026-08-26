import { describe, it, expect, vi } from 'vitest';
import {
  runSandboxedCode,
  stripTypeAnnotations,
  parseSandboxEvent,
  MIN_TIMEOUT_MS,
  MAX_TIMEOUT_MS,
  type SandboxDeps,
  type SandboxWorker,
} from './sandbox';

function createMockWorker(executionBehavior?: (code: string, emitOutput: (stream: 'stdout' | 'stderr', text: string) => void) => unknown): SandboxWorker {
  let handlers: {
    onmessage: (event: { data: unknown }) => void;
    onerror: (event: unknown) => void;
  } | null = null;

  return {
    postMessage: (msg: unknown) => {
      const data = msg as { type: string; code?: string };
      if (data.type === 'run' && typeof data.code === 'string') {
        if (!executionBehavior) return; // simulated infinite loop / never responds

        queueMicrotask(() => {
          try {
            const emitOutput = (stream: 'stdout' | 'stderr', text: string) => {
              handlers?.onmessage({ data: { type: 'output', stream, text } });
            };
            const result = executionBehavior(data.code!, emitOutput);
            if (result instanceof Promise) {
              result
                .then((v) => handlers?.onmessage({ data: { type: 'result', ok: true, value: v } }))
                .catch((err) => handlers?.onmessage({ data: { type: 'result', ok: false, error: String(err) } }));
            } else {
              handlers?.onmessage({ data: { type: 'result', ok: true, value: result } });
            }
          } catch (err) {
            handlers?.onmessage({ data: { type: 'result', ok: false, error: String(err) } });
          }
        });
      }
    },
    attach: (h) => {
      handlers = h;
    },
    terminate: vi.fn(),
  };
}

function makeDeps(worker: SandboxWorker, overrides: Partial<SandboxDeps> = {}): SandboxDeps {
  return {
    createWorker: () => worker,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
    ...overrides,
  };
}

describe('Sandbox Boundary & Defensive Tests', () => {
  describe('Infinite Loops & Worker Timeout Handling', () => {
    it('times out and terminates worker on synchronous infinite loops', async () => {
      vi.useFakeTimers();
      try {
        const worker = createMockWorker(); // never responds
        const promise = runSandboxedCode(
          'while(true) { /* infinite loop */ }',
          { timeoutMs: 500 },
          makeDeps(worker)
        );

        vi.advanceTimersByTime(500);
        const result = await promise;

        expect(result.status).toBe('timeout');
        expect(result.error).toContain('timed out after 500ms');
        expect(worker.terminate).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('enforces MIN_TIMEOUT_MS and MAX_TIMEOUT_MS clamping', async () => {
      vi.useFakeTimers();
      try {
        // Test under-minimum clamping (< 100ms -> clamped to 100ms)
        const workerMin = createMockWorker();
        const promiseMin = runSandboxedCode('while(true) {}', { timeoutMs: 10 }, makeDeps(workerMin));
        vi.advanceTimersByTime(MIN_TIMEOUT_MS);
        const resMin = await promiseMin;
        expect(resMin.status).toBe('timeout');
        expect(resMin.error).toContain(`timed out after ${MIN_TIMEOUT_MS}ms`);

        // Test over-maximum clamping (> 60000ms -> clamped to 60000ms)
        const workerMax = createMockWorker();
        const promiseMax = runSandboxedCode('while(true) {}', { timeoutMs: 120_000 }, makeDeps(workerMax));
        vi.advanceTimersByTime(MAX_TIMEOUT_MS);
        const resMax = await promiseMax;
        expect(resMax.status).toBe('timeout');
        expect(resMax.error).toContain(`timed out after ${MAX_TIMEOUT_MS}ms`);
      } finally {
        vi.useRealTimers();
      }
    });

    it('handles unresolved promises exceeding timeout limit', async () => {
      vi.useFakeTimers();
      try {
        const worker = createMockWorker();
        const promise = runSandboxedCode(
          'return new Promise(() => { /* never resolves */ });',
          { timeoutMs: 1000 },
          makeDeps(worker)
        );

        vi.advanceTimersByTime(1000);
        const result = await promise;
        expect(result.status).toBe('timeout');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('Syntax & Runtime Error Handling', () => {
    it('handles syntax errors without unhandled exceptions', async () => {
      const worker = createMockWorker((code) => {
        // Evaluate code
        const fn = new Function('console', `"use strict"; return (function() { ${code}\n })()`);
        return fn(console);
      });

      const result = await runSandboxedCode('const { a, } = ;', {}, makeDeps(worker));
      expect(result.status).toBe('error');
      expect(result.error).toBeTruthy();
    });

    it('captures stack overflow / deep recursion errors cleanly', async () => {
      const worker = createMockWorker(() => {
        function recurse(): void {
          recurse();
        }
        recurse();
      });

      const result = await runSandboxedCode('function f() { f(); } f();', {}, makeDeps(worker));
      expect(result.status).toBe('error');
      expect(result.error).toMatch(/call stack|stack/i);
    });

    it('handles throw of primitive types (string, number, null)', async () => {
      const worker = createMockWorker(() => {
        throw 'Custom string error';
      });

      const result = await runSandboxedCode('throw "Custom string error";', {}, makeDeps(worker));
      expect(result.status).toBe('error');
      expect(result.error).toContain('Custom string error');
    });
  });

  describe('TypeScript Annotation Stripping on Complex Constructs', () => {
    it('strips complex generic, union, and intersection type annotations', () => {
      const tsCode = `
        import type { FC, ReactNode } from 'react';
        export type ID = string | number;
        export interface Config<T extends Record<string, unknown>> {
          readonly id: ID;
          data?: T;
          items: Array<string | number>;
        }

        const map: Map<string, Array<number>> = new Map();
        let unionVal: string | number | null = 42;
        const result = (100 as unknown as number) satisfies number;

        function process<T>(input: T, count: number = 5): T {
          return input;
        }

        const handler = (event: MouseEvent, index: number): void => {
          console.log(event, index);
        };
      `;

      const stripped = stripTypeAnnotations(tsCode);

      expect(stripped).not.toContain('import type');
      expect(stripped).not.toContain('export type');
      expect(stripped).not.toContain('export interface');
      expect(stripped).not.toContain(': Map<string, Array<number>>');
      expect(stripped).not.toContain(': string | number | null');
      expect(stripped).not.toContain('as unknown as number');
      expect(stripped).not.toContain('satisfies number');
      expect(stripped).toContain('const map = new Map()');
      expect(stripped).toContain('let unionVal = 42');
    });

    it('preserves valid JavaScript object literals and ternary expressions', () => {
      const code = `
        const obj = { x: 10, y: 20 };
        const label = obj.x > 5 ? 'greater' : 'lesser';
        const ratio = 100 / 2;
        return { obj, label, ratio };
      `;
      const stripped = stripTypeAnnotations(code);
      expect(stripped).toContain('const obj = { x: 10, y: 20 };');
      expect(stripped).toContain("const label = obj.x > 5 ? 'greater' : 'lesser';");
      expect(stripped).toContain('const ratio = 100 / 2;');
    });
  });

  describe('Worker Protocol & Event Parsing Defensive Seams', () => {
    it('ignores corrupted or unexpected message types', () => {
      expect(parseSandboxEvent(undefined)).toBeNull();
      expect(parseSandboxEvent('string-data')).toBeNull();
      expect(parseSandboxEvent(12345)).toBeNull();
      expect(parseSandboxEvent({ type: 'output', stream: 'invalid_stream', text: 'hi' })).toBeNull();
      expect(parseSandboxEvent({ type: 'output', stream: 'stdout', text: 123 })).toBeNull();
      expect(parseSandboxEvent({ type: 'result', ok: 'not-a-boolean' })).toBeNull();
    });

    it('safely passes valid output and result payloads', () => {
      const outputEvent = parseSandboxEvent({ type: 'output', stream: 'stdout', text: 'Build done' });
      expect(outputEvent).toEqual({ type: 'output', stream: 'stdout', text: 'Build done' });

      const resultEvent = parseSandboxEvent({ type: 'result', ok: true, value: { success: true } });
      expect(resultEvent).toEqual({ type: 'result', ok: true, value: { success: true }, error: undefined });
    });
  });
});
