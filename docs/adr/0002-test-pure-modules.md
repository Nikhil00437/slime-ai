# ADR-0002: Test the pure modules, not the React components

**Status:** Accepted

**Date:** 2026-06-02

## Context

Before this change, the codebase had 103 tests, all of which were
integration-style tests for React contexts (`renderHook`,
`render(<Provider>...)`). Many of the project's most error-prone
modules — the pure logic that drives the product (validation,
sanitization, retry, rate limiting, encryption, prompt templates,
quick replies) — had **zero tests**.

These modules are also the highest leverage for test coverage: a bug
in `sanitizeComplete` is a security incident; a bug in `retry.ts`
silently costs the user money. A bug in a React component is usually
visually obvious and easily fixed.

## Decision

For pure, side-effect-free modules in `src/api/*` and `src/utils/*`:
**the test surface is the module's exported function signatures**. We
add one test file per such module, exercising every public function
through its documented behavior.

For React components and contexts: existing integration tests (via
`render(<Provider>...)`) remain the test surface. We do not add new
unit tests that mount components in isolation; that's a different kind
of friction that the existing tests already cover.

## Consequences

**Good:**
- Pure modules get coverage that exercises behavior through the
  *interface* — the same surface a caller crosses. This is the rule
  from `LANGUAGE.md`: "the interface is the test surface."
- A test that has to change when the implementation changes is
  testing past the interface; we wrote tests in a way that survives
  internal refactors (e.g. we do not test private helper output).
- Where the test exposed a real production bug (e.g. the encryption
  module's `btoa` of non-Latin-1 input), the test pins the *current*
  behavior with a comment pointing at the future fix, rather than
  silently working around it.

**Bad:**
- The 13% of tests that we wrote to pin current (buggy) behavior
  (encryption unicode, mermaidFixer over-application, etc.) are
  documentation, not assertions of correctness. They will need to be
  updated when the underlying production code is fixed. This is
  acceptable because the alternative is silent coverage gaps.

## Compliance

- New tests for pure modules go in `src/<area>/<module>.test.ts`,
  co-located with the module they cover.
- New tests for React contexts go in `src/store/<Context>.test.tsx`,
  co-located with the context.
- New tests for React components are acceptable only if the test
  crosses a meaningful seam (e.g. lazy-loaded code path, error
  boundary, accessibility). Snapshots and shallow renders are
  discouraged.
