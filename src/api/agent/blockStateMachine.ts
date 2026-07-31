/**
 * The Block State Machine.
 *
 * Owns the right-hand **Sidebar**'s `activeBlock` decision. The state is
 * the `AssistantSidebarContent` shape already used by the UI; the
 * events are the stream signals emitted by the **Agent Orchestrator**.
 *
 *   thinking-update    — the model emitted (or finished) thinking
 *   code-blocks        — fenced code blocks were detected in content
 *   tool-call-start    — the model emitted one or more tool calls
 *   tool-call-progress — a running step updated (intermediate output)
 *   tool-call-complete — all tools finished; results filled in
 *   stream-end         — the LLM stream closed
 *
 * `activeBlock` is **derived** from the rest of the state by a single
 * priority function, not assigned per-event. This keeps the rules in
 * one place and makes every transition testable.
 *
 *   priority: processing > coding (if thinking not streaming) > thinking
 *
 * Tools interrupt everything. Live reasoning wins over static code.
 * Completed reasoning yields to completed code.
 *
 * @see docs/CHAT_FLOW.md §3.2 for the transition diagram.
 * @see docs/adr/0003-chat-flow-state-machine.md for the decision.
 */

import type {
  AssistantSidebarContent,
  CodingBlock,
  CodeBlock,
  ProcessingBlock,
  ProcessingStep,
  SidebarBlockType,
  ThinkingBlock,
  ToolCall,
} from '../../types';

export type BlockEvent =
  | { type: 'thinking-update'; content: string; isStreaming: boolean }
  | { type: 'code-blocks'; blocks: CodeBlock[]; isStreaming: boolean }
  | {
      type: 'tool-call-start';
      tools: ToolCall[];
      steps: ProcessingStep[];
    }
  | { type: 'tool-call-progress'; steps: ProcessingStep[] }
  | { type: 'tool-call-complete'; steps: ProcessingStep[] }
  | { type: 'stream-end' };

export type BlockState = AssistantSidebarContent;

/** The starting state of the machine — no block is active, no content yet. */
export function initialBlockState(): BlockState {
  return {
    activeBlock: null,
    thinking: undefined,
    processing: undefined,
    coding: undefined,
  };
}

/**
 * Pure reducer. Same `(state, event)` always produces the same `state'`.
 * The function does not mutate its arguments.
 */
export function reduceBlockState(
  state: BlockState,
  event: BlockEvent
): BlockState {
  switch (event.type) {
    case 'thinking-update':
      return withActiveBlock({
        ...state,
        thinking: toThinkingBlock(event),
      });

    case 'code-blocks':
      // An empty block list is a no-op: the orchestrator emits this
      // signal every chunk, but the sidebar should only appear once
      // there is real content to show.
      if (event.blocks.length === 0) {
        return state;
      }
      return withActiveBlock({
        ...state,
        coding: toCodingBlock(event),
      });

    case 'tool-call-start':
      return withActiveBlock({
        ...state,
        processing: toProcessingBlock(event.steps, true),
      });

    case 'tool-call-progress':
      if (!state.processing) return state;
      return {
        ...state,
        processing: {
          ...state.processing,
          steps: event.steps,
          currentStepId: event.steps[event.steps.length - 1]?.id,
        },
      };

    case 'tool-call-complete':
      if (!state.processing) return state;
      return withActiveBlock({
        ...state,
        processing: {
          ...state.processing,
          steps: event.steps,
          isStreaming: false,
        },
      });

    case 'stream-end':
      return finalizeStreamingFlags(state);
  }
}

// ---------- helpers -------------------------------------------------------

function toThinkingBlock(event: {
  content: string;
  isStreaming: boolean;
}): ThinkingBlock {
  return {
    content: event.content,
    isStreaming: event.isStreaming,
    timestamp: Date.now(),
  };
}

function toCodingBlock(event: {
  blocks: CodeBlock[];
  isStreaming: boolean;
}): CodingBlock {
  const last = event.blocks[event.blocks.length - 1];
  return {
    blocks: event.blocks,
    isStreaming: event.isStreaming,
    currentBlockId: last?.id,
    timestamp: Date.now(),
  };
}

function toProcessingBlock(
  steps: ProcessingStep[],
  isStreaming: boolean
): ProcessingBlock {
  return {
    steps,
    isStreaming,
    currentStepId: steps[steps.length - 1]?.id,
    timestamp: Date.now(),
  };
}

function withActiveBlock(state: BlockState): BlockState {
  return { ...state, activeBlock: selectActiveBlock(state) };
}

/**
 * Choose which block the sidebar should display right now. The priority
 * is the single source of truth for transitions; events do not assign
 * `activeBlock` directly.
 */
function selectActiveBlock(state: BlockState): SidebarBlockType | null {
  // Tools interrupt everything — they are user-actionable and time-sensitive.
  if (state.processing) return 'processing';

  // Completed code beats completed thinking: the user wants the answer.
  // But live reasoning wins over static code: the model is still talking.
  if (state.coding && state.coding.blocks.length > 0) {
    if (!state.thinking?.isStreaming) return 'coding';
  }

  if (state.thinking) return 'thinking';

  return null;
}

function finalizeStreamingFlags(state: BlockState): BlockState {
  const next: BlockState = { ...state };
  if (next.thinking?.isStreaming) {
    next.thinking = { ...next.thinking, isStreaming: false };
  }
  if (next.processing?.isStreaming) {
    next.processing = { ...next.processing, isStreaming: false };
  }
  if (next.coding?.isStreaming) {
    next.coding = { ...next.coding, isStreaming: false };
  }
  return next;
}
