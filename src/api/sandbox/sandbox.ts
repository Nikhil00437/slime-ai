/**
 * Sandboxed code execution — the engine behind the Coding block "Run"
 * button and the `run_code` **Tool** (CONTEXT.md).
 *
 * The sandbox is a **Web Worker** created from a Blob URL (classic
 * worker): user code runs on a separate thread with no DOM, no
 * `window`/`document`, no localStorage, and no dynamic `import()`
 * (network access is impossible from a classic worker). The main
 * thread enforces a hard timeout by `terminate()`-ing the worker —
 * the only reliable way to stop an infinite loop — and streams
 * console output back as it is produced.
 *
 * The module is pure where it can be (per ADR-0002): `buildWorkerSource`
 * returns the worker script as a string, `parseSandboxEvent` validates
 * inbound messages, and `runSandboxedCode` takes an injected
 * `SandboxDeps` worker factory so tests never construct a real
 * `Worker` (jsdom has none). React components are read-only consumers.
 */

export interface SandboxOutputLine {
  stream: 'stdout' | 'stderr';
  text: string;
}

export type SandboxStatus = 'ok' | 'error' | 'timeout';

export interface SandboxResult {
  status: SandboxStatus;
  /** Console output in emission order (stdout + stderr interleaved). */
  output: SandboxOutputLine[];
  /** JSON-safe value the code returned, or `undefined`. */
  value?: unknown;
  /** Message for `status === 'error' | 'timeout'`. */
  error?: string;
  durationMs: number;
}

/** The minimal worker surface the orchestrator drives. */
export interface SandboxWorker {
  postMessage(message: unknown): void;
  attach(handlers: {
    onmessage: (event: { data: unknown }) => void;
    onerror: (event: unknown) => void;
  }): void;
  terminate(): void;
}

/** I/O seams injected into the orchestrator so tests can fake the worker. */
export interface SandboxDeps {
  createWorker(source: string): SandboxWorker;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  now(): number;
}

export interface SandboxOptions {
  /** Hard execution budget in ms; clamped to [MIN, MAX]. Default 10s. */
  timeoutMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 10_000;
export const MIN_TIMEOUT_MS = 100;
export const MAX_TIMEOUT_MS = 60_000;

const RUNNABLE_LANGUAGES = new Set(['javascript', 'js', 'typescript', 'ts', 'jsx', 'tsx']);

/** True when a fenced code block with `language` can be executed. */
export function isRunnableLanguage(language: string): boolean {
  return RUNNABLE_LANGUAGES.has(language.trim().toLowerCase());
}

/**
 * Lightweight in-browser TypeScript annotation stripper for runnable code.
 * Removes interface/type declarations, type annotations (: string, : number[]),
 * and as/satisfies type casts so JS workers execute TS snippets cleanly.
 */
export function stripTypeAnnotations(code: string): string {
  let clean = code;
  // Remove import type / export type statements
  clean = clean.replace(/^\s*(?:export\s+|import\s+)type\s+[^;\n]+;?\s*$/gm, '');
  // Remove interface declarations (multiline or singleline, indented or top-level, including nested generics)
  clean = clean.replace(/^\s*(?:export\s+)?interface\s+[A-Za-z0-9_$]+[\s\S]*?\{[\s\S]*?\n\s*\}\s*$/gm, '');
  clean = clean.replace(/^\s*(?:export\s+)?interface\s+[A-Za-z0-9_$]+[\s\S]*?\{[^\}]*\}\s*$/gm, '');
  // Remove type alias declarations (multiline or singleline, indented or top-level)
  clean = clean.replace(/^\s*(?:export\s+)?type\s+[A-Za-z0-9_$]+[\s\S]*?=\s*[\s\S]*?;/gm, '');
  // Remove generic type params on functions: function foo<T>(...)
  clean = clean.replace(/\bfunction\s+([A-Za-z0-9_$]+)\s*<[^>]*>\s*\(/g, 'function $1(');
  // Remove satisfies expressions: expr satisfies Type
  clean = clean.replace(/\s+satisfies\s+[A-Za-z0-9_$<>\[\]|,&]+/g, '');
  // Remove 'as Type' type assertions (including 'as unknown as Type')
  clean = clean.replace(/\s+as\s+(?:(?:unknown|any)\s+as\s+)?[A-Za-z0-9_$<>\[\]|,&]+(?=[,;\)\}\]\s\n=]|$)/g, '');
  // Remove function return type annotations: (args): Type => or (args): Type {
  clean = clean.replace(/\):\s*(?:readonly\s+)?[A-Za-z0-9_$<>\[\]|,&.\s]+\s*=>/g, ') =>');
  clean = clean.replace(/\):\s*(?:readonly\s+)?[A-Za-z0-9_$<>\[\]|,&.\s]+\s*\{/g, ') {');
  // Remove variable declaration type annotations: const x: number = 42
  clean = clean.replace(/\b(const|let|var)\s+([A-Za-z0-9_$]+)\s*:\s*(?:readonly\s+)?[A-Za-z0-9_$<>\[\]|,&.\s]+?(?=\s*=|\s*;)/g, '$1 $2');
  // Remove function parameter type annotations: (x: number, y: string) => or function(x: number)
  clean = clean.replace(/(\(\s*|\s*,\s*)([A-Za-z0-9_$]+)\s*:\s*(?:readonly\s+)?[A-Za-z0-9_$<>\[\]|,&.\s]+?(?=\s*[,)=])/g, '$1$2');
  return clean;
}

export type SandboxEvent =
  | { type: 'output'; stream: 'stdout' | 'stderr'; text: string }
  | { type: 'result'; ok: boolean; value?: unknown; error?: string };

