/**
 * Finds triple-backtick fenced code blocks in a string of (typically
 * post-thinking) assistant content. Returns a list of complete blocks;
 * partial / streaming blocks (open but not yet closed) are ignored.
 *
 * The detector is pure: same input, same output, no side effects. The
 * shape of the result is the public interface; the Agent Orchestrator
 * and the Block State Machine consume it. UI concerns (id assignment,
 * preview-type detection, filename inference) live in the caller.
 *
 * @see docs/CHAT_FLOW.md §3.2 for how this is composed with the
 *      block state machine.
 */

export interface ExtractedCodeBlock {
  /** Zero-based position in the source — the caller assigns stable ids. */
  index: number;
  /** The language tag from the opening fence (` ```ts ` → `ts`). Empty if absent. */
  language: string;
  /** The raw code, including the trailing newline that preceded the closing fence. */
  code: string;
}

/**
 * Extract every triple-backtick fenced code block from `content`.
 * Inline single-backtick code is not extracted.
 */
export function detectCodeBlocks(content: string): ExtractedCodeBlock[] {
  const matches = Array.from(content.matchAll(/```(\w+)?\n([\s\S]*?)```/g));
  return matches.map((match, index) => ({
    index,
    language: match[1] ?? '',
    code: match[2] ?? '',
  }));
}
