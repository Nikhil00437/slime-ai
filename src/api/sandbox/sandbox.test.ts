/**
 * Tests for the sandboxed code executor (Coding block "Run" button +
 * `run_code` tool).
 *
 * jsdom has no `Worker`, so the real worker script is executed
 * in-process against a fake `self` via `new Function('self', source)`.
 * The fake dispatches worker→main messages on a microtask, mirroring
 * the browser's async channel. Timeout/termination behaviour is
 * tested with a worker that never responds + fake timers.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  buildWorkerSource,
  createBrowserSandboxDeps,
  isRunnableLanguage,
  parseSandboxEvent,
  runSandboxedCode,
  type SandboxDeps,
  type SandboxWorker,
} from './sandbox';

/** A fake `SandboxWorker` that runs the real worker script in-process. */
function createFakeWorker(source: string): SandboxWorker & { emitStartupError(): void } {
  const fakeSelf: Record<string, unknown> = {
    postMessage: (msg: unknown) => {
      queueMicrotask(() => {
        if (handlers) handlers.onmessage({ data: msg });
      });
    },
  };
  (new Function('self', source) as (self: Record<string, unknown>) => void)(fakeSelf);

  let handlers: { onmessage: (e: { data: unknown }) => void; onerror: (e: unknown) => void } | null = null;
  return {
    postMessage: (msg) => {
      (fakeSelf.onmessage as ((e: { data: unknown }) => void) | undefined)?.({ data: msg });
    },
    attach: (h) => {
      handlers = h;
    },
    terminate: vi.fn(),
    emitStartupError: () => handlers?.onerror({}),
  };
}

function makeDeps(overrides: Partial<SandboxDeps> = {}): SandboxDeps {
  return {
    createWorker: (source) => createFakeWorker(source),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
    ...overrides,
  };
}

describe('isRunnableLanguage', () => {
  it('accepts js/ts dialects and rejects everything else', () => {
    for (const lang of ['javascript', 'js', 'typescript', 'ts', 'jsx', 'tsx', ' JavaScript ']) {
      expect(isRunnableLanguage(lang)).toBe(true);
    }
    for (const lang of ['python', 'bash', 'html', 'json', '']) {
      expect(isRunnableLanguage(lang)).toBe(false);
    }
  });
});

describe('parseSandboxEvent', () => {
  it('parses valid output and result events', () => {
    expect(parseSandboxEvent({ type: 'output', stream: 'stdout', text: 'x' }))
      .toEqual({ type: 'output', stream: 'stdout', text: 'x' });
    expect(parseSandboxEvent({ type: 'result', ok: true, value: 42 }))
      .toEqual({ type: 'result', ok: true, value: 42, error: undefined });
  });

  it('returns null for malformed or unknown events', () => {
    expect(parseSandboxEvent(null)).toBeNull();
    expect(parseSandboxEvent({})).toBeNull();
    expect(parseSandboxEvent({ type: 'nope' })).toBeNull();
    expect(parseSandboxEvent({ type: 'output', stream: 'stdout' })).toBeNull();
    expect(parseSandboxEvent({ type: 'result', ok: 'yes' })).toBeNull();
  });
});

describe('runSandboxedCode', () => {
  it('captures console.log as stdout lines in order', async () => {
    const result = await runSandboxedCode('console.log("hello", 42); console.log("world");', {}, makeDeps());
    expect(result.status).toBe('ok');
    expect(result.output).toEqual([
      { stream: 'stdout', text: '"hello" 42' },
      { stream: 'stdout', text: '"world"' },
    ]);
  });

  it('routes console.warn/error to stderr', async () => {
    const result = await runSandboxedCode('console.error("boom"); console.warn("careful");', {}, makeDeps());
    expect(result.output).toEqual([
      { stream: 'stderr', text: '"boom"' },
      { stream: 'stderr', text: '"careful"' },
    ]);
  });

  it('captures the returned value (sync and async)', async () => {
    const sync = await runSandboxedCode('return 2 + 2', {}, makeDeps());
    expect(sync.value).toBe(4);
    const asyncResult = await runSandboxedCode('return Promise.resolve(42)', {}, makeDeps());
    expect(asyncResult.value).toBe(42);
  });

  it('drops non-JSON-safe return values', async () => {
    const result = await runSandboxedCode('return { a: 1, fn: function () {} }', {}, makeDeps());
    expect(result.status).toBe('ok');
    expect(result.value).toEqual({ a: 1 });
  });

  it('returns status error with the message when code throws', async () => {
    const result = await runSandboxedCode('throw new Error("kaput")', {}, makeDeps());
    expect(result.status).toBe('error');
    expect(result.error).toContain('kaput');
  });

  it('reports syntax errors without a worker round-trip failure', async () => {
    const result = await runSandboxedCode('const = ;', {}, makeDeps());
    expect(result.status).toBe('error');
    expect(result.error).toBeTruthy();
  });

  it('rejects empty code without creating a worker', async () => {
    const createWorker = vi.fn();
    const result = await runSandboxedCode('   ', {}, makeDeps({ createWorker }));
    expect(result.status).toBe('error');
    expect(createWorker).not.toHaveBeenCalled();
  });

  it('returns an error when the worker reports a startup failure', async () => {
    const result = await runSandboxedCode('return 1', {}, makeDeps({
      createWorker: (source) => {
        const w = createFakeWorker(source);
        return { ...w, postMessage: () => w.emitStartupError() };
      },
    }));
    expect(result.status).toBe('error');
    expect(result.error).toContain('Worker failed to start');
  });

  it('times out, terminates the worker, and clamps the timeout', async () => {
    vi.useFakeTimers();
    try {
      const terminate = vi.fn();
      const neverWorker: SandboxWorker = {
        postMessage: () => {},
        attach: () => {},
        terminate,
      };
      const promise = runSandboxedCode('while (true) {}', { timeoutMs: 1_000_000 }, makeDeps({
        createWorker: () => neverWorker,
      }));
      vi.advanceTimersByTime(60_000);
      const result = await promise;
      expect(result.status).toBe('timeout');
      expect(result.error).toContain('timed out');
      expect(terminate).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('builds browser deps with a real Worker when available', () => {
    const deps = createBrowserSandboxDeps();
    expect(typeof deps.createWorker).toBe('function');
    expect(deps.now()).toBeGreaterThan(0);
  });
});
