#include "Logger.h"

#include <cstdio>
#include <mutex>

#include "TimeUtils.h"

namespace slime::log {

namespace {
Level g_level = Level::Info;
std::string g_logFile;
std::mutex g_mutex;

const char* levelName(Level l) {
    switch (l) {
        case Level::Debug: return "DEBUG";
        case Level::Info: return "INFO";
        case Level::Warn: return "WARN";
        case Level::Error: return "ERROR";
    }
    return "?";
}
} // namespace

void setLevel(Level level) { g_level = level; }
void setLogFile(const std::string& path) { g_logFile = path; }

void write(Level level, const std::string& message) {
    if (level < g_level) return;
    std::lock_guard<std::mutex> lock(g_mutex);
    std::string line = "[" + slime::time::toIso8601(slime::time::nowMs()) +
                       "] [" + levelName(level) + "] " + message + "\n";
    std::fputs(line.c_str(), level >= Level::Warn ? stderr : stdout);
    if (!g_logFile.empty()) {
        if (FILE* f = std::fopen(g_logFile.c_str(), "a")) {
            std::fputs(line.c_str(), f);
            std::fclose(f);
        }
    }
}

} // namespace slime::log
