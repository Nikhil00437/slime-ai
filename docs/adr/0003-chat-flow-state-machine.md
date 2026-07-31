# ADR-0003: Chat flow is a block state machine + agent orchestrator

**Status:** Accepted (proposed — see `docs/CHAT_FLOW.md` for the full plan)

**Date:** 2026-06-02

## Context

The chat flow turns a user **Message** into an LLM response with
**Tool** invocations, code generation, and a right-hand **Sidebar**
showing one of three block types (**Thinking** / **Processing** /
**Coding**). Today, all of this lives inline in
`src/store/AppContext.tsx:runCompletionLoop` (440 lines, lines
2352–2736) and is decided in three places — `onChunk`, `onToolCalls`,
`onComplete` — with no shared definition of when each block is
active, no tests, and three duplicate tool-leveling implementations.

The approval gate declared in `TOOL_SETTINGS[name].requiresApproval`
is **data without behavior**: `ToolPermissionPrompt.tsx` exists and
is fully built, but is never mounted. The `requiresApproval` flag is
never read in the run path.

This is the friction the user asked to address: the flow exists, but
its seams are buried in a 3,474-line monolith, and the patterns the
domain language describes (one block active at a time per
`CONTEXT.md`) are not enforced anywhere in code.

## Decision

We model the chat flow as two **seams** and one **state machine**:

- **Block State Machine** — a pure `(state, event) → state'` reducer
  in `src/api/agent/blockStateMachine.ts` that owns the right-hand
  Sidebar's `activeBlock` decision. Events: `thinking-start`,
  `thinking-end`, `code-block`, `tool-call`, `tool-complete`,
  `stream-end`. Most-recent-wins for `stream-end`. Tools interrupt
  reasoning. See `docs/CHAT_FLOW.md` §3.2 for the diagram.

- **Agent Orchestrator** — a pure module in
  `src/api/agent/runTurn.ts` that drives a single **Conversation**
  turn: parses streams, accumulates **Tool** calls, runs the block
  state machine, and decides whether to recurse (tool result) or
  stop. Replaces the inline `runCompletionLoop`. Adapters (in
  `AppContext`) wire it to React state and to the Sidebar.

- **Tool Flow** — a pure function in `src/api/agent/toolFlow.ts`
  that takes an assembled `ToolCall` + the user's `TOOL_SETTINGS` and
  returns either `{ kind: 'execute' }` or
  `{ kind: 'needs-approval' }`. The orchestrator pauses on
  `needs-approval`; the UI mounts `ToolPermissionPrompt`; the user's
  choice resolves the pause. `requiresApproval` becomes data that
  drives behavior, not decoration.

The block state machine + orchestrator are **pure** (no React, no
I/O). They get unit tests (per `0002-test-pure-modules.md`).

The orchestrator is **deep**: a small interface (`runTurn(ctx,
deps)`) sits in front of a large amount of behaviour (stream
parsing, tool recursion, block transitions, retry, approval). The
focused contexts (`0001-focused-contexts.md`) provide the React-side
adapters.

## Consequences

**Good:**
- Block transitions live in **one** place (the reducer) with full
  test coverage. Today they live in three places with zero tests.
- The orchestrator is testable end-to-end through its public
  interface (per `0002`). Bugs in stream parsing or tool recursion
  surface as red tests, not as user-facing glitches.
- `requiresApproval` is honored end-to-end. The orphaned
  `ToolPermissionPrompt` becomes load-bearing.
- Tool leveling consolidates from three implementations to one
  (`src/api/toolLeveling.ts` + `ToolContext` adapter).
- The right-hand Sidebar has a single implementation
  (`SidebarManager` + 3 child components). `AssistantSidebar.tsx`
  is deleted.

**Bad:**
- The orchestrator is a new module that has to be learned. Its
  return type (events vs. callbacks) is a design decision that has
  to be made carefully.
- `requiresApproval` is now in the critical path. A bug in the
  approval gate stops the user from running anything. Mitigated by
  Phase 2's feature flag and by `toolFlow` being a pure function
  with full tests.
- The reducer is a small abstraction tax. If we add a fourth block
  type later, the events list grows; the reducer grows; tests
  grow. This is the right kind of tax — the alternative is the
  status quo of an untyped ternary chain.

## Compliance

- New chat-flow code must live in `src/api/agent/`, not in
  `AppContext`. `AppContext` may adapt, but not own.
- The block state machine is the **only** place that decides
  `activeBlock`. `AssistantSidebar`, `SidebarManager`, and the
  per-message `setMessageSidebarActiveBlock` in `AppContext` are
  all **read-only** consumers of state.
- The orchestrator's public interface is its test surface. Tests
  pin the interface, not the implementation.
- `requiresApproval` is read in exactly one place: `toolFlow`. The
  flag is data; the gate is behavior.

## Implementation

See `docs/CHAT_FLOW.md` §5 for the phased PR sequence.

## Refactor checklist (mirrors `0001`)

- [ ] Phase 0a — `parseStreamContent` extracted
- [ ] Phase 0b — `detectCodeBlocks` extracted
- [ ] Phase 0c — `blockStateMachine` introduced
- [ ] Phase 1  — `runTurn` orchestrator replaces `runCompletionLoop`
- [ ] Phase 2  — `ToolPermissionPrompt` mounted; `requiresApproval`
  enforced; `recordLeveling` wired
- [ ] Phase 3  — tool leveling unified to `api/toolLeveling.ts`
- [ ] Phase 4  — `AssistantSidebar.tsx` deleted
- [ ] Phase 5  — `AppContext` slimmed under 2,000 lines
