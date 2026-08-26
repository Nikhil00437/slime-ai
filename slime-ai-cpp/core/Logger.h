// Structured logger. Console + optional file sink under the app data dir.
// TS mapping: console.log/warn/error -> SLIME_LOG_INFO/WARN/ERROR.
#pragma once

#include <string>

namespace slime::log {

enum class Level { Debug, Info, Warn, Error };

void setLevel(Level level);
void setLogFile(const std::string& path);
void write(Level level, const std::string& message);

} // namespace slime::log

#define SLIME_LOG_DEBUG(msg) ::slime::log::write(::slime::log::Level::Debug, (msg))
#define SLIME_LOG_INFO(msg) ::slime::log::write(::slime::log::Level::Info, (msg))
#define SLIME_LOG_WARN(msg) ::slime::log::write(::slime::log::Level::Warn, (msg))
#define SLIME_LOG_ERROR(msg) ::slime::log::write(::slime::log::Level::Error, (msg))
