# Project: Slime-AI Native C++ Desktop Application Host

## Architecture
The Slime-AI Native Host is a modern C++20 desktop application targeting Windows 10/11 x64, replacing the Electron runtime with Microsoft WebView2 Evergreen and a high-performance native core.

### Core Architecture Components
1. **Native Window & DWM Subsystem**: Win32 window procedure, DWM dark mode and glass styling, custom frameless hit-testing (`WM_NCHITTEST`) for `.titlebar-drag` / `.titlebar-no-drag` regions, min/max/close controls.
2. **WebView2 Host & JS Bridge**: Evergreen WebView2 controller embedding `dist/index.html`. Pre-document injection script polyfilling `window.slime` and bridging `window.chrome.webview.postMessage` to the C++ host router.
3. **IPC Dispatcher**: High-throughput JSON message router processing asynchronous and synchronous requests with type-safe handlers and response dispatchers (`window.chrome.webview.PostWebMessageAsJson`).
4. **Vault Storage Subsystem**: C++ markdown/YAML serializer and disk storage engine managing `chats/YYYY-MM-DD-<id>.md` files, metadata indexing, and CRUD operations with 100% format parity.
5. **LLM Streaming Engine**: Asynchronous WinHTTP SSE / NDJSON streaming client with chunked token forwarding (`chat:chunk`), reasoning tag extraction (`<think>`), tool call aggregation, 10s inactivity watchdog, and instant socket cancellation (`chat:cancel`).
6. **Provider Catalog & Health Service**: Provider discovery and model detection (`/api/tags`, `/v1/models`, fallback catalogs) and 5000ms health check probes.
7. **Scraper Sidecar Supervisor**: Python child process manager utilizing Win32 Job Objects (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) for guaranteed process-tree termination on shutdown/exit.
8. **Automated Verification & Benchmarking Harness**: Headless test runner executing IPC smoke tests, memory footprint profiling, and startup time measurements.

## Code Layout
```
src-native/
├── CMakeLists.txt
├── app/
│   ├── main.cpp                  # WinMain entry point & application loop
│   ├── AppWindow.h / .cpp        # Win32 frameless window, DWM, window state
│   └── WebViewHost.h / .cpp      # WebView2 initialization & document bridge injection
├── bridge/
│   ├── IpcDispatcher.h / .cpp    # JSON-RPC router & message dispatching
│   ├── IpcChannels.h             # Exhaustive IPC channel constants
│   └── JsBridgeScript.h          # JavaScript bridge polyfill for window.slime
├── vault/
│   ├── VaultStore.h / .cpp       # Vault file I/O, list, save, load, delete
│   ├── Serializer.h / .cpp       # Markdown + YAML frontmatter parser/generator
│   └── ConversationTypes.h       # Conversation, Message, ToolCall data models
├── llm/
│   ├── ChatService.h / .cpp      # Chat session orchestration, activeChats map
│   ├── StreamClient.h / .cpp     # WinHTTP SSE / NDJSON streaming & abort engine
│   ├── ProviderDetect.h / .cpp   # Provider model catalogs & health check probes
│   └── ProviderTypes.h           # Provider configs, fallbacks, model schemas
├── sidecar/
│   ├── ScraperSupervisor.h / .cpp # Process launcher & Win32 Job Object supervisor
│   └── SidecarStatus.h           # Sidecar state and health check structures
├── utils/
│   ├── AppPaths.h / .cpp         # APPDATA / userData path resolution
│   ├── StringUtils.h / .cpp      # UTF-8 / UTF-16 conversions, JSON helpers
│   └── Logger.h / .cpp           # Structured logging
├── test/
│   ├── TestMain.cpp              # Native test runner entry point (26 tests)
│   └── AdversarialTests.cpp      # Adversarial stress & leak tests (15 tests)
└── benchmark/
    └── BenchmarkMain.cpp         # Startup latency & RAM footprint harness
```

