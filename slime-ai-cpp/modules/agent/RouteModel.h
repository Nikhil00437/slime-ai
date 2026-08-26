// Port of src/api/agent/routeModel.ts — deterministic model routing: picks
// the best candidate for a prompt from the enabled providers' models, with
// no LLM involvement.
//
// Rules (first match wins):
// 1. Image attachment -> first vision-capable model.
// 2. Long prompt (>4000 chars) -> largest context window.
// 3. Short prompt (<=400 chars) -> fastest-named model.
// 4. Favorite model (user preference).
// 5. Largest context window (strongest).
#pragma once

#include "core/Types.h"

#include <optional>
#include <string>
#include <vector>

namespace slime::agent {

struct RoutableModel {
    std::string id;
    std::string name;
    std::string provider; // ProviderType id (string union in TS)
    std::optional<slime::ModelCapabilities> capabilities;
    std::optional<bool> isFavorite;
};

struct RouteInput {
    std::string prompt;
    bool hasImage = false;
    std::vector<RoutableModel> candidates;
};

// Returns the routed model, or nullopt when there are no candidates
// (the TS function returns null).
std::optional<RoutableModel> routeModel(const RouteInput& input);

} // namespace slime::agent
