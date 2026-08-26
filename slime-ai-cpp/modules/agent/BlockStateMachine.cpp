// Port of src/api/agent/blockStateMachine.ts.
#include "modules/agent/BlockStateMachine.h"

#include "core/TimeUtils.h"

namespace slime::agent {

namespace {

ThinkingBlock toThinkingBlock(const BlockEvent& event) {
    ThinkingBlock block;
    block.content = event.content;
    block.isStreaming = event.isStreaming;
    block.timestamp = slime::time::nowMs(); // Date.now()
    return block;
}

CodingBlock toCodingBlock(const BlockEvent& event) {
    CodingBlock block;
    block.blocks = event.blocks;
    block.isStreaming = event.isStreaming;
    if (!block.blocks.empty())
        block.currentBlockId = block.blocks.back().id; // last?.id
    block.timestamp = slime::time::nowMs();
    return block;
}

ProcessingBlock toProcessingBlock(const std::vector<ProcessingStep>& steps,
                                  bool isStreaming) {
    ProcessingBlock block;
    block.steps = steps;
    block.isStreaming = isStreaming;
    if (!steps.empty()) block.currentStepId = steps.back().id;
    block.timestamp = slime::time::nowMs();
    return block;
}

// Choose which block the sidebar should display right now. The priority is
// the single source of truth for transitions; events do not assign
// activeBlock directly. Returns nullopt for the TS `null`.
std::optional<std::string> selectActiveBlock(const BlockState& state) {
    // Tools interrupt everything — user-actionable and time-sensitive.
    if (state.processing.has_value()) return std::string("processing");

    // Completed code beats completed thinking: the user wants the answer.
    // But live reasoning wins over static code: the model is still talking.
    if (state.coding.has_value() && !state.coding->blocks.empty()) {
        const bool thinkingStreaming =
            state.thinking.has_value() && state.thinking->isStreaming.value_or(false);
        if (!thinkingStreaming) return std::string("coding");
    }

    if (state.thinking.has_value()) return std::string("thinking");

    return std::nullopt;
}

BlockState withActiveBlock(const BlockState& state) {
    BlockState next = state;
    next.activeBlock = selectActiveBlock(next);
    return next;
}

BlockState finalizeStreamingFlags(const BlockState& state) {
    BlockState next = state;
    if (next.thinking.has_value() && next.thinking->isStreaming.value_or(false)) {
        next.thinking->isStreaming = false;
    }
    if (next.processing.has_value() &&
        next.processing->isStreaming.value_or(false)) {
        next.processing->isStreaming = false;
    }
    if (next.coding.has_value() && next.coding->isStreaming.value_or(false)) {
        next.coding->isStreaming = false;
    }
    return next;
}

} // namespace

BlockState initialBlockState() {
    // activeBlock: null, thinking/processing/coding: undefined
    return BlockState{};
}

BlockState reduceBlockState(const BlockState& state, const BlockEvent& event) {
    switch (event.type) {
    case BlockEventType::ThinkingUpdate: {
        BlockState next = state;
        next.thinking = toThinkingBlock(event);
        return withActiveBlock(next);
    }

    case BlockEventType::CodeBlocks: {
        // An empty block list is a no-op: the orchestrator emits this
        // signal every chunk, but the sidebar should only appear once
        // there is real content to show.
        if (event.blocks.empty()) return state;
        BlockState next = state;
        next.coding = toCodingBlock(event);
        return withActiveBlock(next);
    }

    case BlockEventType::ToolCallStart: {
        BlockState next = state;
        next.processing = toProcessingBlock(event.steps, true);
        return withActiveBlock(next);
    }

    case BlockEventType::ToolCallProgress: {
        if (!state.processing.has_value()) return state;
        // NB (TS parity): this branch does NOT recompute activeBlock.
        BlockState next = state;
        next.processing->steps = event.steps;
        if (!event.steps.empty())
            next.processing->currentStepId = event.steps.back().id;
        else
            next.processing->currentStepId = std::nullopt;
        return next;
    }

    case BlockEventType::ToolCallComplete: {
        if (!state.processing.has_value()) return state;
        BlockState next = state;
        next.processing->steps = event.steps;
        next.processing->isStreaming = false;
        return withActiveBlock(next);
    }

    case BlockEventType::StreamEnd:
        return finalizeStreamingFlags(state);
    }
    return state; // unreachable
}

} // namespace slime::agent
