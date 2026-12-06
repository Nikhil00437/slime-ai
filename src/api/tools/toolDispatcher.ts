/**
 * src/api/tools/toolDispatcher.ts
 *
 * Pure Tool Dispatcher Engine for Slime-AI.
 * Manages tool definitions, routing, sandboxed execution, retries, timeouts,
 * concurrency batching, and cancellation outside of React context.
 */

import { TOOL_SETTINGS, type ToolDefinition, type ToolExecutionSettings, DEFAULT_TOOL_SETTINGS } from '../../types';
import { runSandboxedCode, createBrowserSandboxDeps } from '../sandbox/sandbox';
import { googleSearch, googleFetch } from '../google-search';
import { automateProxy } from '../browserProxy';
import { searchAndSummarize, isSearchSuccess, webSearch } from '../searchTool';
import { restoreVaultHandle } from '../vault';
import { isPublicHttpUrl } from '../web/ssrfGuard';

export interface ToolDispatcherSeams {
  restoreVaultHandle?: (signal?: AbortSignal) => Promise<FileSystemDirectoryHandle | null>;
  traverseVaultPath?: (handle: FileSystemDirectoryHandle, path: string, signal?: AbortSignal) => Promise<FileSystemDirectoryHandle | FileSystemFileHandle | null>;
  listFilesRecursive?: (dirHandle: FileSystemDirectoryHandle, currentPath?: string, signal?: AbortSignal) => Promise<string[]>;
  searchWeb?: (query: string, options?: { numResults?: number; fetchFullContent?: boolean }, signal?: AbortSignal) => Promise<any>;
  fetchUrl?: (url: string, maxLength?: number, signal?: AbortSignal) => Promise<any>;
  safeMathEval?: (expr: string) => number | string;
  codeSearchExa?: (query: string, tokens?: number, signal?: AbortSignal) => Promise<any>;
}

