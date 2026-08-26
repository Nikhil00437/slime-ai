#pragma once

#include <string>
#include <string_view>
#include <mutex>
#include <fstream>
#include <format>
#include <filesystem>

namespace SlimeAI::Utils {

enum class LogLevel {
    Trace = 0,
    Debug,
    Info,
    Warn,
    Error,
    Fatal,
    Off
};

class Logger {
public:
    static Logger& getInstance();

    // Initialization & Lifecycle
    void init(LogLevel level = LogLevel::Info, 
              const std::filesystem::path& logFilePath = "", 
              bool logToConsole = true, 
              bool logToDebugString = true);
    void shutdown();
    void flush();

    // Level Management
    void setLevel(LogLevel level);
    LogLevel getLevel() const;
    bool shouldLog(LogLevel level) const;

    // Direct Logging Method
    void log(LogLevel level, std::string_view tag, std::string_view message, 
             std::string_view file = "", int line = 0);

    // Helpers
    static std::string_view levelToString(LogLevel level);
    static LogLevel levelFromString(std::string_view str);

private:
    Logger() = default;
    ~Logger();
    Logger(const Logger&) = delete;
    Logger& operator=(const Logger&) = delete;

    std::string formatTimestamp() const;

    mutable std::mutex m_mutex;
    LogLevel m_level{LogLevel::Info};
    std::filesystem::path m_logFilePath;
    std::ofstream m_fileStream;
    bool m_logToConsole{true};
    bool m_logToDebugString{true};
    bool m_initialized{false};
};

// Logging Macros
#define SLIME_LOG(level, tag, msg) \
    do { \
        if (SlimeAI::Utils::Logger::getInstance().shouldLog(level)) { \
            SlimeAI::Utils::Logger::getInstance().log(level, tag, msg, __FILE__, __LINE__); \
        } \
    } while (0)

#define SLIME_LOG_FMT(level, tag, fmtStr, ...) \
    do { \
        if (SlimeAI::Utils::Logger::getInstance().shouldLog(level)) { \
            std::string _formatted = std::format(fmtStr, __VA_ARGS__); \
            SlimeAI::Utils::Logger::getInstance().log(level, tag, _formatted, __FILE__, __LINE__); \
        } \
    } while (0)

#define SLIME_LOG_TRACE(tag, msg) SLIME_LOG(SlimeAI::Utils::LogLevel::Trace, tag, msg)
#define SLIME_LOG_DEBUG(tag, msg) SLIME_LOG(SlimeAI::Utils::LogLevel::Debug, tag, msg)
#define SLIME_LOG_INFO(tag, msg)  SLIME_LOG(SlimeAI::Utils::LogLevel::Info, tag, msg)
#define SLIME_LOG_WARN(tag, msg)  SLIME_LOG(SlimeAI::Utils::LogLevel::Warn, tag, msg)
#define SLIME_LOG_ERROR(tag, msg) SLIME_LOG(SlimeAI::Utils::LogLevel::Error, tag, msg)
#define SLIME_LOG_FATAL(tag, msg) SLIME_LOG(SlimeAI::Utils::LogLevel::Fatal, tag, msg)

#define SLIME_LOGF_DEBUG(tag, fmtStr, ...) SLIME_LOG_FMT(SlimeAI::Utils::LogLevel::Debug, tag, fmtStr, __VA_ARGS__)
#define SLIME_LOGF_INFO(tag, fmtStr, ...)  SLIME_LOG_FMT(SlimeAI::Utils::LogLevel::Info, tag, fmtStr, __VA_ARGS__)
#define SLIME_LOGF_WARN(tag, fmtStr, ...)  SLIME_LOG_FMT(SlimeAI::Utils::LogLevel::Warn, tag, fmtStr, __VA_ARGS__)
#define SLIME_LOGF_ERROR(tag, fmtStr, ...) SLIME_LOG_FMT(SlimeAI::Utils::LogLevel::Error, tag, fmtStr, __VA_ARGS__)

} // namespace SlimeAI::Utils