/**
 * Validate a worker→main message. Returns `null` for anything that is
 * not a well-formed protocol event (malformed messages are ignored).
 */
export function parseSandboxEvent(data: unknown): SandboxEvent | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  if (d.type === 'output') {
    if (d.stream !== 'stdout' && d.stream !== 'stderr') return null;
    if (typeof d.text !== 'string') return null;
    return { type: 'output', stream: d.stream, text: d.text };
  }
  if (d.type === 'result') {
    if (typeof d.ok !== 'boolean') return null;
    return {
      type: 'result',
      ok: d.ok,
      value: d.value,
      error: typeof d.error === 'string' ? d.error : undefined,
    };
  }
  return null;
}

/**
 * The worker script, as a string. Plain ES5-style JS with no template
 * literals so it embeds safely in a template literal here. The user's
 * code runs inside a wrapper function (so top-level `return` works)
 * with a `console` injected as a parameter (so captured output does
 * not depend on the host's console binding).
 */
export function buildWorkerSource(): string {
  return `
'use strict';
function fmt(args) {
  var out = [];
  for (var i = 0; i < args.length; i++) {
    var s;
    try { s = JSON.stringify(args[i]); } catch (e) { s = String(args[i]); }
    if (s === undefined) { s = String(args[i]); }
    out.push(s);
  }
  return out.join(' ');
}
function makeConsole(emit) {
  var c = {};
  ['log', 'info', 'debug'].forEach(function (l) {
    c[l] = function () { emit('stdout', fmt(arguments)); };
  });
  ['warn', 'error'].forEach(function (l) {
    c[l] = function () { emit('stderr', fmt(arguments)); };
  });
  return c;
}
function messageOf(err) {
  return err && err.message ? err.message : String(err);
}
self.onmessage = function (event) {
  var data = event.data || {};
  if (data.type !== 'run' || typeof data.code !== 'string') { return; }
  function emit(stream, text) { self.postMessage({ type: 'output', stream: stream, text: text }); }
  var consoleImpl = makeConsole(emit);
  var factory;
  try {
    factory = new Function('console', '"use strict"; return (function () {' + data.code + '\\n});');
  } catch (err) {
    self.postMessage({ type: 'result', ok: false, error: messageOf(err) });
    return;
  }
  var value;
  try {
    value = factory(consoleImpl)();
  } catch (err) {
    self.postMessage({ type: 'result', ok: false, error: messageOf(err) });
    return;
  }
  Promise.resolve(value).then(function (v) {
    var safe;
    try { safe = JSON.parse(JSON.stringify(v)); } catch (e) { safe = undefined; }
    self.postMessage({ type: 'result', ok: true, value: safe });
  }, function (err) {
    self.postMessage({ type: 'result', ok: false, error: messageOf(err) });
  });
};
`;
}

/**
 * Execute `code` in a fresh sandboxed worker.
 *
 * The returned promise always resolves (never rejects): failures are
 * reported in `SandboxResult.status`. On timeout the worker is
 * terminated — the loop may keep running on the worker thread until
 * the browser reaps it, but it can no longer touch this page.
 */
export async function runSandboxedCode(
  code: string,
  options: SandboxOptions,
  deps: SandboxDeps,
): Promise<SandboxResult> {
  const start = deps.now();
  if (!code.trim()) {
    return { status: 'error', output: [], error: 'run_code: empty code', durationMs: 0 };
  }
  const raw = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, raw));
  const worker = deps.createWorker(buildWorkerSource());

  return new Promise<SandboxResult>((resolve) => {
    const output: SandboxOutputLine[] = [];
    let settled = false;
    let timer: unknown;

    const finish = (result: SandboxResult): void => {
      if (settled) return;
      settled = true;
      deps.clearTimeout(timer);
      worker.terminate();
      resolve(result);
    };

    timer = deps.setTimeout(() => {
      finish({
        status: 'timeout',
        output,
        error: `run_code: execution timed out after ${timeoutMs}ms`,
        durationMs: deps.now() - start,
      });
    }, timeoutMs);

    worker.attach({
      onmessage: (event) => {
        const parsed = parseSandboxEvent(event.data);
        if (!parsed) return;
        if (parsed.type === 'output') {
          output.push({ stream: parsed.stream, text: parsed.text });
          return;
        }
        finish(
          parsed.ok
            ? { status: 'ok', output, value: parsed.value, durationMs: deps.now() - start }
            : { status: 'error', output, error: parsed.error ?? 'Unknown error', durationMs: deps.now() - start },
        );
      },
      onerror: () => {
        finish({ status: 'error', output, error: 'Worker failed to start', durationMs: deps.now() - start });
      },
    });

    try {
      const runnableCode = stripTypeAnnotations(code);
      worker.postMessage({ type: 'run', code: runnableCode });
    } catch {
      finish({ status: 'error', output, error: 'Worker failed to start', durationMs: deps.now() - start });
    }
  });
}

/** Production deps: a real `Worker` from a Blob URL + window timers. */
export function createBrowserSandboxDeps(): SandboxDeps {
  return {
    createWorker(source) {
      const url = URL.createObjectURL(new Blob([source], { type: 'application/javascript' }));
      const worker = new Worker(url);
      return {
        postMessage: (message) => worker.postMessage(message),
        attach: (handlers) => {
          worker.onmessage = (event) => handlers.onmessage({ data: event.data });
          worker.onerror = () => handlers.onerror({});
        },
        terminate: () => {
          worker.terminate();
          URL.revokeObjectURL(url);
        },
      };
    },
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (id) => window.clearTimeout(id as number),
    now: () => Date.now(),
  };
}
