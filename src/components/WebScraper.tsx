import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import {
  Search,
  Loader2,
  Globe,
  Download,
  FileText,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Bug,
  Zap,
  CheckCircle2,
  ArrowRight,
  Brain,
  Sparkles,
  AlertCircle,
  Layers,
  MessageSquare,
  Send,
  Copy,
  Code2,
  Package,
  Terminal,
  Play,
  Check,
  Square,
  X,
  BookOpen,
  Database,
  Lock,
} from "lucide-react";
import { useAppContext } from "../store/AppContext";
import { useSettings } from "../store/SettingsContext";
import { useRag } from "../store/RagContext";
import { sanitizeForLLM, wrapScrapedContent } from "../api/sanitization";

// CORS proxy helpers for WebScraper
const CORS_PROXIES = [
  (url: string) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
  (url: string) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url: string) => `https://corsproxy.org/?${encodeURIComponent(url)}`,
];

async function fetchWithCorsProxy(url: string, options: RequestInit = {}): Promise<Response> {
  // Try direct first
  try {
    const res = await fetch(url, options);
    if (res.ok) return res;
  } catch {}

  // Try proxies
  for (const proxyFn of CORS_PROXIES) {
    try {
      const res = await fetch(proxyFn(url), options);
      if (res.ok) return res;
    } catch {}
  }

  throw new Error('All fetch attempts failed');
}
import { saveScrapedPagesToVault, loadScrapedPagesFromVault, WebScrapedPage, isVaultConnected } from "../api/vault";
import { isPublicHttpUrl } from "../api/web/ssrfGuard";
import { resolveDdgRedirect } from "../api/web/ddgRedirect";
import { createContentCache } from "../api/search/contentCache";
import type { ContentCache } from "../api/search/contentCache";

const PROVIDER_CONFIG_STORAGE_KEY = 'slime_ai_provider_config';

function loadProviderConfig(): ProviderOverrides {
  try {
    const raw = localStorage.getItem(PROVIDER_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ProviderOverrides>;
      return {
        searchEndpoint: parsed.searchEndpoint || '',
        scrapeEndpoint: parsed.scrapeEndpoint || '',
        maxResults: parsed.maxResults || 10,
      };
    }
  } catch {
    // Ignore parse errors
  }
  return { searchEndpoint: '', scrapeEndpoint: '', maxResults: 10 };
}

