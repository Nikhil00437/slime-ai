---
id: "conv-tools-004"
title: "Tools, Reasoning and Sidebar Markers"
model: "deepseek-r1:latest"
formatVersion: 1
provider: "ollama"
createdAt: 1773564000000
updatedAt: 1773564500000
---

## User (3/15/2026, 10:30:00 AM)

Search the web for the latest documentation on Microsoft WebView2 DWM dark mode and explain the steps.

## Assistant (3/15/2026, 10:30:45 AM)

[toolCalls: [{"id":"call_search_88","type":"function","function":{"name":"search","arguments":"{\"query\":\"WebView2 DwmSetWindowAttribute DWMWA_USE_IMMERSIVE_DARK_MODE\"}"}}]]
[sidebar: thinking]
[thinking: {"content":"User requested information on WebView2 DWM dark mode. Step 1: Query scraper tool for documentation.\nStep 2: Synthesize DwmSetWindowAttribute flags."}]

Let me look up the exact DWM dark mode attributes for Windows 10 and 11.

## Tool (3/15/2026, 10:31:00 AM)

[toolCallId: call_search_88]
Found 3 results: DWMWA_USE_IMMERSIVE_DARK_MODE attribute code 20 enables dark titlebars on Windows 10 Build 19041+ and Windows 11.

## Assistant (3/15/2026, 10:31:30 AM)

[compareResponses: {"left":{"model":"deepseek-r1","content":"Use DWMWA_USE_IMMERSIVE_DARK_MODE (20)."},"right":{"model":"gpt-4o","content":"Attribute 20 sets immersive dark mode on Win10/11."}}]
[sidebar: coding]
[coding: {"language":"cpp","code":"BOOL value = TRUE;\nDwmSetWindowAttribute(hwnd, 20, &value, sizeof(value));"}]

To enable dark mode on Win32 frameless windows:
1. Include `dwmapi.h` and link `dwmapi.lib`.
2. Call `DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, &useDark, sizeof(useDark))`.