## Feature Inventory
| # | Feature | Description | Milestone | Status |
|---|---------|-------------|-----------|--------|
| 1 | C++20 Build System | CMake build configuration for MSVC 19.44 x64 with WebView2 SDK & nlohmann/json | M1 | DONE |
| 2 | Frameless Win32 Window | Frameless native window with DWM styling, min/max/close, and custom resize borders | M2 | DONE |
| 3 | Titlebar Hit-Testing | Native drag region handling (`-webkit-app-region: drag/no-drag`) | M2 | DONE |
| 4 | WebView2 Shell & UI Loader | Embedded WebView2 loading `dist/index.html` with dark background (`#0f1117`) | M2 | DONE |
| 5 | `window.slime` JS Bridge | Injected JS script polyfilling all 20 `window.slime` functions/events over postMessage | M2 | DONE |
| 6 | Window Control IPC | `window:minimize`, `window:maximize-toggle`, `window:close`, `window:is-maximized`, `window:maximized-changed` | M3 | DONE |
| 7 | Vault Status & Path | `vault:status` returning initialized state and vault root directory path | M3 | DONE |
| 8 | Vault List Conversations | `vault:listConversations` scanning `chats/`, parsing YAML frontmatter, sorted by `updatedAt` | M3 | DONE |
| 9 | Vault Load Conversation | `vault:loadConversation` reading `YYYY-MM-DD-<id>.md`, parsing messages and inline tags | M3 | DONE |
| 10 | Vault Save Conversation | `vault:saveConversation` serializing conversation to YAML frontmatter + markdown notes | M3 | DONE |
| 11 | Vault Delete Conversation | `vault:deleteConversation` removing target conversation markdown file | M3 | DONE |
| 12 | Inline Marker Support | Parser & generator for `[toolCalls:]`, `[sidebar:]`, `[thinking:]`, `[coding:]`, etc. | M3 | DONE |
| 13 | LLM Stream Dispatch | `chat:send` executing async HTTP streaming with sequence tracking (`chatSeq`) | M4 | DONE |
| 14 | SSE / NDJSON Streaming | Token chunk emission (`chat:chunk`) for Ollama NDJSON and OpenAI/Anthropic/Gemini SSE | M4 | DONE |
| 15 | Reasoning Tag Extraction | Extracting reasoning tokens into `<think>...</think>` blocks | M4 | DONE |
| 16 | LLM Stream Cancellation | `chat:cancel` immediately aborting active HTTP socket and stopping token emission | M4 | DONE |
| 17 | LLM Stream Done & Error | Dispatching `chat:done` (with usage) and `chat:error` on failure or 10s inactivity | M4 | DONE |
| 18 | Provider Model Detection | `provider:detectModels` for Ollama, LMStudio, OpenRouter, OpenAI, and fallbacks | M4 | DONE |
| 19 | Provider Health Probes | `provider:health` performing 5000ms GET probe to verify provider endpoint availability | M4 | DONE |
| 20 | Scraper Sidecar Spawning | Spawning Python `scraper/api_server.py` on `127.0.0.1:11235` with candidate resolution | M5 | DONE |
| 21 | Job Object Termination | Attaching sidecar process to Win32 Job Object with `KILL_ON_JOB_CLOSE` (zero zombies) | M5 | DONE |
| 22 | Scraper Status & Restart | `scraper:status` and `scraper:restart` polling `/health` with SSRF safeguards | M5 | DONE |
| 23 | App Menu Accelerators | Handling `menu:new-chat` accelerator event dispatch to UI | M6 | DONE |
| 24 | Monolithic Host Integration | End-to-end integration of all modules in `slime-ai.exe` serving `dist/index.html` | M6 | DONE |
| 25 | E2E Headless Test Suite | Automated programmatic test harness running Tiers 1-5 tests (353 tests) | M7 | DONE |
| 26 | Performance Benchmarking | Startup time (~45-68ms) and RAM footprint (~11.9MB idle) benchmark harness vs Electron | M7 | DONE |
| 27 | Adversarial Hardening | Tier 5 white-box challenger test coverage and leak-free verification (15 tests) | M7 | DONE |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | `M1_INFRA` | CMake configuration, MSVC C++20 setup, NuGet WebView2 SDK fetch, nlohmann/json, npm scripts | none | **DONE** |
| M2 | `M2_WINDOW_WEBVIEW` | Frameless Win32 window, DWM styling, hit-testing, WebView2 shell, `window.slime` JS bridge | M1 | **DONE** |
| M3 | `M3_IPC_VAULT` | JSON-RPC IPC router, window control handlers, Vault markdown/YAML serializer & CRUD | M1 | **DONE** |
| M4 | `M4_LLM_PROVIDER` | WinHTTP SSE/NDJSON streaming engine, token forwarding, cancel/watchdog, provider detect/health | M1 | **DONE** |
| M5 | `M5_SIDECAR` | Scraper sidecar launcher, Win32 Job Object supervisor, health check polling, restart IPC | M1 | **DONE** |
| M6 | `M6_INTEGRATION` | Full native host integration (`slime-ai.exe`), live UI rendering, 21 IPC channels wiring | M2, M3, M4, M5 | **DONE** |
| M7 | `M7_E2E_FINAL` | Pass 100% E2E test suite (Tiers 1-5, 353 tests), benchmarks (RAM/latency), Forensic Audit (CLEAN) | M6, E2E_TRACK | **DONE** |

## Interface Contracts
### UI (Renderer) ↔ C++ Host (WebView2 Bridge)
- **Transport**: `window.chrome.webview.postMessage(jsonMessage)` and `window.chrome.webview.addEventListener('message', handler)`
- **Request Format**: `{"id": number|string, "channel": string, "payload": any}`
- **Response Format**: `{"id": number|string, "success": boolean, "result": any, "error": string|null}`
- **Event Format**: `{"event": string, "payload": any}`

### Channels & Payload Contracts
1. `vault:status` -> `{ initialized: true, path: string, storageType: "node-fs" }`
2. `vault:listConversations` -> `Conversation[]` (parsed headers, sorted desc by `updatedAt`)
3. `vault:loadConversation` (`{ id: string }`) -> `Conversation`
4. `vault:saveConversation` (`{ conversation: Conversation }`) -> `{ success: true, id: string, path: string }`
5. `vault:deleteConversation` (`{ id: string }`) -> `{ success: true }`
6. `provider:detectModels` (`{ provider: string, baseUrl?: string, apiKey?: string }`) -> `ModelInfo[]`
7. `provider:health` (`{ provider: string, baseUrl?: string, apiKey?: string }`) -> `{ ok: boolean, latencyMs?: number, error?: string }`
8. `chat:send` (`{ id: number, provider: string, model: string, messages: any[], config: any }`) -> `{ started: true, id: number }`
   - Emits events: `chat:chunk` (`{ id, text }`), `chat:done` (`{ id, usage? }`), `chat:error` (`{ id, error }`)
9. `chat:cancel` (`{ id: number }`) -> `{ cancelled: true, id: number }`
10. `scraper:status` -> `{ running: boolean, port: 11235, url: string, pid?: number, error?: string }`
11. `scraper:restart` -> `{ success: boolean, status: ScraperStatus }`
12. `window:minimize` -> `{ success: true }`
13. `window:maximize-toggle` -> `{ isMaximized: boolean }`
14. `window:close` -> `{ success: true }`
15. `window:is-maximized` -> `{ isMaximized: boolean }`
    - Emits event: `window:maximized-changed` (`boolean`)
16. `menu:new-chat` -> Event emitted to UI on accelerator trigger (Ctrl+N)