function saveProviderConfig(config: ProviderOverrides): void {
  try {
    localStorage.setItem(PROVIDER_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}

/* ── Types ── */
interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

/** Default endpoint templates for each search provider */
const SEARCH_ENDPOINT_TEMPLATES: Record<string, string> = {
  ddg: 'https://html.duckduckgo.com/html/?q={query}',
  jina: 'https://s.jina.ai/{query}',
  firecrawl: '{baseUrl}/v1/search',
  crawl4ai: 'http://localhost:11235/search',
  tavily: 'https://api.tavily.com/search',
  brave: 'https://api.search.brave.com/res/v1/web/search?q={query}&count={maxResults}',
  serper: 'https://google.serper.dev/search',
  searxng: '{baseUrl}/search?q={query}&format=json',
  custom: '{baseUrl}?q={query}&format=json',
};

/** Default endpoint templates for each scrape provider */
const SCRAPE_ENDPOINT_TEMPLATES: Record<string, string> = {
  jina: 'https://r.jina.ai/read/{url}',
  firecrawl: '{baseUrl}/v1/scrape',
  crawl4ai: '{baseUrl}/scrape',
};

/** Local provider config overrides used in the scraper page */
interface ProviderOverrides {
  searchEndpoint: string;
  scrapeEndpoint: string;
  maxResults: number;
}

export interface ScrapedPage {
  title: string;
  url: string;
  snippet: string;
  content: string;
  scrapedAt: string;
}

interface Chunk {
  id: string;
  source: string;
  index: number;
  text: string;
}

interface RetrievalResult {
  chunk: Chunk;
  score: number;
}

/* ── Constants: Scripts ── */
const SCRAPER_SCRIPT = `"""
Web Scraper Tool
===============
Searches the web for a query, scrapes page content,
and saves everything as structured Markdown files.

Usage:
    python web_scraper.py

Requirements:
    pip install requests beautifulsoup4 duckduckgo-search
"""

import os
import re
import time
import hashlib
import json
import requests
from bs4 import BeautifulSoup
from datetime import datetime

# ─── Configuration ───────────────────────────────────────────────
OUTPUT_DIR      = "scraped_data"
MAX_RESULTS     = 10
SCRAPE_TIMEOUT  = 15
SEARCH_DELAY    = 1.5          # seconds between page scrapes
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0.0.0 Safari/537.36"
)


def ensure_output_dir() -> str:
    """Create output directory if it doesn't exist."""
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    return OUTPUT_DIR


# ─── Web Search ──────────────────────────────────────────────────

def search_duckduckgo(query: str, max_results: int = MAX_RESULTS) -> list[dict]:
    """Search DuckDuckGo HTML and return a list of {'title', 'url', 'snippet'} dicts."""
    try:
        from duckduckgo_search import DDGS
        with DDGS() as ddgs:
            results = list(ddgs.text(query, max_results=max_results))
        return [
            {
                "title":   r.get("title", ""),
                "url":     r.get("href", r.get("link", "")),
                "snippet": r.get("body", ""),
            }
            for r in results
        ]
    except ImportError:
        print("⚠ duckduckgo-search not installed, falling back to HTML scrape…")

    headers = {"User-Agent": USER_AGENT}
    url = f"https://html.duckduckgo.com/html/?q={requests.utils.quote(query)}"
    resp = requests.get(url, headers=headers, timeout=SCRAPE_TIMEOUT)
    soup = BeautifulSoup(resp.text, "html.parser")

    results = []
    for block in soup.select(".result"):
        a = block.select_one(".result__a")
        snip = block.select_one(".result__snippet")
        if not a:
            continue
        results.append({
            "title":   a.get_text(strip=True),
            "url":     a.get("href", ""),
            "snippet": snip.get_text(strip=True) if snip else "",
        })
        if len(results) >= max_results:
            break
    return results


# ─── Page Scraping ────────────────────��──────────────────────────

def scrape_page(url: str) -> dict | None:
    """Fetch a single URL and extract clean text content."""
    headers = {"User-Agent": USER_AGENT}
    try:
        resp = requests.get(url, headers=headers, timeout=SCRAPE_TIMEOUT)
        resp.raise_for_status()
    except requests.RequestException as exc:
        print(f"  ✗ Failed to fetch {url}: {exc}")
        return None

    soup = BeautifulSoup(resp.text, "html.parser")

    for tag in soup(["script", "style", "nav", "footer", "header",
                      "aside", "iframe", "noscript"]):
        tag.decompose()

    title_tag = soup.find("title")
    title = title_tag.get_text(strip=True) if title_tag else "No Title"

    body = soup.find("main") or soup.find("article") or soup.find("body") or soup
    text = body.get_text(separator="\n", strip=True)

    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    text = "\n".join(lines)

    return {
        "title":      title,
        "content":    text,
        "url":        url,
        "scraped_at": datetime.now().isoformat(timespec="seconds"),
    }


# ─── Markdown Export ─────────────────────────────────────────────

def save_as_markdown(pages: list[dict], query: str, out_dir: str) -> str:
    """Write all scraped pages into a single .md file."""
    ts   = datetime.now().strftime("%Y%m%d_%H%M%S")
    safe = re.sub(r"[^A-Za-z0-9_-]+", "_", query).strip("_")
    fname = f"{safe}_{ts}.md"
    fpath = os.path.join(out_dir, fname)

    with open(fpath, "w", encoding="utf-8") as fh:
        fh.write(f"# Search: \"{query}\"\n\n")
        fh.write(f"- **Date:** {datetime.now():%Y-%m-%d %H:%M:%S}\n")
        fh.write(f"- **Pages scraped:** {len(pages)}\n\n---\n\n")

        for i, p in enumerate(pages, 1):
            fh.write(f"## {i}. {p['title']}\n\n")
            fh.write(f"**URL:** <{p['url']}>\n\n")
            fh.write(f"**Scraped at:** {p.get('scraped_at', 'N/A')}\n\n")
            fh.write(f"### Content\n\n{p['content']}\n\n---\n\n")

    return fpath


# ─── Main ────────────────────────────────────────────────────────

def main():
    print("=" * 60)
    print("  🕷  Web Scraper — search · scrape · save as Markdown")
    print("=" * 60)

    query = input("\n🔍 Enter search query: ").strip()
    if not query:
        print("No query provided – exiting.")
        return

    out_dir = ensure_output_dir()

    print(f"\n🔎 Searching for \"{query}\" …")
    hits = search_duckduckgo(query, MAX_RESULTS)

    if not hits:
        print("❌ No results found.")
        return

    print(f"   Found {len(hits)} results.\n")

    scraped: list[dict] = []
    for idx, hit in enumerate(hits, 1):
        print(f"  [{idx}/{len(hits)}] Scraping: {hit['title'][:70]}…")
        page = scrape_page(hit["url"])
        if page:
            page["snippet"] = hit.get("snippet", "")
            scraped.append(page)
        time.sleep(SEARCH_DELAY)

    if not scraped:
        print("\n❌ Could not scrape any pages.")
        return

    path = save_as_markdown(scraped, query, out_dir)
    print(f"\n{'='*60}")
    print(f"  ✅ Done! {len(scraped)} pages scraped.")
    print(f"  📄 Saved to: {path}")
    print(f"{'='*60}")


if __name__ == "__main__":
    main()
`;

const RAG_SCRIPT = `"""
RAG System (Retrieval-Augmented Generation)
============================================
Reads .md files produced by web_scraper.py, chunks them,
builds a TF-IDF index, and answers questions via retrieval.

Usage:
    python rag_system.py
    USE_LLM=true python rag_system.py   # with GPT answers

Requirements:
    pip install numpy openai
"""

import os
import re
import glob
import hashlib
import numpy as np
from typing import List, Dict, Tuple
from datetime import datetime

DATA_DIR        = "scraped_data"
CHUNK_SIZE      = 500
CHUNK_OVERLAP   = 50
TOP_K           = 5


def load_markdown_files(directory: str) -> List[Dict]:
    pattern = os.path.join(directory, "*.md")
    paths   = sorted(glob.glob(pattern))
    docs = []
    for p in paths:
        with open(p, "r", encoding="utf-8") as fh:
            docs.append({
                "filename": os.path.basename(p),
                "filepath": p,
                "content":  fh.read(),
            })
    print(f"📂 Loaded {len(docs)} file(s) from '{directory}'")
    return docs


def chunk_text(text: str, size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> List[str]:
    chunks, start = [], 0
    while start < len(text):
        end   = start + size
        chunk = text[start:end]
        if end < len(text):
            bp = max(chunk.rfind("."), chunk.rfind("\n"))
            if bp > start + size // 2:
                chunk = text[start : bp + 1]
                end   = bp + 1
        if chunk.strip():
            chunks.append(chunk.strip())
        start = end - overlap
    return chunks


def build_chunks(docs: List[Dict]) -> List[Dict]:
    all_chunks: List[Dict] = []
    for doc in docs:
        for i, txt in enumerate(chunk_text(doc["content"])):
            all_chunks.append({
                "id":         hashlib.md5(f"{doc['filename']}_{i}".encode()).hexdigest()[:12],
                "source":     doc["filename"],
                "chunk_idx":  i,
                "text":       txt,
            })
    print(f"✂️  {len(all_chunks)} chunks from {len(docs)} documents")
    return all_chunks


class TfidfRetriever:
    def __init__(self):
        self.chunks: List[Dict] = []
        self.vocab: Dict[str, int] = {}
        self.idf: Dict[str, float] = {}
        self.matrix = None

    @staticmethod
    def _tok(text: str) -> List[str]:
        return re.findall(r"\b[a-zA-Z0-9]{3,}\b", text.lower())

    @staticmethod
    def _tf(tokens: List[str]) -> Dict[str, float]:
        n = len(tokens) or 1
        freq: Dict[str, float] = {}
        for t in tokens:
            freq[t] = freq.get(t, 0) + 1
        return {k: v / n for k, v in freq.items()}

    def fit(self, chunks: List[Dict]):
        self.chunks = chunks
        N = len(chunks)
        df: Dict[str, int] = {}
        for ch in chunks:
            for t in set(self._tok(ch["text"])):
                df[t] = df.get(t, 0) + 1
                if t not in self.vocab:
                    self.vocab[t] = len(self.vocab)
        return [(self.chunks[i], float(sims[i])) for i in top_idx if sims[i] > 0]


def generate_with_openai(query: str, context: str) -> str:
    try:
        import openai
        client = openai.OpenAI()
        resp   = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=[
                {"role": "system", "content": "Answer using ONLY the provided context."},
                {"role": "user", "content": f"Context:\n{context}\n\nQuestion: {query}"},
            ],
            max_tokens=600,
            temperature=0.3,
        )
        return resp.choices[0].message.content
    except Exception as exc:
        return f"[LLM error] {exc}"


def extractive_answer(results: List[Tuple[Dict, float]]) -> str:
    if not results:
        return "No relevant information found."
    parts = [f"Found {len(results)} relevant passage(s):\n"]
    for ch, score in results[:3]:
        parts.append(f"📄 **{ch['source']}** (score {score:.3f}):")
        parts.append(f"   {ch['text'][:300]}{'…' if len(ch['text'])>300 else ''}")
        parts.append("")
    return "\n".join(parts)


def main():
    print("=" * 60)
    print("  🤖 RAG System — Retrieval-Augmented Generation")
    print("=" * 60)

    if not os.path.isdir(DATA_DIR):
        print(f"\n❌ '{DATA_DIR}/' not found. Run web_scraper.py first.")
        return

    docs    = load_markdown_files(DATA_DIR)
    if not docs:
        print("No .md files found.")
        return

    chunks  = build_chunks(docs)
    retriever = TfidfRetriever()
    retriever.fit(chunks)

    use_llm = os.getenv("USE_LLM", "false").lower() == "true"

    print("\n" + "=" * 60)
    print("  💬 Ask a question  (type 'quit' to exit)")
    print("=" * 60 + "\n")

    while True:
        q = input("❓ Query: ").strip()
        if q.lower() in ("quit", "exit", "q"):
            print("👋 Bye!"); break
        if not q:
            continue
        results = retriever.retrieve(q)
        if not results:
            print("No relevant chunks found.\n"); continue

        print(f"\n📊 Top {len(results)} chunks:\n")
        for i, (ch, sc) in enumerate(results, 1):
            print(f"  [{i}] score={sc:.4f}  source={ch['source']}")
            print(f"      {ch['text'][:120]}…\n")

        if use_llm:
            ctx    = "\n---\n".join(c["text"] for c, _ in results)
            answer = generate_with_openai(q, ctx)
            print(f"🤖 Answer:\n{answer}\n")
        else:
            print(f"📝 {extractive_answer(results)}")

        print("-" * 60 + "\n")


if __name__ == "__main__":
    main()
`;

/* ── Generic search via custom endpoint ── */
/**
 * Sends a query to a custom endpoint URL (with {query} placeholder)
 * and tries to parse results from JSON or HTML responses.
 * Falls through to DuckDuckGo if the custom endpoint fails.
 */
async function searchWithCustomEndpoint(
  endpointTemplate: string,
  query: string,
  maxResults: number,
  apiKey?: string,
): Promise<SearchResult[]> {
  const url = resolveEndpoint(endpointTemplate, { query, maxResults });
  const headers: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  };
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetchWithCorsProxy(url, { headers });
  if (!response.ok) throw new Error(`Custom search failed: ${response.status}`);

  const contentType = response.headers.get('content-type') || '';
  const text = await response.text();

  // Try JSON parsing first
  if (contentType.includes('json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
    try {
      const data = JSON.parse(text);
      // Try common JSON result shapes
      const items: unknown[] =
        data.results ?? data.data ?? data.items ?? data.organic ?? data.web?.results ?? data.entries ?? [];
      if (Array.isArray(items) && items.length > 0) {
        return items.slice(0, maxResults).map((item: any) => ({
          title: String(item.title ?? item.name ?? item.heading ?? 'Untitled'),
          url: String(item.url ?? item.link ?? item.href ?? ''),
          snippet: String(item.snippet ?? item.description ?? item.content ?? item.text ?? '').slice(0, 400),
        }));
      }
    } catch { /* not valid JSON — fall through to HTML parse */ }
  }

  // HTML fallback: try to find links
  const results: SearchResult[] = [];
  const linkRegex = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([^<]+)<\/a>/g;
  let match;
  while ((match = linkRegex.exec(text)) !== null && results.length < maxResults) {
    const url = match[1];
    const title = match[2].replace(/<[^>]+>/g, '').trim();
    if (url && title && !url.includes(window.location.hostname)) {
      results.push({ url, title, snippet: '' });
    }
  }
  if (results.length > 0) return results;

  throw new Error('Could not parse any results from the custom endpoint response');
}

/* ── Real Web Search via DuckDuckGo HTML ── */
async function searchDuckDuckGo(query: string, maxResults = 10): Promise<SearchResult[]> {
  const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const response = await fetchWithCorsProxy(url, {
    headers: { "User-Agent": USER_AGENT },
  });
  
  if (!response.ok) {
    throw new Error(`Search failed: ${response.status}`);
  }
  
  const html = await response.text();
  
  // Parse results from HTML
  const results: SearchResult[] = [];
  const resultRegex = /<a[^>]+class="result__a"[^>]+href="([^"]*)"[^>]*>([^<]*)<\/a>[\s\S]*?class="result__snippet"[^>]*>([\s\S]*?)<\/div>/g;
  
  let match;
  while ((match = resultRegex.exec(html)) !== null && results.length < maxResults) {
    const href = match[1];
    // Resolve DDG's /l/?uddg= redirect so the user sees the
    // destination URL, not the redirector. Falls through to the
    // legacy split-on-equals heuristic for inline-`uddg=` forms
    // that don't match the canonical /l/?uddg= path.
    const cleanUrl = resolveDdgRedirect(href);
    if (cleanUrl && cleanUrl.startsWith('http')) {
      results.push({
        title: match[2].replace(/<[^>]+>/g, '').trim(),
        url: cleanUrl,
        snippet: match[3].replace(/<[^>]+>/g, '').trim(),
      });
    }
  }
  
  // Fallback: simpler parsing if regex fails
  if (results.length === 0) {
    const linkRegex = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([^<]+)<\/a>/g;
    while ((match = linkRegex.exec(html)) !== null && results.length < maxResults) {
      const url = match[1];
      const title = match[2].replace(/<[^>]+>/g, '').trim();
      if (url && title && !url.includes('duckduckgo') && !url.includes('yahoo')) {
        results.push({ url, title, snippet: `Result from ${new URL(url).hostname}` });
      }
    }
  }
  
  return results;
}

/* ── Real Web Search via Jina AI Search ── */
async function searchJina(query: string, maxResults = 10, apiKey?: string): Promise<SearchResult[]> {
  const url = `https://s.jina.ai/${encodeURIComponent(query)}`;
  const headers: Record<string, string> = {
    "Accept": "application/json"
  };
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }
  const response = await fetchWithCorsProxy(url, { headers });
  
  if (!response.ok) {
    throw new Error(`Jina Search failed: ${response.status}`);
  }
  
  const data = await response.json();
  if (data.code !== 200 || !data.data) {
    throw new Error('Invalid response from Jina Search');
  }
  
  return data.data.slice(0, maxResults).map((item: any) => ({
    title: item.title || 'Untitled',
    url: item.url,
    snippet: item.content ? (item.content.slice(0, 200) + (item.content.length > 200 ? '...' : '')) : `Result from ${new URL(item.url).hostname}`,
  }));
}

/* ── Real Web Search via Firecrawl Search ── */
async function searchFirecrawl(
  query: string,
  apiKey: string,
  apiUrl = "https://api.firecrawl.dev",
  maxResults = 10
): Promise<SearchResult[]> {
  const searchUrl = `${apiUrl.replace(/\/$/, '')}/v1/search`;

  const response = await fetchWithCorsProxy(searchUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      query,
      limit: maxResults
    })
  });

  if (!response.ok) {
    throw new Error(`Firecrawl Search failed: ${response.status}`);
  }

  const data = await response.json();
  if (!data.success || !data.data) {
    throw new Error(data.error || 'Failed to search with Firecrawl');
  }

  return data.data.map((item: any) => ({
    title: item.title || 'Untitled',
    url: item.url,
    snippet: item.snippet || item.description || `Result from ${new URL(item.url).hostname}`,
  }));
}

