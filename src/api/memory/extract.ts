/**
 * Durable-memory extraction pipeline — promotes ephemeral conversation
 * facts into the **MemoryEntry** store (consumed by chat context via
 * `searchMemory`), mirroring Odysseus's `memory_extractor.py`.
 *
 * Strategy (port of the Python, typed):
 *   1. Ask the LLM for at most 2 durable facts from the last few
 *      messages (identity, preference, contact, project, goal).
 *   2. ALWAYS union in the regex fallback — it is the safety net that
 *      captures "my name is X" even when the LLM is unreachable (e.g.
 *      a local Ollama with no API key).
 *   3. Dedupe candidates against the existing store (exact match or
 *      Jaccard token similarity ≥ 0.6) so rephrased duplicates never
 *      accumulate.
 *
 * Pure where it can be (ADR-0002): prompt building, response parsing,
 * fallback extraction, and dedup are exported; `extractAndStore` takes
 * injected `store` + `llm` seams.
 */

import type { MemoryCategory, MemoryEntry } from '../../types';
import type { MemoryStore } from './store';

export interface MemoryCandidate {
  text: string;
  category: MemoryCategory;
}

/** How many most-recent messages the extractor considers. */
export const CONTEXT_WINDOW = 6;

export const EXTRACT_SYSTEM_PROMPT = `You are a memory extraction assistant. From the conversation below, extract durable facts about the user.
Good examples: name, job title, city, family members, long-term projects, strong preferences.
Bad examples: what they asked today, temporary moods, one-off questions.
Rules:
- MAX 2 facts per conversation — only the most important
- Only extract facts the USER stated or clearly implied
- Each fact must be a single short sentence (under 15 words)
- If a fact is similar to something already known, skip it
- If nothing durable was revealed, return []
Return a JSON array of objects with 'text' and 'category' fields.
Categories: 'identity', 'preference', 'fact', 'contact', 'project', 'goal'
Return ONLY valid JSON, no markdown fences.`;

const CATEGORY_ALIASES: Record<string, MemoryCategory> = {
  identity: 'perpetually',
  contact: 'perpetually',
  preference: 'periodically',
  fact: 'periodically',
  project: 'periodically',
  goal: 'periodically',
  perpetually: 'perpetually',
  periodically: 'periodically',
  ephemerally: 'ephemerally',
};

interface FallbackPattern {
  re: RegExp;
  category: MemoryCategory;
  render: (match: RegExpMatchArray) => string;
}

