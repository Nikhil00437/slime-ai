// Port of src/api/agent/detectCodeBlocks.ts — finds triple-backtick fenced
// code blocks in (typically post-thinking) assistant content. Returns the
// complete blocks only; partial / streaming blocks (open but not yet
// closed) are ignored. Pure: same input, same output.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace slime::agent {

struct ExtractedCodeBlock {
    // Zero-based position in the source — the caller assigns stable ids.
    int64_t index = 0;
    // The language tag from the opening fence (```ts -> "ts"). Empty if absent.
    std::string language;
    // The raw code, including the trailing newline that preceded the closing fence.
    std::string code;
};

// Extract every triple-backtick fenced code block from `content`.
// Inline single-backtick code is not extracted.
std::vector<ExtractedCodeBlock> detectCodeBlocks(const std::string& content);

} // namespace slime::agent