/* ── Real Page Scraping via Crawl4AI API ── */
export async function scrapePageWithCrawl4AI(
  url: string,
  signal?: AbortSignal,
  apiUrl = "http://localhost:11235",
  apiToken?: string
): Promise<{ title: string; content: string }> {
  if (signal?.aborted) {
    throw new Error('Scrape cancelled');
  }

  const controller = new AbortController();
  let onAbort: (() => void) | null = null;
  if (signal) {
    const listener = () => controller.abort();
    onAbort = listener;
    signal.addEventListener('abort', listener, { once: true });
  }

  try {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiToken) {
    headers['X-API-Token'] = apiToken;
  }

  const baseUrl = apiUrl.replace(/\/$/, '');
  const response = await fetch(`${baseUrl}/scrape`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ urls: [url], delay: 0.5 }),
    signal: controller.signal,
  });

  if (!response.ok) {
    throw new Error(`Crawl4AI API failed: ${response.status}`);
  }

  const data = await response.json();
  
  if (!data.results || data.results.length === 0) {
    throw new Error('No results from Crawl4AI');
  }

  const result = data.results[0];
  
  if (!result.success) {
    throw new Error(result.error || 'Failed to scrape');
  }

  // Use fit_markdown for better content extraction
  const content = result.fit_markdown || result.content || '';
  
  return {
    title: result.title || 'Untitled',
    content: content.slice(0, 50000), // Limit content size
  };
  } finally {
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
  }
}

/* ── Real Page Scraping via Firecrawl API ── */
async function scrapePageWithFirecrawl(
  url: string,
  apiKey: string,
  apiUrl = "https://api.firecrawl.dev",
  signal?: AbortSignal
): Promise<{ title: string; content: string }> {
  const cleanUrl = url.startsWith('http') ? url : `https://${url}`;
  // SSRF guard: reject URLs that target private/reserved networks
  // (e.g. http://localhost:11434 for Ollama, http://192.168.1.1 for
  // the router). See `src/api/web/ssrfGuard.ts`.
  if (!isPublicHttpUrl(cleanUrl)) {
    throw new Error(`Blocked URL: ${cleanUrl} is a private/reserved address`);
  }
  const scrapeUrl = `${apiUrl.replace(/\/$/, '')}/v1/scrape`;

  const response = await fetchWithCorsProxy(scrapeUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      url: cleanUrl,
      formats: ["markdown"]
    }),
    signal
  });

  if (!response.ok) {
    throw new Error(`Firecrawl API failed: ${response.status}`);
  }

  const data = await response.json();
  if (!data.success || !data.data) {
    throw new Error(data.error || 'Failed to scrape with Firecrawl');
  }

  return {
    title: data.data.metadata?.title || 'Untitled',
    content: data.data.markdown || data.data.content || '',
  };
}

/* ── Real Page Scraping via Jina AI Reader (Fallback) ── */
async function scrapePageWithJina(url: string, signal?: AbortSignal, apiKey?: string): Promise<{ title: string; content: string }> {
  const cleanUrl = url.startsWith('http') ? url : `https://${url}`;
  // SSRF guard (see `src/api/web/ssrfGuard.ts`).
  if (!isPublicHttpUrl(cleanUrl)) {
    throw new Error(`Blocked URL: ${cleanUrl} is a private/reserved address`);
  }
  const readerUrl = `https://r.jina.ai/read/${encodeURIComponent(cleanUrl)}`;

  const headers: Record<string, string> = {};
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }
  const response = await fetchWithCorsProxy(readerUrl, { headers, signal });
  
  if (!response.ok) {
    throw new Error(`Failed to fetch: ${response.status}`);
  }
  
  const text = await response.text();
  
  // Jina returns markdown with title at the top
  const lines = text.split('\n');
  let title = 'Untitled';
  let content = text;
  
  // Extract title from first heading or first line
  for (const line of lines) {
    if (line.startsWith('# ')) {
      title = line.slice(2).trim();
      break;
    }
  }
  
  // Clean up the content
  content = lines
    .filter(line => line.length > 0)
    .join('\n')
    .slice(0, 50000); // Limit content size
  
  return { title, content };
}

/* ── Generic page scraper via custom endpoint ── */
/**
 * Scrapes a page using a custom endpoint template (with {url} placeholder).
 * Tries JSON response first, then falls back to plain text extraction.
 */
async function scrapeWithCustomEndpoint(
  endpointTemplate: string,
  url: string,
  signal?: AbortSignal,
  apiKey?: string,
): Promise<{ title: string; content: string }> {
  const endpointUrl = resolveEndpoint(endpointTemplate, { url });
  const headers: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
  };
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetchWithCorsProxy(endpointUrl, { headers, signal });
  if (!response.ok) throw new Error(`Custom scrape failed: ${response.status}`);

  const contentType = response.headers.get('content-type') || '';
  const text = await response.text();

  // Try JSON
  if (contentType.includes('json') || text.trim().startsWith('{')) {
    try {
      const data = JSON.parse(text);
      const result = data.data ?? data.result ?? data;
      const title = result?.title ?? result?.metadata?.title ?? 'Untitled';
      const content = result?.markdown ?? result?.content ?? result?.text ?? text;
      return { title: String(title).slice(0, 200), content: String(content).slice(0, 50000) };
    } catch { /* fall through */ }
  }

  // Plain text / markdown — try to extract a title from the first heading
  const lines = text.split('\n');
  let title = 'Untitled';
  for (const line of lines) {
    if (line.startsWith('# ')) {
      title = line.slice(2).trim();
      break;
    }
    if (line.startsWith('<title>')) {
      title = line.replace('<title>', '').replace('</title>', '').trim();
      break;
    }
  }
  const content = lines.filter(l => l.trim()).join('\n').slice(0, 50000);
  return { title, content };
}

/* ── Endpoint template resolver ───────────────────────────────────────────── */
/**
 * Replaces placeholders in an endpoint template with actual values.
 * Supported placeholders: {query}, {url}, {baseUrl}, {maxResults}, {apiKey}
 * Only query-like values are encoded; baseUrl is preserved as-is.
 */
function resolveEndpoint(template: string, params: Record<string, string | number>): string {
  let result = template;
  for (const [key, value] of Object.entries(params)) {
    const encoded = key === 'baseUrl'
      ? String(value)
      : encodeURIComponent(String(value));
    result = result.replace(new RegExp(`\\{${key}\\}`, 'g'), encoded);
  }
  return result;
}

/* ── Content cache (QW #6 from FUTURE.md) ────────────────────────────────── */
// Singleton shared across all WebScraper instances on the page. The
// factory returns an IndexedDB-backed cache in real browsers and an
// in-memory cache in node test runs. The cache is keyed by URL and
// stores the JSON-serialized `{ title, content }` result so repeat
// scrapes of the same source across a research session are free.
let _scrapeCache: ContentCache | null = null;
function getScrapeCache(): ContentCache {
  if (!_scrapeCache) {
    _scrapeCache = createContentCache('indexeddb');
  }
  return _scrapeCache;
}

/* ── Unified Scrape Function with Fallback ── */
export async function scrapePage(
  url: string,
  signal?: AbortSignal,
  scrapeMethod: 'jina' | 'crawl4ai' | 'firecrawl' = 'jina',
  firecrawlApiKey = '',
  firecrawlApiUrl = 'https://api.firecrawl.dev',
  jinaApiKey?: string,
  crawl4aiUrl = 'http://localhost:11235',
  customScrapeEndpoint?: string, // custom endpoint template from provider config
  crawl4aiApiKey = '',
): Promise<{ title: string; content: string }> {
  if (signal?.aborted) {
    throw new Error('Scrape cancelled');
  }

  // QW #6: check the content cache first. The cache is
  // method-agnostic — the LLM cares about the parsed result, not
  // which backend produced it. A user who wants a fresh fetch can
  // call the cache's `clear()` (exposed via the settings panel).
  const cache = getScrapeCache();
  const cached = await cache.get(url);
  if (cached) {
    if (signal?.aborted) {
      throw new Error('Scrape cancelled');
    }
    try {
      const parsed = JSON.parse(cached.body) as { title: string; content: string };
      if (parsed && typeof parsed.title === 'string' && typeof parsed.content === 'string') {
        return parsed;
      }
    } catch (err) {
      console.warn('[WebScraper] Cached body was not valid JSON, refetching:', err);
    }
  }

  let result: { title: string; content: string };

  // If a custom scrape endpoint is provided, use the generic scraper
  if (customScrapeEndpoint) {
    const apiKey = scrapeMethod === 'firecrawl' ? firecrawlApiKey
      : scrapeMethod === 'jina' ? jinaApiKey
      : undefined;
    result = await scrapeWithCustomEndpoint(customScrapeEndpoint, url, signal, apiKey);
  } else if (scrapeMethod === 'firecrawl') {
    if (!firecrawlApiKey) {
      throw new Error('Firecrawl API Key is missing. Please configure it in settings.');
    }
    result = await scrapePageWithFirecrawl(url, firecrawlApiKey, firecrawlApiUrl, signal);
  } else if (scrapeMethod === 'crawl4ai') {
    try {
      result = await scrapePageWithCrawl4AI(url, signal, crawl4aiUrl, crawl4aiApiKey);
    } catch (crawl4aiError) {
      console.warn('Crawl4AI failed, falling back to Jina:', crawl4aiError);
      // Fall through to Jina fallback
      result = await scrapePageWithJina(url, signal, jinaApiKey);
    }
  } else {
    // Default to Jina
    result = await scrapePageWithJina(url, signal, jinaApiKey);
  }

  // Sanitize content against prompt injection before caching/returning
  result = {
    ...result,
    content: sanitizeForLLM(result.content),
  };

  // Store the successful result. We `await` so a slow IDB put
  // doesn't leak into the next call's cache.get.
  await cache.set(url, JSON.stringify(result), 'application/json');
  return result;
}

/* ── TF-IDF Implementation ── */
function tokenize(text: string): string[] {
  if (!text || typeof text !== 'string') return [];
  return (text.toLowerCase().match(/\b[a-z0-9]{3,}\b/g) || []);
}