/** Regex safety net — runs even when the LLM is offline. */
export const FALLBACK_PATTERNS: readonly FallbackPattern[] = [
  // Lazy captures stop at "and"/"but" or sentence end, so
  // "my name is Nikhil and I live in Berlin" yields just the name.
  { re: /\bmy name is\s+([^.!?\n]{1,50}?)(?=\s+(?:and|but)\b|[.!?\n]|$)/i, category: 'perpetually', render: (m) => `User's name is ${m[1].trim()}.` },
  { re: /\bcall me\s+([^.!?\n]{1,50}?)(?=\s+(?:and|but)\b|[.!?\n]|$)/i, category: 'perpetually', render: (m) => `User wants to be called ${m[1].trim()}.` },
  { re: /\bi(?:'m|\s+am)\s+from\s+([^.!?\n]{2,80}?)(?=\s+(?:and|but)\b|[.!?\n]|$)/i, category: 'perpetually', render: (m) => `User is from ${m[1].trim()}.` },
  { re: /\bi\s+live\s+in\s+([^.!?\n]{2,80}?)(?=\s+(?:and|but)\b|[.!?\n]|$)/i, category: 'perpetually', render: (m) => `User lives in ${m[1].trim()}.` },
  { re: /\bi\s+(?:prefer|like|love|hate|don't like|do not like)\s+([^.!?\n]{4,100}?)(?=\s+(?:and|but)\b|[.!?\n]|$)/i, category: 'periodically', render: (m) => `User prefers ${m[1].trim().replace(/[.\s]+$/, '')}.` },
];

/** Extract regex fallback candidates from the USER messages only. */
export function fallbackExtract(
  messages: readonly Pick<ChatMessageLike, 'role' | 'content'>[],
): MemoryCandidate[] {
  const out: MemoryCandidate[] = [];
  for (const message of messages) {
    if (message.role !== 'user') continue;
    const text = typeof message.content === 'string' ? message.content : '';
    for (const pattern of FALLBACK_PATTERNS) {
      const match = text.match(pattern.re);
      if (match) out.push({ text: pattern.render(match), category: pattern.category });
    }
  }
  return out;
}

/** Lenient JSON-array parser for the LLM's extraction response. */
export function parseExtractResponse(raw: string): MemoryCandidate[] {
  const match = raw.match(/\[[\s\S]*\]/);
  if (!match) return [];
  try {
    const parsed: unknown = JSON.parse(match[0]);
    if (!Array.isArray(parsed)) return [];
    const out: MemoryCandidate[] = [];
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) continue;
      const { text, category } = item as { text?: unknown; category?: unknown };
      if (typeof text !== 'string' || !text.trim()) continue;
      const key = typeof category === 'string' ? category.toLowerCase() : '';
      out.push({ text: text.trim(), category: CATEGORY_ALIASES[key] ?? 'periodically' });
    }
    return out;
  } catch {
    return [];
  }
}

/** Jaccard token-similarity in [0, 1]. 0 = disjoint, 1 = identical. */
export function jaccard(a: string, b: string): number {
  const ta = new Set(a.toLowerCase().split(/\W+/).filter(Boolean));
  const tb = new Set(b.toLowerCase().split(/\W+/).filter(Boolean));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const word of ta) if (tb.has(word)) inter++;
  return inter / (ta.size + tb.size - inter);
}

/**
 * Drop candidates that duplicate existing entries (exact or Jaccard ≥
 * `threshold`) or earlier candidates in the same batch.
 */
export function dedupeCandidates(
  candidates: readonly MemoryCandidate[],
  existing: readonly Pick<MemoryEntry, 'content'>[],
  threshold = 0.6,
): MemoryCandidate[] {
  const existingTexts = existing.map((e) => e.content.toLowerCase());
  const seen: string[] = [];
  return candidates.filter((c) => {
    const lower = c.text.toLowerCase();
    if (existingTexts.some((t) => t === lower || jaccard(t, lower) >= threshold)) return false;
    if (seen.some((t) => t === lower || jaccard(t, lower) >= threshold)) return false;
    seen.push(lower);
    return true;
  });
}

/** Minimal message shape the pipeline needs. */
export interface ChatMessageLike {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string | unknown;
}

export interface LlmCaller {
  (prompt: string): Promise<string>;
}

export interface ExtractDeps {
  store: MemoryStore;
  llm: LlmCaller;
  generateId: () => string;
  now: () => number;
}

export interface ExtractOutcome {
  added: number;
  candidates: MemoryCandidate[];
  /** True when the LLM was unreachable and only regex ran. */
  usedFallbackOnly: boolean;
}

export function buildExtractPrompt(messages: readonly ChatMessageLike[]): string {
  const transcript = messages
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${String(m.content)}`)
    .join('\n');
  return `${EXTRACT_SYSTEM_PROMPT}\n\nConversation:\n${transcript}`;
}

/**
 * Extract durable facts from the most recent messages and persist them
 * via the store. Never throws: LLM failures degrade to the regex
 * fallback (the safety net).
 */
export async function extractAndStore(
  recent: readonly ChatMessageLike[],
  deps: ExtractDeps,
): Promise<ExtractOutcome> {
  const window = recent.slice(-CONTEXT_WINDOW);
  const existing = await deps.store.list();
  let candidates = dedupeCandidates(fallbackExtract(window), existing);
  let usedFallbackOnly = false;

  try {
    const parsed = parseExtractResponse(await deps.llm(buildExtractPrompt(window)));
    if (parsed.length > 0) {
      candidates = dedupeCandidates([...parsed, ...candidates], await deps.store.list());
    }
  } catch {
    usedFallbackOnly = true;
  }

  for (const candidate of candidates) {
    await deps.store.put({
      id: deps.generateId(),
      content: candidate.text,
      category: candidate.category,
      createdAt: deps.now(),
      lastAccessed: deps.now(),
    });
  }
  return { added: candidates.length, candidates, usedFallbackOnly };
}
