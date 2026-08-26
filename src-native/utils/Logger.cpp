#include "Logger.h"

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <iostream>
#include <chrono>
#include <ctime>

namespace SlimeAI::Utils {

Logger& Logger::getInstance() {
    static Logger instance;
    return instance;
}

Logger::~Logger() {
    shutdown();
}

void Logger::init(LogLevel level, const std::filesystem::path& logFilePath, bool logToConsole, bool logToDebugString) {
    std::lock_guard<std::mutex> lock(m_mutex);
    m_level = level;
    m_logToConsole = logToConsole;
    m_logToDebugString = logToDebugString;
    m_logFilePath = logFilePath;

    if (!m_logFilePath.empty()) {
        std::error_code ec;
        std::filesystem::create_directories(m_logFilePath.parent_path(), ec);
        m_fileStream.open(m_logFilePath, std::ios::out | std::ios::app);
    }
    m_initialized = true;
}

void Logger::shutdown() {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (m_fileStream.is_open()) {
        m_fileStream.flush();
        m_fileStream.close();
    }
    m_initialized = false;
}

void Logger::flush() {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (m_fileStream.is_open()) {
        m_fileStream.flush();
    }
    std::cout.flush();
    std::cerr.flush();
}

void Logger::setLevel(LogLevel level) {
    std::lock_guard<std::mutex> lock(m_mutex);
    m_level = level;
}

LogLevel Logger::getLevel() const {
    std::lock_guard<std::mutex> lock(m_mutex);
    return m_level;
}

bool Logger::shouldLog(LogLevel level) const {
    std::lock_guard<std::mutex> lock(m_mutex);
    return level >= m_level && m_level != LogLevel::Off;
}

std::string Logger::formatTimestamp() const {
    auto now = std::chrono::system_clock::now();
    auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(now.time_since_epoch()) % 1000;
    std::time_t timer = std::chrono::system_clock::to_time_t(now);
    std::tm bt{};
#if defined(_WIN32)
    localtime_s(&bt, &timer);
#else
    localtime_r(&timer, &bt);
#endif
    char buf[64];
    std::snprintf(buf, sizeof(buf), "%04d-%02d-%02d %02d:%02d:%02d.%03d",
                  bt.tm_year + 1900, bt.tm_mon + 1, bt.tm_mday,
                  bt.tm_hour, bt.tm_min, bt.tm_sec, static_cast<int>(ms.count()));
    return std::string(buf);
}

void Logger::log(LogLevel level, std::string_view tag, std::string_view message, 
                 std::string_view file, int line) {
    if (!shouldLog(level)) return;

    std::string timestamp = formatTimestamp();
    std::string_view lvlStr = levelToString(level);

    std::string filenameOnly;
    if (!file.empty()) {
        auto pos = file.find_last_of("\\/");
        filenameOnly = (pos == std::string_view::npos) ? std::string(file) : std::string(file.substr(pos + 1));
    }

    std::string fullLine;
    if (!filenameOnly.empty() && line > 0) {
        fullLine = std::format("[{}] [{}] [{}] {} ({}:{})", timestamp, lvlStr, tag, message, filenameOnly, line);
    } else {
        fullLine = std::format("[{}] [{}] [{}] {}", timestamp, lvlStr, tag, message);
    }

    std::lock_guard<std::mutex> lock(m_mutex);

    if (m_logToConsole) {
        if (level >= LogLevel::Warn) {
            std::cerr << fullLine << "\n";
        } else {
            std::cout << fullLine << "\n";
        }
    }

    if (m_fileStream.is_open()) {
        m_fileStream << fullLine << "\n";
        m_fileStream.flush();
    }

    if (m_logToDebugString) {
        std::string dbg = fullLine + "\n";
        OutputDebugStringA(dbg.c_str());
    }
}

std::string_view Logger::levelToString(LogLevel level) {
    switch (level) {
        case LogLevel::Trace: return "TRACE";
        case LogLevel::Debug: return "DEBUG";
        case LogLevel::Info:  return "INFO";
        case LogLevel::Warn:  return "WARN";
        case LogLevel::Error: return "ERROR";
        case LogLevel::Fatal: return "FATAL";
        case LogLevel::Off:   return "OFF";
        default:              return "UNKNOWN";
    }
}

LogLevel Logger::levelFromString(std::string_view str) {
    if (str == "TRACE" || str == "trace") return LogLevel::Trace;
    if (str == "DEBUG" || str == "debug") return LogLevel::Debug;
    if (str == "INFO"  || str == "info")  return LogLevel::Info;
    if (str == "WARN"  || str == "warn")  return LogLevel::Warn;
    if (str == "ERROR" || str == "error") return LogLevel::Error;
    if (str == "FATAL" || str == "fatal") return LogLevel::Fatal;
    if (str == "OFF"   || str == "off")   return LogLevel::Off;
    return LogLevel::Info;
}

} // namespace SlimeAI::Utils
