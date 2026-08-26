#include "Serializer.h"
#include "../utils/StringUtils.h"
#include <sstream>
#include <regex>
#include <iomanip>
#include <ctime>
#include <nlohmann/json.hpp>

namespace SlimeAI::Vault {

static std::string formatIsoDate(int64_t timestampMs) {
    std::time_t t = static_cast<std::time_t>(timestampMs / 1000);
    std::tm tmVal;
#ifdef _WIN32
    gmtime_s(&tmVal, &t);
#else
    gmtime_r(&t, &tmVal);
#endif
    char buf[64];
    std::strftime(buf, sizeof(buf), "%Y-%m-%d", &tmVal);
    return std::string(buf);
}

static std::string formatTimestamp(int64_t timestampMs) {
    std::time_t t = static_cast<std::time_t>(timestampMs / 1000);
    std::tm tmVal;
#ifdef _WIN32
    localtime_s(&tmVal, &t);
#else
    localtime_r(&t, &tmVal);
#endif
    char buf[64];
    std::strftime(buf, sizeof(buf), "%m/%d/%Y, %I:%M:%S %p", &tmVal);
    return std::string(buf);
}

std::string Serializer::serialize(const Conversation& conv) {
    std::ostringstream ss;

    // Collect distinct model IDs from assistant messages
    std::vector<std::string> modelIds;
    for (const auto& m : conv.messages) {
        if (m.role == "assistant" && !m.model.empty()) {
            bool found = false;
            for (const auto& mid : modelIds) {
                if (mid == m.model) { found = true; break; }
            }
            if (!found) modelIds.push_back(m.model);
        }
    }

    ss << "---\n";
    ss << "id: \"" << conv.id << "\"\n";
    ss << "title: \"" << conv.title << "\"\n";
    ss << "model: \"" << conv.modelId << "\"\n";
    ss << "formatVersion: 1\n";

    if (!modelIds.empty()) {
        nlohmann::json jArr = modelIds;
        ss << "models: " << jArr.dump() << "\n";
    }

    ss << "provider: \"" << conv.provider << "\"\n";
    ss << "createdAt: " << conv.createdAt << "\n";
    ss << "updatedAt: " << conv.updatedAt << "\n";

    if (!conv.parentId.empty()) {
        ss << "parentId: \"" << conv.parentId << "\"\n";
        ss << "forkPointMessageId: \"" << conv.forkPointMessageId << "\"\n";
        ss << "branchDepth: " << conv.branchDepth << "\n";
    }

    if (conv.memoryEnabled) {
        ss << "memoryEnabled: true\n";
    }

    if (!conv.ragKnowledgeBaseId.empty()) {
        ss << "ragKnowledgeBaseId: \"" << conv.ragKnowledgeBaseId << "\"\n";
    }

    if (!conv.agentSteps.empty()) {
        nlohmann::json stepsJson = conv.agentSteps;
        ss << "agentSteps: " << stepsJson.dump() << "\n";
    }

    ss << "---\n\n";

    for (const auto& msg : conv.messages) {
        std::string roleStr = "User";
        if (msg.role == "tool") {
            roleStr = "Tool";
        } else if (msg.role == "assistant") {
            if (!msg.model.empty()) {
                roleStr = "Assistant: " + msg.model;
            } else {
                roleStr = "Assistant";
            }
        }
        std::string timeStr = formatTimestamp(msg.timestamp);
        ss << "## " << roleStr << " (" << timeStr << ")\n\n";

        if (!msg.attachments.empty()) {
            for (const auto& att : msg.attachments) {
                if (att.type == "image") {
                    ss << "![" << att.name << "](" << att.url << ")\n";
                } else {
                    if (!att.url.empty()) {
                        ss << "[File: " << att.name << "](" << att.url << ")\n";
                    } else {
                        ss << "[File: " << att.name << "]\n";
                    }
                }
            }
            ss << "\n";
        }

        if (!msg.toolCalls.empty()) {
            nlohmann::json tcJson = msg.toolCalls;
            ss << "[toolCalls: " << tcJson.dump() << "]\n\n";
        }

        if (!msg.toolCallId.empty()) {
            ss << "[toolCallId: " << msg.toolCallId << "]\n\n";
        }

        if (msg.assistantSidebar.has_value()) {
            const auto& sb = *msg.assistantSidebar;
            if (sb.activeBlock.has_value()) {
                ss << "[sidebar: " << *sb.activeBlock << "]\n";
            }
            if (sb.thinking.has_value()) {
                nlohmann::json j = *sb.thinking;
                ss << "[thinking: " << j.dump() << "]\n";
            }
            if (sb.processing.has_value()) {
                nlohmann::json j = *sb.processing;
                ss << "[processing: " << j.dump() << "]\n";
            }
            if (sb.coding.has_value()) {
                nlohmann::json j = *sb.coding;
                ss << "[coding: " << j.dump() << "]\n";
            }
            ss << "\n";
        }

        ss << msg.content << "\n\n";
    }

    return ss.str();
}

Conversation Serializer::deserialize(const std::string& markdown, const std::string& fallbackId) {
    Conversation conv;
    conv.id = fallbackId;
    conv.title = "Untitled";
    conv.provider = "ollama";
    conv.createdAt = 0;
    conv.updatedAt = 0;

    std::string content = markdown;
    std::string body = content;

    // Check frontmatter
    if (content.rfind("---", 0) == 0) {
        size_t endPos = content.find("\n---\n", 3);
        if (endPos != std::string::npos) {
            std::string fm = content.substr(4, endPos - 4);
            body = content.substr(endPos + 5);

            std::istringstream fmLines(fm);
            std::string line;
            while (std::getline(fmLines, line)) {
                size_t colon = line.find(':');
                if (colon == std::string::npos) continue;

                std::string key = Utils::StringUtils::trim(line.substr(0, colon));
                std::string val = Utils::StringUtils::trim(line.substr(colon + 1));

                if (val.size() >= 2 && val.front() == '"' && val.back() == '"') {
                    val = val.substr(1, val.size() - 2);
                }

                if (key == "id") {
                    conv.id = val;
                } else if (key == "title") {
                    conv.title = val;
                } else if (key == "model") {
                    conv.modelId = val;
                } else if (key == "provider") {
                    conv.provider = val;
                } else if (key == "createdAt") {
                    try { conv.createdAt = std::stoll(val); } catch (...) {}
                } else if (key == "updatedAt") {
                    try { conv.updatedAt = std::stoll(val); } catch (...) {}
                } else if (key == "parentId") {
                    conv.parentId = val;
                } else if (key == "forkPointMessageId") {
                    conv.forkPointMessageId = val;
                } else if (key == "branchDepth") {
                    try { conv.branchDepth = std::stoi(val); } catch (...) {}
                } else if (key == "memoryEnabled") {
                    conv.memoryEnabled = (val == "true");
                } else if (key == "ragKnowledgeBaseId") {
                    conv.ragKnowledgeBaseId = val;
                } else if (key == "models") {
                    try {
                        conv.modelIds = nlohmann::json::parse(val).get<std::vector<std::string>>();
                    } catch (...) {}
                } else if (key == "agentSteps") {
                    try {
                        conv.agentSteps = nlohmann::json::parse(val).get<std::vector<AgentStep>>();
                    } catch (...) {}
                }
            }
        }
    }

    if (conv.id.empty()) {
        conv.id = fallbackId;
    }

    // Split body by (?:^|\n)## Role (timestamp)
    std::regex sectionRegex(R"((?:^|\n)##\s+(User|Tool|Assistant:\s*(.+?)|Assistant)\s*\(([^)]+)\))");
    auto words_begin = std::sregex_iterator(body.begin(), body.end(), sectionRegex);
    auto words_end = std::sregex_iterator();

    std::vector<std::pair<std::smatch, size_t>> matches;
    for (std::sregex_iterator i = words_begin; i != words_end; ++i) {
        matches.push_back({*i, static_cast<size_t>(i->position())});
    }

    for (size_t i = 0; i < matches.size(); ++i) {
        const auto& match = matches[i].first;
        size_t contentStart = matches[i].second + match.length();
        size_t contentEnd = (i + 1 < matches.size()) ? matches[i + 1].second : body.size();
        std::string sectionContent = Utils::StringUtils::trim(body.substr(contentStart, contentEnd - contentStart));

        std::string headerRole = match[1].str();
        std::string role = "user";
        std::string parsedModel = "";

        if (headerRole == "User" || headerRole == "user") {
            role = "user";
        } else if (headerRole == "Tool" || headerRole == "tool") {
            role = "tool";
        } else {
            role = "assistant";
            if (match.size() > 2 && match[2].matched) {
                parsedModel = Utils::StringUtils::trim(match[2].str());
            }
        }

        std::string timeStr = match[3].str();
        int64_t msgTime = conv.createdAt;
        // Parse time string if possible, or fallback to conv.createdAt

        ChatMessage msg;
        msg.id = "msg-" + std::to_string(i) + "-" + conv.id;
        msg.role = role;
        msg.model = parsedModel.empty() ? conv.modelId : parsedModel;
        msg.provider = conv.provider;
        msg.timestamp = msgTime;

        // Parse toolCalls
        std::regex tcRegex(R"(\[toolCalls:\s*(\{.*?\}|\[.*?\])\])");
        std::smatch tcMatch;
        if (std::regex_search(sectionContent, tcMatch, tcRegex)) {
            try {
                auto tcJson = nlohmann::json::parse(tcMatch[1].str());
                if (tcJson.is_array()) {
                    msg.toolCalls = tcJson.get<std::vector<ToolCall>>();
                } else if (tcJson.is_object()) {
                    msg.toolCalls.push_back(tcJson.get<ToolCall>());
                }
            } catch (...) {}
            sectionContent = std::regex_replace(sectionContent, tcRegex, "");
        }

        // Parse toolCallId
        std::regex tcidRegex(R"(\[toolCallId:\s*(.+?)\])");
        std::smatch tcidMatch;
        if (std::regex_search(sectionContent, tcidMatch, tcidRegex)) {
            msg.toolCallId = Utils::StringUtils::trim(tcidMatch[1].str());
            sectionContent = std::regex_replace(sectionContent, tcidRegex, "");
        }

        // Parse sidebar markers
        std::regex sbRegex(R"(\[sidebar:\s*(.+?)\])");
        std::smatch sbMatch;
        if (std::regex_search(sectionContent, sbMatch, sbRegex)) {
            AssistantSidebarContent sidebar;
            sidebar.activeBlock = Utils::StringUtils::trim(sbMatch[1].str());

            std::regex thinkRegex(R"(\[thinking:\s*(\{[\s\S]*?\})\])");
            std::smatch thinkMatch;
            if (std::regex_search(sectionContent, thinkMatch, thinkRegex)) {
                try {
                    sidebar.thinking = nlohmann::json::parse(thinkMatch[1].str()).get<ThinkingBlock>();
                } catch (...) {}
                sectionContent = std::regex_replace(sectionContent, thinkRegex, "");
            }

            std::regex procRegex(R"(\[processing:\s*(\{[\s\S]*?\})\])");
            std::smatch procMatch;
            if (std::regex_search(sectionContent, procMatch, procRegex)) {
                try {
                    sidebar.processing = nlohmann::json::parse(procMatch[1].str()).get<ProcessingBlock>();
                } catch (...) {}
                sectionContent = std::regex_replace(sectionContent, procRegex, "");
            }

            std::regex codeRegex(R"(\[coding:\s*(\{[\s\S]*?\})\])");
            std::smatch codeMatch;
            if (std::regex_search(sectionContent, codeMatch, codeRegex)) {
                try {
                    sidebar.coding = nlohmann::json::parse(codeMatch[1].str()).get<CodingBlock>();
                } catch (...) {}
                sectionContent = std::regex_replace(sectionContent, codeRegex, "");
            }

            msg.assistantSidebar = sidebar;
            sectionContent = std::regex_replace(sectionContent, sbRegex, "");
        }

        msg.content = Utils::StringUtils::trim(sectionContent);
        conv.messages.push_back(std::move(msg));
    }

    return conv;
}

} // namespace SlimeAI::Vault
