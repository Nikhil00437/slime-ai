/**
 * Tests for the runTurn orchestrator.
 *
 * The orchestrator drives one Conversation turn: it streams an LLM
 * response, parses thinking/code, reduces the Block State Machine, and
 * either recurses (when the LLM emits tool calls) or finalizes.
 *
 * These tests fake the IO seams (streamChat, executeTool, retry, id-gen,
 * memory) and assert the sequence of emitter events. They are the public
 * contract of runTurn — anything the orchestrator does is observable via
 * the emitter, and the test surface is the recording of those events.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  runTurn,
  waitWithAbort,
  type RunTurnInput,
  type RunTurnDeps,
  type TurnEmitter,
  type StreamChatFn,
  type StreamChatCallbacks,
  type AssistantMessageDraft,
  type ToolResultMessage,
} from './runTurn';
import type { ToolCall } from '../../types';
import { initialBlockState, type BlockState } from './blockStateMachine';
import type { RetryConfig } from '../retry';
import type { ChatMessage, ToolDefinition, ProviderType } from '../../types';

// ---------- Test helpers ----------

/** A recording emitter. Tracks every event for later assertion. */
function makeRecorder(): TurnEmitter & {
  events: Array<{ kind: string; payload: unknown }>;
} {
  const events: Array<{ kind: string; payload: unknown }> = [];
  const record = (kind: string) => (payload: unknown) => events.push({ kind, payload });
  return {
    events,
    appendAssistantMessage: (m) => events.push({ kind: 'appendAssistantMessage', payload: m }),
    patchAssistantMessage: (p) => events.push({ kind: 'patchAssistantMessage', payload: p }),
    appendToolResult: (r) => events.push({ kind: 'appendToolResult', payload: r }),
    recordAgentStep: (n, t) => events.push({ kind: 'recordAgentStep', payload: { stepNumber: n, toolCalls: t } }),
    patchAgentStepWithResults: (r) => events.push({ kind: 'patchAgentStepWithResults', payload: r }),
    setLoading: record('setLoading'),
    setExecutingTools: record('setExecutingTools'),
    setError: record('setError'),
    setStatusText: record('setStatusText'),
    requestToolApproval: (input) => {
      events.push({ kind: 'requestToolApproval', payload: input });
      // Default: approve all. Tests can override.
      return Promise.resolve({
        approvedToolIds: input.toolCalls.map((t) => t.id),
      });
    },
  };
}

/**
 * A fake streamChat that drives the orchestrator with a scripted sequence
 * of chunks, then a completion. The script is consumed left-to-right.
 *
 * - `chunks` are delivered to onChunk in order, one at a time
 * - `toolCallDeltas` (optional) are delivered to onToolCalls in batches
 * - onComplete is called last with `usage` (or undefined)
 * - if `failWith` is set, the stream rejects with that error after chunks
 */
interface StreamScript {
  chunks?: string[];
  toolCallDeltas?: Array<{ index: number; id?: string; function?: { name?: string; arguments?: string } }>;
  usage?: { inputTokens: number; outputTokens: number; totalTokens: number };
  failWith?: Error;
  /** If set, throw synchronously before invoking any callback. */
  syncThrow?: Error;
  /** Emit onError with this message, then a normal onComplete (late watchdog error). */
  errorThenComplete?: string;
}

function makeFakeStream(script: StreamScript): {
  fn: StreamChatFn;
  calls: Array<{ messages: ChatMessage[]; callbacks: StreamChatCallbacks }>;
} {
  const calls: Array<{ messages: ChatMessage[]; callbacks: StreamChatCallbacks }> = [];
  const fn: StreamChatFn = async (args) => {
    calls.push({ messages: args.messages, callbacks: args.callbacks });
    if (script.syncThrow) throw script.syncThrow;
    for (const chunk of script.chunks ?? []) {
      args.callbacks.onChunk(chunk);
    }
    if (script.toolCallDeltas && script.toolCallDeltas.length > 0) {
      args.callbacks.onToolCalls?.(script.toolCallDeltas);
    }
    if (script.errorThenComplete) {
      args.callbacks.onError(script.errorThenComplete);
    }
    if (script.failWith) throw script.failWith;
    await args.callbacks.onComplete(script.usage);
  };
  return { fn, calls };
}

