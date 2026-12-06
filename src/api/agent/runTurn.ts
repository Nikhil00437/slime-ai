/**
 * Agent Orchestrator — runTurn
 *
 * Drives a single Conversation turn: streams an LLM response, parses
 * thinking + code, reduces the Block State Machine, and either recurses
 * (when the LLM emits tool calls) or finalizes.
 *
 * This module is pure. It does not touch React state. All state
 * mutations go through the `emitter` interface, which the React side
 * (AppContext) implements. All IO (LLM streaming, tool execution, retry,
 * memory extraction) is injected as dependencies.
 *
 * See docs/CHAT_FLOW.md §3.2 for the state machine transitions and
 * §4 for the recursion/turn boundaries.
 */
import { parseStreamContent } from './parseStreamContent';
import { detectCodeBlocks } from './detectCodeBlocks';
import {
  initialBlockState,
  reduceBlockState,
  type BlockState,
} from './blockStateMachine';
import {
  decideToolFlow,
  getToolsRequiringApproval,
  type ToolFlowDecision,
} from './toolFlow';
import type { RetryConfig } from '../retry';
import type { TokenUsage } from '../providers';
import type {
  ChatMessage,
  CodeBlock,
  ProcessingStep,
  ProviderType,
  ToolCall,
  ToolSettings,
} from '../../types';

/**
 * Minimal tool shape for native API tool calling. The orchestrator only
 * needs to know that tools have a name and a description; the full
 * schema (parameters, etc.) is opaque to it and passed through to the
 * LLM call.
 */
export interface NativeTool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters?: unknown;
  };
}

// ==================== Public types ====================

export interface AssistantMessageDraft {
  id: string;
  content: string;
  assistantSidebar: BlockState;
  toolCalls?: ToolCall[];
  isStreaming: boolean;
  responseTime?: number;
  usage?: TokenUsage;
  error?: string;
}

export interface ToolResultMessage {
  id: string;
  role: 'tool';
  content: string;
  model: string;
  provider: ProviderType;
  timestamp: number;
  toolCallId?: string;
}

export interface TurnEmitter {
  /** Append the freshly-created assistant message to the conversation. */
  appendAssistantMessage(message: AssistantMessageDraft): void;
  /** Patch fields on the in-flight assistant message (partial). */
  patchAssistantMessage(patch: Partial<AssistantMessageDraft>): void;
  /** Append tool result messages to the conversation. */
  appendToolResult(results: ToolResultMessage[]): void;
  /** Record a new agent step entry (loop index, tool calls). */
  recordAgentStep(stepNumber: number, toolCalls: ToolCall[]): void;
  /** Patch the in-flight agent step with its tool results. */
  patchAgentStepWithResults(results: ToolResultMessage[]): void;
  /** Set the loading state. */
  setLoading(loading: boolean): void;
  /** Set the currently-executing tools (or null when not executing). */
  setExecutingTools(names: string[] | null): void;
  /** Set the user-visible error string (or null to clear). */
  setError(message: string | null): void;
  /** Set a transient status string (e.g. "Retrying (1/2)..."). */
  setStatusText(text: string | null): void;
  /**
   * Pause the turn and ask the user for approval. Resolves with the
   * user's choice. The React side mounts `ToolPermissionPrompt`; the
   * orchestrator waits for the user to click Approve or Deny.
   *
   * - `approvedToolIds` — ids of the approved tool calls (empty if the
   *   user denied all or the prompt timed out). Names are not enough:
   *   a batch can contain several calls to the same tool.
   */
  requestToolApproval(input: {
    toolCalls: Array<{ id: string; name: string; args: unknown }>;
    reason: string;
  }): Promise<{ approvedToolIds: string[] }>;
}

export interface StreamChatCallbacks {
  onChunk: (text: string) => void;
  onToolCalls?: (deltas: ToolCallDelta[]) => void;
  onComplete: (usage?: TokenUsage) => Promise<void> | void;
  onError: (err: string) => void;
}

