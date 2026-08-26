// Port of src/api/agent/toolSelector.ts.
#include "modules/agent/ToolSelector.h"

#include <algorithm>
#include <set>
#include <stdexcept>

namespace slime::agent {

const std::vector<std::string>& adminKeywords() {
    static const std::vector<std::string> kKeywords = {
        "session", "sessions", "chat", "chats", "conversation", "conversations",
        "delete", "fork", "truncate",
        "archive", "rename", "endpoint", "endpoints", "api key",
        "webhook", "webhooks", "token", "tokens", "mcp", "server",
        "skill", "skills",
        "task", "tasks", "schedule", "cron",
        "setting", "settings", "preference", "configure", "config", "setup",
        "manage", "admin", "pipeline", "second opinion",
        "list models", "switch model", "change model",
        "theme", "create theme",
        "document", "documents", "doc", "docs", "library", "tidy",
        "note", "notes", "todo", "todos", "reminder", "reminders",
    };
    return kKeywords;
}

const std::vector<std::string>& baseTools() {
    static const std::vector<std::string> kBase = {
        // filesystem
        "list_files", "read_file", "write_file", "edit_file",
        "mkdir", "delete_file", "delete_directory",
        "search_in_file", "get_file_info",
        // web
        "web_search", "web_fetch", "codesearch",
        // utility
        "calculate",
        // sandboxed code execution (approved per-call)
        "run_code",
        // shell (approved per-call)
        "bash",
        // Cognee knowledge graph
        "cognee_search", "cognee_add", "cognee_datasets", "cognee_delete",
    };
    return kBase;
}

const std::vector<std::string>& adminTools() {
    static const std::vector<std::string> kAdmin = {
        "manage_session",
        "manage_skills",
        "manage_tasks",
        "manage_settings",
        "manage_documents",
        "manage_notes",
    };
    return kAdmin;
}

namespace {

// Text of the most recent user message, or nullopt if there isn't one.
// Walks in reverse so it survives trailing assistant / tool messages.
std::optional<std::string> lastUserContent(
    const std::vector<slime::ChatMessage>& messages) {
    for (auto it = messages.rbegin(); it != messages.rend(); ++it) {
        if (it->role == "user") return it->content;
    }
    return std::nullopt;
}

std::string toLowerAscii(const std::string& s) {
    std::string out;
    out.reserve(s.size());
    for (char c : s) {
        out.push_back((c >= 'A' && c <= 'Z')
                          ? static_cast<char>(c - 'A' + 'a')
                          : c);
    }
    return out;
}

} // namespace

bool detectAdminIntent(const std::vector<slime::ChatMessage>& messages) {
    const auto content = lastUserContent(messages);
    if (!content.has_value()) return false;
    const std::string lower = toLowerAscii(*content);
    for (const std::string& kw : adminKeywords()) {
        if (lower.find(kw) != std::string::npos) return true;
    }
    return false;
}

std::vector<std::string> selectToolSet(
    const std::vector<slime::ChatMessage>& messages,
    const std::map<std::string, bool>& enabled) {
    const bool isAdmin = detectAdminIntent(messages);
    std::vector<std::string> candidates = baseTools();
    if (isAdmin) {
        const std::vector<std::string>& admin = adminTools();
        candidates.insert(candidates.end(), admin.begin(), admin.end());
    }
    std::set<std::string> seen;
    std::vector<std::string> out;
    for (const std::string& name : candidates) {
        if (seen.count(name)) continue;
        // enabled[name] === false excludes; missing entries run.
        auto it = enabled.find(name);
        if (it != enabled.end() && it->second == false) continue;
        seen.insert(name);
        out.push_back(name);
    }
    return out;
}

std::string buildToolHint(const std::vector<std::string>& knownTools,
                          const std::vector<std::string>& includedNames,
                          const std::vector<std::string>& disabledNames,
                          const ToolHintOptions& options) {
    const int64_t sampleSize = options.sampleSize.value_or(5);
    if (sampleSize < 1) {
        throw std::invalid_argument(
            "buildToolHint: sampleSize must be >= 1, got " +
            std::to_string(sampleSize));
    }
    const std::set<std::string> included(includedNames.begin(),
                                         includedNames.end());
    const std::set<std::string> disabled(disabledNames.begin(),
                                         disabledNames.end());
    std::vector<std::string> notShown;
    for (const std::string& n : knownTools) {
        if (!included.count(n) && !disabled.count(n)) notShown.push_back(n);
    }
    std::sort(notShown.begin(), notShown.end());
    if (notShown.empty()) return std::string();
    std::string hint;
    const size_t sampleCount = static_cast<size_t>(sampleSize);
    for (size_t i = 0; i < notShown.size() && i < sampleCount; ++i) {
        if (i) hint += ", ";
        hint += notShown[i];
    }
    std::string suffix;
    if (notShown.size() > sampleCount) {
        suffix = ", ... (" + std::to_string(notShown.size() - sampleCount) +
                 " more)";
    }
    return "(Other tools available when needed: " + hint + suffix + ")";
}

} // namespace slime::agent
