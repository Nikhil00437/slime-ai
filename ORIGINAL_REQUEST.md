# Original User Request

## Initial Request — 2026-08-15T06:54:34Z

Convert the Slime-AI Electron desktop application into a high-performance C++ native desktop application host while retaining the existing React/Vite UI bundle (dist/index.html) and achieving equal or better performance in memory consumption, startup latency, and streaming responsiveness.

Working directory: d:\projects\FreeGround\Slime-AI
Integrity mode: development

## Requirements

### R1. Native C++ Desktop Application Shell & UI Host
The desktop application must be launched and driven by a native C++ executable that initializes a native window (frameless with custom titlebar support, window minimize/maximize/close controls, and proper resize handling) and loads the built single-file React/Vite web interface without requiring the Node.js / Electron runtime.

### R2. Complete Feature & IPC Parity
The C++ application host must implement full parity with all existing IPC channels exposed to the web application:
- **Vault Storage**: Reading, saving, listing, and deleting local conversation records in markdown/JSON format.
- **LLM Streaming & Cancellation**: Making HTTP streaming calls (SSE / chunked responses) to configured AI provider endpoints (OpenAI, Ollama, OpenRouter, Anthropic, Custom), dispatching tokens to the UI in real-time, and handling cancellation on demand.
- **Provider Discovery & Health Checking**: Probing provider model catalogs and checking endpoint health.
- **Scraper Sidecar Management**: Spawning, health monitoring, restarting, and graceful teardown of the background scraper sidecar process.

### R3. Performance Benchmarking & Iterative Critic-Improvement Loop
The system must establish an automated benchmarking and verification harness to quantitatively measure:
- Startup time to first interactive UI frame (must match or beat the Electron baseline).
- Working set memory footprint (RAM usage under idle and streaming states).
- Streaming message throughput and UI IPC latency.
Any regressions identified by the critic loop must be profiled and resolved iteratively.

### R4. Automated Testing and Verification Harness
The project must include programmatic build and smoke-test scripts to verify clean compilation, correct binary startup, IPC message roundtrips, and automated exit without crashes or memory leaks.

## Acceptance Criteria

### Compilation & Buildability
- [ ] The C++ native application builds cleanly using standard build scripts (CMake / MSVC / GCC) without compilation errors.
- [ ] Build artifacts and scripts are packaged so developers can build and run via standard npm / CMake commands.

### Functional Equivalence
- [ ] The C++ app launches a frameless window that renders the Slime-AI React frontend from dist/index.html.
- [ ] Window controls (minimize, maximize toggle, close, isMaximized) function as expected from the UI.
- [ ] Conversation vault operations (list, load, save, delete) execute correctly and persist data locally.
- [ ] LLM chat requests stream tokens smoothly into the UI and abort cleanly when cancelled.
- [ ] The scraper sidecar is launched as a child process and automatically terminates when the app exits.

### Performance & Quality Bar
- [ ] Memory footprint (RAM) of the running C++ native app process tree is measured and demonstrated to be less than or equal to the Electron app baseline.
- [ ] App startup time is measured and verified to be faster than or equal to the Electron baseline.
- [ ] Automated headless/smoke tests pass with zero exit errors and zero memory leaks detected during test runs.