export interface ToolCallDelta {
  index: number;
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

export interface StreamChatArgs {
  provider: ProviderType;
  baseUrl: string;
  model: string;
  messages: ChatMessage[];
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  apiKey: string;
  callbacks: StreamChatCallbacks;
  imageAttachments: unknown[];
  nativeTools: NativeTool[];
}

export type StreamChatFn = (args: StreamChatArgs) => Promise<void>;

export type ToolExecutorFn = (name: string, args: unknown) => Promise<unknown>;

export interface RetryDeps {
  getRetryConfig: (provider: ProviderType) => RetryConfig;
  isRetryableError: (message: string, config: RetryConfig) => boolean;
  calculateRetryDelay: (config: RetryConfig, attempt: number) => number;
}

export interface MemoryDeps {
  shouldExtractMemory: (userContent: string) => boolean;
  extractAndSaveUserInfo: (userContent: string, assistantContent: string) => Promise<TokenUsage | void>;
}

export interface RunTurnInput {
  conversationId: string;
  assistantMessageId: string;
  modelId: string;
  modelProvider: ProviderType;
  baseUrl: string;
  apiKey: string;
  messages: ChatMessage[];
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  imageAttachments: unknown[];
  nativeTools: NativeTool[];
  loopCount: number;
  signal: AbortSignal;
}

export interface RunTurnDeps {
  streamChat: StreamChatFn;
  executeTool: ToolExecutorFn;
  retry: RetryDeps;
  memory: MemoryDeps;
  emitter: TurnEmitter;
  generateId: () => string;
  /**
   * Tool settings to consult when deciding whether a tool needs user
   * approval. Defaults to the global `TOOL_SETTINGS` if not provided.
   */
  toolSettings?: Record<string, ToolSettings>;
  /**
   * Record a tool call outcome (success or failure) for the leveling
   * system. Called once per executed tool. Denied/skipped tools are
   * NOT recorded (they never ran).
   */
  recordLeveling?: (toolName: string, success: boolean) => void;
}

export interface RunTurnResult {
  finished: boolean;
  loopCount: number;
}

// ==================== runTurn ====================

/**
 * Drive one turn of a Conversation. Returns when the LLM has produced a
 * final response (no more tool calls) or the signal aborts.
 *
 * Self-recursive: when the LLM emits tool calls, runTurn executes them,
 * appends the results to the messages, and recurses.
 */
export async function runTurn(
  input: RunTurnInput,
  deps: RunTurnDeps,
): Promise<RunTurnResult> {
  // Abort check at the top of the loop.
  if (input.signal.aborted) {
    deps.emitter.setLoading(false);
    return { finished: false, loopCount: input.loopCount };
  }

  deps.emitter.setLoading(true);

  const requestStartTime = Date.now();
  const assistantMessageId = input.assistantMessageId;
  let blockState: BlockState = initialBlockState();

  // 1. Append the empty assistant message that this turn will fill in.
  deps.emitter.appendAssistantMessage({
    id: assistantMessageId,
    content: '',
    assistantSidebar: blockState,
    isStreaming: true,
  });

  // Closure state accumulated across the stream callbacks.
  let assistantResponseContent = '';
  const accumulatedToolCalls: Map<number, { id: string; name: string; arguments: string }> = new Map();
  let detectedCodeBlocks: { id: string; language: string; code: string }[] = [];

  // 2. Stream the LLM response, with retry (up to 5 tries). Each attempt shares
  //    or resets closure state as appropriate so retried turns resume cleanly.
  const retryConfig = deps.retry.getRetryConfig(input.modelProvider);
  const maxRetries = Math.max(retryConfig.maxRetries ?? 4, 4);
  let lastError = '';

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (input.signal.aborted) break;

    lastError = '';
    let attemptFailed = false;
    let streamCompleted = false;
    let toolsStarted = false;

    // Reset stream closure state for a fresh attempt if retrying
    if (attempt > 0) {
      assistantResponseContent = '';
      accumulatedToolCalls.clear();
      detectedCodeBlocks = [];

      const retryDelay = deps.retry.calculateRetryDelay(retryConfig, attempt - 1);
      const statusNotice = `[Attempt ${attempt + 1}/${maxRetries + 1}] Stream timed out or stalled (10s limit). Retrying in ${(retryDelay / 1000).toFixed(1)}s...`;

      blockState = reduceBlockState(blockState, {
        type: 'thinking-update',
        content: `> ${statusNotice}\n`,
        isStreaming: true,
      });

      deps.emitter.patchAssistantMessage({
        content: `*${statusNotice}*`,
        assistantSidebar: blockState,
        isStreaming: true,
      });

      if (retryDelay > 0) {
        // Wake immediately if the user stops the turn; otherwise they would
        // wait out the full backoff before the existing abort check below.
        await waitWithAbort(retryDelay, input.signal);
      }
      if (input.signal.aborted) break;
    }

    try {
      await deps.streamChat({
        provider: input.modelProvider,
        baseUrl: input.baseUrl,
        model: input.modelId,
        messages: input.messages,
        systemPrompt: input.systemPrompt,
        temperature: input.temperature,
        maxTokens: input.maxTokens,
        apiKey: input.apiKey,
        callbacks: {
          onChunk: (text) => {
            if (input.signal.aborted) return;
            assistantResponseContent += text;
            const parsed = parseStreamContent(assistantResponseContent);
            detectedCodeBlocks = detectCodeBlocks(parsed.content).map((b) => ({
              id: `code-${b.index + 1}`,
              language: b.language || 'text',
              code: b.code,
            }));
            // Reduce the Block State Machine with the latest signals.
            if (parsed.thinking) {
              blockState = reduceBlockState(blockState, {
                type: 'thinking-update',
                content: parsed.thinking,
                isStreaming: parsed.isStreamingThinking,
              });
            }
            blockState = reduceBlockState(blockState, {
              type: 'code-blocks',
              blocks: detectedCodeBlocks as CodeBlock[],
              isStreaming: true,
            });
            deps.emitter.patchAssistantMessage({
              content: parsed.content,
              assistantSidebar: blockState,
            });
          },
          onToolCalls: (deltas) => {
            for (const delta of deltas) {
              const idx = delta.index ?? 0;
              const existing = accumulatedToolCalls.get(idx);
              if (!existing && delta.id) {
                accumulatedToolCalls.set(idx, {
                  id: delta.id,
                  name: delta.function?.name || '',
                  arguments: delta.function?.arguments || '',
                });
                const steps: ProcessingStep[] = Array.from(
                  accumulatedToolCalls.values(),
                ).map((tc, i) => ({
                  id: tc.id || `step-${i}`,
                  name: tc.name,
                  status: 'running' as const,
                  input: tc.arguments,
                }));
                blockState = reduceBlockState(blockState, {
                  type: 'tool-call-start',
                  tools: Array.from(accumulatedToolCalls.values()).map((tc) => ({
                    id: tc.id || deps.generateId(),
                    type: 'function' as const,
                    function: { name: tc.name, arguments: tc.arguments },
                  })),
                  steps,
                });
                deps.emitter.patchAssistantMessage({
                  toolCalls: Array.from(accumulatedToolCalls.values()).map((tc) => ({
                    id: tc.id || deps.generateId(),
                    type: 'function' as const,
                    function: { name: tc.name, arguments: tc.arguments },
                  })),
                  assistantSidebar: blockState,
                });
              } else if (existing) {
                if (delta.function?.name) existing.name += delta.function.name;
                if (delta.function?.arguments) existing.arguments += delta.function.arguments;
                if (delta.id) existing.id = delta.id;
              }
            }
          },
          onComplete: async (usage) => {
            // A late onError (e.g. the inactivity watchdog) must not turn a
            // stream that then completes successfully into a retry: that
            // would re-issue the request and re-run any tools already executed.
            streamCompleted = true;
            attemptFailed = false;
            lastError = '';
            const responseTime = Date.now() - requestStartTime;
            const parsed = parseStreamContent(assistantResponseContent);

            // Finalize the Block State Machine for this turn.
            if (accumulatedToolCalls.size > 0) {
              const completedSteps: ProcessingStep[] = Array.from(
                accumulatedToolCalls.values(),
              ).map((tc, i) => ({
                id: tc.id || `step-${i}`,
                name: tc.name,
                status: 'completed' as const,
                input: tc.arguments,
              }));
              blockState = reduceBlockState(blockState, {
                type: 'tool-call-complete',
                steps: completedSteps,
              });
            }
            blockState = reduceBlockState(blockState, { type: 'stream-end' });

            // Collect tool calls: native first, markdown fallback.
            let parsedToolCalls: ToolCall[] = [];
            if (accumulatedToolCalls.size > 0) {
              parsedToolCalls = Array.from(accumulatedToolCalls.values()).map((tc) => ({
                id: tc.id || deps.generateId(),
                type: 'function' as const,
                function: { name: tc.name, arguments: tc.arguments },
              }));
            }
            if (parsedToolCalls.length === 0) {
              parsedToolCalls = parseMarkdownToolCalls(assistantResponseContent, deps.generateId);
            }

            // Memory extraction on the final (no-tool) turn. Await it so the
            // extraction's tokens are charged to this turn's message usage.
            let memoryUsage: TokenUsage | undefined;
            const lastUserMessage = [...input.messages]
              .reverse()
              .find((m) => m.role === 'user');
            if (
              lastUserMessage &&
              parsedToolCalls.length === 0 &&
              deps.memory.shouldExtractMemory(lastUserMessage.content)
            ) {
              memoryUsage = await deps.memory
                .extractAndSaveUserInfo(lastUserMessage.content, parsed.content)
                .catch(() => undefined);
            }

            const totalUsage = usage && memoryUsage
              ? {
                  inputTokens: usage.inputTokens + memoryUsage.inputTokens,
                  outputTokens: usage.outputTokens + memoryUsage.outputTokens,
                  totalTokens: usage.totalTokens + memoryUsage.totalTokens,
                }
              : memoryUsage || usage;

            deps.emitter.patchAssistantMessage({
              content: parsed.content,
              assistantSidebar: blockState,
              isStreaming: false,
              responseTime,
              usage: totalUsage,
            });

            if (parsedToolCalls.length > 0 && !input.signal.aborted) {
              toolsStarted = true;
              await executeToolCallsAndRecurse(
                parsedToolCalls,
                input,
                deps,
                accumulatedToolCalls,
                blockState,
              );
            } else {
              deps.emitter.setLoading(false);
            }
          },
          onError: (err) => {
            lastError = err;
            attemptFailed = true;
          },
        },
        imageAttachments: input.imageAttachments,
        nativeTools: input.nativeTools,
      });

      if (input.signal.aborted) {
        // The user stopped the turn (or a new one started). Do not retry or
        // surface an error; keep the partial response already on screen.
        deps.emitter.patchAssistantMessage({ id: input.assistantMessageId, isStreaming: false });
        deps.emitter.setLoading(false);
        return { finished: false, loopCount: input.loopCount };
      }

      if (!attemptFailed && !lastError) {
        // Success — break out of retry loop.
        break;
      }
    } catch (err) {
      if (input.signal.aborted) {
        deps.emitter.patchAssistantMessage({ id: input.assistantMessageId, isStreaming: false });
        deps.emitter.setLoading(false);
        return { finished: false, loopCount: input.loopCount };
      }
      const message = err instanceof Error ? err.message : String(err);
      if (streamCompleted && toolsStarted) {
        // The stream completed and tools may already have run. Retrying
        // would re-execute them, so surface the failure instead of looping.
        deps.emitter.patchAssistantMessage({
          id: input.assistantMessageId,
          isStreaming: false,
          error: message,
        });
        deps.emitter.setError(message);
        deps.emitter.setLoading(false);
        return { finished: false, loopCount: input.loopCount };
      }
      lastError = message;
      attemptFailed = true;
    }

    if (attemptFailed && lastError) {
      const isRetryable = deps.retry.isRetryableError(lastError, retryConfig);
      if (!isRetryable || attempt >= maxRetries) {
        // Write the failure onto the in-flight assistant message so it is
        // visible in the chat panel (not just the transient global toast),
        // and clear its streaming flag so persistence and the UI unstick.
        deps.emitter.patchAssistantMessage({
          id: input.assistantMessageId,
          isStreaming: false,
          error: lastError,
        });
        deps.emitter.setError(lastError);
        deps.emitter.setLoading(false);
        return { finished: false, loopCount: input.loopCount };
      }
    }
  }

