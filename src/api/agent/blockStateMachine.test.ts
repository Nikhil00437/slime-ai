import { describe, it, expect } from 'vitest';
import {
  initialBlockState,
  reduceBlockState,
  type BlockEvent,
} from './blockStateMachine';
import type {
  CodeBlock,
  ProcessingStep,
  ToolCall,
} from '../../types';

// ---------- Test fixtures -------------------------------------------------

const sampleThinking = (content: string, isStreaming = true) => ({
  content,
  isStreaming,
  timestamp: 0,
});

const sampleCodeBlocks = (): CodeBlock[] => [
  { id: 'c1', language: 'ts', code: 'const a = 1;\n' },
];

const sampleStep = (overrides: Partial<ProcessingStep> = {}): ProcessingStep => ({
  id: 's1',
  name: 'web_search',
  status: 'running',
  input: '{"q":"x"}',
  ...overrides,
});

const sampleToolCall = (overrides: Partial<ToolCall> = {}): ToolCall => ({
  id: 'tc1',
  type: 'function',
  function: { name: 'web_search', arguments: '{"q":"x"}' },
  ...overrides,
});

// ---------- Initial state -------------------------------------------------

describe('blockStateMachine', () => {
  describe('initialBlockState', () => {
    it('returns a state with no active block and no block content', () => {
      const s = initialBlockState();
      expect(s.activeBlock).toBeNull();
      expect(s.thinking).toBeUndefined();
      expect(s.processing).toBeUndefined();
      expect(s.coding).toBeUndefined();
    });
  });

  // ---------- thinking ---------------------------------------------------

  describe('thinking-update', () => {
    it('activates the thinking block when reasoning starts', () => {
      const next = reduceBlockState(initialBlockState(), {
        type: 'thinking-update',
        content: 'reasoning so far',
        isStreaming: true,
      });
      expect(next.activeBlock).toBe('thinking');
      expect(next.thinking?.content).toBe('reasoning so far');
      expect(next.thinking?.isStreaming).toBe(true);
    });

    it('replaces thinking content on subsequent updates', () => {
      const s1 = reduceBlockState(initialBlockState(), {
        type: 'thinking-update',
        content: 'part 1',
        isStreaming: true,
      });
      const s2 = reduceBlockState(s1, {
        type: 'thinking-update',
        content: 'part 1 + part 2',
        isStreaming: true,
      });
      expect(s2.thinking?.content).toBe('part 1 + part 2');
      expect(s2.activeBlock).toBe('thinking');
    });

    it('keeps thinking active after the stream ends (final state visible)', () => {
      const s1 = reduceBlockState(initialBlockState(), {
        type: 'thinking-update',
        content: 'final reasoning',
        isStreaming: true,
      });
      const s2 = reduceBlockState(s1, {
        type: 'thinking-update',
        content: 'final reasoning',
        isStreaming: false,
      });
      expect(s2.thinking?.isStreaming).toBe(false);
      expect(s2.activeBlock).toBe('thinking');
    });
  });

  // ---------- code-blocks ------------------------------------------------

  describe('code-blocks', () => {
    it('activates coding when code blocks arrive and thinking is not streaming', () => {
      const s1 = reduceBlockState(initialBlockState(), {
        type: 'thinking-update',
        content: 'done',
        isStreaming: false,
      });
      const s2 = reduceBlockState(s1, {
        type: 'code-blocks',
        blocks: sampleCodeBlocks(),
        isStreaming: true,
      });
      expect(s2.coding?.blocks).toHaveLength(1);
      expect(s2.coding?.isStreaming).toBe(true);
      expect(s2.activeBlock).toBe('coding');
    });

    it('does NOT switch to coding if thinking is still streaming (reasoning wins live)', () => {
      const s1 = reduceBlockState(initialBlockState(), {
        type: 'thinking-update',
        content: 'still reasoning...',
        isStreaming: true,
      });
      const s2 = reduceBlockState(s1, {
        type: 'code-blocks',
        blocks: sampleCodeBlocks(),
        isStreaming: true,
      });
      // Coding is recorded, but the active block stays on thinking so
      // the user sees the live reasoning. Coding becomes visible
      // after thinking ends.
      expect(s2.coding?.blocks).toHaveLength(1);
      expect(s2.activeBlock).toBe('thinking');
    });

    it('coding takes over once thinking finishes streaming', () => {
      const s1 = reduceBlockState(initialBlockState(), {
        type: 'thinking-update',
        content: 'reasoning',
        isStreaming: true,
      });
      const s2 = reduceBlockState(s1, {
        type: 'code-blocks',
        blocks: sampleCodeBlocks(),
        isStreaming: true,
      });
      const s3 = reduceBlockState(s2, {
        type: 'thinking-update',
        content: 'reasoning',
        isStreaming: false,
      });
      expect(s3.activeBlock).toBe('coding');
    });

    it('updates coding block list as more code accumulates', () => {
      const s1 = reduceBlockState(initialBlockState(), {
        type: 'code-blocks',
        blocks: [{ id: 'c1', language: 'ts', code: 'a' }],
        isStreaming: true,
      });
      const s2 = reduceBlockState(s1, {
        type: 'code-blocks',
        blocks: [
          { id: 'c1', language: 'ts', code: 'a' },
          { id: 'c2', language: 'ts', code: 'b' },
        ],
        isStreaming: true,
      });
      expect(s2.coding?.blocks).toHaveLength(2);
      expect(s2.coding?.currentBlockId).toBe('c2');
    });
  });

  // ---------- tool calls -------------------------------------------------

  describe('tool-call-start', () => {
    it('activates processing and interrupts any in-progress thinking', () => {
      const s1 = reduceBlockState(initialBlockState(), {
        type: 'thinking-update',
        content: 'mid-thought',
        isStreaming: true,
      });
      const s2 = reduceBlockState(s1, {
        type: 'tool-call-start',
        tools: [sampleToolCall()],
        steps: [sampleStep()],
      });
      expect(s2.activeBlock).toBe('processing');
      expect(s2.processing?.steps).toHaveLength(1);
      expect(s2.processing?.isStreaming).toBe(true);
      // Thinking content is preserved (the user can still see it),
      // it is just no longer the active block.
      expect(s2.thinking?.content).toBe('mid-thought');
    });

    it('activates processing even if coding is active (tools interrupt code preview too)', () => {
      const s1 = reduceBlockState(initialBlockState(), {
        type: 'code-blocks',
        blocks: sampleCodeBlocks(),
        isStreaming: false,
      });
      const s2 = reduceBlockState(s1, {
        type: 'tool-call-start',
        tools: [sampleToolCall()],
        steps: [sampleStep()],
      });
      expect(s2.activeBlock).toBe('processing');
    });

    it('marks the latest step as the current step', () => {
      const s = reduceBlockState(initialBlockState(), {
        type: 'tool-call-start',
        tools: [
          sampleToolCall({ id: 'a' }),
          sampleToolCall({ id: 'b' }),
        ],
        steps: [
          sampleStep({ id: 's-a', name: 'tool_a' }),
          sampleStep({ id: 's-b', name: 'tool_b' }),
        ],
      });
      expect(s.processing?.currentStepId).toBe('s-b');
    });
  });

  describe('tool-call-progress', () => {
    it('updates the step list without changing the active block', () => {
      const s1 = reduceBlockState(initialBlockState(), {
        type: 'tool-call-start',
        tools: [sampleToolCall()],
        steps: [sampleStep({ status: 'running' })],
      });
      const s2 = reduceBlockState(s1, {
        type: 'tool-call-progress',
        steps: [sampleStep({ status: 'completed', output: 'ok' })],
      });
      expect(s2.activeBlock).toBe('processing');
      expect(s2.processing?.steps[0]?.status).toBe('completed');
    });
  });

  describe('tool-call-complete', () => {
    it('marks the processing block as no longer streaming and keeps it active', () => {
      const s1 = reduceBlockState(initialBlockState(), {
        type: 'tool-call-start',
        tools: [sampleToolCall()],
        steps: [sampleStep({ status: 'running' })],
      });
      const s2 = reduceBlockState(s1, {
        type: 'tool-call-complete',
        steps: [sampleStep({ status: 'completed', output: 'ok' })],
      });
      expect(s2.activeBlock).toBe('processing');
      expect(s2.processing?.isStreaming).toBe(false);
    });
  });

  // ---------- stream-end -------------------------------------------------

  describe('stream-end', () => {
    it('flips isStreaming=false on the thinking block when it is the only block', () => {
      const s1 = reduceBlockState(initialBlockState(), {
        type: 'thinking-update',
        content: 'last bit',
        isStreaming: true,
      });
      const s2 = reduceBlockState(s1, { type: 'stream-end' });
      expect(s2.thinking?.isStreaming).toBe(false);
      expect(s2.activeBlock).toBe('thinking');
    });

    it('flips isStreaming=false on the coding block when it is the active block', () => {
      const s1 = reduceBlockState(initialBlockState(), {
        type: 'code-blocks',
        blocks: sampleCodeBlocks(),
        isStreaming: true,
      });
      const s2 = reduceBlockState(s1, { type: 'stream-end' });
      expect(s2.coding?.isStreaming).toBe(false);
    });

    it('flips isStreaming=false on processing when a tool call is active', () => {
      const s1 = reduceBlockState(initialBlockState(), {
        type: 'tool-call-start',
        tools: [sampleToolCall()],
        steps: [sampleStep({ status: 'running' })],
      });
      const s2 = reduceBlockState(s1, { type: 'stream-end' });
      expect(s2.processing?.isStreaming).toBe(false);
    });

    it('most-recent-wins: stream-end leaves activeBlock as it was', () => {
      // After the stream ends, the last block that produced content
      // remains active. (This matches the existing CHAT_FLOW design.)
      const s1 = reduceBlockState(initialBlockState(), {
        type: 'thinking-update',
        content: 'reasoning',
        isStreaming: false,
      });
      const s2 = reduceBlockState(s1, {
        type: 'code-blocks',
        blocks: sampleCodeBlocks(),
        isStreaming: true,
      });
      const s3 = reduceBlockState(s2, {
        type: 'code-blocks',
        blocks: sampleCodeBlocks(),
        isStreaming: false,
      });
      const s4 = reduceBlockState(s3, { type: 'stream-end' });
      expect(s4.activeBlock).toBe('coding');
    });
  });

  // ---------- sequence ---------------------------------------------------

  describe('a realistic full turn', () => {
    it('walks thinking → coding → tool-call → stream-end correctly', () => {
      let s = initialBlockState();
      const events: BlockEvent[] = [
        { type: 'thinking-update', content: 'I need to search the web.', isStreaming: true },
        { type: 'thinking-update', content: 'I need to search the web. Then summarize.', isStreaming: true },
        { type: 'thinking-update', content: 'I need to search the web. Then summarize.', isStreaming: false },
        { type: 'code-blocks', blocks: [], isStreaming: false },
        { type: 'code-blocks', blocks: [{ id: 'c1', language: 'ts', code: 'fetch' }], isStreaming: true },
        { type: 'code-blocks', blocks: [{ id: 'c1', language: 'ts', code: 'fetch' }], isStreaming: false },
        { type: 'tool-call-start', tools: [sampleToolCall()], steps: [sampleStep({ status: 'running' })] },
        { type: 'tool-call-progress', steps: [sampleStep({ status: 'running', output: 'partial' })] },
        { type: 'tool-call-complete', steps: [sampleStep({ status: 'completed', output: 'ok' })] },
        { type: 'stream-end' },
      ];
      const activeHistory: (typeof s.activeBlock)[] = [];
      for (const e of events) {
        s = reduceBlockState(s, e);
        activeHistory.push(s.activeBlock);
      }
      // After thinking ends and code is present, coding wins.
      // A tool call then interrupts and processing takes over.
      expect(activeHistory).toEqual([
        'thinking', // thinking-update
        'thinking', // thinking-update
        'thinking', // thinking-update (end)
        'thinking', // code-blocks (empty)
        'coding',   // code-blocks (first block)
        'coding',   // code-blocks (complete)
        'processing', // tool-call-start
        'processing', // tool-call-progress
        'processing', // tool-call-complete
        'processing', // stream-end
      ]);
    });
  });
});
