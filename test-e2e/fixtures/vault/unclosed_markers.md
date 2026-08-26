---
id: "conv-unclosed-010"
title: "Unclosed and Malformed Inline Markers"
model: "llama3:latest"
formatVersion: 1
provider: "ollama"
createdAt: 1773568000000
updatedAt: 1773568200000
---

## User (3/15/2026, 11:20:00 AM)

Can you trigger some broken inline markers?

## Assistant (3/15/2026, 11:21:00 AM)

[toolCalls: {"unclosed": true, "broken
[sidebar: unknown_sidebar_mode]
[thinking: {"broken_json": [1, 2, 3

This message contains invalid JSON markers that must not crash regex or JSON deserializers.