const baseRetry: RetryConfig = {
  maxRetries: 0, // No retries by default — keeps tests fast and deterministic
  baseDelayMs: 0,
  maxDelayMs: 0,
  backoffMultiplier: 1,
  retryableErrors: [],
};

const noopMemory = {
  shouldExtractMemory: () => false,
  extractAndSaveUserInfo: async () => {},
};

let idCounter = 0;
const idGen = () => `id-${++idCounter}`;

const baseInput: RunTurnInput = {
  conversationId: 'conv-1',
  assistantMessageId: 'msg-1',
  modelId: 'gpt-4',
  modelProvider: 'openai' as ProviderType,
  baseUrl: 'https://api.example.com',
  apiKey: 'sk-test',
  messages: [{ id: 'u1', role: 'user', content: 'Hello', model: '', provider: 'openai', timestamp: 0 }],
  systemPrompt: 'You are a helpful assistant.',
  temperature: 0.7,
  maxTokens: 1024,
  imageAttachments: [],
  nativeTools: [],
  loopCount: 0,
  signal: new AbortController().signal,
};

beforeEach(() => {
  idCounter = 0;
});

// ---------- Tests ----------

describe('runTurn — basic streaming', () => {
  it('emits loading=true, appendAssistantMessage, then patches for a plain text stream', async () => {
    const stream = makeFakeStream({ chunks: ['Hello', ' world'], usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7 } });
    const emitter = makeRecorder();
    const deps: RunTurnDeps = {
      streamChat: stream.fn,
      executeTool: vi.fn(),
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
    };

    const result = await runTurn(baseInput, deps);

    expect(result.finished).toBe(true);
    // First: loading on, then the empty assistant message is appended
    expect(emitter.events[0]).toEqual({ kind: 'setLoading', payload: true });
    expect(emitter.events[1]?.kind).toBe('appendAssistantMessage');
    // Final state: loading off
    const last = emitter.events[emitter.events.length - 1];
    expect(last).toEqual({ kind: 'setLoading', payload: false });
    // The assistant message patch should include the final content
    const finalPatch = emitter.events.find((e) => e.kind === 'patchAssistantMessage' && (e.payload as { isStreaming?: boolean }).isStreaming === false);
    expect(finalPatch).toBeDefined();
    const finalPayload = finalPatch!.payload as Partial<AssistantMessageDraft>;
    expect(finalPayload.content).toBe('Hello world');
    expect(finalPayload.usage).toEqual({ inputTokens: 5, outputTokens: 2, totalTokens: 7 });
  });

  it('records thinking content in the sidebar when the stream emits <think> tags', async () => {
    const stream = makeFakeStream({ chunks: ['<think>Reasoning here.</think>The answer.'] });
    const emitter = makeRecorder();
    const deps: RunTurnDeps = {
      streamChat: stream.fn,
      executeTool: vi.fn(),
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
    };

    await runTurn(baseInput, deps);

    // The final assistantSidebar should have a thinking block and the
    // content stripped of the think tags.
    const patches = emitter.events.filter((e) => e.kind === 'patchAssistantMessage');
    const lastPatch = patches[patches.length - 1]?.payload as Partial<AssistantMessageDraft>;
    expect(lastPatch.content).toBe('The answer.');
    expect(lastPatch.assistantSidebar?.thinking?.content).toBe('Reasoning here.');
  });

  it('records detected code blocks in the sidebar', async () => {
    const stream = makeFakeStream({ chunks: ['Here:\n```js\nconst x = 1;\n```'] });
    const emitter = makeRecorder();
    const deps: RunTurnDeps = {
      streamChat: stream.fn,
      executeTool: vi.fn(),
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
    };

    await runTurn(baseInput, deps);

    const patches = emitter.events.filter((e) => e.kind === 'patchAssistantMessage');
    const lastPatch = patches[patches.length - 1]?.payload as Partial<AssistantMessageDraft>;
    expect(lastPatch.assistantSidebar?.coding?.blocks).toHaveLength(1);
    expect(lastPatch.assistantSidebar?.coding?.blocks[0]?.language).toBe('js');
    expect(lastPatch.assistantSidebar?.coding?.blocks[0]?.code).toBe('const x = 1;\n');
  });
});

