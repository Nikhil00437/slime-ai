# Chat Flow Plan — Block State Machine & Agent Orchestrator

**Date:** 2026-06-02
**Owner:** Architecture
**Status:** Draft (proposed)
**See also:** `CONTEXT.md` (domain terms), `docs/adr/0001-focused-contexts.md`,
`docs/adr/0002-test-pure-modules.md`, `docs/adr/0003-chat-flow-state-machine.md`

---

## 1. Scope

The chat flow is the user-facing pipeline that turns a user **Message** into
an LLM response, with **Tool** invocations, code generation, and a right-hand
**Sidebar** that surfaces the model's reasoning, tool execution, and code
output. This document:

1. Maps the **current** flow and its friction.
2. Defines a **target** flow (a block state machine + an agent orchestrator).
3. Sequences the work into small TDD-driven PRs that respect
   `docs/adr/0001` (focused contexts) and `docs/adr/0002` (test pure modules).

It does **not** cover: provider/connection, memory, RAG, the web scraper, or
the loop runner's own internal logic (only how the loop integrates with the
chat flow).

---

## 2. Current flow — what exists

### 2.1 Entry points

- `src/store/AppContext.tsx:1795` — `sendMessage(content, attachments, ...)`
- `src/store/AppContext.tsx:2352` — `runCompletionLoop(currentMessages, loopCount)`
  is the recursive engine.

### 2.2 Pipeline (as it lives today)

```
User submits Message
    ↓
AppContext.sendMessage
    ↓
build initial context (memory, system prompt, tools)
    ↓
runCompletionLoop()
    │
    ├── append streaming assistant Message (activeBlock: null)
    │
    ├── streamChatCompletion({
    │     onChunk(text):                   ← parsed for thinking + code
    │     onToolCalls(deltas):             ← accumulated tool calls
    │     onComplete(usage):               ← finalize + recurse
    │     onError: retry/backoff
    │   })
    │
    ├── onComplete:
    │     finalize assistantSidebar (decide activeBlock from signals)
    │     detect tool calls (native + markdown-JSON fallback)
    │     if (tool calls) →
    │         setIsExecutingTool(true)
    │         handleToolExecution(name, args)  ← fires WITHOUT approval gate
    │         append tool result messages
    │         recurse: runCompletionLoop(extendedContext, count+1)
    │     else →
    │         setIsLoading(false)
    │
    └── (recurse up to N times, loop = N iterations)
```

### 2.3 Sidebar — block transitions live inline

The right-hand **Sidebar** renders one of three blocks (per `CONTEXT.md`):

- **Thinking** — reasoning content (parsed from `<think>`/`<thinking>` tags)
- **Processing** — multi-step **Tool** calls and their results
- **Coding** — code blocks with optional preview (HTML / Markdown / Mermaid / JSON)

The decision of which block is **active** is computed in three places, all
inside `AppContext.runCompletionLoop`:

| Call site | Lines | Trigger |
|-----------|-------|---------|
| `onChunk` | 2434–2438 | Every text chunk |
| `onToolCalls` | 2498 | First tool call delta |
| `onComplete` | 2527–2531 | Stream end |

The decision is a 4-clause ternary that has no name, no tests, and no
single place to reason about. It also has a subtle bug: once a **Coding**
block activates, the **Thinking** tab can become unreachable for the rest
of the message because the ternary preserves the prior `activeBlock` unless
thinking restarts streaming (line 2438, final clause).

### 2.4 Tool execution — approval gate is orphaned

`TOOL_SETTINGS` (`src/types.ts:646–653`) declares `requiresApproval: true`
on `bash`, `browser_act`, and `browser_set_cookies`. The component
`src/components/ToolPermissionPrompt.tsx` exists and is fully built
(176 lines, 30s auto-deny timer, per-tool selection, risk colors). The
state `toolApprovalState` exists in `AppContext`.

But:

- `ToolPermissionPrompt` is never mounted anywhere in the component tree
  (verified by grep — zero imports in `App.tsx` or `ChatPanel.tsx`).
- `runCompletionLoop` calls `handleToolExecution(...)` at line 2643 with
  no `requiresApproval` check.
- `toolApprovalState` is settable but never read.

So the approval flow is **data without behavior**. Sensitive tools fire
without consent.

### 2.5 Tool leveling — three implementations, three formulas

