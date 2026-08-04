/**
 * Memory audit — the conservative tidy pass that keeps the MemoryEntry
 * store bounded (port of Odysseus's `audit_memories`).
 *
 * Two invariants, both inherited from the Python original:
 *   1. **Fingerprint short-circuit.** If the store's fingerprint
 *      matches the last successful audit, skip the LLM call entirely.
 *   2. **Safety net.** Refuse to apply an audit that would remove more
 *      than 50% of entries — the LLM is asked to be conservative
 *      ("when in doubt, KEEP") and parse failures keep everything.
 *
 * `maybeAuditMemories` is the cheap per-extraction hook: it bumps a
 * counter and only actually audits every Nth call.
 */

import type { MemoryEntry } from '../../types';
import type { MemoryStore } from './store';
import type { LlmCaller } from './extract';

export const FINGERPRINT_KEY = 'slime_memory_fingerprint';
export const AUDIT_COUNTER_KEY = 'slime_memory_audit_counter';
/** Maximum share of entries a single audit may remove. */
export const MAX_REMOVAL_RATIO = 0.5;

export interface AuditDeps {
  store: MemoryStore;
  llm: LlmCaller;
  /** Simple string key-value persistence (fingerprint + counter). */
  kv: { get(key: string): string | null; set(key: string, value: string): void };
  generateId: () => string;
  now: () => number;
}

export interface AuditOutcome {
  before: number;
  after: number;
  /** Skipped: fingerprint unchanged (or LLM response unparsable). */
  skipped?: boolean;
  /** Aborted: the LLM proposed removing more than 50% of entries. */
  unsafe?: boolean;
}

/** FNV-1a 32-bit hash, hex-encoded — cheap deterministic fingerprint. */
export function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

/** Stable fingerprint of a set of entries (order-independent). */
export function fingerprint(entries: readonly Pick<MemoryEntry, 'id' | 'content' | 'category'>[]): string {
  const sorted = [...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const text = sorted.map((e) => `${e.id}|${e.category}|${e.content}`).join('\n');
  return fnv1a(text);
}

function buildAuditPrompt(entries: MemoryEntry[]): string {
  const list = entries.map((e) => `- [${e.id}] (${e.category}) ${e.content}`).join('\n');
  return `You are auditing a user memory store. Merge duplicate entries and drop junk, but be CONSERVATIVE: when in doubt, KEEP.
Return a JSON array of the entry IDs to keep, e.g. ["id-1", "id-3"]. Return ALL ids if nothing should change.
Entries:
${list}`;
}

/**
 * Parse the LLM's keep-list. Returns `null` when the response is
 * unparsable (caller keeps everything — "when in doubt, KEEP").
 */
function parseAuditResponse(raw: string, knownIds: Set<string>): string[] | null {
  const match = raw.match(/\[[\s\S]*\]/);
  if (!match) return null;
  try {
    const parsed: unknown = JSON.parse(match[0]);
    if (!Array.isArray(parsed)) return null;
    return parsed
      .filter((id): id is string => typeof id === 'string' && knownIds.has(id))
      .filter((id, i, arr) => arr.indexOf(id) === i);
  } catch {
    return null;
  }
}

/**
 * Run one audit pass. Returns the outcome; never throws. An outcome
 * with `skipped` or `unsafe` means nothing was changed.
 */
export async function auditMemories(deps: AuditDeps): Promise<AuditOutcome> {
  const entries = await deps.store.list();
  const before = entries.length;
  if (before === 0) return { before: 0, after: 0, skipped: true };

  const fp = fingerprint(entries);
  if (deps.kv.get(FINGERPRINT_KEY) === fp) {
    return { before, after: before, skipped: true };
  }

  let keepIds: string[] | null;
  try {
    keepIds = parseAuditResponse(await deps.llm(buildAuditPrompt(entries)), new Set(entries.map((e) => e.id)));
  } catch {
    keepIds = null;
  }
  if (keepIds === null) {
    // Unparsable response — when in doubt, KEEP everything.
    return { before, after: before, skipped: true };
  }

  const removal = before - keepIds.length;
  if (removal > before * MAX_REMOVAL_RATIO) {
    return { before, after: before, unsafe: true };
  }

  const keep = new Set(keepIds);
  for (const entry of entries) {
    if (!keep.has(entry.id)) await deps.store.delete(entry.id);
  }
  deps.kv.set(FINGERPRINT_KEY, fp);
  return { before, after: keepIds.length };
}

/**
 * Cheap per-extraction hook: bump the counter and run an audit every
 * `auditEvery`th call. Returns `null` when no audit ran.
 */
export async function maybeAuditMemories(
  deps: AuditDeps & { auditEvery?: number },
): Promise<AuditOutcome | null> {
  const auditEvery = deps.auditEvery ?? 5;
  const count = Number(deps.kv.get(AUDIT_COUNTER_KEY) ?? '0') + 1;
  deps.kv.set(AUDIT_COUNTER_KEY, String(count));
  if (count % auditEvery !== 0) return null;
  return auditMemories(deps);
}