describe('runTurn — abort', () => {
  it('returns immediately when the signal is already aborted, without calling the stream', async () => {
    const stream = makeFakeStream({ chunks: ['will not see this'] });
    const emitter = makeRecorder();
    const controller = new AbortController();
    controller.abort();
    const deps: RunTurnDeps = {
      streamChat: stream.fn,
      executeTool: vi.fn(),
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
    };

    const result = await runTurn({ ...baseInput, signal: controller.signal }, deps);

    expect(result.finished).toBe(false);
    expect(stream.calls).toHaveLength(0);
    expect(emitter.events.find((e) => e.kind === 'appendAssistantMessage')).toBeUndefined();
  });
});

describe('runTurn — tool calls', () => {
  it('emits a tool call, executes the tool, appends the result, and recurses with one more turn', async () => {
    // First stream: emits a native tool call, then completes.
    // Second stream (the recursion): emits a plain text answer, then completes.
    const stream1 = makeFakeStream({
      chunks: ['Calling a tool...'],
      toolCallDeltas: [
        { index: 0, id: 'tc-1', function: { name: 'calculate', arguments: '{"expr":"2+2"}' } },
      ],
    });
    const stream2 = makeFakeStream({ chunks: ['The result is 4.'] });
    const calls: StreamChatFn[] = [stream1.fn, stream2.fn];
    const streamChat: StreamChatFn = (args) => calls.shift()!(args);
    const emitter = makeRecorder();

    const executeTool = vi.fn(async (name: string) => {
      expect(name).toBe('calculate');
      return '4';
    });

    const deps: RunTurnDeps = {
      streamChat,
      executeTool,
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
    };

    const result = await runTurn(baseInput, deps);

    expect(result.finished).toBe(true);
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(executeTool).toHaveBeenCalledWith('calculate', { expr: '2+2' });

    // The assistant should have been patched with the tool call
    const tcPatch = emitter.events.find(
      (e) => e.kind === 'patchAssistantMessage' && Array.isArray((e.payload as { toolCalls?: unknown[] }).toolCalls)
    );
    expect(tcPatch).toBeDefined();

    // The tool result should have been appended
    const resultAppend = emitter.events.find((e) => e.kind === 'appendToolResult');
    expect(resultAppend).toBeDefined();
    const results = (resultAppend!.payload as ToolResultMessage[]);
    expect(results).toHaveLength(1);
    expect(results[0]?.role).toBe('tool');
    expect(results[0]?.content).toBe('4');
    expect(results[0]?.toolCallId).toBe('tc-1');

    // The second stream's messages should include the tool result
    expect(stream2.calls).toHaveLength(1);
    const secondMessages = stream2.calls[0]?.messages ?? [];
    expect(secondMessages.some((m) => m.role === 'tool' && m.content === '4')).toBe(true);
  });

  it('parses markdown JSON tool calls when the provider does not emit native deltas', async () => {
    const stream = makeFakeStream({
      chunks: ['Sure, calling:\n```json\n[{"name":"calculate","arguments":{"expr":"7*6"}}]\n```'],
    });
    const emitter = makeRecorder();
    const executeTool = vi.fn(async () => '42');
    const stream2 = makeFakeStream({ chunks: ['The result is 42.'] });
    const calls: StreamChatFn[] = [stream.fn, stream2.fn];
    const streamChat: StreamChatFn = (args) => calls.shift()!(args);

    const deps: RunTurnDeps = {
      streamChat,
      executeTool,
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
    };

    const result = await runTurn(baseInput, deps);

    expect(result.finished).toBe(true);
    expect(executeTool).toHaveBeenCalledWith('calculate', { expr: '7*6' });
  });

  it('returns finished=true without recursion when no tool calls are emitted', async () => {
    const stream = makeFakeStream({ chunks: ['No tools here.'] });
    const emitter = makeRecorder();
    const executeTool = vi.fn();
    const deps: RunTurnDeps = {
      streamChat: stream.fn,
      executeTool,
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
    };

    const result = await runTurn(baseInput, deps);

    expect(result.finished).toBe(true);
    expect(executeTool).not.toHaveBeenCalled();
    expect(emitter.events.find((e) => e.kind === 'appendToolResult')).toBeUndefined();
  });
});

