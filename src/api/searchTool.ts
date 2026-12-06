import { restoreVaultHandle, loadEnvFromVault } from './vault';

// ─── Types ────────────────────────────────────────────────────────────────────

export type SearchProvider = 'searxng' | 'tavily' | 'brave' | 'serper' | 'ddg' | 'custom';

/**
 * Search provider settings mirroring the fields in AppSettings.
 * Passed into `webSearch()` to override vault-based resolution.
 */
export interface SearchProviderSettings {
  provider?: SearchProvider;
  searxngUrl?: string;
  searxngApiKey?: string;
  tavilyApiKey?: string;
  braveApiKey?: string;
  serperApiKey?: string;
  customSearchUrl?: string;
  customSearchApiKey?: string;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  /** Full cleaned body text — only populated when fetchFullContent is requested */
  content?: string;
}

export interface SearchSuccess {
  results: SearchResult[];
  provider: SearchProvider;
  query: string;
  timedOut?: boolean;
}

export interface SearchFailure {
  error: string;
  errorCode?: string;
  provider: SearchProvider | 'none';
}

export type SearchOutcome = SearchSuccess | SearchFailure;

/** Narrowing helper */
export function isSearchSuccess(o: SearchOutcome): o is SearchSuccess {
  return 'results' in o && Array.isArray(o.results);
}

interface SearchConfig {
  key: string;
  source: SearchProvider;
  searchUrl?: string;
}

// ─── Cache ────────────────────────────────────────────────────────────────────

