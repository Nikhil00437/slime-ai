// Millisecond clocks, ISO-8601 formatting/parsing, and misc time helpers.
// TS mapping: Date.now() -> slime::time::nowMs(), new Date().toISOString() ->
// slime::time::toIso8601(nowMs()).
#pragma once

#include <chrono>
#include <cstdint>
#include <ctime>
#include <string>
#include <thread>

namespace slime::time {

inline int64_t nowMs() {
    return duration_cast<std::chrono::milliseconds>(
               std::chrono::system_clock::now().time_since_epoch())
        .count();
}

// Formats an epoch-milliseconds timestamp as "YYYY-MM-DDTHH:MM:SS.mmmZ".
std::string toIso8601(int64_t epochMs);
// Parses "YYYY-MM-DD..." (with optional time) into epoch ms. Returns -1 on
// failure. Handles ISO strings with 'T' or ' ' separators and 'Z'/offset.
int64_t fromIso8601(const std::string& iso);
// Formats an epoch-ms timestamp as a local "YYYY-MM-DD HH:MM:SS" string.
std::string toLocalString(int64_t epochMs);
// "YYYY-MM-DD" for the current local day.
std::string todayLocalDate();

inline void sleepMs(int64_t ms) {
    std::this_thread::sleep_for(std::chrono::milliseconds(ms));
}

} // namespace slime::time