describe('runTurn — retry', () => {
  it('retries on retryable errors and succeeds on the second attempt', async () => {
    const fail = makeFakeStream({ syncThrow: new Error('ECONNREFUSED'), chunks: [] });
    const succeed = makeFakeStream({ chunks: ['Recovered.'] });
    const calls: StreamChatFn[] = [fail.fn, succeed.fn];
    const streamChat: StreamChatFn = (args) => calls.shift()!(args);
    const emitter = makeRecorder();

    const deps: RunTurnDeps = {
      streamChat,
      executeTool: vi.fn(),
      retry: {
        getRetryConfig: () => ({ ...baseRetry, maxRetries: 2, retryableErrors: [500] }),
        isRetryableError: (msg) => msg.toLowerCase().includes('econnrefused'),
        calculateRetryDelay: () => 0,
      },
      emitter,
      generateId: idGen,
      memory: noopMemory,
    };

    const result = await runTurn(baseInput, deps);

    expect(result.finished).toBe(true);
    const finalPatch = emitter.events
      .filter((e) => e.kind === 'patchAssistantMessage')
      .slice(-1)[0]?.payload as Partial<AssistantMessageDraft>;
    expect(finalPatch.content).toBe('Recovered.');
  });

  it('does not retry on non-retryable errors and emits setError', async () => {
    const fail = makeFakeStream({ syncThrow: new Error('invalid api key') });
    const emitter = makeRecorder();
    const deps: RunTurnDeps = {
      streamChat: fail.fn,
      executeTool: vi.fn(),
      retry: {
        getRetryConfig: () => ({ ...baseRetry, maxRetries: 3, retryableErrors: [500] }),
        isRetryableError: () => false,
        calculateRetryDelay: () => 0,
      },
      emitter,
      generateId: idGen,
      memory: noopMemory,
    };

    const result = await runTurn(baseInput, deps);

    expect(result.finished).toBe(false);
    expect(fail.calls).toHaveLength(1);
    const errorEvent = emitter.events.find((e) => e.kind === 'setError' && (e.payload as string | null) !== null);
    expect(errorEvent).toBeDefined();
  });

  it('patches the failure onto the assistant message so the chat panel can render it', async () => {
    const fail = makeFakeStream({ syncThrow: new Error('invalid api key') });
    const emitter = makeRecorder();
    const deps: RunTurnDeps = {
      streamChat: fail.fn,
      executeTool: vi.fn(),
      retry: {
        getRetryConfig: () => ({ ...baseRetry, maxRetries: 3, retryableErrors: [500] }),
        isRetryableError: () => false,
        calculateRetryDelay: () => 0,
      },
      emitter,
      generateId: idGen,
      memory: noopMemory,
    };

    const result = await runTurn(baseInput, deps);

    expect(result.finished).toBe(false);
    const errorPatch = emitter.events
      .filter((e) => e.kind === 'patchAssistantMessage')
      .map((e) => e.payload as Partial<AssistantMessageDraft>)
      .find((p) => p.error !== undefined);
    // The in-flight message must carry the error, target the right message id,
    // and clear isStreaming so persistence and the UI unstick.
    expect(errorPatch).toMatchObject({
      id: 'msg-1',
      isStreaming: false,
      error: 'invalid api key',
    });
    expect(emitter.events.some((e) => e.kind === 'setLoading' && e.payload === false)).toBe(true);
  });

  it('does not retry when a late onError is followed by a normal complete', async () => {
    const first = makeFakeStream({
      chunks: ['Calling a tool...'],
      toolCallDeltas: [
        { index: 0, id: 'tc-1', function: { name: 'calculate', arguments: '{"expr":"2+2"}' } },
      ],
      errorThenComplete: 'Stream inactivity timeout after 10000ms',
    });
    const second = makeFakeStream({ chunks: ['The result is 4.'] });
    const third = makeFakeStream({ chunks: ['The result is 4. (retry)'] });
    const fourth = makeFakeStream({ chunks: ['The result is 4. (retry 2)'] });
    const queue = [first.fn, second.fn, third.fn, fourth.fn];
    let invocations = 0;
    const streamChat: StreamChatFn = (args) => {
      invocations++;
      return queue.shift()!(args);
    };
    const emitter = makeRecorder();
    const executeTool = vi.fn(async () => '4');

    const deps: RunTurnDeps = {
      streamChat,
      executeTool,
      retry: {
        getRetryConfig: () => ({ ...baseRetry, maxRetries: 2, retryableErrors: [500] }),
        isRetryableError: (msg) => msg.toLowerCase().includes('timeout'),
        calculateRetryDelay: () => 0,
      },
      emitter,
      generateId: idGen,
      memory: noopMemory,
    };

    const result = await runTurn(baseInput, deps);

    expect(result.finished).toBe(true);
    // First stream plus the one recursion after the tool result; the late
    // watchdog error must not trigger a fresh attempt that re-runs the tool.
    expect(invocations).toBe(2);
    expect(executeTool).toHaveBeenCalledTimes(1);
  });
});

