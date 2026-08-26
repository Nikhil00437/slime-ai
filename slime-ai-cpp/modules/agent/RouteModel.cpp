// Port of src/api/agent/routeModel.ts.
#include "modules/agent/RouteModel.h"

#include <cstdint>

namespace slime::agent {

namespace {

constexpr int64_t LONG_PROMPT_CHARS = 4000;
constexpr int64_t SHORT_PROMPT_CHARS = 400;

// /(flash|mini|haiku|fast|small|lite|tiny|8b|7b|0\.5b|1\.5b|nano)/i — plain
// substring test on the lowercased name (the regex has no anchors/bounds).
bool isFastNamed(const std::string& name) {
    static const char* kParts[] = {"flash", "mini",  "haiku", "fast",
                                   "small", "lite",  "tiny",  "8b",
                                   "7b",    "0.5b",  "1.5b",  "nano"};
    std::string lower;
    lower.reserve(name.size());
    for (char c : name) {
        lower.push_back((c >= 'A' && c <= 'Z')
                            ? static_cast<char>(c - 'A' + 'a')
                            : c);
    }
    for (const char* part : kParts) {
        if (lower.find(part) != std::string::npos) return true;
    }
    return false;
}

int64_t contextTokens(const RoutableModel& m) {
    if (m.capabilities.has_value() && m.capabilities->maxContextTokens.has_value())
        return *m.capabilities->maxContextTokens;
    return 0;
}

// candidates.reduce((best, m) => (contextTokens(m) > contextTokens(best) ? m : best))
const RoutableModel& largestContext(const std::vector<RoutableModel>& candidates) {
    const RoutableModel* best = &candidates.front();
    for (const RoutableModel& m : candidates) {
        if (contextTokens(m) > contextTokens(*best)) best = &m;
    }
    return *best;
}

} // namespace

std::optional<RoutableModel> routeModel(const RouteInput& input) {
    const std::string& prompt = input.prompt;
    const std::vector<RoutableModel>& candidates = input.candidates;
    if (candidates.empty()) return std::nullopt;

    // 1. Image attachments need a vision-capable model.
    if (input.hasImage) {
        for (const RoutableModel& m : candidates) {
            if (m.capabilities.has_value() && m.capabilities->image)
                return m;
        }
    }

    // 2. Long prompts need headroom.
    if (static_cast<int64_t>(prompt.size()) > LONG_PROMPT_CHARS)
        return largestContext(candidates);

    // 3. Short prompts are cheapest on a fast model.
    if (static_cast<int64_t>(prompt.size()) <= SHORT_PROMPT_CHARS) {
        for (const RoutableModel& m : candidates) {
            if (isFastNamed(m.name)) return m;
        }
    }

    // 4. User preference beats raw strength.
    for (const RoutableModel& m : candidates) {
        if (m.isFavorite.value_or(false)) return m;
    }

    // 5. Strongest model by context size.
    return largestContext(candidates);
}

} // namespace slime::agent