export const TOOL_DEFINITIONS: Record<string, ToolDefinition> = {
  list_files: {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List all files in a directory recursively. Returns file paths separated by newlines. Use this to explore the vault structure.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Directory path to list (empty or "/" for root)' },
          pattern: { type: 'string', description: 'Optional glob pattern to filter files (e.g., "*.md", "*.ts")' },
        },
        required: [],
      },
    },
  },
  read_file: {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read the complete contents of a file.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path relative to vault root' },
          offset: { type: 'string', description: 'Optional line number to start reading from' },
          limit: { type: 'string', description: 'Optional number of lines to read' },
        },
        required: ['path'],
      },
    },
  },
  write_file: {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Write content to a file. Creates parent directories if needed. WARNING: Overwrites existing files!',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path relative to vault root' },
          content: { type: 'string', description: 'Content to write' },
        },
        required: ['path', 'content'],
      },
    },
  },
  edit_file: {
    type: 'function',
    function: {
      name: 'edit_file',
      description: 'Edit a file by replacing specific text. Useful for targeted changes without rewriting the entire file.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path relative to vault root' },
          target: { type: 'string', description: 'Exact text to find and replace (use escape sequences for newlines)' },
          replacement: { type: 'string', description: 'Text to replace with' },
        },
        required: ['path', 'target', 'replacement'],
      },
    },
  },
  mkdir: {
    type: 'function',
    function: {
      name: 'mkdir',
      description: 'Create a new directory (folder). Creates parent directories if they do not exist.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Directory path to create' },
        },
        required: ['path'],
      },
    },
  },
  delete_file: {
    type: 'function',
    function: {
      name: 'delete_file',
      description: 'Delete a file. Cannot delete directories - use delete_directory instead.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path to delete' },
        },
        required: ['path'],
      },
    },
  },
  delete_directory: {
    type: 'function',
    function: {
      name: 'delete_directory',
      description: 'Delete an empty directory. Fails if directory contains files.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Directory path to delete' },
        },
        required: ['path'],
      },
    },
  },
  search_in_file: {
    type: 'function',
    function: {
      name: 'search_in_file',
      description: 'Search for a pattern within a file and return matching lines with context.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path to search in' },
          pattern: { type: 'string', description: 'Regex pattern to search for' },
        },
        required: ['path', 'pattern'],
      },
    },
  },
  get_file_info: {
    type: 'function',
    function: {
      name: 'get_file_info',
      description: 'Get metadata about a file (size, modified date, etc).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path' },
        },
        required: ['path'],
      },
    },
  },
  web_search: {
    type: 'function',
    function: {
      name: 'web_search',
      description: 'Search the web for current information. Returns results or {error}. If error: "Search unavailable. Answering from internal knowledge." NEVER invent URLs.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query (max 200 chars)' },
          num_results: { type: 'string', description: 'Number of results (default 5)' },
        },
        required: ['query'],
      },
    },
  },
  web_fetch: {
    type: 'function',
    function: {
      name: 'web_fetch',
      description: 'Fetch content from a URL. Returns {content} or {error}. If error: respond "Content unavailable." NEVER make up page content.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Valid HTTP/HTTPS URL' },
          max_length: { type: 'string', description: 'Max characters to extract (default 5000)' },
        },
        required: ['url'],
      },
    },
  },
  calculate: {
    type: 'function',
    function: {
      name: 'calculate',
      description: 'Evaluate a mathematical expression and return the result.',
      parameters: {
        type: 'object',
        properties: {
          expression: { type: 'string', description: 'Math expression (e.g., "2 + 2", "sqrt(16)", "sin(0)")' },
        },
        required: ['expression'],
      },
    },
  },
  codesearch: {
    type: 'function',
    function: {
      name: 'codesearch',
      description: 'Search code using Exa Code API. Returns relevant code snippets, documentation, and examples.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Code search query' },
          tokens: { type: 'string', description: 'Number of tokens (default 5000)' },
        },
        required: ['query'],
      },
    },
  },
  bash: {
    type: 'function',
    function: {
      name: 'bash',
      description: 'Execute a bash command and return the output.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Command to execute' },
          timeout: { type: 'string', description: 'Timeout in seconds (default 30)' },
        },
        required: ['command'],
      },
    },
  },
  run_code: {
    type: 'function',
    function: {
      name: 'run_code',
      description: 'Execute TypeScript/JavaScript code safely in an isolated Web Worker sandbox.',
      parameters: {
        type: 'object',
        properties: {
          code: { type: 'string', description: 'JavaScript or TypeScript code snippet to execute' },
          timeoutMs: { type: 'number', description: 'Optional execution timeout in milliseconds (default 5000)' },
        },
        required: ['code'],
      },
    },
  },
};

export const AVAILABLE_TOOLS = Object.values(TOOL_DEFINITIONS);

export function getEnabledTools(includeDisabled = false): ToolDefinition[] {
  return AVAILABLE_TOOLS.filter((tool) =>
    includeDisabled || TOOL_SETTINGS[tool.function.name as keyof typeof TOOL_SETTINGS]?.enabled !== false
  );
}

// ── Vault File System Helpers ──────────────────────────────────────

async function traverseVaultPath(
  handle: FileSystemDirectoryHandle,
  path: string
): Promise<FileSystemDirectoryHandle | FileSystemFileHandle | null> {
  if (!path || path === '.' || path === '/') return handle;
  const parts = path.split('/').filter(Boolean);
  let current: FileSystemDirectoryHandle = handle;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (i === parts.length - 1) {
      try {
        return await current.getFileHandle(part);
      } catch {
        try {
          return await (current.getDirectoryHandle as any)(part);
        } catch {
          return null;
        }
      }
    } else {
      try {
        current = await (current.getDirectoryHandle as any)(part);
      } catch {
        return null;
      }
    }
  }
  return current;
}

async function listFilesRecursive(
  dirHandle: FileSystemDirectoryHandle,
  currentPath = ''
): Promise<string[]> {
  const paths: string[] = [];
  try {
    for await (const entry of (dirHandle as any).values()) {
      if (entry.kind === 'file') {
        paths.push(`${currentPath}${entry.name}`);
      } else if (entry.kind === 'directory') {
        const subHandle = await (dirHandle.getDirectoryHandle as any)(entry.name);
        const subPaths = await listFilesRecursive(subHandle, `${currentPath}${entry.name}/`);
        paths.push(...subPaths);
      }
    }
  } catch (err) {
    console.error('[toolDispatcher] listFilesRecursive failed:', err);
  }
  return paths;
}