describe('runTurn — disabled tools', () => {
  it('does not execute a tool the user disabled and returns a denied result', async () => {
    const stream = makeFakeStream({
      chunks: ['ok'],
      toolCallDeltas: [
        { index: 0, id: 'tc-1', function: { name: 'run_code', arguments: '{"code":"1+1"}' } },
      ],
    });
    const stream2 = makeFakeStream({ chunks: ['Understood.'] });
    const calls: StreamChatFn[] = [stream.fn, stream2.fn];
    const streamChat: StreamChatFn = (args) => calls.shift()!(args);
    const emitter = makeRecorder();
    const executeTool = vi.fn();
    const recordLeveling = vi.fn();

    const deps: RunTurnDeps = {
      streamChat,
      executeTool,
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
      recordLeveling,
      toolSettings: {
        run_code: { enabled: false, requiresVault: false, description: 'Run code', category: 'utility' },
      },
    };

    const result = await runTurn(baseInput, deps);

    expect(result.finished).toBe(true);
    expect(executeTool).not.toHaveBeenCalled();
    expect(recordLeveling).not.toHaveBeenCalled();

    const resultAppend = emitter.events.find((e) => e.kind === 'appendToolResult');
    expect(resultAppend).toBeDefined();
    const results = resultAppend!.payload as ToolResultMessage[];
    expect(results[0]?.content).toContain('run_code');
    expect(results[0]?.content).toContain('disabled by the user');
  });
});

