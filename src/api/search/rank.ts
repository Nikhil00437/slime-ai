/**
 * Search result ranker.
 *
 * Re-orders an array of search results by relevance to the user's
 * query. The score is a sum of per-token contributions:
 *   - 3 points per token found in the title (case-insensitive)
 *   - 1 point per token found in the snippet (case-insensitive)
 *   - divided by `log2(2 + index)` so earlier input positions are
 *     mildly preferred (a tie-breaker, not a heavy weight).
 *
 * Ported from `services/search/ranking.py::rank_search_results` in
 * the Odysseus codebase. The score formula is intentionally simple —
 * when a real semantic ranker is added (PR 10 in FUTURE.md), it
 * supersedes this; for now, the cheap lexical re-order usually lifts
 * the most relevant 1–2 results to the top.
 *
 * Pure: same input, same output, no I/O, no mutation of the input.
 */

export interface RankableResult {
  title: string;
  snippet?: string | null;
}

/**
 * Tokenize a string into lowercase alphanumeric words. Used by the
 * ranker; exported for tests and for any future code that needs
 * the same normalization.
 */
export function tokenize(text: string): string[] {
  if (!text) return [];
  return text.toLowerCase().match(/[a-z0-9][a-z0-9-]*/g) ?? [];
}

function scoreOne(result: RankableResult, qTokens: string[], index: number): number {
  const title = (result.title ?? '').toLowerCase();
  const snippet = (result.snippet ?? '').toLowerCase();
  let s = 0;
  for (const t of qTokens) {
    if (title.includes(t)) s += 3;
    if (snippet.includes(t)) s += 1;
  }
  // Position penalty: earlier results get a small boost. log2 grows
  // slowly so this is a tie-breaker, not a heavy weight.
  return s / Math.log2(2 + index);
}

export function rankSearchResults<T extends RankableResult>(
  query: string,
  results: readonly T[],
): T[] {
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return [...results];
  const scored = results.map((r, i) => ({
    r,
    s: scoreOne(r, qTokens, i),
  }));
  // Stable sort: ties preserve input order. `.sort` is stable in
  // all modern engines (Node 12+, all browsers), so this works.
  scored.sort((a, b) => b.s - a.s);
  return scored.map(({ r }) => r);
}
