// Port of src/api/agent/parseStreamContent.ts — splits an accumulated LLM
// stream into the user-visible `content` and the optional `thinking` block
// (both <think>...</think> and <thinking>...</thinking>), plus the
// `stripThink` defensive post-processor that also lives in that TS file
// (see stripThink.test.ts, which imports it from parseStreamContent.ts).
// Everything here is pure: same input, same output, no side effects.
#pragma once

#include <optional>
#include <string>

namespace slime::agent {

struct ParsedStreamContent {
    // Markdown/text after the thinking block — what the user sees.
    std::string content;
    // Reasoning extracted from inside the thinking block, or nullopt
    // (TS `null`). An empty string is a *present* empty think block.
    std::optional<std::string> thinking;
    // True while the thinking opening tag has been seen but not the closing one.
    bool isStreamingThinking = false;
};

struct StripThinkOptions {
    // Also strip untagged "reasoning prose" paragraphs. Off by default
    // (nullopt -> false) because it false-positives on legit user content.
    std::optional<bool> prose;
    // Also strip Qwen "Thinking Process:" blocks and "The user asks:" /
    // "We need to" leaked prompt echoes. On by default (nullopt -> true).
    std::optional<bool> promptEcho;
};

// Split an accumulated LLM stream into the user-visible portion and the
// (optional) thinking block. The thinking block is the substring between
// the first opening tag (<think> or <thinking>) and its matching closing
// tag; tags must match by type.
ParsedStreamContent parseStreamContent(const std::string& accumulated);

// Post-processor for the user-visible content: strips any residual /
// nested / attribute-style think tags, dangling openers, Qwen
// "Thinking Process:" prefixes and leaked prompt echoes. See the TS
// docstring in parseStreamContent.ts for the full case list.
std::string stripThink(const std::string& text,
                       const StripThinkOptions& options = StripThinkOptions());

} // namespace slime::agent