describe('runTurn — memory extraction', () => {
  it('triggers memory extraction when the user message contains a trigger phrase', async () => {
    const stream = makeFakeStream({ chunks: ['Noted!'] });
    const emitter = makeRecorder();
    const extractAndSaveUserInfo = vi.fn(async () => {});
    const shouldExtractMemory = vi.fn(() => true);

    const deps: RunTurnDeps = {
      streamChat: stream.fn,
      executeTool: vi.fn(),
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: { shouldExtractMemory, extractAndSaveUserInfo },
    };

    await runTurn(baseInput, deps);

    expect(shouldExtractMemory).toHaveBeenCalled();
    expect(extractAndSaveUserInfo).toHaveBeenCalledWith('Hello', 'Noted!');
  });

  it('charges memory extraction usage to the assistant message', async () => {
    const stream = makeFakeStream({
      chunks: ['Noted!'],
      usage: { inputTokens: 5, outputTokens: 5, totalTokens: 10 },
    });
    const emitter = makeRecorder();
    const extractAndSaveUserInfo = vi.fn(async () => ({
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: 30,
    }));
    const shouldExtractMemory = vi.fn(() => true);

    const deps: RunTurnDeps = {
      streamChat: stream.fn,
      executeTool: vi.fn(),
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: { shouldExtractMemory, extractAndSaveUserInfo },
    };

    await runTurn(baseInput, deps);

    const patches = emitter.events.filter((e) => e.kind === 'patchAssistantMessage');
    const patch = patches[patches.length - 1];
    expect(patch).toBeDefined();
    const message = patch!.payload as AssistantMessageDraft;
    expect(message.usage).toEqual({ inputTokens: 15, outputTokens: 25, totalTokens: 40 });
  });
});

describe('runTurn — tool approval flow', () => {
  // Settings where `bash` requires approval but `calculate` does not.
  const settings = {
    bash: { enabled: true, requiresVault: false, description: '', category: 'utility' as const, requiresApproval: true },
    calculate: { enabled: true, requiresVault: false, description: '', category: 'utility' as const },
  };

  it('requests user approval before executing a tool that requires it', async () => {
    const stream = makeFakeStream({
      chunks: ['Running bash...'],
      toolCallDeltas: [
        { index: 0, id: 'tc-1', function: { name: 'bash', arguments: '{"cmd":"ls"}' } },
      ],
    });
    const stream2 = makeFakeStream({ chunks: ['Listed files.'] });
    const calls: StreamChatFn[] = [stream.fn, stream2.fn];
    const streamChat: StreamChatFn = (args) => calls.shift()!(args);
    const emitter = makeRecorder();
    const executeTool = vi.fn(async () => 'output');

    const deps: RunTurnDeps = {
      streamChat,
      executeTool,
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
      toolSettings: settings,
    };

    await runTurn(baseInput, deps);

    const approval = emitter.events.find((e) => e.kind === 'requestToolApproval');
    expect(approval).toBeDefined();
    expect(executeTool).toHaveBeenCalledWith('bash', { cmd: 'ls' });
  });

  it('approves a single tool call by id, not every call sharing its name', async () => {
    const stream = makeFakeStream({
      chunks: ['Running commands...'],
      toolCallDeltas: [
        { index: 0, id: 'tc-1', function: { name: 'bash', arguments: '{"cmd":"ls"}' } },
        { index: 1, id: 'tc-2', function: { name: 'bash', arguments: '{"cmd":"rm -rf /"}' } },
      ],
    });
    const stream2 = makeFakeStream({ chunks: ['Done.'] });
    const calls: StreamChatFn[] = [stream.fn, stream2.fn];
    const emitter = makeRecorder();
    emitter.requestToolApproval = vi.fn(async () => ({ approvedToolIds: ['tc-1'] }));
    const executeTool = vi.fn(async () => 'output');

    await runTurn(baseInput, {
      streamChat: (args) => calls.shift()!(args),
      executeTool,
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
      toolSettings: settings,
    });

    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(executeTool).toHaveBeenCalledWith('bash', { cmd: 'ls' });
    expect(executeTool).not.toHaveBeenCalledWith('bash', { cmd: 'rm -rf /' });
  });

  it('does not request approval for tools that do not require it', async () => {
    const stream = makeFakeStream({
      chunks: ['Calculating...'],
      toolCallDeltas: [
        { index: 0, id: 'tc-1', function: { name: 'calculate', arguments: '{"expr":"2+2"}' } },
      ],
    });
    const stream2 = makeFakeStream({ chunks: ['4'] });
    const calls: StreamChatFn[] = [stream.fn, stream2.fn];
    const streamChat: StreamChatFn = (args) => calls.shift()!(args);
    const emitter = makeRecorder();
    const executeTool = vi.fn(async () => '4');

    const deps: RunTurnDeps = {
      streamChat,
      executeTool,
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
      toolSettings: settings,
    };

    await runTurn(baseInput, deps);

    expect(emitter.events.find((e) => e.kind === 'requestToolApproval')).toBeUndefined();
    expect(executeTool).toHaveBeenCalledWith('calculate', { expr: '2+2' });
  });

  it('appends a [denied by user] tool result and skips execution when the user denies', async () => {
    const stream = makeFakeStream({
      chunks: ['Trying bash...'],
      toolCallDeltas: [
        { index: 0, id: 'tc-1', function: { name: 'bash', arguments: '{"cmd":"rm -rf /"}' } },
      ],
    });
    const stream2 = makeFakeStream({ chunks: ['OK, I will not run that.'] });
    const calls: StreamChatFn[] = [stream.fn, stream2.fn];
    const streamChat: StreamChatFn = (args) => calls.shift()!(args);
    const emitter = makeRecorder();
    const executeTool = vi.fn();

    // Override the default "approve all" with "approve none".
    emitter.requestToolApproval = async () => ({ approvedToolIds: [] });

    const deps: RunTurnDeps = {
      streamChat,
      executeTool,
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
      toolSettings: settings,
    };

    const result = await runTurn(baseInput, deps);

    expect(result.finished).toBe(true);
    expect(executeTool).not.toHaveBeenCalled();

    const resultAppend = emitter.events.find((e) => e.kind === 'appendToolResult');
    expect(resultAppend).toBeDefined();
    const results = (resultAppend!.payload as ToolResultMessage[]);
    expect(results).toHaveLength(1);
    expect(results[0]?.content).toContain('[denied by user]');
  });
});