| Location | Formula | Source of truth? |
|----------|---------|------------------|
| `src/api/toolLeveling.ts` (+ test) | `Math.log10(calls+1)*3` with rank lookup | `TOOL_LEVEL_THRESHOLDS` |
| `src/store/ToolContext.tsx:73-87` | Hard-coded 9-threshold ladder (`calls >= N → rank/level`) | Focused context |
| `src/store/AppContext.tsx:1289-1322` | `Math.log10(calls+1)*3` (same as `toolLeveling.ts`) | Monolith |

`recordToolCall` exists in `AppContext` and in `ToolContext` but is never
called from the actual `executeToolWithSettings` `onComplete` callback
(line 786). Tool leveling is **dead state**.

### 2.6 Sidebar — duplicate implementations

| File | Lines | Status |
|------|-------|--------|
| `src/components/AssistantSidebar.tsx` | 556 | Legacy, monolithic, no keyboard shortcuts, no compact mode, no pin |
| `src/components/SidebarManager.tsx` | 330 | Newer, uses 3 child components |
| `src/components/ThinkingSidebar.tsx` | 280 | Child of SidebarManager |
| `src/components/ProcessingSidebar.tsx` | 424 | Child of SidebarManager |
| `src/components/CodingSidebar.tsx` | 525 | Child of SidebarManager |

`App.tsx` mounts `SidebarManager` (the better implementation).
`ChatPanel.tsx:9` imports `AssistantSidebar` but never uses it (the
import is dead). `ChatPanel` is 2,613 lines, so the import was probably
forgotten in a refactor.

---

## 3. Target flow

### 3.1 Concepts

These terms enter the domain language; see `CONTEXT.md` updates.

- **Block State Machine** — a pure `(state, event) → state'` reducer that
  owns the right-hand Sidebar's `activeBlock` decision. Events are
  `thinking-start | thinking-end | code-block | tool-call |
  tool-complete | stream-end`. The reducer is testable in isolation.
- **Agent Orchestrator** — the pure module that drives a **Conversation**
  turn: parses streams, accumulates **Tool** calls, runs the **Block
  State Machine**, decides whether to recurse (for tool results) or stop.
  Replaces the inline `runCompletionLoop` in `AppContext`.
- **Tool Flow** — the seam for: tool-call detection → approval gate →
  execution → tool-level recording → result composition. Reads
  `TOOL_SETTINGS[name].requiresApproval` as data, not as decoration.

### 3.2 Block State Machine (target)

```
                        ┌──────────┐
                        │   IDLE   │  (no active block)
                        └────┬─────┘
                             │ thinking-start
                             ▼
              ┌──────────────────────────────┐
              │          THINKING            │◀──┐
              │  (reasoning streams in)      │   │
              └────┬────────────┬─────────────┘   │
                   │            │                 │
       code-block  │            │ tool-call       │ thinking-end
                   ▼            ▼                 │
              ┌────────┐   ┌────────────┐          │
              │ CODING │   │ PROCESSING │──────────┘
              └───┬────┘   └─────┬──────┘  tool-complete
                  │              │
                  │  stream-end  │ stream-end
                  ▼              ▼
              ┌──────────────────────┐
              │        DONE          │
              └──────────────────────┘
```

Rules:

- `thinking-start` opens **Thinking**; `thinking-end` keeps the
  accumulated content but marks `isStreaming: false`.
- `code-block` switches to **Coding** *only if Thinking is not still
  streaming*; otherwise the block is queued and surfaced after `thinking-end`.
- `tool-call` switches to **Processing** (even if Thinking is active —
  tools interrupt reasoning). `tool-complete` returns to Thinking or
  proceeds to Coding depending on the next chunk.
- `stream-end` finalizes the block (`isStreaming: false`); the final
  `activeBlock` is the *last* event's block (most-recent-wins).

### 3.3 Tool Flow (target)

```
LLM emits tool call
    ↓
Agent Orchestrator collects deltas → assembled ToolCall
    ↓
Tool Flow: read TOOL_SETTINGS[name].requiresApproval
    ↓
  ┌─────────────────────┬──────────────────────┐
  │ false               │ true                 │
  ▼                     ▼                      │
execute           Agent emits                  │
  ↓               APPROVAL_REQUESTED event     │
record leveling   (orchestrator pauses turn)   │
append result     ↓                            │
                  ToolPermissionPrompt mounted │
                  ↓                            │
                  user approves / denies       │
                  ↓                            │
                  Agent emits APPROVAL_RESOLVED│
                  ↓                            │
              ┌───┴────┐                       │
              ▼        ▼                       │
        execute     skip (denial)              │
        ↓           ↓                          │
        record       append denial             │
        leveling     as tool result            │
        append       ↓                          │
        result       continue turn             │
              └───┬────┘                       │
                  ▼                            │
              Agent resumes                    │
              next iteration                   │
                  ↓                            │
              stream-end → turn complete ◀─────┘
```

