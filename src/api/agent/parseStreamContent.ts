/**
 * Parses the accumulated text of an LLM stream into the user-visible
 * `content` and the optional `thinking` block. Both `<think>...</think>`
 * and `<thinking>...</thinking>` are recognized; the first opening tag
 * by position claims the thinking slot. If the matching closing tag has
 * not yet arrived, `isStreamingThinking` is true.
 *
 * The function is pure: same input, same output, no side effects.
 * The shape of the result is the public interface; callers (the
 * Agent Orchestrator and the Block State Machine) consume it.
 *
 * @see docs/CHAT_FLOW.md §3.2 for how this is composed with the
 *      block state machine.
 */

export interface ParsedStreamContent {
  /** Markdown/text after the thinking block — what the user sees. */
  content: string;
  /** Reasoning extracted from inside the thinking block, or null. */
  thinking: string | null;
  /** True while the thinking opening tag has been seen but not the closing one. */
  isStreamingThinking: boolean;
}

const THINK_START_TAGS = ['<think>', '<thinking>'] as const;

/**
 * Split an accumulated LLM stream into the user-visible portion and
 * the (optional) thinking block. The thinking block is the substring
 * between the first opening tag (`<think>` or `<thinking>`) and its
 * matching closing tag (`</think>` or `</thinking>`). Tags must match
 * by type: `<think>` closes with `</think>`, and `<thinking>` closes
 * with `</thinking>`.
 */
export function parseStreamContent(accumulated: string): ParsedStreamContent {
  let startIdx = -1;
  let matchedStartTag: (typeof THINK_START_TAGS)[number] | '' = '';

  for (const tag of THINK_START_TAGS) {
    const idx = accumulated.indexOf(tag);
    if (idx !== -1 && (startIdx === -1 || idx < startIdx)) {
      startIdx = idx;
      matchedStartTag = tag;
    }
  }

  if (startIdx !== -1) {
    const expectedEndTag =
      matchedStartTag === '<think>' ? '</think>' : '</thinking>';
    const endIdx = accumulated.indexOf(
      expectedEndTag,
      startIdx + matchedStartTag.length
    );

    if (endIdx === -1) {
      const thinkingContent = accumulated.substring(
        startIdx + matchedStartTag.length
      );
      const beforeThinking = accumulated.substring(0, startIdx);
      return {
        // Run the post-processor on the user-visible prefix so
        // any prompt-echo / Qwen-prefix leaked from the model
        // before the first think tag is also stripped.
        content: stripThink(beforeThinking),
        thinking: thinkingContent,
        isStreamingThinking: true,
      };
    }

    const thinkingContent = accumulated.substring(
      startIdx + matchedStartTag.length,
      endIdx
    );
    const beforeThinking = accumulated.substring(0, startIdx);
    const afterThinking = accumulated.substring(
      endIdx + expectedEndTag.length
    );
    return {
      // Run the post-processor on the full user-visible portion
      // (before + after the first think block) so any *second*
      // sequential think block, Qwen prefix, or prompt echo is
      // also cleaned up. The `stripThink` post-processor is
      // responsible for the edge cases the primary splitter
      // doesn't catch (see its docstring).
      content: stripThink(beforeThinking + afterThinking),
      thinking: thinkingContent,
      isStreamingThinking: false,
    };
  }

  const untagged = extractUntaggedThinking(accumulated);
  if (untagged) {
    return {
      content: stripThink(untagged.content),
      thinking: untagged.thinking,
      isStreamingThinking: false,
    };
  }

  return {
    // No think block found — the whole accumulated text is
    // user-visible. Still run the post-processor for prompt echoes
    // and Qwen-style prefixes.
    content: stripThink(accumulated),
    thinking: null,
    isStreamingThinking: false,
  };
}