// ── Safe Math Eval Helper ──────────────────────────────────────────

export function safeMathEval(expression: string): number | string {
  const sanitized = expression
    .replace(/[^0-9+\-*/().sqrtpowcosinsintanlogpiexpiabs% ,]/gi, '')
    .replace(/\s+/g, '');

  if (!sanitized) return 'Invalid expression';

  // If the sanitized input is a plain number with no operators or functions, return it directly
  if (/^-?\d+\.?\d*$/.test(sanitized)) {
    return parseFloat(sanitized);
  }

  const numbers = sanitized.match(/-?\d+\.?\d*/g) || [];
  const hasMathFunc = /[a-z]/i.test(sanitized);
  if (numbers.length === 0 && !hasMathFunc) return 'Invalid expression';

  let expr = sanitized
    .replace(/sqrt\(/g, 'Math.sqrt(')
    .replace(/pow\(/g, 'Math.pow(')
    .replace(/sin\(/g, 'Math.sin(')
    .replace(/cos\(/g, 'Math.cos(')
    .replace(/tan\(/g, 'Math.tan(')
    .replace(/log\(/g, 'Math.log(')
    .replace(/exp\(/g, 'Math.exp(')
    .replace(/abs\(/g, 'Math.abs(')
    .replace(/pi/gi, 'Math.PI')
    .replace(/e(?![x])/gi, 'Math.E');

  if (!/^[0-9+\-*/%.() \s,Math.sqrtpowcosintanlogexabsPIE]+$/i.test(expr)) {
    return 'Expression contains disallowed operations';
  }

  try {
    const result = Function(`"use strict"; return (${expr})`)();
    if (typeof result === 'number' && isFinite(result)) {
      return Math.round(result * 1000000000000) / 1000000000000;
    }
    return typeof result === 'number' ? result : 'Invalid expression';
  } catch {
    return 'Invalid expression';
  }
}

// ── Web Fetch & Code Search Helpers ────────────────────────────────

const CORS_PROXIES = [
  (url: string) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
  (url: string) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url: string) => `https://corsproxy.org/?${encodeURIComponent(url)}`,
];

export async function searchWeb(
  query: string,
  options: { numResults?: number; fetchFullContent?: boolean } = {},
  signal?: AbortSignal,
) {
  const { numResults = 5, fetchFullContent = false } = options;
  const outcome = await webSearch(query, { fetchFullContent, signal });

  if (!isSearchSuccess(outcome)) {
    return {
      error: outcome.errorCode ?? 'SEARCH_FAILED',
      message: outcome.error ?? 'No results',
      query,
      provider: outcome.provider,
    };
  }

  if (outcome.results.length === 0) {
    return {
      error: 'SEARCH_FAILED',
      message: 'No results',
      query,
      provider: outcome.provider,
    };
  }

  const results = outcome.results.slice(0, numResults).map((r) => ({
    title: r.title,
    url: r.url,
    snippet: r.snippet,
    ...(r.content ? { content: r.content.slice(0, 2000) } : {}),
  }));

  return { results, query: outcome.query, provider: outcome.provider };
}

function combineAbortSignals(...signals: Array<AbortSignal | undefined>): AbortSignal {
  const active = signals.filter((signal): signal is AbortSignal => Boolean(signal));
  if (active.length === 0) {
    return new AbortController().signal;
  }
  if (active.length === 1) return active[0];

  const controller = new AbortController();
  for (const signal of active) {
    if (signal.aborted) {
      controller.abort();
      break;
    }
    signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  return controller.signal;
}

export async function fetchUrl(url: string, maxLength = 5000, signal?: AbortSignal): Promise<any> {
  const TOOL_TIMEOUT = 15000;

  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return { error: 'Invalid protocol. Only HTTP/HTTPS supported.' };
    }
  } catch {
    return { error: 'Invalid URL format' };
  }

  const tryFetch = async (target: string, outerSignal?: AbortSignal): Promise<any> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TOOL_TIMEOUT);
    const fetchSignal = combineAbortSignals(controller.signal, outerSignal);

    try {
      const res = await fetch(target, {
        signal: fetchSignal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SlimeAI/1.0)' },
      });

      clearTimeout(timeoutId);

      if (!res.ok) {
        return { error: `HTTP_${res.status}`, statusCode: res.status };
      }

      const text = await res.text();
      const dom = new DOMParser().parseFromString(text.slice(0, maxLength), 'text/html');
      dom.querySelectorAll('script,style,nav,header,footer').forEach((e) => e.remove());

      return {
        content: dom.body?.textContent?.replace(/\s+/g, ' ').trim() || text.slice(0, maxLength),
        url,
        length: text.length,
        title: dom.querySelector('title')?.textContent?.trim(),
      };
    } catch (e: any) {
      clearTimeout(timeoutId);
      // The executor-level signal was cancelled: propagate the abort so the
      // caller can distinguish cancellation from the internal 15s timeout.
      if (outerSignal?.aborted) throw e;
      if (e.name === 'AbortError' || e.message?.includes('aborted')) {
        return { error: 'TIMEOUT_15s', errorCode: 'fetch_timeout', url };
      }
      return { error: e.message || 'fetch_failed', errorCode: 'network_error' };
    }
  };

  const directResult = await tryFetch(url, signal);
  if (!directResult.error) {
    return directResult;
  }

  for (const proxyFn of CORS_PROXIES) {
    const proxyUrl = proxyFn(url);
    const result = await tryFetch(proxyUrl, signal);
    if (!result.error) {
      return { ...result, viaProxy: true };
    }
  }

  return { error: 'fetch_failed', errorCode: 'all_proxies_failed', url };
}

export async function codeSearchExa(query: string, tokens = 5000, signal?: AbortSignal): Promise<any> {
  const TOOL_TIMEOUT = 15000;
  let apiKey = '';
  try {
    apiKey = localStorage.getItem('exa_api_key') || '';
  } catch {
    // fallback
  }

  if (!apiKey) {
    return { error: 'EXA_API_KEY_MISSING', errorCode: 'no_api_key', results: [] };
  }

  try {
    const controller = new AbortController();
    const fetchSignal = combineAbortSignals(controller.signal, signal);
    const timeoutId = setTimeout(() => controller.abort(), TOOL_TIMEOUT);

    const res = await fetch('https://api.exa.ai/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query,
        numTokens: Math.min(tokens, 5000),
        type: 'code',
        text_max_lines: 100,
      }),
      signal: fetchSignal,
    });

    clearTimeout(timeoutId);

    if (!res.ok) {
      return { error: `HTTP_${res.status}`, errorCode: 'api_error', statusCode: res.status, results: [] };
    }

    const data = await res.json();
    return {
      results: data.results || [],
      count: data.results?.length || 0,
      provider: 'exa',
    };
  } catch (e: any) {
    if (signal?.aborted) throw e;
    if (e.name === 'AbortError' || e.message?.includes('aborted')) {
      return { error: 'TIMEOUT_15s', errorCode: 'timeout', results: [] };
    }
    return { error: e.message || 'code_search_failed', errorCode: 'network_error', results: [] };
  }
}

