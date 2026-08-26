# slime-ai-cpp Conversion Conventions (READ FIRST — binding for all contributors)

This project is the C++20 conversion of the Slime-AI TypeScript codebase
(`../src`, `../electron`). Every non-test TS source file in `src/api/**`,
`src/utils/**`, `src/lib/**`, `src/types*`, and `electron/**` must be ported
here. The React view layer (`src/components/**`, `src/store/**`, `App.tsx`)
remains the prebuilt web bundle (`ui-dist/`) hosted by the native shell;
`scraper/**` stays Python and is supervised by the C++ host.

## Build & layout

- C++20, MSVC, CMake ≥ 3.20. Configure once, build module test targets:
  ```
  cmake -S . -B build -G "Visual Studio 17 2022"
  cmake --build build --config Release --target slime_<module>_tests
  build/bin/Release/slime_<module>_tests.exe     # or ctest --test-dir build
  ```
- `core/` = shared foundation. Modules live in `modules/<name>/` as static
  libs `slime_<name>` + test exe `slime_<name>_tests` (glob-based CMakeLists
  already exist — just add files; delete `placeholder.cpp` when real sources
  exist).
- NEVER edit: root `CMakeLists.txt`, `core/`, `CONVENTIONS.md`, or another
  module's directory. If you need a cross-module header, include it as
  `#include "<module>/<Header>.h"` (the `modules/` root is on the include
  path) and add `target_link_libraries(slime_<yours> PUBLIC slime_<other>)`
  in YOUR module CMakeLists. Keep TS import direction — no new cycles.

## Code style

- One class/file pair per TS file: `runTurn.ts` → `RunTurn.h` + `RunTurn.cpp`,
  placed in your module dir. `#pragma once` in every header.
- Namespaces: `slime::<module>` (e.g. `slime::agent`, `slime::vault`).
  Function/class names mirror the TS exports verbatim (camelCase functions,
  PascalCase types): `selectTools`, `estimateCost`, `class RateLimiter`.
- JSON: use `nlohmann::json` (alias `slime::Json`) for loosely-typed TS
  objects; use the structs in `core/Types.h` (ChatMessage, Conversation,
  Provider, ModelInfo, ToolCall, AppSettings, …) for domain data.
- Errors: return `slime::Result<T>` (core/Result.h) or set an `error` field —
  do not throw across module boundaries.
- No exceptions from parsing: `core/JsonUtils.h` (`json::parse`,
  `json::getOr`, `json::getOpt`) is tolerant like the TS `try/catch
  JSON.parse` idioms.

## Platform mappings (use these, do not invent your own)

| TypeScript                          | C++                                                |
|-------------------------------------|----------------------------------------------------|
| `fetch(...)` (blocking)             | `slime::net::httpFetch(req)` (core/HttpClient.h)   |
| streaming fetch / SSE / NDJSON      | `slime::net::httpStream(req, onChunk, cancel)`     |
| `Date.now()`                        | `slime::time::nowMs()`                             |
| `new Date().toISOString()`          | `slime::time::toIso8601(ms)`                       |
| `Date.parse(iso)`                   | `slime::time::fromIso8601(iso)`                    |
| `crypto.randomUUID()`               | `slime::util::uuid4()`                             |
| `Math.random().toString(36)` ids    | `slime::util::randomId()`                          |
| `localStorage` / IndexedDB          | `slime::storage::LocalStorage` (core/LocalStorage.h) |
| `btoa` / `atob`                     | `slime::crypto::base64Encode/Decode`               |
| `crypto.subtle.digest`              | `slime::crypto::sha256Hex/sha1Hex`                 |
| `encodeURIComponent/decodeURIComponent` | `slime::net::urlEncode/urlDecode`              |
| `console.log/warn/error`            | `SLIME_LOG_INFO/WARN/ERROR` (core/Logger.h)        |
| node/browser fs                     | `slime::fs::*` (core/FileSystem.h)                 |
| `path.join/dirname/basename/extname`| `slime::fs::joinPath/dirName/baseName/extName`     |
| `setTimeout` one-shot               | `std::thread` + `slime::time::sleepMs` or a documented scheduler in your module |
| `async/await`                       | synchronous code, or `std::future`/callbacks for streaming |
| DOM-only APIs (`window`, `document`)| NOT ported — the code lives in the web UI; note it in CONVERSION.md |

## Tests

- Port every corresponding `*.test.ts` / `*.boundary.test.ts` next to the
  module: `modules/<m>/tests/<Topic>.Test.cpp`.
- Use `core/TestFramework.h`: `SLIME_TEST("<suite>", "<name>") { … }` with
  `EXPECT_EQ / EXPECT_TRUE / EXPECT_NEAR / EXPECT_THROW …`. Every test binary
  already has a `test_main.cpp` defining `SLIME_TEST_MAIN` — do not add
  another one.
- No mocking framework: replace `vi.fn()` with small hand-written fake
  structs/lambdas injected where the TS code injected mocks.
- Tests must not touch the network or the real %APPDATA% tree. Set
  `SLIME_DATA_DIR` to a temp dir in tests that persist data, e.g.
  `::_putenv("SLIME_DATA_DIR=<temp>")` before constructing stores. Network
  calls go through injectable transport functions so tests can feed canned
  responses.

## Verification bar (per module)

1. `cmake --build build --config Release --target slime_<module>_tests`
   compiles with zero errors.
2. The test binary runs green (all ported tests pass; no hangs — cap any
   waiting logic).
3. Write `modules/<m>/CONVERSION.md`: one line per TS source file →
   C++ file(s), plus notes on any behavior mapping decisions
   (async→sync, browser API substitutes, etc.).