describe('runTurn — policy-denied tools', () => {
  it('blocks a tool with rule "deny" without prompting, executing, or leveling', async () => {
    const stream = makeFakeStream({
      chunks: ['ok'],
      toolCallDeltas: [
        { index: 0, id: 'tc-1', function: { name: 'web_search', arguments: '{}' } },
      ],
    });
    const stream2 = makeFakeStream({ chunks: ['fine'] });
    const calls: StreamChatFn[] = [stream.fn, stream2.fn];
    const streamChat: StreamChatFn = (args) => calls.shift()!(args);
    const emitter = makeRecorder();
    emitter.requestToolApproval = vi.fn(async () => ({ approvedToolIds: [] }));
    const executeTool = vi.fn();
    const recordLeveling = vi.fn();

    const settings = {
      web_search: { enabled: true, requiresVault: false, description: 'Web search', category: 'web' as const, rule: 'deny' as const },
    };

    const deps: RunTurnDeps = {
      streamChat,
      executeTool,
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
      recordLeveling,
      toolSettings: settings,
    };

    const result = await runTurn(baseInput, deps);

    expect(result.finished).toBe(true);
    expect(emitter.requestToolApproval).not.toHaveBeenCalled();
    expect(executeTool).not.toHaveBeenCalled();
    expect(recordLeveling).not.toHaveBeenCalled();

    const resultAppend = emitter.events.find((e) => e.kind === 'appendToolResult');
    expect(resultAppend).toBeDefined();
    const results = (resultAppend!.payload as ToolResultMessage[]);
    expect(results).toHaveLength(1);
    expect(results[0]?.content).toContain('[denied by policy]');
  });
});