async function executeBash(command: string, _timeout = 30000): Promise<any> {
  return {
    error: 'Bash execution requires server-side API. Command would be: ' + command,
    suggestion: 'Use web_search, web_fetch, or run_code for browser-based operations.',
  };
}

// ── Cognee Helper ──────────────────────────────────────────────────

function loadCogneeConfig(): { apiKey: string; baseUrl: string; datasetName: string } {
  try {
    const raw = localStorage.getItem('slime_ai_settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        apiKey: parsed.cogneeApiKey || '',
        baseUrl: parsed.cogneeBaseUrl || 'https://api.cognee.ai',
        datasetName: parsed.cogneeDatasetName || 'default_dataset',
      };
    }
  } catch {
    // ignore
  }
  return { apiKey: '', baseUrl: 'https://api.cognee.ai', datasetName: 'default_dataset' };
}

async function handleCogneeTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  const config = loadCogneeConfig();

  if (!config.apiKey) {
    return {
      error: 'Cognee API key is not configured. Set it in Settings or set cogneeApiKey in localStorage.',
    };
  }

  const { cogneeSearch, cogneeAdd, cogneeDatasets, cogneeDelete } = await import('../cognee/cogneeClient');
  const cogneeConfig = { apiKey: config.apiKey, baseUrl: config.baseUrl };

  switch (name) {
    case 'cognee_search': {
      const query = args.query;
      if (!query || typeof query !== 'string') {
        return { error: 'cognee_search requires a non-empty "query" string argument' };
      }
      const results = await cogneeSearch(cogneeConfig, query, {
        searchType: (args.search_type as string) || 'GRAPH_COMPLETION',
        datasets: args.datasets
          ? Array.isArray(args.datasets)
            ? (args.datasets as string[])
            : [args.datasets as string]
          : undefined,
        topK: parseInt(args.top_k as string) || 15,
      });
      return { results };
    }
    case 'cognee_add': {
      const text = args.text;
      if (!text || typeof text !== 'string') {
        return { error: 'cognee_add requires a non-empty "text" string argument' };
      }
      return cogneeAdd(cogneeConfig, text, (args.dataset_name as string) || config.datasetName);
    }
    case 'cognee_datasets': {
      const datasets = await cogneeDatasets(cogneeConfig);
      return { datasets };
    }
    case 'cognee_delete': {
      const datasetId = args.dataset_id;
      if (!datasetId || typeof datasetId !== 'string') {
        return { error: 'cognee_delete requires a non-empty "dataset_id" string argument' };
      }
      return cogneeDelete(cogneeConfig, datasetId);
    }
    default:
      return { error: `Unknown Cognee tool: ${name}` };
  }
}

