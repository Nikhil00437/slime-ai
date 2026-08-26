---
id: "conv-multi-002"
title: "Multi-Turn Multi-Model Conversation"
model: "gpt-4o"
formatVersion: 1
models: ["gpt-4o", "claude-3-5-sonnet", "o1"]
provider: "openai"
createdAt: 1773562000000
updatedAt: 1773562600000
---

## User (3/15/2026, 10:10:00 AM)

Can you explain the difference between SSE and NDJSON streaming?

## Assistant: gpt-4o (3/15/2026, 10:10:30 AM)

Server-Sent Events (SSE) use the `text/event-stream` MIME type where each frame starts with `data: ` and ends with two newlines (`\n\n`). NDJSON (Newline Delimited JSON) streams raw JSON objects delimited by single newline characters (`\n`).

## User (3/15/2026, 10:12:00 AM)

Which one does Ollama use versus OpenAI?

## Assistant: claude-3-5-sonnet (3/15/2026, 10:12:45 AM)

Ollama defaults to NDJSON over its `/api/chat` and `/api/generate` routes, whereas OpenAI uses SSE format with `data: {...}` lines terminating in `data: [DONE]`.

## User (3/15/2026, 10:15:00 AM)

Summarize the performance implications for native C++ WinHTTP clients.

## Assistant: o1 (3/15/2026, 10:15:30 AM)

In C++ with WinHTTP, NDJSON allows continuous incremental parsing with linear scan for `\n`, whereas SSE requires striping the `data:` prefix and buffering multiline frames. Both achieve sub-millisecond dispatch when avoiding string copies.