function chunkText(text: string, size = 400, overlap = 60): string[] {
  if (!text || typeof text !== 'string') return [];
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = start + size;
    let chunk = text.slice(start, end);
    if (end < text.length) {
      const bp = Math.max(chunk.lastIndexOf("."), chunk.lastIndexOf("\n"));
      if (bp > start + size * 0.4) {
        chunk = text.slice(start, bp + 1);
        end = bp + 1;
      }
    }
    if (chunk.trim()) chunks.push(chunk.trim());
    start = end - overlap;
  }
  return chunks;
}

function buildChunks(pages: ScrapedPage[]): Chunk[] {
  const allChunks: Chunk[] = [];
  if (!pages || !Array.isArray(pages)) return [];
  for (const page of pages) {
    if (!page) continue;
    const title = page.title || 'Untitled';
    const content = page.content || '';
    const textChunks = chunkText(content);
    textChunks.forEach((txt, i) => {
      allChunks.push({
        id: `${title.slice(0, 20)}_${i}`,
        source: title,
        index: i,
        text: txt,
      });
    });
  }
  return allChunks;
}

function computeTFIDF(chunks: Chunk[]): { retrieve: (query: string, topK?: number) => RetrievalResult[] } {
  const N = chunks.length;
  if (N === 0) return { retrieve: () => [] };

  const chunkTokens = chunks.map((c) => tokenize(c.text));

  const vocab = new Map<string, number>();
  const df = new Map<string, number>();
  let vocabIdx = 0;

  for (const tokens of chunkTokens) {
    const unique = new Set(tokens);
    for (const t of unique) {
      df.set(t, (df.get(t) || 0) + 1);
      if (!vocab.has(t)) {
        vocab.set(t, vocabIdx++);
      }
    }
  }

  const idf = new Map<string, number>();
  for (const [term, freq] of df) {
    idf.set(term, Math.log(N / (freq + 1)) + 1);
  }

  const V = vocab.size;
  const vectors: Float64Array[] = [];
  for (const tokens of chunkTokens) {
    const vec = new Float64Array(V);
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
    const total = tokens.length || 1;
    for (const [t, count] of tf) {
      const idx = vocab.get(t);
      if (idx !== undefined) {
        vec[idx] = (count / total) * (idf.get(t) || 1);
      }
    }
    vectors.push(vec);
  }

  const norms = vectors.map((v) => {
    let s = 0;
    for (let i = 0; i < v.length; i++) s += v[i] * v[i];
    return Math.sqrt(s) || 1;
  });

  function retrieve(query: string, topK = 5): RetrievalResult[] {
    const qTokens = tokenize(query);
    const qVec = new Float64Array(V);
    const qTf = new Map<string, number>();
    for (const t of qTokens) qTf.set(t, (qTf.get(t) || 0) + 1);
    const qTotal = qTokens.length || 1;
    for (const [t, count] of qTf) {
      const idx = vocab.get(t);
      if (idx !== undefined) {
        qVec[idx] = (count / qTotal) * (idf.get(t) || 1);
      }
    }
    let qNorm = 0;
    for (let i = 0; i < qVec.length; i++) qNorm += qVec[i] * qVec[i];
    qNorm = Math.sqrt(qNorm) || 1;

    const scores: { idx: number; score: number }[] = [];
    for (let i = 0; i < N; i++) {
      let dot = 0;
      for (let j = 0; j < V; j++) dot += qVec[j] * vectors[i][j];
      const sim = dot / (qNorm * norms[i]);
      if (sim > 0.01) scores.push({ idx: i, score: sim });
    }

    scores.sort((a, b) => b.score - a.score);
    return scores.slice(0, topK).map((s) => ({
      chunk: chunks[s.idx],
      score: s.score,
    }));
  }

  return { retrieve };
}

/* ── Initial sample data ── */
const SAMPLE_DOCS: ScrapedPage[] = [
  {
    title: "Introduction to Machine Learning",
    url: "https://example.com/ml-intro",
    snippet: "An overview of machine learning concepts",
    scrapedAt: new Date().toISOString(),
    content: [
      "# Introduction to Machine Learning\n",
      "Machine learning is a subset of artificial intelligence that enables systems to learn and improve from experience without being explicitly programmed. It focuses on developing algorithms that can access data and use it to learn for themselves.",
      "## Types of Machine Learning\n\nThere are three main types of machine learning: supervised learning, unsupervised learning, and reinforcement learning.",
      "### Supervised Learning\n\nIn supervised learning, the algorithm learns from labeled training data. The model is trained on a dataset that includes both the input features and the correct output. Common algorithms include linear regression, decision trees, random forests, and neural networks.",
      "### Unsupervised Learning\n\nUnsupervised learning deals with unlabeled data. The algorithm tries to find hidden patterns or structures in the data. Clustering and dimensionality reduction are common unsupervised learning tasks. K-means clustering and PCA are popular algorithms.",
      "### Reinforcement Learning\n\nReinforcement learning is about an agent interacting with an environment. The agent learns to make decisions by performing actions and receiving rewards or penalties. It is widely used in robotics, game playing, and autonomous vehicles.",
      "## Applications\n\nMachine learning has numerous applications including natural language processing, computer vision, recommendation systems, fraud detection, healthcare diagnostics, autonomous driving, and financial forecasting.",
    ].join("\n\n"),
  },
  {
    title: "Python Programming Guide",
    url: "https://example.com/python-guide",
    snippet: "Comprehensive Python programming guide",
    scrapedAt: new Date().toISOString(),
    content: [
      "# Python Programming Guide\n",
      "Python is a high-level, interpreted programming language known for its readability and versatility. It supports multiple programming paradigms including procedural, object-oriented, and functional programming.",
      "## Getting Started\n\nTo start programming in Python, you need to install the Python interpreter. Python code can be written in any text editor and executed from the command line or through an IDE.",
      "## Data Structures\n\nPython provides several built-in data structures: lists, tuples, dictionaries, and sets. Lists are ordered and mutable. Tuples are ordered and immutable. Dictionaries store key-value pairs. Sets store unique elements.",
      "## Functions and Classes\n\nFunctions in Python are defined using the def keyword. They can accept positional arguments, keyword arguments, and default values. Classes are defined using the class keyword and support inheritance, encapsulation, and polymorphism.",
      "## Popular Libraries\n\nPython has a rich ecosystem of libraries. NumPy for numerical computing, Pandas for data manipulation, Matplotlib for visualization, Scikit-learn for machine learning, TensorFlow and PyTorch for deep learning, Flask and Django for web development.",
    ].join("\n\n"),
  },
  {
    title: "Web Development Fundamentals",
    url: "https://example.com/web-dev",
    snippet: "Learn web development from scratch",
    scrapedAt: new Date().toISOString(),
    content: [
      "# Web Development Fundamentals\n",
      "Web development refers to the building and maintenance of websites. It includes aspects such as web design, web programming, and database management. Web development ranges from creating simple static pages to complex web applications.",
      "## Frontend Development\n\nFrontend development involves creating the visual elements of a website that users interact with. HTML provides the structure, CSS handles the styling, and JavaScript adds interactivity. Modern frontend frameworks include React, Vue.js, and Angular.",
      "## Backend Development\n\nBackend development handles server-side logic, databases, and application integration. Popular backend languages include Python, Node.js, Ruby, PHP, and Java. Common backend frameworks are Django, Express.js, Ruby on Rails, and Spring Boot.",
      "## Databases\n\nDatabases store and manage data for web applications. SQL databases like PostgreSQL and MySQL use structured tables. NoSQL databases like MongoDB store data in flexible documents. Choosing the right database depends on the application requirements.",
      "## APIs\n\nApplication Programming Interfaces allow different software applications to communicate with each other. REST APIs are the most common type, using HTTP methods like GET, POST, PUT, and DELETE. GraphQL provides a more flexible query language for APIs.",
    ].join("\n\n"),
  },
];

/* ── Main Component ── */
type ScraperTab = "scraper" | "rag";

