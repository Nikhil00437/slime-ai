# Slime-AI — Production, Scaling, and Security Master Plan

Generated: 2026-08-01  
Project: https://github.com/Nikhil00437/slime-ai  
Owner: Nikhil

> **Status update (2026-12-07):** The assessment below was written 2026-08-01
> and is retained as a historical record. Implemented since then: SSRF
> protection in the web app (`src/api/web/ssrfGuard.ts`) and the scraper
> (`scraper/ssrf_guard.py`, including redirect revalidation); CI/CD gates
> (`.github/workflows/ci.yml`, `security.yml`); containerization (Dockerfiles
> + compose with the scraper port published on loopback only and fail-closed
> token auth); scraper rate limiting and a 1MB request-body cap; strict
> scraper CORS origin list (no wildcard); Gemini key sent via the
> `x-goog-api-key` header instead of the URL; Electron navigation guard.
> Still open: no auth layer or multi-tenancy (by design — local-first), API
> keys stored client-side (local-first tradeoff), no Electron packaging
> config yet (electron-builder not configured), prompt-injection defenses
> remain heuristic, and no observability beyond local logs.

---

## Table of Contents

1. [Executive Summary](#executive-summary)
2. [Current Architecture](#current-architecture)
3. [Production Goals](#production-goals)
4. [Scaling Paths](#scaling-paths)
5. [Production Roadmap](#production-roadmap)
6. [Security Plan](#security-plan)
7. [Testing Plan](#testing-plan)
8. [CI/CD Plan](#cicd-plan)
9. [Infrastructure Plan](#infrastructure-plan)
10. [Observability Plan](#observability-plan)
11. [Auth, Multi-Tenancy, Billing](#auth-multi-tenancy-billing)
12. [Performance Plan](#performance-plan)
13. [Release Checklist](#release-checklist)
14. [Operational Runbooks](#operational-runbooks)
15. [Threat Model](#threat-model)
16. [Recommended Execution Order](#recommended-execution-order)
17. [Definition of Done](#definition-of-done)

---

# Executive Summary

Slime-AI is local-first AI workspace. Current stack: React + Vite frontend, Python FastAPI scraper, multi-provider LLM support, file vault, memory system, tool leveling.

Main production gaps:

- No auth layer.
- Scraper CORS wildcard.
- Scraper binds `0.0.0.0`.
- API keys handled client-side.
- Gemini API key passed in URL.
- No SSRF protection.
- No rate limiting.
- No request size limits.
- No CI/CD gate for security.
- No containerization.
- No observability.
- No multi-user storage model.

Recommended path:

1. Harden security first.
2. Containerize frontend + scraper.
3. Add CI/CD + tests.
4. Ship local desktop app with Tauri.
5. Add cloud sync/SaaS only after traction.

---

# Current Architecture

```text
Browser / React + Vite
├── Chat UI
├── Vault / File System Access API
├── Personality Forge / skill JSON
├── Provider logic
│   ├── OpenAI-compatible
│   ├── Anthropic
│   ├── Gemini
│   ├── OpenRouter
│   ├── xAI
│   └── NVIDIA
├── Memory system
├── Tool leveling system
└── Browser / scraper bridge

Python FastAPI Scraper
├── Playwright headless Chromium
├── Crawl4AI extraction
├── Readability / DOM to text
└── HTTP API on port 11235
```

Current storage:

- File System Access API for vault.
- IndexedDB fallback.
- Browser/local storage for settings.
- Markdown/JSON files likely used for persistence.

Current deployment:

- Static frontend build.
- Local scraper process.
- No production orchestration.

---

# Production Goals

## Must Have

- Secure local execution.
- No secret leakage.
- Scraper protected from LAN and browser cross-origin abuse.
- Containerized services.
- Repeatable build.
- Automated tests.
- Health checks.
- Error logging.
- Release artifacts.

## Should Have

- Desktop app packaging.
- Auto-update.
- Observability.
- Structured logs.
- Metrics.
- E2E tests.
- Secure key storage.

## Nice to Have

- Cloud sync.
- Multi-user SaaS.
- Billing.
- Team workspaces.
- Plugin marketplace.
- Hosted scraper pool.

---

# Scaling Paths

## Path A — Desktop App with Tauri

Best first production path. Keeps local-first privacy. Reduces infra cost.

### Why Tauri

- Native filesystem access.
- Smaller binary than Electron.
- Rust backend.
- Can bundle Python scraper as sidecar.
- Supports auto-update.
- Can distribute macOS, Windows, Linux.

### Desktop Architecture

```text
Tauri Shell
├── React frontend
├── Rust core
│   ├── secure key storage
│   ├── filesystem access
│   ├── process manager
│   └── updater
└── Python scraper sidecar
    ├── FastAPI
    ├── Playwright
    └── localhost-only API
```

---

# Production Roadmap

## Phase 1 — Security Hardening (Duration: 1-2 weeks)
- CORS locked.
- Scraper localhost-only.
- Scraper token auth.
- SSRF validation.
- Rate limiting.
- Request size limits.
- Error sanitization.
- CSP headers.
- Dependency audit.
- Secret scan.

## Phase 2 — Containerization (Duration: 1 week)
- Frontend Dockerfile.
- Scraper Dockerfile.
- docker-compose.
- Nginx reverse proxy.

## Phase 3 — Testing (Duration: 1-2 weeks)
- Vitest unit tests.
- pytest scraper tests.
- Playwright E2E.

## Phase 4 — CI/CD (Duration: 1 week)
- Automated lint, typecheck, test, build, audit workflows.

## Phase 5 — Desktop Release (Duration: 1-2 weeks)
- Tauri integration with sidecar scraper.

## Phase 6 — Cloud Backend Optional (Duration: 3-6 weeks)
- Multi-user SaaS, auth, DB + vector storage, Stripe billing.