// ── Global Abort Controller for active tool ────────────────────────

let activeToolAbortController: AbortController | null = null;
const activeToolControllers = new Set<AbortController>();

// ── Main Tool Execution Handler ────────────────────────────────────

export async function handleToolExecution(
  name: string,
  args: Record<string, any>,
  seams?: ToolDispatcherSeams,
  signal?: AbortSignal
): Promise<any> {
  // 1. web_search
  if (name === 'web_search') {
    const query = args.query;
    const numResults = parseInt(args.num_results) || 5;

    if (!query || typeof query !== 'string') {
      return { error: 'web_search requires "query" string argument' };
    }

    if (seams?.searchWeb) {
      try {
        return await seams.searchWeb(query, { numResults }, signal);
      } catch (e: any) {
        return `Search unavailable (${e.message ?? String(e)}). Answering from internal knowledge.`;
      }
    }

    try {
      const results = await googleSearch(query, numResults, signal);
      if (results && results.length > 0) {
        return results;
      }
    } catch {
      // Fall through to Exa
    }

    try {
      const result = await searchWeb(query, { numResults }, signal);
      if ('error' in result) {
        return `Search unavailable. Error: ${result.message ?? result.error}. Answering from internal knowledge.`;
      }
      return result;
    } catch (e: any) {
      return `Search unavailable (${e.message ?? String(e)}). Answering from internal knowledge.`;
    }
  }

  // 2. web_fetch
  if (name === 'web_fetch') {
    const url = args.url;
    const maxLength = parseInt(args.max_length) || 10000;

    // The model (or a prompt injection) controls this URL. Refuse private,
    // loopback, link-local and metadata targets before any direct fetch or
    // CORS/browser proxy can fetch them server-side.
    if (!isPublicHttpUrl(url)) {
      return { error: 'URL blocked: only public http(s) addresses are allowed.' };
    }

    if (seams?.fetchUrl) {
      return await seams.fetchUrl(url, maxLength, signal);
    }

    try {
      const result = await googleFetch(url, maxLength, signal);
      if (result.content && result.content.length > 100) {
        return {
          content: result.content,
          url: result.url,
          source: result.source,
        };
      }
    } catch {
      // Fall through to proxy
    }

    try {
      const proxyResult = await automateProxy(args.url, {
        maxLength,
      });
      if (proxyResult.success && proxyResult.data?.text) {
        return {
          content: proxyResult.data.text,
          url: proxyResult.data.url || args.url,
          title: proxyResult.data.title,
          fallback: true,
        };
      }
    } catch {
      // Fall through
    }

    if (seams?.fetchUrl) {
      return seams.fetchUrl(args.url, maxLength, signal);
    }

    return fetchUrl(args.url, maxLength, signal);
  }

  // 3. Sandboxed Code Execution (run_code)
  if (name === 'run_code') {
    if (typeof args.code !== 'string' || !args.code.trim()) {
      return { error: 'run_code requires a non-empty "code" string argument' };
    }
    const timeoutMs = typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined;
    return runSandboxedCode(args.code, { timeoutMs }, createBrowserSandboxDeps());
  }

  // Playwright CLI tools were stubs that reported success without executing.
  // They are no longer advertised; keep an explicit error for stale calls.
  if (name === 'pw_browser' || name === 'pw_run') {
    return { error: `${name} is not implemented in this build` };
  }

  // 5. calculate & codesearch & bash
  if (name === 'calculate') {
    if (seams?.safeMathEval) {
      return { result: seams.safeMathEval(args.expression) };
    }
    return { result: safeMathEval(args.expression) };
  }

  if (name === 'codesearch') {
    if (seams?.codeSearchExa) {
      return seams.codeSearchExa(args.query, parseInt(args.tokens) || 5000, signal);
    }
    return codeSearchExa(args.query, parseInt(args.tokens) || 5000, signal);
  }

  if (name === 'bash') {
    return executeBash(args.command, parseInt(args.timeout) * 1000 || 30000);
  }

  // 6. Cognee Tools
  if (name.startsWith('cognee_')) {
    return handleCogneeTool(name, args);
  }

  // 7. Vault File System Operations
  const handle = seams?.restoreVaultHandle ? await seams.restoreVaultHandle(signal) : await restoreVaultHandle();
  if (!handle) return { error: 'Vault not connected' };

  try {
    const traverseFn = seams?.traverseVaultPath || traverseVaultPath;
    const listFn = seams?.listFilesRecursive || listFilesRecursive;

    switch (name) {
      case 'list_files': {
        const root = args.path ? await traverseFn(handle, args.path || '') : handle;
        if (!root || (root as any).kind !== 'directory') return { error: `Not found: ${args.path}` };
        let files = await listFn(root as FileSystemDirectoryHandle, args.path || '');
        if (args.pattern) files = files.filter((f) => new RegExp(args.pattern.replace(/\*/g, '.*')).test(f));
        return { files, count: files.length };
      }
      case 'read_file': {
        const node = await traverseFn(handle, args.path);
        if (!node || (node as any).kind !== 'file') return { error: `Not found: ${args.path}` };
        return { content: await (await (node as FileSystemFileHandle).getFile()).text(), path: args.path };
      }
      case 'write_file': {
        const parts = args.path.split('/');
        const parent = parts.slice(0, -1).join('/') || '/';
        const fileName = parts.pop() || '';
        const p = parent === '/' ? handle : await traverseFn(handle, parent);
        if (!p) return { error: `Parent not found: ${parent}` };
        const fh = await (p as FileSystemDirectoryHandle).getFileHandle(fileName, { create: true });
        await (await fh.createWritable()).write(args.content);
        return { success: true };
      }
      case 'delete_file': {
        const parts = args.path.split('/');
        const parent = parts.slice(0, -1).join('/') || '/';
        const fileName = parts.pop() || '';
        const p = parent === '/' ? handle : await traverseFn(handle, parent);
        if (!p) return { error: `Parent not found: ${parent}` };
        await (p as FileSystemDirectoryHandle).removeEntry(fileName);
        return { success: true };
      }
      case 'create_folder':
      case 'mkdir': {
        const parts = args.path.split('/');
        const parent = parts.slice(0, -1).join('/') || '/';
        const dirName = parts.pop() || '';
        const p = parent === '/' ? handle : await traverseFn(handle, parent);
        if (!p) return { error: `Parent not found: ${parent}` };
        await (p as FileSystemDirectoryHandle).getDirectoryHandle(dirName, { create: true });
        return { success: true };
      }
      default:
        return { error: `Unknown tool: ${name}` };
    }
  } catch (e: any) {
    return { error: e.message || String(e) };
  }
}