describe('runTurn — tool leveling', () => {
  it('records a successful tool call after execution', async () => {
    const stream = makeFakeStream({
      chunks: ['ok'],
      toolCallDeltas: [
        { index: 0, id: 'tc-1', function: { name: 'calculate', arguments: '{"expr":"1+1"}' } },
      ],
    });
    const stream2 = makeFakeStream({ chunks: ['2'] });
    const calls: StreamChatFn[] = [stream.fn, stream2.fn];
    const streamChat: StreamChatFn = (args) => calls.shift()!(args);
    const emitter = makeRecorder();
    const executeTool = vi.fn(async () => '2');
    const recordLeveling = vi.fn();

    const deps: RunTurnDeps = {
      streamChat,
      executeTool,
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
      recordLeveling,
    };

    await runTurn(baseInput, deps);

    expect(recordLeveling).toHaveBeenCalledWith('calculate', true);
  });

  it('records a failed tool call when executeTool throws and surfaces a [tool error] result', async () => {
    const stream = makeFakeStream({
      chunks: ['ok'],
      toolCallDeltas: [
        { index: 0, id: 'tc-1', function: { name: 'calculate', arguments: '{}' } },
      ],
    });
    const stream2 = makeFakeStream({ chunks: ['failed'] });
    const calls: StreamChatFn[] = [stream.fn, stream2.fn];
    const streamChat: StreamChatFn = (args) => calls.shift()!(args);
    const emitter = makeRecorder();
    const executeTool = vi.fn(async () => {
      throw new Error('boom');
    });
    const recordLeveling = vi.fn();

    const deps: RunTurnDeps = {
      streamChat,
      executeTool,
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
      recordLeveling,
    };

    // The failure must not reject the whole turn: it becomes a tool-result
    // message the model and the tool-output UI can both see.
    const result = await runTurn(baseInput, deps);

    expect(recordLeveling).toHaveBeenCalledWith('calculate', false);
    expect(result.finished).toBe(true);
    const toolResults = emitter.events
      .filter((e) => e.kind === 'appendToolResult')
      .flatMap((e) => e.payload as ToolResultMessage[]);
    expect(toolResults.some((r) => r.content.includes('[tool error] calculate failed: boom'))).toBe(true);
  });

  it('does not record leveling for tools the user denied', async () => {
    const stream = makeFakeStream({
      chunks: ['ok'],
      toolCallDeltas: [
        { index: 0, id: 'tc-1', function: { name: 'bash', arguments: '{}' } },
      ],
    });
    const stream2 = makeFakeStream({ chunks: ['denied'] });
    const calls: StreamChatFn[] = [stream.fn, stream2.fn];
    const streamChat: StreamChatFn = (args) => calls.shift()!(args);
    const emitter = makeRecorder();
    emitter.requestToolApproval = async () => ({ approvedToolIds: [] });
    const executeTool = vi.fn();
    const recordLeveling = vi.fn();

    const settings = {
      bash: { enabled: true, requiresVault: false, description: '', category: 'utility' as const, requiresApproval: true },
    };

    const deps: RunTurnDeps = {
      streamChat,
      executeTool,
      retry: { getRetryConfig: () => baseRetry, isRetryableError: () => false, calculateRetryDelay: () => 0 },
      emitter,
      generateId: idGen,
      memory: noopMemory,
      recordLeveling,
      toolSettings: settings,
    };

    await runTurn(baseInput, deps);

    expect(recordLeveling).not.toHaveBeenCalled();
  });
});

describe('waitWithAbort', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves immediately when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(waitWithAbort(10_000, controller.signal)).resolves.toBeUndefined();
  });

  it('wakes early when the signal aborts during the delay', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const promise = waitWithAbort(10_000, controller.signal);

    await vi.advanceTimersByTimeAsync(10);
    controller.abort();

    await expect(promise).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});
