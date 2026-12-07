# Slime-AI (C++)

Native C++20 conversion of the Slime-AI desktop application. This project
replaces the TypeScript/Electron runtime with a Win32 + WebView2 native host
and C++ ports of every application-logic module, while keeping the existing
React UI bundle as the view layer.

## What was converted

| TypeScript source                    | C++ location                    |
|--------------------------------------|---------------------------------|
| `src/types.ts`                       | `core/Types.h/.cpp`             |
| `src/api/agent/**`                   | `modules/agent/`                |
| `src/api/conversation/**`, `src/api/vault.ts`, `src/api/vaultFallback.ts`, `src/api/backup/**`, `electron/lib/{markdown,serializer,vaultStore}.ts` | `modules/vault/` |
| `src/api/providers.ts`, `src/api/llm/**`, `src/api/{pricing,rateLimiter,retry,streamOptimization,contextCompactor}.ts`, `electron/lib/{providerDetect,chatService}.ts` | `modules/llm/` |
| `src/api/memory.ts`, `src/api/memory/**`, `src/api/cognee/**` | `modules/memory/` |
| `src/types/rag.ts`, `src/api/rag/**` | `modules/rag/`                  |
| `src/api/search/**`, `src/api/searchTool.ts`, `src/api/google-search.ts` | `modules/search/` |
| `src/api/web/**`, `src/api/browser*.ts` | `modules/web/`               |
| `src/api/tools/**`, `src/api/{toolLeveling,opencli}.ts`, `src/api/sandbox/**`, `src/api/tts/**`, `src/api/stt/**`, `src/api/reminders/**`, `src/api/prompts/**` | `modules/tools/` |
| `src/utils/**`, `src/lib/**`, `src/api/{theme,errorLogging,offlineQueue,validation,sanitization,fileUploadValidation}.ts` | `modules/platform/` |
| `electron/main.ts`, `electron/preload.ts`, `electron/lib/{ipcChannels,scraperSidecar}.ts` | `host/` |

Not ported (by design):

- `src/components/**`, `src/store/**`, `src/App.tsx`, `src/main.tsx` — React
  view layer. The prebuilt bundle is shipped as `ui-dist/` and hosted by the
  native shell via WebView2 (same architecture the project's native-host
  milestone established).
- `scraper/**` — Python scraper sidecar (never TypeScript); the C++ host
  spawns and supervises it with a Win32 Job Object.

Every module documents its file-by-file mapping and mapping decisions in
`modules/<name>/CONVERSION.md` and `host/CONVERSION.md`.

## Building

Requirements: Visual Studio 2022 (MSVC x64), CMake ≥ 3.20. Windows 10/11.

The hosted UI is the prebuilt Vite bundle in `ui-dist/` (gitignored build
output — regenerate after web changes, from this directory):

```
npm --prefix .. run build
cp -r ../dist/. ui-dist/
```

```
cmake -S . -B build -G "Visual Studio 17 2022"
cmake --build build --config Release
ctest --test-dir build -C Release
```

Targets:

- `slime_ai` — the desktop app (Win32 window + WebView2 hosting `ui-dist`).
- `slime_core_tests`, `slime_<module>_tests`, `slime_host_tests` — ported unit
  test binaries (also registered with CTest).
- `slime_all_tests` — builds every test binary at once.

## Layout

```
core/          foundation: domain types, JSON/fs/time/crypto utils, WinHTTP
               fetch + streaming client, localStorage replacement, test framework
modules/       one C++ library per TS subsystem (see table above)
host/          Win32 + WebView2 shell, IPC dispatcher, scraper supervisor
ui-dist/       prebuilt React UI bundle served by the host
third_party/   nlohmann/json single header, WebView2 SDK (include + lib + dll)
```

## Platform mappings

`fetch` → `slime::net::httpFetch/httpStream` (WinHTTP), `localStorage`/
IndexedDB → `slime::storage::LocalStorage` (JSON files under
`%APPDATA%\Slime-AI\storage`), `crypto.randomUUID` → `slime::util::uuid4`,
`setTimeout` scheduling → injectable clocks, safeStorage → Windows DPAPI.
See `CONVENTIONS.md` for the full table used during conversion.