interface ConfigCache {
  config: SearchConfig;
  fetchedAt: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
let _cache: ConfigCache | null = null;

export function clearSearchCache(): void {
  _cache = null;
}

// ─── Config resolution ────────────────────────────────────────────────────────

/**
 * Build a SearchConfig from AppSettings-style provider settings.
 * Falls back to vault env vars when a given setting is not provided.
 */
export async function getSearchConfigFromSettings(settings: SearchProviderSettings): Promise<SearchConfig> {
  const provider = settings.provider || 'ddg';

  switch (provider) {
    case 'searxng': {
      const url = settings.searxngUrl;
      if (url) return { key: settings.searxngApiKey ?? '', source: 'searxng', searchUrl: url };
      break;
    }
    case 'custom': {
      const url = settings.customSearchUrl;
      if (url) return { key: settings.customSearchApiKey ?? '', source: 'custom', searchUrl: url };
      break;
    }
    case 'tavily': {
      if (settings.tavilyApiKey) return { key: settings.tavilyApiKey, source: 'tavily' };
      break;
    }
    case 'brave': {
      if (settings.braveApiKey) return { key: settings.braveApiKey, source: 'brave' };
      break;
    }
    case 'serper': {
      if (settings.serperApiKey) return { key: settings.serperApiKey, source: 'serper' };
      break;
    }
    case 'ddg': {
      return { key: '', source: 'ddg' };
    }
  }

  // Fallback: if selected provider has no configured key, try vault
  return getSearchConfigFromVault();
}

async function getSearchConfigFromVault(): Promise<SearchConfig> {
  const handle = await restoreVaultHandle();
  if (!handle) return { key: '', source: 'ddg' };

  try {
    const env = await loadEnvFromVault();
    let config: SearchConfig;

    if (env.VITE_SEARXNG_URL) {
      config = { key: env.VITE_SEARXNG_API_KEY ?? '', source: 'searxng', searchUrl: env.VITE_SEARXNG_URL };
    } else if (env.SEARCH_URL) {
      config = { key: env.SEARCH_API_KEY ?? '', source: 'custom', searchUrl: env.SEARCH_URL };
    } else if (env.VITE_TAVILY_API_KEY) {
      config = { key: env.VITE_TAVILY_API_KEY, source: 'tavily' };
    } else if (env.VITE_BRAVE_API_KEY) {
      config = { key: env.VITE_BRAVE_API_KEY, source: 'brave' };
    } else if (env.VITE_SERPER_API_KEY) {
      config = { key: env.VITE_SERPER_API_KEY, source: 'serper' };
    } else {
      config = { key: '', source: 'ddg' };
    }

    _cache = { config, fetchedAt: Date.now() };
    return config;
  } catch {
    return { key: '', source: 'ddg' };
  }
}

/** @deprecated Use `getSearchConfigFromSettings()` or `getSearchConfigFromVault()` instead. */
async function getSearchConfig(): Promise<SearchConfig> {
  if (_cache && Date.now() - _cache.fetchedAt < CACHE_TTL_MS) {
    return _cache.config;
  }
  return getSearchConfigFromVault();
}

// ─── Query helpers ────────────────────────────────────────────────────────────

export function sanitizeSearchQuery(query: string): string {
  return query
    .trim()
    .slice(0, 200)
    .replace(/[<>{}[\]()\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function simplifyQuery(query: string): string {
  const words = query.trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 5).join(' ') || query.slice(0, 30);
}

// ─── Timeout ──────────────────────────────────────────────────────────────────

const SEARCH_TIMEOUT_MS = 12_000;
const FETCH_TIMEOUT_MS  = 15_000;

class TimeoutError extends Error {
  constructor(ms: number) {
    super(`TIMEOUT_${ms}ms`);
    this.name = 'TimeoutError';
  }
}

async function withTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  ms: number,
  signal?: AbortSignal
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const onAbort = () => controller.abort(signal?.reason);
  if (signal?.aborted) onAbort();
  else signal?.addEventListener('abort', onAbort, { once: true });

  timer = setTimeout(() => controller.abort(new TimeoutError(ms)), ms);

  try {
    return await fn(controller.signal);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

// ─── Content extraction ───────────────────────────────────────────────────────

const NOISE_SELECTORS = [
  'script', 'style', 'noscript', 'iframe', 'nav', 'header',
  'footer', 'aside', 'form', 'button', 'svg', 'canvas',
  '[aria-hidden="true"]', '[role="banner"]', '[role="navigation"]',
];

function extractReadableContent(html: string): string {
  const dom = new DOMParser().parseFromString(html, 'text/html');

  for (const sel of NOISE_SELECTORS) {
    try { dom.querySelectorAll(sel).forEach(el => el.remove()); } catch { /* ignore */ }
  }

  // Prefer semantic content containers
  const candidates = ['article', 'main', '[role="main"]', '#content', '.content', '.post'];
  for (const sel of candidates) {
    try {
      const el = dom.querySelector(sel);
      const text = el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      if (text.length > 300) return text.slice(0, 8_000);
    } catch { /* ignore */ }
  }

  return (dom.body?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 8_000);
}

async function fetchAndCleanPage(url: string, signal?: AbortSignal): Promise<string> {
  try {
    const res = await withTimeout(
      (fetchSignal) => fetch(url, { headers: { 'User-Agent': 'SlimeAI/1.0' }, signal: fetchSignal }),
      FETCH_TIMEOUT_MS,
      signal,
    );
    if (!res.ok) return '';
    return extractReadableContent(await res.text());
  } catch (e) {
    if (signal?.aborted) throw e;
    return '';
  }
}

// ─── Provider adapters ────────────────────────────────────────────────────────

interface ProviderResult {
  results: SearchResult[];
}

type ProviderAdapter = (
  query: string,
  key: string,
  searchUrl: string | undefined,
  timeoutMs: number,
  signal?: AbortSignal,
) => Promise<ProviderResult>;

function normalizeResults(raw: unknown[]): SearchResult[] {
  return (raw as Record<string, unknown>[]).map(r => ({
    title:   String(r.title   ?? r.heading   ?? 'Untitled'),
    url:     String(r.url     ?? r.link      ?? ''),
    snippet: String(r.content ?? r.snippet   ?? r.text ?? '').slice(0, 400),
    content: r.content ? String(r.content) : undefined,
  }));
}

const adapters: Record<SearchProvider, ProviderAdapter> = {

  searxng: async (query, _key, searchUrl, ms, signal) => {
      if (!searchUrl) throw new Error('SEARXNG_URL_MISSING');
      const url = `${searchUrl}?q=${encodeURIComponent(query)}&format=json&engines=duckduckgo,brave,google`;
      const res = await withTimeout((s) => fetch(url, { signal: s }), ms, signal);
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    const data = await res.json() as { results?: unknown[] };
    return { results: normalizeResults((data.results ?? []).slice(0, 5)) };
  },

  custom: async (query, key, searchUrl, ms, signal) => {
      if (!searchUrl) throw new Error('SEARCH_URL_MISSING');
      const headers: HeadersInit = key ? { 'Authorization': `Bearer ${key}` } : {};
      const res = await withTimeout(
        (s) => fetch(`${searchUrl}?q=${encodeURIComponent(query)}&format=json`, { headers, signal: s }),
        ms,
        signal,
      );
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    const data = await res.json() as { results?: unknown[] };
    return { results: normalizeResults((data.results ?? []).slice(0, 5)) };
  },

  tavily: async (query, key, _url, ms, signal) => {
      const res = await withTimeout(
        (s) => fetch('https://api.tavily.com/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
          body: JSON.stringify({ query, maxResults: 5, searchDepth: 'basic', includeAnswer: false }),
          signal: s,
        }),
        ms,
        signal,
      );
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    const data = await res.json() as { results?: unknown[] };
    return { results: normalizeResults(data.results ?? []) };
  },

  brave: async (query, key, _url, ms, signal) => {
      const res = await withTimeout(
        (s) => fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=5`, {
          headers: { 'Accept': 'application/json', 'X-Subscription-Token': key },
          signal: s,
        }),
        ms,
        signal,
      );
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    const data = await res.json() as { web?: { results?: unknown[] } };
    return { results: normalizeResults(data.web?.results ?? []) };
  },

  serper: async (query, key, _url, ms, signal) => {
      const res = await withTimeout(
        (s) => fetch('https://google.serper.dev/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-API-KEY': key },
          body: JSON.stringify({ q: query, num: 5 }),
          signal: s,
        }),
        ms,
        signal,
      );
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    const data = await res.json() as { organic?: unknown[] };
    return { results: normalizeResults(data.organic ?? []) };
  },

  ddg: async (query, _key, _url, ms, signal) => {
      const encoded = encodeURIComponent(query);
      const res = await withTimeout(
        (s) => fetch(`https://api.duckduckgo.com/?q=${encoded}&format=json&no_html=1&skip_disambig=1`, { signal: s }),
        ms,
        signal,
      );
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    const data = await res.json() as {
      RelatedTopics?: Array<{ FirstURL?: string; Text?: string }>;
      AbstractText?: string;
      AbstractURL?: string;
      Heading?: string;
    };

    const results: SearchResult[] = [];

    for (const topic of (data.RelatedTopics ?? []).slice(0, 5)) {
      if (topic.FirstURL && topic.Text) {
        results.push({
          title:   topic.Text.split(' - ')[0]?.slice(0, 100) ?? topic.Text.slice(0, 100),
          url:     topic.FirstURL,
          snippet: topic.Text.slice(0, 300),
        });
      }
    }

    if (results.length === 0 && data.AbstractText) {
      results.push({
        title:   data.Heading ?? query,
        url:     data.AbstractURL ?? '',
        snippet: data.AbstractText.slice(0, 300),
        content: data.AbstractText,
      });
    }

    return { results };
  },
};

// ─── Core search ──────────────────────────────────────────────────────────────

async function runProvider(
  source: SearchProvider,
  query: string,
  key: string,
  searchUrl: string | undefined,
  timeoutMs = SEARCH_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<ProviderResult> {
  const adapter = adapters[source];
  if (!adapter) throw new Error(`UNKNOWN_PROVIDER: ${source}`);
  return adapter(query, key, searchUrl, timeoutMs, signal);
}

/**
 * webSearch — primary export.
 *
 * Tries the configured provider, then a simplified query, then DDG as emergency fallback.
 * Returns a typed discriminated union — use `isSearchSuccess()` to narrow.
 *
 * @param settings - Optional search provider settings from AppSettings. When provided,
 *   these override vault-based config resolution.
 */
export async function webSearch(
  query: string,
  options: { fetchFullContent?: boolean; settings?: SearchProviderSettings; signal?: AbortSignal } = {},
): Promise<SearchOutcome> {
  const signal = options.signal;
  const cleanQuery = sanitizeSearchQuery(query);
  if (!cleanQuery) {
    return { error: 'empty_query', errorCode: 'EMPTY', provider: 'none' };
  }

  const config = options.settings
    ? await getSearchConfigFromSettings(options.settings)
    : await getSearchConfig();
  let result: ProviderResult | null = null;
  let lastError = 'no_results';

  // Attempt 1 — primary provider, full timeout
  try {
      result = await runProvider(config.source, cleanQuery, config.key, config.searchUrl, SEARCH_TIMEOUT_MS, signal);
    } catch (e) {
      if (signal?.aborted) throw e;
      lastError = e instanceof Error ? e.message : String(e);
    }

  // Attempt 2 — simplified query on same provider (only if complex query and no results)
  if (!result?.results.length && cleanQuery.split(' ').length > 4) {
    const simple = simplifyQuery(cleanQuery);
    if (simple !== cleanQuery) {
      try {
              result = await runProvider(config.source, simple, config.key, config.searchUrl, 8_000, signal);
              lastError = 'no_results'; // reset — simplified worked
            } catch (e) {
              if (signal?.aborted) throw e;
              lastError = e instanceof Error ? e.message : String(e);
            }
    }
  }

  // Attempt 3 — DDG free fallback
  if (!result?.results.length && config.source !== 'ddg') {
    try {
          result = await runProvider('ddg', cleanQuery, '', undefined, 10_000, signal);
        } catch (e) {
          if (signal?.aborted) throw e;
          /* keep lastError */
        }
  }

  if (!result?.results.length) {
    return {
      error: lastError,
      errorCode: lastError.startsWith('TIMEOUT') ? 'TIMEOUT' : 'SEARCH_FAILED',
      provider: config.source,
    };
  }

  // Optionally enrich with full page content
  if (options.fetchFullContent) {
    await Promise.allSettled(
      result.results.slice(0, 3).map(async r => {
        if (!r.content && r.url) {
          r.content = await fetchAndCleanPage(r.url, signal);
        }
      }),
    );
  }

  if (signal?.aborted) throw signal.reason;
  return { results: result.results, provider: config.source, query: cleanQuery };
}

// ─── Search + Summarize  ──────────────────────────────────────────────────────

export interface SummarizeOptions {
  /** The provider key already selected in the app (e.g. 'ollama', 'openai', 'gemini') */
  provider: string;
  /** The model name already selected in the app */
  model: string;
  /** API keys map from app state */
  apiKeys: Record<string, string>;
  /** Optional: pre-fetched full page content */
  fetchFullContent?: boolean;
}

/**
 * searchAndSummarize — convenience wrapper used by ChatPanel / tool executor.
 *
 * Runs webSearch then asks the ALREADY SELECTED model to synthesise an answer.
 * Delegates to callProvider() from providers.ts — no Ollama hard-coding.
 */
export async function searchAndSummarize(
  query: string,
  opts: SummarizeOptions,
  callProvider: (
    provider: string,
    model: string,
    prompt: string,
    apiKeys: Record<string, string>,
  ) => Promise<string>,
): Promise<string> {
  const outcome = await webSearch(query, { fetchFullContent: opts.fetchFullContent });

  if (!isSearchSuccess(outcome)) {
    return `⚠️ Search failed (${outcome.errorCode ?? outcome.error}). Try rephrasing your query.`;
  }

  if (outcome.results.length === 0) {
    return `No results found for: "${query}"`;
  }

  const context = outcome.results
    .map((r, i) => `[${i + 1}] ${r.title}\n${r.url}\n${r.snippet}${r.content ? `\n\n${r.content.slice(0, 1_200)}` : ''}`)
    .join('\n\n---\n\n');

  const prompt = [
    `You are a helpful research assistant. Use ONLY the search results below to answer the user's query.`,
    `Cite sources by their number, e.g. [1], [2].`,
    `If the results don't contain enough information, say so clearly.\n`,
    `Search Results:\n${context}`,
    `\nUser Query: ${query}`,
    `\nAnswer:`,
  ].join('\n');

  return callProvider(opts.provider, opts.model, prompt, opts.apiKeys);
}
