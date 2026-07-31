/**
 * Robust JSON parsers for LLM output.
 *
 * LLMs frequently emit JSON wrapped in prose, code fences, or with
 * subtle malformations (truncated arrays, trailing commas, mismatched
 * quotes). The default `JSON.parse` rejects all of these. These
 * helpers follow the same shape as Odysseus's
 * `src/deep_research.py::_parse_json_array` / `_parse_json_object`:
 *
 *   1. Strip ```json / ``` fences.
 *   2. Try a direct `JSON.parse`.
 *   3. If that fails, greedy-match the outermost `[...]` or `{...}`.
 *   4. If the array is truncated, recover the complete quoted strings
 *      that did parse cleanly.
 *
 * Pure: no I/O, no exceptions propagated to the caller.
 */

const CODE_FENCE_OPEN = /^```(?:json)?\s*/i;
const CODE_FENCE_CLOSE = /\s*```\s*$/;

function stripCodeFences(text: string): string {
  return text.replace(CODE_FENCE_OPEN, '').replace(CODE_FENCE_CLOSE, '').trim();
}

/**
 * Parse a JSON array from LLM output. Returns `[]` on any failure.
 *
 * Item coercion rules (a pragmatic TypeScript port of the Odysseus
 * Python `str()` coercion):
 *   - strings → strings (as-is)
 *   - objects/arrays → preserved as-is (so downstream code can
 *     access their fields; the Python `str()` coercion is lossy
 *     for structured items, and TS users almost always want
 *     typed access)
 *   - primitives (numbers, booleans, null) → coerced to strings,
 *     matching the Odysseus behavior for the common
 *     "list of search queries" use case.
 */
export function parseJsonArray<T = string>(text: string): T[] {
  if (!text) return [];
  const cleaned = stripCodeFences(text);

  const coerce = (item: unknown): unknown => {
    if (typeof item === 'object' && item !== null) return item;
    if (typeof item === 'string') return item;
    return String(item);
  };

  // 1. Direct parse
  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed)) {
      return parsed.map(coerce) as T[];
    }
  } catch {
    // fall through
  }

  // 2. Greedy outermost array
  const match = cleaned.match(/\[[\s\S]*\]/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]);
      if (Array.isArray(parsed)) {
        return parsed.map(coerce) as T[];
      }
    } catch {
      // fall through
    }
  }

  // 3. Repair truncated array — recover complete quoted strings
  //    before the truncation point. Each regex match is `"...""`
  //    (the closing quote is required to match), so any truncated
  //    final string without a closer is NOT recovered.
  const arrStart = cleaned.indexOf('[');
  if (arrStart !== -1) {
    const fragment = cleaned.slice(arrStart);
    const completeItems = fragment.match(/"([^"]*)"/g);
    if (completeItems && completeItems.length > 0) {
      return completeItems.map((s) => s.slice(1, -1)) as unknown as T[];
    }
  }

  return [];
}

/**
 * Parse a JSON object from LLM output. Returns `null` on any failure.
 */
export function parseJsonObject<T = Record<string, unknown>>(text: string): T | null {
  if (!text) return null;
  const cleaned = stripCodeFences(text);

  // 1. Direct parse
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // fall through
  }

  // 2. Greedy outermost object
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      return JSON.parse(match[0]) as T;
    } catch {
      // fall through
    }
  }

  return null;
}