### 3.4 Wiring (target)

```
User Message
    ↓
AppContext.sendMessage
    ↓
AgentOrchestrator.runTurn(context, deps)
    │
    deps = {
      streamChatCompletion,
      executeTool,            ← single seam for tool execution
      requireApproval,        ← reads TOOL_SETTINGS
      recordLeveling,         ← writes ToolContext
      onBlockStateChange,     ← state machine events
      onMessageUpdate,        ← state sink (AppContext write)
    }
    ↓
    while (!streamEnd) {
      parse chunk → events
      reduce(blockMachine, events)
      if (pendingToolCall) toolFlow.run(call, deps)
      recurse or stop
    }
```

The orchestrator is **pure**: it takes deps, returns events. The
React side (`AppContext`) is the **adapter** that wires it to state
and to the UI.

---

## 4. Pain points (in terms of locality & leverage)

| Friction | Module(s) | Why it hurts |
|----------|-----------|--------------|
| Block transition logic in 3 places | `AppContext.tsx` lines 2434, 2498, 2527 | No **locality** — change requires 3 edits, easy to drift. Zero tests. |
| `parseStreamContent` is a private function | `AppContext.tsx:1168` | Cannot be tested. Already an island of pure logic in a sea of state. |
| `requiresApproval` is data without behavior | `types.ts:629`, `ToolPermissionPrompt.tsx` (orphaned) | User has no consent flow. Security/UX regression. |
| Tool leveling in 3 places, 2 formulas | `toolLeveling.ts`, `ToolContext.tsx`, `AppContext.tsx` | **Shallow module** symptoms — easy to read but not authoritative. |
| Duplicate Sidebar implementations | `AssistantSidebar.tsx` vs `SidebarManager.tsx` | Half the surface area is dead. Pin/shortcuts/compact mode live in one and not the other. |
| `runCompletionLoop` in `AppContext` (440 lines) | `AppContext.tsx:2352-2736` | Couples 4 seams (stream, parse, tool, persist) in one 440-line function. Can't be unit tested. |
| Dead `recordToolCall` callers | `AppContext.tsx:1289` (defined, never called from execution) | Tool leveling state never updates. |
| Dead `AssistantSidebar` import | `ChatPanel.tsx:9` | Half a megabyte of code in the bundle that does nothing. |

---

## 5. Phased plan

Each phase is **one PR ≤ 300 lines**, TDD-driven, conventional commit
prefix. Phases are sequential; later phases can be reordered by user.

### Phase 0 — Pure modules (TDD)

Extract the pure logic out of `AppContext` so it can be tested.

- **0a.** `src/api/agent/parseStreamContent.ts` (+ test)
  - Move lines 1168–1213 of `AppContext.tsx` verbatim.
  - Test: <think> tag open/close, <thinking> alias, malformed input, no tag, partial tag.
  - Commit: `refactor(agent): extract parseStreamContent to pure module`

- **0b.** `src/api/agent/detectCodeBlocks.ts` (+ test)
  - Extract the regex from line 2414 of `AppContext.tsx`.
  - Test: multiple blocks, language tag, no language, nested backticks, empty content.
  - Commit: `refactor(agent): extract detectCodeBlocks to pure module`

- **0c.** `src/api/agent/blockStateMachine.ts` (+ test)
  - New module: pure reducer `(state, event) → state'`.
  - Replaces the 3 inline call sites (2434, 2498, 2527).
  - Test: every transition in §3.2. Plus: most-recent-wins for `stream-end`.
  - Commit: `feat(agent): introduce block state machine`

### Phase 1 — Agent Orchestrator

Move `runCompletionLoop` to `src/api/agent/runTurn.ts` (or
`runCompletion.ts`). This is the largest phase — split into two PRs.

- **1a.** `src/api/agent/runTurn.ts` — the pure orchestrator skeleton
  (signature + a noop stub). Commit: `feat(agent): scaffold runTurn orchestrator`.
- **1b.** Wire the orchestrator to the pure modules (0a–0c). The orchestrator
  emits events; an adapter in `AppContext` consumes them.
  Commit: `refactor(agent): runTurn consumes parseStreamContent + blockStateMachine`.
