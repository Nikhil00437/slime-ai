// Port of src/api/agent/toolSelector.ts — decides which tools the LLM sees
// based on the *last user message*. Base tools are always available; admin
// tools (manage_session, manage_skills, ...) are added when the last user
// message matches an admin keyword. Pure: no React, no I/O.
#pragma once

#include "core/Types.h"

#include <map>
#include <string>
#include <vector>

namespace slime::agent {

// Keywords that signal the user is asking for an admin / management
// operation this turn. Lowercased; matched case-insensitively as a
// substring of the last user message. (TS export ADMIN_KEYWORDS.)
const std::vector<std::string>& adminKeywords();

// Base tools always available to the agent (TS export BASE_TOOLS).
const std::vector<std::string>& baseTools();

// Admin / management tools, only included when admin intent is detected
// (TS export ADMIN_TOOLS).
const std::vector<std::string>& adminTools();

// True if the last user message contains any admin keyword
// (case-insensitive substring match).
bool detectAdminIntent(const std::vector<slime::ChatMessage>& messages);

// Build the set of tool names the LLM should see this turn:
//   - Always: BASE_TOOLS, intersected with `enabled` (so user-disabled
//     tools are excluded).
//   - If detectAdminIntent(messages): also add ADMIN_TOOLS.
// Deduplicated, base first (declared order), then admin (declared order).
std::vector<std::string> selectToolSet(
    const std::vector<slime::ChatMessage>& messages,
    const std::map<std::string, bool>& enabled);

struct ToolHintOptions {
    // How many tool names to surface before collapsing the remainder into a
    // "... (N more)" suffix. Default 5 (nullopt). Must be >= 1.
    std::optional<int64_t> sampleSize;
};

// Build a system-prompt hint listing tools the LLM *could* reach for this
// turn but which are not in the active tool set:
//   not_shown = known - included - disabled
// Sorted alphabetically. Returns "(Other tools available when needed:
// a, b, c, d, e, ... (3 more))" or "" when there is nothing to hint.
// Throws std::invalid_argument when sampleSize < 1 (TS throws Error).
std::string buildToolHint(const std::vector<std::string>& knownTools,
                          const std::vector<std::string>& includedNames,
                          const std::vector<std::string>& disabledNames = {},
                          const ToolHintOptions& options = ToolHintOptions());

} // namespace slime::agent
