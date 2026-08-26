// Port of src/api/agent/blockStateMachine.ts — the Block State Machine that
// owns the right-hand Sidebar's `activeBlock` decision. The state is the
// AssistantSidebarContent shape already used by the UI (core/Types.h); the
// events are the stream signals emitted by the Agent Orchestrator.
//
//   thinking-update    — the model emitted (or finished) thinking
//   code-blocks        — fenced code blocks were detected in content
//   tool-call-start    — the model emitted one or more tool calls
//   tool-call-progress — a running step updated (intermediate output)
//   tool-call-complete — all tools finished; results filled in
//   stream-end         — the LLM stream closed
//
// activeBlock is derived from the rest of the state by a single priority
// function, not assigned per-event:
//   priority: processing > coding (if thinking not streaming) > thinking
#pragma once

#include "core/Types.h"

#include <string>
#include <vector>

namespace slime::agent {

enum class BlockEventType {
    ThinkingUpdate,
    CodeBlocks,
    ToolCallStart,
    ToolCallProgress,
    ToolCallComplete,
    StreamEnd,
};

// Tagged-union form of the TS BlockEvent discriminated union. Only the
// fields relevant to `type` are meaningful.
struct BlockEvent {
    BlockEventType type = BlockEventType::StreamEnd;

    // thinking-update
    std::string content;
    bool isStreaming = false; // thinking-update, code-blocks

    // code-blocks
    std::vector<slime::CodeBlock> blocks;

    // tool-call-start
    std::vector<slime::ToolCall> tools;

    // tool-call-start / tool-call-progress / tool-call-complete
    std::vector<slime::ProcessingStep> steps;
};

using BlockState = slime::AssistantSidebarContent;

// The starting state of the machine — no block is active, no content yet.
BlockState initialBlockState();

// Pure reducer. Same (state, event) always produces the same state'. The
// function does not mutate its arguments.
BlockState reduceBlockState(const BlockState& state, const BlockEvent& event);

} // namespace slime::agent
