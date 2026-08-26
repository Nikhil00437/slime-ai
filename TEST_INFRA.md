# E2E Test Infra: Slime-AI Native C++ Host

## Test Philosophy
- **Requirement-Driven & Opaque-Box**: Derived strictly from user specifications (`ORIGINAL_REQUEST.md`) and external contracts (`PROJECT.md § Interface Contracts`). No dependence on internal C++ implementation classes.
- **Methodology**: Category-Partition, Boundary Value Analysis, Pairwise Combinatorial Testing, and Real-World Workload Testing.
- **Progressive Testability**: Verification mechanisms do not require features more complex than what is being tested.

## Feature Inventory & Test Mapping
| # | Feature | Requirement Source | Tier 1 (Count) | Tier 2 (Count) | Tier 3 (Pairwise) |
|---|---------|-------------------|:--------------:|:--------------:|:-----------------:|
| 1 | C++ Native Toolchain & Build | R1, Acceptance §Compilation | 5 | 5 | ✓ |
| 2 | Frameless Window & Controls | R1, Acceptance §Functional | 5 | 5 | ✓ |
| 3 | Titlebar Drag / No-Drag Hit-Testing | R1, IPC Channels | 5 | 5 | ✓ |
| 4 | WebView2 Host & UI Loading | R1, Acceptance §Functional | 5 | 5 | ✓ |
| 5 | `window.slime` JS Bridge Polyfill | R1, R2 | 5 | 5 | ✓ |
| 6 | Window Control IPC (`min`, `max`, `close`, `isMax`) | R2, IPC Channels | 5 | 5 | ✓ |
| 7 | Vault Status & Storage Initialization | R2, IPC Channels | 5 | 5 | ✓ |
| 8 | Vault List Conversations (Sorting/Metadata) | R2, Acceptance §Functional | 5 | 5 | ✓ |
| 9 | Vault Load Conversation (Markdown/YAML parsing) | R2, Acceptance §Functional | 5 | 5 | ✓ |
| 10 | Vault Save Conversation (Markdown/YAML serializer) | R2, Acceptance §Functional | 5 | 5 | ✓ |
| 11 | Vault Delete Conversation (File removal) | R2, Acceptance §Functional | 5 | 5 | ✓ |
| 12 | Inline Marker Preservation (`toolCalls`, `thinking`) | R2, Format Parity | 5 | 5 | ✓ |
| 13 | LLM Stream Dispatch (`chat:send`) | R2, Acceptance §Functional | 5 | 5 | ✓ |
| 14 | SSE / NDJSON Token Streaming (`chat:chunk`) | R2, Acceptance §Functional | 5 | 5 | ✓ |
| 15 | Reasoning Tag Extraction (`<think>` blocks) | R2, Stream Formats | 5 | 5 | ✓ |
| 16 | LLM Stream Cancellation (`chat:cancel`) | R2, Acceptance §Functional | 5 | 5 | ✓ |
| 17 | LLM Stream Done/Error & 10s Inactivity Watchdog | R2, Reliability | 5 | 5 | ✓ |
| 18 | Provider Model Detection (`detectModels`) | R2, Catalogs | 5 | 5 | ✓ |
| 19 | Provider Health Probes (5000ms timeout) | R2, Health Checks | 5 | 5 | ✓ |
| 20 | Scraper Sidecar Spawning & Candidate Resolution | R2, Acceptance §Functional | 5 | 5 | ✓ |
| 21 | Scraper Job Object Process-Tree Cleanup | R2, Clean Exit | 5 | 5 | ✓ |
| 22 | Scraper Status & Restart (`/health` polling) | R2, Reliability | 5 | 5 | ✓ |
| 23 | App Menu Accelerators (`menu:new-chat`) | R2, Desktop UX | 5 | 5 | ✓ |
| 24 | Monolithic Host Parity & Stability | R1, R2, Acceptance §Quality | 5 | 5 | ✓ |
| 25 | Memory Working Set Benchmark (RAM <= Electron) | R3, Acceptance §Quality | 5 | 5 | ✓ |
| 26 | Startup Latency Benchmark (Time <= Electron) | R3, Acceptance §Quality | 5 | 5 | ✓ |
| 27 | Streaming Throughput & IPC Latency Benchmark | R3, Performance | 5 | 5 | ✓ |

## Test Architecture
- **Runner**: Automated native test executable `slime_test_runner.exe` built alongside the application and invoked via `npm run test:native`.
- **Mock LLM Server**: Lightweight embedded/Python mock HTTP server providing reproducible SSE/NDJSON streams, delay simulation, and abort tracking.
- **Directory Layout**:
  - `src-native/test/`: Unit & integration tests for C++ modules.
  - `test-e2e/`: End-to-end headless verification harness, test fixtures, and mock servers.
  - `test-benchmark/`: Quantitative RAM & latency measurement scripts.

## Real-World Application Scenarios (Tier 4)
| # | Scenario | Features Exercised | Complexity |
|---|----------|--------------------|------------|
| 1 | Full Chat Lifecycle: New conversation -> Stream response -> Save to Vault -> Reload -> Verify state | F7-F15, F23-F24 | High |
| 2 | Heavy Multi-Turn Chat with Tools & Thinking: Multi-step thinking blocks, tool calls, JSON markers, persistence | F8-F12, F14-F15 | High |
| 3 | Instant Cancellation Stress: Rapidly dispatching 20 chat requests and cancelling them mid-stream | F13, F14, F16, F17 | High |
| 4 | Offline / Misconfigured Provider Resilience: Switching between unhealthy providers, invalid endpoints, and fallback discovery | F18, F19, F17 | Medium |
| 5 | Sidecar Crash & Auto-Recovery: Starting sidecar, simulating unexpected kill, triggering `scraper:restart`, verifying health | F20, F21, F22 | High |
| 6 | Bulk Vault Migration & Sorting: Loading 100+ conversation files, verifying date sorting, title extraction, and frontmatter round-tripping | F8, F9, F10, F11 | High |
| 7 | Full Cold Startup & Clean Teardown: Cold start to first UI frame, window state persistence, sidecar termination verification | F1-F6, F20, F21, F26 | High |

## Coverage Thresholds
- **Tier 1 (Feature Coverage)**: 27 features × 5 tests = 135 test cases
- **Tier 2 (Boundary & Corner Cases)**: 27 features × 5 tests = 135 test cases
- **Tier 3 (Cross-Feature Pairwise Interactions)**: 35 combinatorial test cases
- **Tier 4 (Real-World Application Scenarios)**: 7 end-to-end integration scenarios
- **Total Suite Target**: 312 rigorous test cases