function WebScraper() {
  // Settings + scraper-routing flag come from the focused context.
  // `sendMessage` remains on the legacy AppContext until the chat
  // orchestrator lands in its own hook (see PLAN_2026.md PR6).
  const { sendMessage } = useAppContext();
  const { settings, pendingWebSearch, setPendingWebSearch } = useSettings();
  const { importText, ingestScrapesToRag } = useRag();
  const [isIngestingScrapes, setIsIngestingScrapes] = useState(false);
  const [ingestResult, setIngestResult] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ScraperTab>("scraper");
  
  // Scraper state
  const [query, setQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [isScraping, setIsScraping] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [scrapedPages, setScrapedPages] = useState<ScrapedPage[]>([]);
  const [showScript, setShowScript] = useState(false);
  const [scrapeDone, setScrapeDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // Scrape method: "crawl4ai" | "jina" | "firecrawl"
  const [scrapeMethod, setScrapeMethod] = useState<"crawl4ai" | "jina" | "firecrawl">("jina");
  const [isCrawl4AIAvailable, setIsCrawl4AIAvailable] = useState(false);

  // ── Provider config overrides ───────────────────────────────────
  const [showProviderConfig, setShowProviderConfig] = useState(false);
  const [providerOverrides, setProviderOverrides] = useState<ProviderOverrides>(loadProviderConfig);
  // Resolved endpoints: use override if set, otherwise the default template
  const resolvedSearchEndpoint = providerOverrides.searchEndpoint
    || SEARCH_ENDPOINT_TEMPLATES[scrapeMethod === 'firecrawl' ? 'firecrawl' : scrapeMethod === 'crawl4ai' ? 'ddg' : 'jina']
    || SEARCH_ENDPOINT_TEMPLATES.ddg;
  const resolvedScrapeEndpoint = providerOverrides.scrapeEndpoint
    || SCRAPE_ENDPOINT_TEMPLATES[scrapeMethod]
    || SCRAPE_ENDPOINT_TEMPLATES.jina;

  useEffect(() => {
    saveProviderConfig(providerOverrides);
  }, [providerOverrides]);

  useEffect(() => {
    if (settings?.scraperEngine) {
      setScrapeMethod(settings.scraperEngine);
    }
  }, [settings?.scraperEngine]);
  
  // Selection state for links to scrape
  const [selectedUrls, setSelectedUrls] = useState<Set<string>>(new Set());
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  
  // Vault-loaded scraped data for RAG
  const [savedScrapes, setSavedScrapes] = useState<{ query: string; pages: WebScrapedPage[]; savedAt: number; fileName: string }[]>([]);
  const [selectedScrapeIndex, setSelectedScrapeIndex] = useState<number>(-1);
  
  // RAG state
  const [ragQuery, setRagQuery] = useState("");
  const [isQuerying, setIsQuerying] = useState(false);
  const [retrievalResults, setRetrievalResults] = useState<RetrievalResult[]>([]);
  const [hasQueried, setHasQueried] = useState(false);

  // Use vault-loaded scrapes, current session scrapes, or fall back to sample
  const usingSample = (!savedScrapes || savedScrapes.length === 0) && (!scrapedPages || scrapedPages.length === 0);
  
  // Get the currently selected scrape from vault or current session
  const vaultDocs = selectedScrapeIndex >= 0 && savedScrapes && selectedScrapeIndex < savedScrapes.length 
    ? (savedScrapes[selectedScrapeIndex]?.pages || []).map(p => ({
        title: p?.title || 'Untitled',
        url: p?.url || '',
        snippet: p?.snippet || '',
        content: p?.content || '',
        scrapedAt: p?.scrapedAt || new Date().toISOString(),
      }))
    : [];
  
  const docs = vaultDocs.length > 0 ? vaultDocs : ((scrapedPages && scrapedPages.length > 0) ? scrapedPages : SAMPLE_DOCS);

  // Build index once
  const { chunks, retrieve } = useMemo(() => {
    const c = buildChunks(docs);
    const engine = computeTFIDF(c);
    return { chunks: c, retrieve: engine.retrieve };
  }, [docs]);

  // Load saved scrapes from vault on mount
  useEffect(() => {
    const loadFromVault = async () => {
      try {
        const connected = isVaultConnected();
        if (connected) {
          const loaded = await loadScrapedPagesFromVault();
          if (loaded && Array.isArray(loaded)) {
            setSavedScrapes(loaded);
            if (loaded.length > 0 && selectedScrapeIndex === -1) {
              setSelectedScrapeIndex(0);
            }
          }
        }
      } catch (err) {
        console.error('Failed to load scraped pages from vault:', err);
      }
    };
    loadFromVault();
  }, [selectedScrapeIndex]);

  // Check crawl4ai API availability on mount (Harden using safe compatible timeouts)
  useEffect(() => {
    const checkCrawl4AI = async () => {
      const baseUrl = (settings?.crawl4aiUrl || 'http://localhost:11235').replace(/\/$/, '');
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);
      try {
        const response = await fetch(`${baseUrl}/health`, {
          method: 'GET',
          signal: controller.signal
        });
        setIsCrawl4AIAvailable(response.ok);
      } catch {
        setIsCrawl4AIAvailable(false);
      } finally {
        clearTimeout(timeoutId);
      }
    };
    checkCrawl4AI();
  }, [settings?.crawl4aiUrl]);

  const handleSearch = useCallback(async (overrideQuery?: string) => {
    const activeQuery = (overrideQuery ?? query).trim();
    if (!activeQuery) return;
    setIsSearching(true);
    setError(null);
    setScrapedPages([]);
    setScrapeDone(false);
    setSelectedUrls(new Set());
    setIsSelectionMode(false);
    try {
      setError(null);
      let searchResults: SearchResult[] = [];
      const maxRes = providerOverrides.maxResults;

      // If a custom search endpoint is set, use the generic search path
      if (providerOverrides.searchEndpoint) {
        const apiKey = scrapeMethod === 'firecrawl' ? settings?.firecrawlApiKey
          : scrapeMethod === 'jina' ? settings?.jinaApiKey
          : undefined;
        searchResults = await searchWithCustomEndpoint(
          providerOverrides.searchEndpoint,
          activeQuery,
          maxRes,
          apiKey,
        );
      } else if (scrapeMethod === 'firecrawl') {
        if (!settings?.firecrawlApiKey) {
          throw new Error('Firecrawl API Key is missing. Please configure it in settings.');
        }
        searchResults = await searchFirecrawl(
          activeQuery,
          settings.firecrawlApiKey,
          settings.firecrawlApiUrl,
          maxRes
        );
      } else if (scrapeMethod === 'jina') {
        try {
          searchResults = await searchJina(activeQuery, maxRes, settings?.jinaApiKey);
        } catch (jinaErr) {
          console.warn('Jina search failed, falling back to DuckDuckGo:', jinaErr);
          searchResults = await searchDuckDuckGo(activeQuery, maxRes);
        }
      } else {
        searchResults = await searchDuckDuckGo(activeQuery, maxRes);
      }
      
      setResults(searchResults);
      if (searchResults.length === 0) {
        setError('No results found. Try a different query.');
      }
    } catch (err) {
      console.error('Search failed:', err);
      setError(`Search failed: ${err instanceof Error ? err.message : String(err)}. Using sample data instead.`);
      // Fallback to sample data on error
      setResults(SAMPLE_DOCS.map(p => ({ title: p.title, url: p.url, snippet: p.snippet })));
    }
    setIsSearching(false);
  }, [query, scrapeMethod, settings, providerOverrides.searchEndpoint, providerOverrides.maxResults]);

  // Pre-fill query from pending web search
  const prevPendingRef = useRef<string | null>(null);
  useEffect(() => {
    if (pendingWebSearch && pendingWebSearch !== prevPendingRef.current) {
      prevPendingRef.current = pendingWebSearch;
      setQuery(pendingWebSearch);
      // Auto-trigger search when query is pre-filled, then clear pending
      const timer = setTimeout(async () => {
        await handleSearch(pendingWebSearch);
        setPendingWebSearch(null);
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [pendingWebSearch, setPendingWebSearch, handleSearch]);

  /* ── Selection handlers ── */
  const toggleUrlSelection = useCallback((url: string) => {
    setSelectedUrls(prev => {
      const next = new Set(prev);
      if (next.has(url)) {
        next.delete(url);
      } else {
        next.add(url);
      }
      return next;
    });
  }, []);

  const selectAllUrls = useCallback(() => {
    setSelectedUrls(new Set(results.map(r => r.url)));
  }, [results]);

  const clearSelection = useCallback(() => {
    setSelectedUrls(new Set());
  }, []);

  const handleStartSelection = useCallback(() => {
    setIsSelectionMode(true);
    setSelectedUrls(new Set(results.map(r => r.url)));
  }, [results]);

  const handleCancelSelection = useCallback(() => {
    setIsSelectionMode(false);
    setSelectedUrls(new Set());
  }, []);

  /* ── Scraper handlers ── */
  const scrapeAbortRef = useRef<AbortController | null>(null);
  const handleStopScraping = useCallback(() => {
    scrapeAbortRef.current?.abort();
  }, []);

  const handleScrape = useCallback(async () => {
    const urlsToScrape = selectedUrls.size > 0 ? selectedUrls : new Set(results.map(r => r.url));
    if (urlsToScrape.size === 0) return;
    setIsScraping(true);
    const pages: ScrapedPage[] = [];
    const abortController = new AbortController();
    scrapeAbortRef.current = abortController;

    try {
      for (const r of results) {
        if (abortController.signal.aborted) break;
        if (!urlsToScrape.has(r.url)) continue;
        
        try {
          const scraped = await scrapePage(
            r.url, 
            abortController.signal, 
            scrapeMethod,
            settings?.firecrawlApiKey,
            settings?.firecrawlApiUrl,
            settings?.jinaApiKey,
            settings?.crawl4aiUrl,
            providerOverrides.scrapeEndpoint || undefined,
            settings?.crawl4aiApiKey,
          );
          pages.push({
            title: scraped.title || r.title,
            url: r.url,
            snippet: r.snippet,
            content: scraped.content,
            scrapedAt: new Date().toISOString(),
          });
        } catch (err) {
          if (abortController.signal.aborted) break;
          console.error(`Failed to scrape ${r.url}:`, err);
          // Add with original data as fallback
          pages.push({
            ...r,
            content: `Failed to scrape content. URL: ${r.url}. Error: ${err instanceof Error ? err.message : String(err)}`,
            scrapedAt: new Date().toISOString(),
          });
        }
        
        // Small delay between requests to be nice to the server
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    } catch (err) {
      console.error('Scraping failed:', err);
    }

    if (scrapeAbortRef.current === abortController) {
      scrapeAbortRef.current = null;
    }
    setScrapedPages(pages);
    setIsScraping(false);
    setScrapeDone(true);
    setIsSelectionMode(false);
    
    // Sync successfully scraped pages to central RAG Knowledge Base
    for (const p of pages) {
      if (!p.content.startsWith('Failed to scrape content')) {
        try {
          await importText(p.title, p.content);
        } catch (ragErr) {
          console.error(`Failed to import scraped page "${p.title}" to RAG Knowledge Base:`, ragErr);
        }
      }
    }

    // Automatically save scraped pages to physical Vault on scrape completion if connected
    if (pages.length > 0) {
      try {
        const vaultConnected = await isVaultConnected();
        if (vaultConnected) {
          const vaultPages: WebScrapedPage[] = pages.map(p => ({
            title: p.title,
            url: p.url,
            snippet: p.snippet,
            content: p.content,
            scrapedAt: p.scrapedAt,
            query: query,
          }));
          const saved = await saveScrapedPagesToVault(vaultPages, query);
          if (saved) {
            console.log('Automatically saved scraped pages to vault.');
            const loaded = await loadScrapedPagesFromVault();
            setSavedScrapes(loaded);
            if (loaded.length > 0) {
              setSelectedScrapeIndex(0);
            }
          }
        }
      } catch (vaultErr) {
        console.error('Failed to auto-save scraped pages to vault:', vaultErr);
      }
    }
  }, [results, query, selectedUrls, scrapeMethod, isCrawl4AIAvailable, settings, importText, providerOverrides.scrapeEndpoint]);

  const handleSaveToVault = useCallback(async () => {
    if (!scrapedPages.length) return;
    
    // Convert to WebScrapedPage format for vault storage
    const vaultPages: WebScrapedPage[] = scrapedPages.map(p => ({
      title: p.title,
      url: p.url,
      snippet: p.snippet,
      content: p.content,
      scrapedAt: p.scrapedAt,
      query: query,
    }));
    
    const saved = await saveScrapedPagesToVault(vaultPages, query);
    if (saved) {
      // Reload saved scrapes
      const loaded = await loadScrapedPagesFromVault();
      setSavedScrapes(loaded);
      if (loaded.length > 0) {
        setSelectedScrapeIndex(0);
      }
    }
    return saved;
  }, [scrapedPages, query]);

  const handleDownloadMD = useCallback(async () => {
    if (!scrapedPages.length) return;
    
    // Try to save to vault first
    const vaultConnected = await isVaultConnected();
    if (vaultConnected) {
      const saved = await handleSaveToVault();
      if (saved) return; // Saved to vault, done
    }
    
    // Fallback to browser download
    const now = new Date();
    const lines: string[] = [
      `# Search Results: "${query}"\n`,
      `**Date:** ${now.toISOString()}`,
      `**Pages scraped:** ${scrapedPages.length}\n`,
      "---\n",
    ];
    scrapedPages.forEach((p, i) => {
      lines.push(`## ${i + 1}. ${p.title}\n`);
      lines.push(`**URL:** <${p.url}>\n`);
      lines.push(`**Scraped at:** ${p.scrapedAt}\n`);
      lines.push(`### Content\n\n${p.content}\n`);
      lines.push("---\n");
    });
    const md = lines.join("\n");
    const blob = new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safe = query.replace(/[^a-zA-Z0-9]+/g, "_");
    a.download = `${safe}_scraped.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [scrapedPages, query, handleSaveToVault]);

  /* ── RAG handlers ── */
  const handleRagQuery = useCallback(async () => {
    if (!ragQuery.trim()) return;
    setIsQuerying(true);
    setHasQueried(true);
    await new Promise((r) => setTimeout(r, 600 + Math.random() * 400));
    const res = retrieve(ragQuery, 5);
    setRetrievalResults(res);
    setIsQuerying(false);
  }, [ragQuery, retrieve]);

  /* ── Send to Chat handler ── */
  const handleSendToChat = useCallback(async (content: string) => {
    const contextMsg = `📎 **Web Scraper Context**\n\n${content}`;
    await sendMessage(contextMsg);
  }, [sendMessage]);

  const handleSendAllToChat = useCallback(async () => {
    const content = scrapedPages.map(p => `## ${p.title}\n${p.content.slice(0, 500)}`).join("\n\n---\n\n");
    await handleSendToChat(content);
  }, [scrapedPages, handleSendToChat]);

  /* ── Tabs nav ── */
  const tabs: { id: ScraperTab; label: string; icon: React.ReactNode }[] = [
    { id: "scraper", label: "Web Scraper", icon: <Bug size={14} /> },
    { id: "rag", label: "RAG Query", icon: <Brain size={14} /> },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-white p-4 sm:p-6">
      {/* Top Nav */}
      <div className="sticky top-0 z-50 mb-6 border-b border-slate-800 bg-slate-950/80 backdrop-blur-xl rounded-xl">
        <div className="flex items-center justify-between px-4 py-3">
          {/* Logo */}
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600">
              <Bug size={18} className="text-white" />
            </div>
            <span className="text-lg font-bold tracking-tight">
              <span className="text-violet-400">Web</span>
              <span className="text-slate-400">Scraper</span>
            </span>
          </div>

          {/* Tabs */}
          <div className="flex items-center gap-1 bg-slate-900/60 rounded-lg p-1 border border-slate-800/60">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-sm font-medium transition-all cursor-pointer ${
                  activeTab === tab.id
                    ? "bg-slate-700/80 text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
                }`}
              >
                {tab.icon}
                <span className="hidden sm:inline">{tab.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-6xl mx-auto">
        {activeTab === "scraper" && (
          <div className="space-y-8">
            {/* Hero / Search */}
            <section className="relative overflow-hidden rounded-2xl border border-slate-700/50 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-8">
              <div className="absolute -top-24 -right-24 w-64 h-64 rounded-full bg-violet-600/10 blur-3xl pointer-events-none" />
              <div className="absolute -bottom-24 -left-24 w-64 h-64 rounded-full bg-indigo-600/10 blur-3xl pointer-events-none" />

              <div className="relative space-y-6">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-violet-600/20">
                    <Bug size={24} className="text-violet-400" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-bold text-white">Web Scraper</h2>
                    <p className="text-sm text-slate-400">
                      Search the web, scrape pages, export as Markdown
                    </p>
                  </div>
                </div>

                {/* Search bar */}
                <div className="flex gap-3">
                  <div className="relative flex-1">
                    <Search
                      size={18}
                      className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500"
                    />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                      placeholder="Enter a search query (e.g. machine learning, climate change)…"
                      className="w-full pl-11 pr-4 py-3.5 rounded-xl bg-slate-950/70 border border-slate-700/60
                                 text-white placeholder-slate-500 focus:outline-none focus:ring-2
                                 focus:ring-violet-500/50 focus:border-violet-500/50 transition-all"
                    />
                  </div>
                  <button
                    onClick={() => handleSearch()}
                    disabled={isSearching || !query.trim()}
                    className="flex items-center gap-2 px-6 py-3.5 rounded-xl font-semibold text-white
                               bg-violet-600 hover:bg-violet-500 disabled:opacity-40 disabled:cursor-not-allowed
                               transition-colors cursor-pointer"
                  >
                    {isSearching ? (
                      <Loader2 size={18} className="animate-spin" />
                    ) : (
                      <Search size={18} />
                    )}
                    {isSearching ? "Searching…" : "Search"}
                  </button>
                </div>

                {/* Error message */}
                {error && (
                  <div className="flex items-center gap-2 px-4 py-2 rounded-lg bg-red-950/20 border border-red-700/40 text-red-300 text-sm">
                    <AlertCircle size={14} />
                    {error}
                  </div>
                )}

                {/* Scrape Method Toggle */}
                <div className="flex flex-wrap items-center gap-3 px-4 py-2 rounded-lg bg-slate-900/40 border border-slate-700/40">
                  <span className="text-sm text-slate-400">Scraper:</span>
                  <div className="flex flex-wrap gap-1">
                    <button
                      onClick={() => setScrapeMethod("jina")}
                      className={`px-3 py-1.5 rounded-md text-sm font-medium transition-all cursor-pointer ${
                        scrapeMethod === "jina"
                          ? "bg-violet-600/80 text-white"
                          : "bg-slate-800/60 text-slate-400 hover:text-white hover:bg-slate-700/60"
                      }`}
                    >
                      Jina AI
                    </button>
                    <button
                      onClick={() => setScrapeMethod("crawl4ai")}
                      disabled={!isCrawl4AIAvailable}
                      className={`px-3 py-1.5 rounded-md text-sm font-medium transition-all cursor-pointer ${
                        scrapeMethod === "crawl4ai"
                          ? "bg-cyan-600/80 text-white"
                          : isCrawl4AIAvailable
                          ? "bg-slate-800/60 text-slate-400 hover:text-white hover:bg-slate-700/60"
                          : "bg-slate-800/30 text-slate-600 cursor-not-allowed opacity-50"
                      }`}
                    >
                      Crawl4AI {isCrawl4AIAvailable ? "✓" : <Lock size={14} aria-hidden />}
                    </button>
                    <button
                      onClick={() => setScrapeMethod("firecrawl")}
                      className={`px-3 py-1.5 rounded-md text-sm font-medium transition-all cursor-pointer ${
                        scrapeMethod === "firecrawl"
                          ? "bg-amber-600/80 text-white"
                          : "bg-slate-800/60 text-slate-400 hover:text-white hover:bg-slate-700/60"
                      }`}
                    >
                      Firecrawl
                    </button>
                  </div>
                  {scrapeMethod === "firecrawl" && !settings?.firecrawlApiKey && (
                    <span className="text-xs text-amber-500 font-semibold animate-pulse">
                      (API Key missing. Enter in settings)
                    </span>
                  )}
                  {scrapeMethod === "crawl4ai" && !isCrawl4AIAvailable && (
                    <span className="text-xs text-slate-500">
                      (Start API server: python scraper/api_server.py)
                    </span>
                  )}
                </div>

                {/* Quick stats */}
                <div className="flex gap-6 text-sm text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Globe size={14} /> {results.length} results found
                  </span>
                  <span className="flex items-center gap-1.5">
                    <FileText size={14} /> {scrapedPages.length} pages scraped
                  </span>
                </div>

                {/* Provider Config Toggle Button */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowProviderConfig(!showProviderConfig)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                      showProviderConfig
                        ? 'bg-cyan-600/20 border border-cyan-500/30 text-cyan-400'
                        : 'bg-slate-800/60 border border-slate-700/40 text-slate-400 hover:text-white hover:bg-slate-700/60'
                    }`}
                  >
                    <Zap size={13} />
                    {showProviderConfig ? 'Hide Config' : 'Provider Config'}
                  </button>
                  {providerOverrides.searchEndpoint && (
                    <span className="text-[10px] text-amber-500 font-mono" title="Using custom endpoint">
                      <Zap size={14} className="inline-block" aria-hidden /> Custom endpoint
                    </span>
                  )}
                </div>

                {/* Collapsible Provider Configuration Panel */}
                {showProviderConfig && (
                  <div className="rounded-xl border border-slate-700/50 bg-slate-900/80 p-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                        Provider Configuration
                      </span>
                      <button
                        onClick={() => {
                          setProviderOverrides({ searchEndpoint: '', scrapeEndpoint: '', maxResults: 10 });
                        }}
                        className="text-[10px] text-slate-500 hover:text-slate-300 transition-colors"
                      >
                        Reset defaults
                      </button>
                    </div>

                    {/* ── Search API Config ── */}
                    <div className="space-y-2.5 p-3 rounded-lg bg-slate-950/60 border border-slate-800/60">
                      <div className="flex items-center gap-2">
                        <Globe size={13} className="text-violet-400" />
                        <span className="text-xs font-semibold text-slate-300">Search API</span>
                        <span className="text-[10px] text-slate-500 font-mono ml-auto">
                          {scrapeMethod === 'firecrawl' ? 'Firecrawl' : scrapeMethod === 'crawl4ai' ? 'DuckDuckGo' : 'Jina AI'}
                        </span>
                      </div>

                      {/* Custom endpoint URL */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] text-slate-500">
                          Endpoint URL template &mdash; use <code className="text-cyan-400 bg-slate-800 px-1 rounded">{'{query}'}</code> for the search term
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={providerOverrides.searchEndpoint}
                            onChange={(e) =>
                              setProviderOverrides((prev) => ({ ...prev, searchEndpoint: e.target.value }))
                            }
                            placeholder={resolvedSearchEndpoint}
                            className="flex-1 bg-slate-950 border border-slate-700/60 rounded-lg px-3 py-1.5 text-xs text-white font-mono placeholder-slate-600 focus:outline-none focus:border-violet-500/50"
                          />
                        </div>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-[10px] text-slate-600">Resolved:</span>
                          <code className="text-[10px] text-slate-400 font-mono truncate max-w-full">
                            {resolveEndpoint(providerOverrides.searchEndpoint || resolvedSearchEndpoint, {
                              query: query || 'example',
                              maxResults: providerOverrides.maxResults,
                              baseUrl: scrapeMethod === 'firecrawl' ? (settings?.firecrawlApiUrl || 'https://api.firecrawl.dev') : '',
                            })}
                          </code>
                        </div>
                      </div>

                      {/* Max Results */}
                      <div className="flex items-center gap-3">
                        <label className="text-[10px] text-slate-500 w-20">Max results</label>
                        <input
                          type="range"
                          min="3"
                          max="50"
                          value={providerOverrides.maxResults}
                          onChange={(e) =>
                            setProviderOverrides((prev) => ({ ...prev, maxResults: parseInt(e.target.value) }))
                          }
                          className="flex-1 h-1 bg-slate-700 rounded-full appearance-none cursor-pointer accent-violet-500"
                        />
                        <span className="text-xs text-slate-400 font-mono w-6 text-right">
                          {providerOverrides.maxResults}
                        </span>
                      </div>

                      {/* API Key for selected search provider (read from settings, shown for convenience) */}
                      {(scrapeMethod === 'firecrawl' || scrapeMethod === 'jina') && (
                        <div className="flex items-center gap-2 text-[10px] text-slate-500">
                          <span>API Key:</span>
                          {scrapeMethod === 'firecrawl' ? (
                            settings?.firecrawlApiKey ? (
                              <span className="text-green-500">Configured ✓</span>
                            ) : (
                              <span className="text-amber-500">Missing — add in Settings</span>
                            )
                          ) : scrapeMethod === 'jina' ? (
                            settings?.jinaApiKey ? (
                              <span className="text-green-500">Configured ✓</span>
                            ) : (
                              <span className="text-slate-500">(free tier — no key needed)</span>
                            )
                          ) : null}
                        </div>
                      )}
                    </div>

                    {/* ── Scraper API Config ── */}
                    <div className="space-y-2.5 p-3 rounded-lg bg-slate-950/60 border border-slate-800/60">
                      <div className="flex items-center gap-2">
                        <Zap size={13} className="text-amber-400" />
                        <span className="text-xs font-semibold text-slate-300">Scraper API</span>
                        <span className="text-[10px] text-slate-500 font-mono ml-auto capitalize">{scrapeMethod}</span>
                      </div>

                      {/* Custom scrape endpoint */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] text-slate-500">
                          Endpoint URL template &mdash; use <code className="text-cyan-400 bg-slate-800 px-1 rounded">{'{url}'}</code> for the page URL
                        </label>
                        <input
                          type="text"
                          value={providerOverrides.scrapeEndpoint}
                          onChange={(e) =>
                            setProviderOverrides((prev) => ({ ...prev, scrapeEndpoint: e.target.value }))
                          }
                          placeholder={resolvedScrapeEndpoint}
                          className="w-full bg-slate-950 border border-slate-700/60 rounded-lg px-3 py-1.5 text-xs text-white font-mono placeholder-slate-600 focus:outline-none focus:border-amber-500/50"
                        />
                      </div>

                      {/* API key status for selected scraper */}
                      <div className="flex items-center gap-2 text-[10px] text-slate-500">
                        <span>API Key:</span>
                        {scrapeMethod === 'firecrawl' ? (
                          settings?.firecrawlApiKey ? (
                            <span className="text-green-500">Configured ✓</span>
                          ) : (
                            <span className="text-amber-500">Missing</span>
                          )
                        ) : scrapeMethod === 'jina' ? (
                          settings?.jinaApiKey ? (
                            <span className="text-green-500">Configured ✓</span>
                          ) : (
                            <span className="text-slate-500">(free tier)</span>
                          )
                        ) : (
                          <span className="text-slate-500">(local server)</span>
                        )}
                      </div>
                    </div>

                    {/* ── Quick Endpoint Reference ── */}
                    <details className="text-[10px] text-slate-600">
                      <summary className="cursor-pointer hover:text-slate-400 transition-colors">
                        Default endpoint templates
                      </summary>
                      <div className="mt-2 space-y-1 pl-2">
                        {Object.entries(SEARCH_ENDPOINT_TEMPLATES).map(([key, tmpl]) => (
                          <div key={key} className="flex gap-2">
                            <span className="text-slate-500 w-16 shrink-0 uppercase">{key}</span>
                            <code className="text-slate-400 font-mono truncate">{tmpl}</code>
                          </div>
                        ))}
                        <div className="border-t border-slate-800 my-1" />
                        {Object.entries(SCRAPE_ENDPOINT_TEMPLATES).map(([key, tmpl]) => (
                          <div key={key} className="flex gap-2">
                            <span className="text-slate-500 w-16 shrink-0 uppercase">{key}</span>
                            <code className="text-slate-400 font-mono truncate">{tmpl}</code>
                          </div>
                        ))}
                      </div>
                    </details>
                  </div>
                )}
              </div>
            </section>

            {/* Loading skeleton */}
            {isSearching && (
              <div className="grid gap-4 sm:grid-cols-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-slate-700/40 bg-slate-800/40 p-5 animate-pulse"
                  >
                    <div className="h-4 bg-slate-700 rounded w-3/4 mb-3" />
                    <div className="h-3 bg-slate-700/60 rounded w-full mb-2" />
                    <div className="h-3 bg-slate-700/60 rounded w-5/6" />
                  </div>
                ))}
              </div>
            )}

            {/* Results grid */}
            {results.length > 0 && !isSearching && (
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold text-white">
                    Search Results
                    <span className="ml-2 text-sm font-normal text-slate-400">
                      ({results.length})
                    </span>
                  </h3>
                  <div className="flex gap-2">
                    {!scrapeDone ? (
                      <>
                        {!isSelectionMode ? (
                          <button
                            onClick={handleStartSelection}
                            disabled={results.length === 0}
                            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium
                                       bg-amber-600/80 hover:bg-amber-500/80 text-white transition-colors
                                       disabled:opacity-50 cursor-pointer"
                          >
                            <Check size={15} />
                            Select Pages
                          </button>
                        ) : (
                          <>
                            <button
                              onClick={selectAllUrls}
                              className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium
                                         bg-slate-700/80 hover:bg-slate-600/80 text-white transition-colors
                                         cursor-pointer"
                            >
                              <Check size={14} />
                              Select All
                            </button>
                            <button
                              onClick={clearSelection}
                              className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium
                                         bg-slate-700/80 hover:bg-slate-600/80 text-white transition-colors
                                         cursor-pointer"
                            >
                              <Square size={14} />
                              Clear
                            </button>
                            <button
                              onClick={handleCancelSelection}
                              className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium
                                         bg-slate-700/80 hover:bg-slate-600/80 text-slate-300 transition-colors
                                         cursor-pointer"
                            >
                              <X size={14} />
                              Cancel
                            </button>
                            <button
                              onClick={handleScrape}
                              disabled={isScraping || selectedUrls.size === 0}
                              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium
                                         bg-emerald-600/80 hover:bg-emerald-500/80 text-white transition-colors
                                         disabled:opacity-50 cursor-pointer"
                            >
                              {isScraping ? (
                                <Loader2 size={15} className="animate-spin" />
                              ) : (
                                <Zap size={15} />
                              )}
                              {isScraping
                                ? `Scraping (${scrapedPages.length}/${selectedUrls.size})…`
                                : `Scrape ${selectedUrls.size} Page${selectedUrls.size !== 1 ? "s" : ""}`}
                            </button>
                            {isScraping && (
                              <button
                                onClick={handleStopScraping}
                                className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium
                                           bg-red-700/80 hover:bg-red-600/80 text-white cursor-pointer"
                              >
                                <X size={15} />
                                Stop
                              </button>
                            )}
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          disabled={true}
                          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium
                                     bg-cyan-950/20 border border-cyan-700/30 text-cyan-400 cursor-default"
                        >
                          <BookOpen size={15} />
                          Synced to Knowledge Base
                        </button>
                        <button
                          onClick={handleDownloadMD}
                          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium
                                     bg-violet-600/80 hover:bg-violet-500/80 text-white transition-colors
                                     cursor-pointer"
                        >
                          <Download size={15} />
                          Save to Vault
                        </button>
                        <button
                          onClick={handleSendAllToChat}
                          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium
                                     bg-indigo-600/80 hover:bg-indigo-500/80 text-white transition-colors
                                     cursor-pointer"
                        >
                          <Send size={15} />
                          Send to Chat
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Selection info bar */}
                {isSelectionMode && (
                  <div className="flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-950/20 border border-amber-700/40 mb-4">
                    <Check size={14} className="text-amber-400" />
                    <span className="text-sm text-amber-300">
                      {selectedUrls.size} of {results.length} pages selected
                    </span>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  {results.map((r, i) => {
                    const scraped = scrapedPages.find((p) => p.url === r.url);
                    const isSelected = selectedUrls.has(r.url);
                    return (
                      <div
                        key={i}
                        onClick={() => isSelectionMode && toggleUrlSelection(r.url)}
                        className={`rounded-xl border p-4 transition-all cursor-pointer ${
                          scraped
                            ? "border-emerald-700/50 bg-emerald-950/20"
                            : isSelectionMode
                            ? isSelected
                              ? "border-amber-500 bg-amber-950/30"
                              : "border-slate-700/40 bg-slate-800/30 hover:border-amber-500/50"
                            : "border-slate-700/40 bg-slate-800/30 hover:border-slate-600/60"
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          {/* Selection checkbox */}
                          {isSelectionMode && (
                            <div className={`shrink-0 mt-0.5 w-5 h-5 rounded border-2 flex items-center justify-center transition-colors ${
                              isSelected
                                ? "bg-amber-500 border-amber-500"
                                : "border-slate-500 hover:border-slate-400"
                            }`}>
                              {isSelected && <Check size={12} className="text-white" />}
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2 mb-2">
                              <h4 className="text-sm font-semibold text-white leading-snug">
                                {r.title}
                              </h4>
                              {scraped && (
                                <CheckCircle2
                                  size={16}
                                  className="text-emerald-400 shrink-0 mt-0.5"
                                />
                              )}
                            </div>
                            <p className="text-xs text-slate-400 mb-2 line-clamp-2">
                              {r.snippet}
                            </p>
                            <p className="text-xs text-violet-400/70 truncate">{r.url}</p>
                            {scraped && (
                              <p className="text-xs text-emerald-500/60 mt-1">
                                {scraped.content.length.toLocaleString()} chars scraped
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {scrapeDone && (
                  <div className="flex items-center gap-3 p-4 rounded-xl border border-emerald-700/40 bg-emerald-950/20">
                    <CheckCircle2 size={20} className="text-emerald-400" />
                    <div className="flex-1">
                      <p className="text-sm font-medium text-emerald-300">
                        {scrapedPages.length} page{scrapedPages.length !== 1 ? "s" : ""} scraped successfully!
                      </p>
                      <p className="text-xs text-emerald-500/70">
                        Saved to vault/webscrape/. Use the RAG tab to query these pages.
                      </p>
                    </div>
                    <ArrowRight size={16} className="text-emerald-500/60" />
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {activeTab === "rag" && (
          <div className="space-y-8">
            {/* Hero */}
            <section className="relative overflow-hidden rounded-2xl border border-slate-700/50 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-8">
              <div className="absolute -top-24 -right-24 w-64 h-64 rounded-full bg-indigo-600/10 blur-3xl pointer-events-none" />
              <div className="absolute -bottom-24 -left-24 w-64 h-64 rounded-full bg-cyan-600/10 blur-3xl pointer-events-none" />

              <div className="relative space-y-6">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-indigo-600/20">
                    <Brain size={24} className="text-indigo-400" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-bold text-white">
                      RAG System
                    </h2>
                    <p className="text-sm text-slate-400">
                      Retrieval-Augmented Generation — ask questions over your scraped data
                    </p>
                  </div>
                </div>

                {/* Stats */}
                <div className="grid grid-cols-3 gap-3">
                  {[
                    { icon: <FileText size={15} />, label: "Documents", value: docs.length },
                    { icon: <Layers size={15} />, label: "Chunks", value: chunks.length },
                    { icon: <Search size={15} />, label: "Vocab terms", value: new Set(chunks.flatMap((c) => tokenize(c.text))).size },
                  ].map((s, i) => (
                    <div
                      key={i}
                      className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-800/50 border border-slate-700/40"
                    >
                      <div className="text-slate-500">{s.icon}</div>
                      <div>
                        <p className="text-lg font-bold text-white">{s.value}</p>
                        <p className="text-[11px] text-slate-500">{s.label}</p>
                      </div>
                    </div>
                  ))}
                </div>

                {usingSample && (
                  <div className="flex items-start gap-2.5 p-3 rounded-lg border border-amber-700/40 bg-amber-950/20">
                    <AlertCircle size={16} className="text-amber-400 mt-0.5 shrink-0" />
                    <p className="text-xs text-amber-300/80">
                      No scraped data yet — using sample documents about Machine Learning, Python, and Web Development. 
                      Use the <span className="font-semibold">Web Scraper</span> tab first for real data.
                    </p>
                  </div>
                )}
              </div>
            </section>

            {/* Saved Scrapes Selector */}
            {savedScrapes.length > 0 && (
              <section className="space-y-3">
                <h3 className="text-lg font-semibold text-white">Saved Scrapes</h3>
                <div className="flex gap-2 flex-wrap">
                  {savedScrapes.map((scrape, i) => (
                    <button
                      key={i}
                      onClick={() => setSelectedScrapeIndex(i)}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                        selectedScrapeIndex === i
                          ? "bg-violet-600/80 text-white border border-violet-500"
                          : "bg-slate-800/50 text-slate-300 border border-slate-700/40 hover:bg-slate-700/50"
                      }`}
                    >
                      <FileText size={14} />
                      <span className="truncate max-w-[150px]">{scrape.query}</span>
                      <span className="text-xs text-slate-500">({scrape.pages.length})</span>
                    </button>
                  ))}
                </div>
                {selectedScrapeIndex >= 0 && savedScrapes[selectedScrapeIndex] && (
                  <p className="text-xs text-slate-500">
                    Using: "{savedScrapes[selectedScrapeIndex].query}" — {savedScrapes[selectedScrapeIndex].pages.length} pages
                  </p>
                )}
              </section>
            )}

            {/* Documents List */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-white">Loaded Documents</h3>
                <div className="flex items-center gap-2">
                  {ingestResult && (
                    <span className="text-xs text-emerald-400">{ingestResult}</span>
                  )}
                  <button
                    onClick={async () => {
                      setIsIngestingScrapes(true);
                      setIngestResult(null);
                      try {
                        const count = await ingestScrapesToRag();
                        setIngestResult(
                          count > 0
                            ? `Imported ${count} page${count === 1 ? '' : 's'}`
                            : 'No new scrapes to import'
                        );
                      } finally {
                        setIsIngestingScrapes(false);
                      }
                    }}
                    disabled={isIngestingScrapes}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium bg-violet-600/80 hover:bg-violet-500 text-white border border-violet-500 disabled:opacity-50 cursor-pointer"
                  >
                    <Database size={14} />
                    {isIngestingScrapes ? 'Importing…' : 'Ingest scrapes → RAG'}
                  </button>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {docs.map((d, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-lg border border-slate-700/40 bg-slate-800/30"
                  >
                    <h4 className="text-sm font-medium text-white truncate">
                      {d.title}
                    </h4>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {d.url}
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      {d.content.length.toLocaleString()} chars
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Query */}
            <section className="space-y-4">
              <h3 className="text-lg font-semibold text-white flex items-center gap-2">
                <Sparkles size={18} className="text-amber-400" />
                Ask a Question
              </h3>

              <div className="flex gap-3">
                <div className="relative flex-1">
                  <MessageSquare
                    size={18}
                    className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500"
                  />
                  <input
                    type="text"
                    value={ragQuery}
                    onChange={(e) => setRagQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleRagQuery()}
                    placeholder={
                      usingSample
                        ? "e.g. What is supervised learning?"
                        : "Ask about your scraped data…"
                    }
                    className="w-full pl-11 pr-4 py-3.5 rounded-xl bg-slate-950/70 border border-slate-700/60
                               text-white placeholder-slate-500 focus:outline-none focus:ring-2
                               focus:ring-indigo-500/50 focus:border-indigo-500/50 transition-all"
                  />
                </div>
                <button
                  onClick={handleRagQuery}
                  disabled={isQuerying || !ragQuery.trim()}
                  className="flex items-center gap-2 px-6 py-3.5 rounded-xl font-semibold text-white
                             bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed
                             transition-colors cursor-pointer"
                >
                  {isQuerying ? (
                    <Loader2 size={18} className="animate-spin" />
                  ) : (
                    <Search size={18} />
                  )}
                  {isQuerying ? "Retrieving…" : "Retrieve"}
                </button>
              </div>

              {/* Loading */}
              {isQuerying && (
                <div className="space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div
                      key={i}
                      className="rounded-xl border border-slate-700/40 bg-slate-800/40 p-5 animate-pulse"
                    >
                      <div className="h-3 bg-slate-700 rounded w-1/4 mb-3" />
                      <div className="h-3 bg-slate-700/60 rounded w-full mb-2" />
                      <div className="h-3 bg-slate-700/60 rounded w-5/6" />
                    </div>
                  ))}
                </div>
              )}

              {/* Results */}
              {hasQueried && !isQuerying && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-slate-400">
                      {retrievalResults.length > 0
                        ? `Found ${retrievalResults.length} relevant chunk${retrievalResults.length !== 1 ? "s" : ""}`
                        : "No relevant chunks found. Try a different query."}
                    </p>
                  </div>

                  {retrievalResults.map((r, i) => (
                    <div
                      key={i}
                      className="rounded-xl border border-slate-700/40 bg-slate-800/30 p-5 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-indigo-600/30 text-xs font-bold text-indigo-300">
                            {i + 1}
                          </span>
                          <span className="text-sm font-medium text-white">
                            {r.chunk.source}
                          </span>
                          <span className="text-xs text-slate-500">
                            chunk #{r.chunk.index}
                          </span>
                        </div>
                        <span className="text-xs font-mono px-2 py-0.5 rounded bg-emerald-900/40 text-emerald-400 border border-emerald-800/40">
                          {(r.score * 100).toFixed(1)}% match
                        </span>
                      </div>
                      <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">
                        {r.chunk.text}
                      </p>
                      <button
                        onClick={() => handleSendToChat(r.chunk.text)}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium
                                   bg-indigo-600/50 hover:bg-indigo-500/50 text-indigo-300 transition-colors cursor-pointer"
                      >
                        <Send size={12} />
                        Send to Chat
                      </button>
                    </div>
                  ))}

                  {/* Extractive answer */}
                  {retrievalResults.length > 0 && (
                    <div className="mt-6 p-5 rounded-xl border border-indigo-700/40 bg-indigo-950/20 space-y-3">
                      <div className="flex items-center gap-2">
                        <Sparkles size={16} className="text-indigo-400" />
                        <span className="text-sm font-semibold text-indigo-300">
                          Extractive Summary
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-800/40 text-indigo-400 border border-indigo-700/40">
                          Client-side TF-IDF
                        </span>
                      </div>
                      <p className="text-sm text-slate-300 leading-relaxed">
                        Based on the top {Math.min(retrievalResults.length, 3)} relevant passages, here is what was found about{" "}
                        <span className="text-indigo-300 font-medium">"{ragQuery}"</span>:
                      </p>
                      <ul className="space-y-2">
                        {retrievalResults.slice(0, 3).map((r, i) => (
                          <li key={i} className="flex items-start gap-2 text-sm">
                            <span className="text-indigo-500 mt-1">▸</span>
                            <span className="text-slate-300">
                              From{" "}
                              <span className="text-slate-200 font-medium">
                                {r.chunk.source}
                              </span>
                              : {r.chunk.text.slice(0, 200)}
                              {r.chunk.text.length > 200 ? "…" : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <p className="text-xs text-slate-500 pt-2 border-t border-slate-700/40">
                        For full LLM-powered generation, run the Python RAG script locally with USE_LLM=true and an OpenAI API key.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}



export default WebScraper;