  return { finished: true, loopCount: input.loopCount };
}

// ==================== Internals ====================

/**
 * Wait for a delay but resolve early if the signal aborts.
 *
 * Used for retry backoff so Stop takes effect immediately instead of making
 * the caller wait out the full backoff before the abort check.
 */
export function waitWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }

    let timer: ReturnType<typeof setTimeout>;
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };

    timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function formatDeniedResult(toolName: string, decision: ToolFlowDecision | undefined): string {
  if (decision?.kind === 'denied') {
    const label = decision.reason.includes('disabled by the user') ? 'denied by user' : 'denied by policy';
    return `[${label}] ${decision.reason} and was not executed.`;
  }
  return `[denied by user] ${toolName} requires user approval and was not executed.`;
}

/**
 * Execute the parsed tool calls in parallel, append their results to the
 * conversation, update the sidebar to show completion, and recurse.
 */
async function executeToolCallsAndRecurse(
  parsedToolCalls: ToolCall[],
  input: RunTurnInput,
  deps: RunTurnDeps,
  accumulatedToolCalls: Map<number, { id: string; name: string; arguments: string }>,
  blockState: BlockState,
): Promise<void> {
  // Tool Flow: consult `decideToolFlow` for every call. Tools the user
  // blocked with a `deny` rule never run and never prompt (policy).
  // Tools needing approval pause the turn and ask. Tools the user
  // denies are recorded as "denied" tool results so the model can
  // see what happened, and are NOT counted toward tool leveling.
  const toolNames = parsedToolCalls.map((tc) => tc.function.name);
  const decisions = new Map(
    toolNames.map((name) => [name, decideToolFlow(name, deps.toolSettings)]),
  );
  const policyBlockedNames = new Set(
    parsedToolCalls
      .filter((tc) => decisions.get(tc.function.name)?.kind === 'denied')
      .map((tc) => tc.function.name),
  );
  const approvalCalls: ToolCall[] = parsedToolCalls.filter(
    (tc) => decisions.get(tc.function.name)?.kind === 'needs-approval',
  );
  const approvalCallIds = new Set(approvalCalls.map((tc) => tc.id));

  let approvedToolCalls: ToolCall[] = parsedToolCalls;
  if (approvalCalls.length > 0 && !input.signal.aborted) {
    const firstReason =
      decisions.get(approvalCalls[0]!.function.name)?.kind === 'needs-approval'
        ? (decisions.get(approvalCalls[0]!.function.name) as { reason: string }).reason
        : undefined;
    const { approvedToolIds } = await deps.emitter.requestToolApproval({
      toolCalls: approvalCalls.map((tc) => {
        let parsedArgs: unknown = {};
        try {
          parsedArgs = JSON.parse(tc.function.arguments || '{}');
        } catch {
          parsedArgs = {};
        }
        return { id: tc.id, name: tc.function.name, args: parsedArgs };
      }),
      reason: firstReason,
    });
    const approvedIdSet = new Set(approvedToolIds);
    // Calls not in the approval group (rule `allow`, no flag) always run.
    approvedToolCalls = parsedToolCalls.filter(
      (tc) => !approvalCallIds.has(tc.id) || approvedIdSet.has(tc.id),
    );
  }

  // Policy-denied tools are removed from the approved set no matter
  // what — a `deny` rule is not a prompt, it is a block.
  approvedToolCalls = approvedToolCalls.filter((tc) => !policyBlockedNames.has(tc.function.name));

  // Tools that did NOT get approval become "denied" tool results. This
  // keeps the LLM in the loop (it sees what it asked for and what was
  // blocked) without the side effect of executing them.
  const approvedIdSetFinal = new Set(approvedToolCalls.map((tc) => tc.id));
  const deniedResults: ToolResultMessage[] = parsedToolCalls
    .filter((tc) => !approvedIdSetFinal.has(tc.id))
    .map((tc) => ({
      id: deps.generateId(),
      role: 'tool' as const,
      content: formatDeniedResult(tc.function.name, decisions.get(tc.function.name)),
      model: input.modelId,
      provider: input.modelProvider,
      timestamp: Date.now(),
      toolCallId: tc.id,
    }));

  deps.emitter.setExecutingTools(approvedToolCalls.map((tc) => tc.function.name));
  deps.emitter.recordAgentStep(input.loopCount + 1, parsedToolCalls);

  // Execute the approved tool calls. `recordLeveling` is invoked once
  // per executed tool, in a finally block so failures are also counted.
  const executedResults: ToolResultMessage[] = await Promise.all(
    approvedToolCalls.map(async (tc) => {
      let args: unknown = {};
      try {
        args = JSON.parse(tc.function.arguments || '{}');
      } catch {
        args = {};
      }
      let success = false;
      try {
        const res = await deps.executeTool(tc.function.name, args);
        success = true;
        return {
          id: deps.generateId(),
          role: 'tool' as const,
          content: typeof res === 'string' ? res : JSON.stringify(res),
          model: input.modelId,
          provider: input.modelProvider,
          timestamp: Date.now(),
          toolCallId: tc.id,
        };
      } catch (err) {
        // Surface tool failures as tool-result messages so the model (and the
        // user, via the tool output UI) can see what happened instead of the
        // rejection vanishing as an unhandled promise.
        const message = err instanceof Error ? err.message : String(err);
        return {
          id: deps.generateId(),
          role: 'tool' as const,
          content: `[tool error] ${tc.function.name} failed: ${message}`,
          model: input.modelId,
          provider: input.modelProvider,
          timestamp: Date.now(),
          toolCallId: tc.id,
        };
      } finally {
        deps.recordLeveling?.(tc.function.name, success);
      }
    }),
  );

  // Combine executed + denied results. Denied results come last so the
  // LLM sees successful outputs first when reasoning about next steps.
  const results: ToolResultMessage[] = [...executedResults, ...deniedResults];

  deps.emitter.appendToolResult(results);
  deps.emitter.patchAgentStepWithResults(results);

  // Update sidebar with completed steps. The state machine sets
  // activeBlock to 'processing' (the most-recent completed tool wins).
  const resultByCallId = new Map(results.map((r) => [r.toolCallId, r]));
  const completedSteps: ProcessingStep[] = parsedToolCalls.map((tc, i) => ({
    id: tc.id || `step-${i}`,
    name: tc.function.name,
    status: 'completed' as const,
    input: tc.function.arguments,
    output: resultByCallId.get(tc.id)?.content || '',
    endTime: Date.now(),
  }));
  const finalState = reduceBlockState(blockState, {
    type: 'tool-call-complete',
    steps: completedSteps,
  });
  deps.emitter.patchAssistantMessage({ assistantSidebar: finalState });

  deps.emitter.setExecutingTools(null);

  // Build the next context: the prior messages, the assistant message
  // with its tool calls, then the tool results.
  const assistantWithTools: ChatMessage = {
    id: input.assistantMessageId,
    role: 'assistant',
    content:
      Array.from(accumulatedToolCalls.values())
        .map((tc) => tc.arguments)
        .join('\n') || '',
    model: input.modelId,
    provider: input.modelProvider,
    timestamp: Date.now(),
    isStreaming: false,
    toolCalls: parsedToolCalls,
  };
  const nextMessages: ChatMessage[] = [...input.messages, assistantWithTools, ...results];

  // Recurse with the next iteration.
  await runTurn(
    {
      ...input,
      assistantMessageId: deps.generateId(),
      messages: nextMessages,
      loopCount: input.loopCount + 1,
    },
    deps,
  );
}

/**
 * Fallback: parse markdown JSON tool calls for providers that don't
 * emit native tool-call deltas. Returns [] on parse failure.
 */
function parseMarkdownToolCalls(content: string, generateId: () => string): ToolCall[] {
  try {
    const match = content.match(/```(?:json)?\s*(\[\s*{\s*"name"[\s\S]*?\])\s*```/);
    if (!match) return [];
    const parsed = JSON.parse(match[1] as string);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((tc: { name?: string; tool?: string; arguments?: unknown }) => ({
      id: generateId(),
      type: 'function' as const,
      function: {
        name: tc.name || tc.tool || '',
        arguments:
          typeof tc.arguments === 'string'
            ? tc.arguments
            : JSON.stringify(tc.arguments || {}),
      },
    }));
  } catch {
    return [];
  }
}