function extractUntaggedThinking(accumulated: string): { thinking: string; content: string } | null {
  if (!accumulated || !REASONING_PREFIX_RE.test(accumulated)) return null;

  // Case 1: Double newline separation
  const doubleNewlineIdx = accumulated.search(/\n\s*\n/);
  if (doubleNewlineIdx !== -1) {
    const thinking = accumulated.substring(0, doubleNewlineIdx).trim();
    const content = accumulated.substring(doubleNewlineIdx).trim();
    if (thinking && content) {
      return { thinking, content };
    }
  }

  // Case 2: Sentence transition to greeting / response (e.g. "...help them.Hello! 👋")
  const transitionMatch = accumulated.match(/^([\s\S]+?[.!?])(?=(?:Hello|Hi|Hey|Sure|Certainly|Here|#|\*\*)[!\sA-Z])/i);
  if (transitionMatch && transitionMatch[1] && transitionMatch[1].length < accumulated.length) {
    const thinking = transitionMatch[1].trim();
    const content = accumulated.substring(transitionMatch[1].length).trim();
    if (thinking && content) {
      return { thinking, content };
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// stripThink — post-processor for the user-visible content.
//
// `parseStreamContent` above handles the *primary* splitter: the first
// `<think>...</think>` (or `<thinking>...</thinking>`) block, and
// pins its behavior with tests. This function is the *defensive
// post-processor* for edge cases the primary splitter doesn't catch:
//
//   1. Multiple sequential `<think>` blocks after the first (the
//      primary splitter only strips the FIRST one; anything after is
//      left in the content).
//   2. Nested `<think><think>...</think></think>` blocks.
//   3. Unclosed `<think>` with no closer.
//   4. Attribute-style tags: `<think time="0.42">`.
//   5. Qwen "Thinking Process:" prefix blocks.
//   6. Leaked prompt echoes: "The user asks: ...", "We need to ...".
//
// All cases are handled by porting `src/text_helpers.py::strip_think`
// from the Odysseus codebase. The `prose` option is opt-in because it
// has a high false-positive rate on legit user content.
//
// This function is also pure and is exported so the Block State Machine
// and the orchestrator can apply it independently of the primary
// splitter.
// ---------------------------------------------------------------------------

export interface StripThinkOptions {
  /** Also strip untagged "reasoning prose" paragraphs. Off by default
   *  because it false-positives on legit user content like
   *  "Looking at the attached file…". Only enable for short
   *  LLM-only outputs. */
  prose?: boolean;
  /** Also strip Qwen "Thinking Process:" blocks and
   *  "The user asks:" / "We need to" leaked prompt echoes.
   *  On by default. */
  promptEcho?: boolean;
}

// Closed `<think>...</think>` (any depth, both `<think>` and `<thinking>`).
// Multi-pass loop in `stripThink` handles nested patterns.
const THINK_CLOSED_RE = /<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>\s*/gi;
// Orphan opening or closing tags that survive after the closed-pass.
const THINK_TAG_RE = /<\/?think(?:ing)?[^>]*>\s*/gi;
// Dangling opener anywhere in the response with no closer — strip
// everything from `<think>` to the end of the string.
const THINK_OPEN_RE = /<think(?:ing)?>[\s\S]*$/i;
// Streaming models occasionally emit `<thinking time="0.42">`-style
// attributes. Normalize to a plain `<think>` so the regexes above
// can catch them.
const THINK_ATTR_RE = /<think(?:ing)?\s+[^>]*>/gi;
const THINK_ATTR_CLOSE_RE = /<\/think(?:ing)?\s+[^>]*>/gi;
// Qwen and a few other models prefix the response with a
// "Thinking Process:" block before the real answer.
const QWEN_THINKING_RE =
  /^Thinking Process:.*?(?=\n\n#|\n\n\*\*|\Z)/is;
// Leaked prompt-echo headers (a few models replay the request
// before answering).
const PROMPT_ECHO_RES = [
  /^The user asks:.*?(?=\n\n#|\n\n\*\*[A-Z]|\Z)/is,
  /^We need to.*?(?=\n\n#|\n\n\*\*[A-Z]|\Z)/is,
];

// Aggressive heuristic for untagged reasoning prose. Off by default.
const REASONING_PREFIX_RE = new RegExp(
  '^\\s*(?:' +
    'the user (?:wants|is|asks|needs|wrote|said|told|messaged|requested)|' +
    "i (?:need|should|have|'ll|will|am going)(?: to)? (?:write|draft|reply|respond|read|check|look|review|consider|think|provide|generate|produce|craft|compose|acknowledge|summarize|answer|give|keep|aim|make|address|focus|use|just|simply|analyze|format|create|build|note|decide)|" +
    'let me (?:think|look|see|check|read|review|consider|draft|write|analyze|format|summarize|create|produce|craft|note|extract|identify|figure)|' +
    'looking at (?:the|this|that)|' +
    '(?:okay|alright|hmm|right|so|well|first|next|now)[,.]?\\s+(?:the|i|let|so|now|this|here)|' +
    'based on (?:the|this|what|context)|' +
    'to (?:draft|write|reply|respond|summarize|answer)' +
    ')\\b',
  'i',
);

function stripReasoningProse(text: string): string {
  if (!text || !text.trim()) return text;
  const paragraphs = text.trim().split(/\n\s*\n/);
  if (paragraphs.length <= 1) return text;
  let lastReasoningIdx = -1;
  for (let i = 0; i < paragraphs.length; i++) {
    if (REASONING_PREFIX_RE.test(paragraphs[i] ?? '')) {
      lastReasoningIdx = i;
    }
  }
  if (lastReasoningIdx < 0) return text;
  const keep = paragraphs.slice(lastReasoningIdx + 1);
  if (keep.length === 0) return (paragraphs[paragraphs.length - 1] ?? '').trim();
  return keep.join('\n\n').trim();
}

export function stripThink(text: string, options?: StripThinkOptions): string {
  if (!text) return '';
  const { prose = false, promptEcho = true } = options ?? {};
  let out = text;
  // Normalize attributes so the closed/open regexes can catch them.
  out = out.replace(THINK_ATTR_RE, '<think>');
  out = out.replace(THINK_ATTR_CLOSE_RE, '</think>');
  // Multi-pass for nested blocks.
  let prev: string | null = null;
  while (prev !== out) {
    prev = out;
    out = out.replace(THINK_CLOSED_RE, '');
  }
  out = out.replace(THINK_OPEN_RE, '');
  out = out.replace(THINK_TAG_RE, '');
  if (promptEcho) {
    out = out.replace(QWEN_THINKING_RE, '');
    for (const re of PROMPT_ECHO_RES) {
      out = out.replace(re, '');
    }
  }
  if (prose) {
    out = stripReasoningProse(out);
  }
  return out.trim();
}
