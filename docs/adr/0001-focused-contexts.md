# ADR-0001: Adopt focused React contexts over a monolithic AppContext

**Status:** Accepted (in progress — migration ongoing)

**Date:** 2026-06-02

## Context

`src/store/AppContext.tsx` had grown to 3,474 lines, holding state for
seven distinct domains: Provider, Conversation, Settings, Vault, Tool,
Loop, and Rag. Every state change re-rendered every consumer, every
refactor touched the file, and the type signature was too large to read.

The codebase had already started the migration by creating seven focused
contexts in `src/store/*Context.tsx` plus a composed `AppProvider` in
`src/store/index.tsx`, but `App.tsx` and seven components still imported
from the monolith, and several of the focused contexts were
skeleton-only implementations.

## Decision

We adopt the **focused contexts** (`ProviderContext`, `ConversationContext`,
`SettingsContext`, `VaultContext`, `ToolContext`, `LoopContext`,
`RagContext`) as the canonical state surface, exposed through the
composed `AppProvider` from `src/store/index.tsx`.

The legacy `AppContext.tsx` remains temporarily for components that have
not yet been migrated. New code must use the focused contexts.

The seven new contexts are **deep modules** (one focused state slice per
context) — this is the leverage side of the seam. The `AppProvider`
composition is the external seam; tests can mount any subset of the
providers independently.

## Consequences

**Good:**
- Each domain state change only re-renders its own consumers
- Focused contexts are independently testable (each has its own `.test.tsx`)
- New domains get their own context file; no growth pressure on existing ones
- The composed `AppProvider` is a single, well-typed composition root

**Bad:**
- Until all seven consumer components are migrated, we carry two state
  surfaces in the same tree. This is a transient cost, not a permanent
  one.
- Splitting state means a single operation that touches multiple domains
  (e.g. "send a message" needs Conversation + Tool + Loop + Settings)
  must coordinate through several hooks. The deep module wins here
  because the cross-domain logic is best extracted into an `api/*`
  orchestrator that takes its dependencies, not into yet another
  context.

## Compliance

- **All new code** must use `useProviders`, `useConversations`,
  `useSettings`, `useVault`, `useTools`, `useLoop`, or `useRag`.
- The composed `AppProvider` from `src/store/index.tsx` is the only
  allowed root. Do not re-introduce another `*Provider` next to it.
- Components that still import `useAppContext` from `AppContext.tsx`
  are tracked technical debt; they are migrated one at a time so each
  PR is reviewable.

## Refactor checklist (component-by-component)

- [ ] `App.tsx` — switch to composed `AppProvider`
- [ ] `components/ChatPanel.tsx`
- [ ] `components/Sidebar.tsx`
- [ ] `components/SettingsPanel.tsx`
- [ ] `components/WebScraper.tsx`
- [ ] `components/CommandPalette.tsx`
- [ ] `components/LoopControlPanel.tsx`
- [ ] Delete `src/store/AppContext.tsx` once the last consumer migrates