// ── Tool Execution with Retries & Timeout ──────────────────────────

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      reject(err);
      return;
    }

    let timer: ReturnType<typeof setTimeout>;
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('Aborted');
      err.name = 'AbortError';
      reject(err);
    };

    timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function executeToolWithSettings(
  name: string,
  args: Record<string, any>,
  settings: Partial<ToolExecutionSettings> = DEFAULT_TOOL_SETTINGS,
  onStream?: (chunk: string) => void,
  onComplete?: (success: boolean, durationMs: number) => void,
  seams?: ToolDispatcherSeams
): Promise<any> {
  const timeout = settings.timeout ?? DEFAULT_TOOL_SETTINGS.timeout;
  const maxRetries = settings.maxRetries ?? DEFAULT_TOOL_SETTINGS.maxRetries;
  const retryBackoff = settings.retryBackoff ?? DEFAULT_TOOL_SETTINGS.retryBackoff;
  const streamResults = settings.streamResults ?? DEFAULT_TOOL_SETTINGS.streamResults;

  const startTime = Date.now();
  let lastError: any = null;

  const executionController = new AbortController();
  activeToolAbortController = executionController;
  activeToolControllers.add(executionController);

  try {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const timeoutId = setTimeout(() => {
        executionController.abort();
      }, timeout);

      try {
        const result = await handleToolExecution(name, args, seams, executionController.signal);
        clearTimeout(timeoutId);

        if (streamResults && onStream && typeof result === 'string') {
          onStream(JSON.stringify(result));
        }

        if (onComplete) {
          onComplete(true, Date.now() - startTime);
        }
        return result;
      } catch (e: any) {
        clearTimeout(timeoutId);
        lastError = e;
        if (e.name === 'AbortError') {
          if (onComplete) onComplete(false, Date.now() - startTime);
          return { error: 'Tool execution cancelled or timed out' };
        }
        if (attempt < maxRetries) {
          try {
            await sleepWithAbort(retryBackoff * Math.pow(2, attempt), executionController.signal);
          } catch (sleepError: any) {
            if (sleepError.name === 'AbortError') {
              if (onComplete) onComplete(false, Date.now() - startTime);
              return { error: 'Tool execution cancelled or timed out' };
            }
            throw sleepError;
          }
        }
      }
    }
  } finally {
    activeToolControllers.delete(executionController);
    if (activeToolAbortController === executionController) {
      activeToolAbortController = null;
    }
  }

  if (onComplete) onComplete(false, Date.now() - startTime);
  return { error: lastError?.message || 'Tool execution failed after retries' };
}

