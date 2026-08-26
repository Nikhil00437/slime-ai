---
id: "conv-corrupt-007
title: "Unterminated quote in YAML title
model: ["broken"
formatVersion: INVALID_NOT_A_NUMBER
provider: ::ollama::
createdAt: not-a-timestamp
---

## User (3/15/2026, 11:00:00 AM)

This file contains deliberately invalid YAML frontmatter.

## Assistant (3/15/2026, 11:01:00 AM)

The vault store should handle this corrupted frontmatter safely without crashing or throwing unhandled exceptions.