- **1c.** Replace `runCompletionLoop` body in `AppContext` with a
  call to the orchestrator. Net deletion ≥ 200 lines from `AppContext`.
  Commit: `refactor(app): AppContext delegates to agent.runTurn`.

### Phase 2 — Tool Flow

- **2a.** `src/api/agent/toolFlow.ts` (+ test) — pure function that
  takes a tool call + `TOOL_SETTINGS` and returns either
  `{ kind: 'execute' }` or `{ kind: 'needs-approval' }`.
  Commit: `feat(agent): toolFlow respects requiresApproval`.
- **2b.** Wire `ToolPermissionPrompt` into the orchestrator. The
  orchestrator pauses; the UI mounts the prompt; the user's choice is
  fed back. Commit: `feat(ui): mount ToolPermissionPrompt on approval gate`.
- **2c.** Connect `recordLeveling` to `executeToolWithSettings`'s
  `onComplete` callback. Commit: `feat(tools): wire tool leveling to execution`.

### Phase 3 — Unify tool leveling

- **3a.** Make `src/api/toolLeveling.ts` the single source of truth
  (already has tests). Delete the `ToolContext` copy (lines 73–87 +
  `recordToolCall` at 89–123) and the `AppContext` copy
  (lines 1289–1322, 1325–1361). Use the focused `ToolContext` as the
  React-side adapter, calling `toolLeveling` for the math.
  Commit: `refactor(tools): unify tool leveling to api/toolLeveling`.
- **3b.** `src/store/ToolContext.tsx` test: re-run the 9 ladder
  thresholds through `toolLeveling` to confirm parity, then delete the
  duplicate formulas. Commit: `chore(tools): ToolContext delegates to api/toolLeveling`.

### Phase 4 — UI cleanup

- **4a.** Delete `src/components/AssistantSidebar.tsx`. Remove the
  dead import at `ChatPanel.tsx:9`. Remove the `AssistantSidebar` from
  the components barrel (none exists, so this is just the file).
  Commit: `chore(ui): remove duplicate AssistantSidebar`.
- **4b.** Verify `SidebarManager` is the only right-sidebar surface.
  Commit: `docs(ui): confirm SidebarManager as canonical sidebar`.

### Phase 5 — AppContext slim-down

- **5a.** Move `loopState` / loop methods from `AppContext` to
  `LoopContext` (already exists as skeleton). PR depends on
  `LoopControlPanel` migrating first.
  Commit: `refactor(app): AppContext.loopState moves to LoopContext`.
- **5b.** Move `toolApprovalState` from `AppContext` to `ToolContext`.
  Commit: `refactor(app): toolApprovalState moves to ToolContext`.

These are tracked in `docs/adr/0001` already; this plan just sequences
the work in dependency order.

---

## 6. Out of scope

- The Loop runner's internal logic (start/pause/cancel, history). The
  agent orchestrator's recursion is enough; the loop runner is a
  higher-level driver.
- Provider selection, model discovery, connection status.
- Memory, RAG, Web Scraper.
- The legacy `tensura/` skill system.
- Conversation Markdown serialization to the Vault.

---

## 7. Risks

| Risk | Mitigation |
|------|------------|
| Phase 1 changes the streaming surface; subtle regression in tool recursion | Keep the orchestrator behind a feature flag (`settings.advanced.agentV2`) until parity is verified end-to-end. |
| Tool approval UX breaks flow if always-on | Default `requiresApproval: true` only for tools we know are sensitive. New tools default to false. |
| `recordLeveling` in 3 places is hard to delete | Do 3a + 3b in the same PR, gated by a single test that exercises all entry points. |
| `AssistantSidebar` removal breaks something the user can't see | Grep for every import + every JSX usage. If any, migrate first. |

---

## 8. Done = ?

This plan is **done** when:

1. The block state machine has tests covering every transition.
2. `parseStreamContent`, `detectCodeBlocks`, `blockStateMachine`,
   `toolFlow` are pure modules with full test coverage.
3. `AppContext.runCompletionLoop` is gone — replaced by a call to
   `runTurn`.
4. `ToolPermissionPrompt` is mounted and `requiresApproval` is
   honored end-to-end.
5. `recordToolCall` is called from exactly one place
   (`executeToolWithSettings`'s `onComplete`), and that place uses
   the unified `toolLeveling` math.
6. `AssistantSidebar.tsx` is deleted; the only right-sidebar surface
   is `SidebarManager` + 3 child components.
7. `AppContext.tsx` is under 2,000 lines.