// ── Cancel Tool Execution ──────────────────────────────────────────

export function cancelToolExecution(): void {
  // Parallel tool calls each get their own controller; abort every active
  // attempt so a turn-level cancel stops all of them, not just the latest.
  for (const controller of activeToolControllers) controller.abort();
  activeToolControllers.clear();
  activeToolAbortController = null;
}

// ── Parallel Execution with Batching ───────────────────────────────

export async function executeToolsParallel(
  tools: Array<{ name: string; args: Record<string, any> }>,
  settings: Partial<ToolExecutionSettings> = DEFAULT_TOOL_SETTINGS,
  onStream?: (toolName: string, result: any) => void,
  seams?: ToolDispatcherSeams
): Promise<Array<{ name: string; result: any }>> {
  const maxConcurrent = settings.maxConcurrent ?? DEFAULT_TOOL_SETTINGS.maxConcurrent;
  const results: Array<{ name: string; result: any }> = [];
  const chunks = Math.ceil(tools.length / maxConcurrent);

  for (let i = 0; i < chunks; i++) {
    const batch = tools.slice(i * maxConcurrent, (i + 1) * maxConcurrent);
    const batchResults = await Promise.all(
      batch.map((tool) => executeToolWithSettings(tool.name, tool.args, settings, undefined, undefined, seams))
    );

    for (let j = 0; j < batch.length; j++) {
      const item = { name: batch[j].name, result: batchResults[j] };
      results.push(item);
      if (onStream) {
        onStream(batch[j].name, batchResults[j]);
      }
    }
  }

  return results;
}
