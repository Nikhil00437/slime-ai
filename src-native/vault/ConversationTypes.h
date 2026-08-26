#pragma once

#include <string>
#include <vector>
#include <optional>
#include <cstdint>
#include <nlohmann/json.hpp>

namespace SlimeAI::Vault {

struct ToolCallFunction {
    std::string name;
    std::string arguments;
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(ToolCallFunction, name, arguments)

struct ToolCall {
    std::string id;
    std::string type{"function"};
    ToolCallFunction function;
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(ToolCall, id, type, function)

struct Attachment {
    std::string type;
    std::string name;
    std::string url;
    std::string mimeType;
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(Attachment, type, name, url, mimeType)

struct Usage {
    int64_t inputTokens{0};
    int64_t outputTokens{0};
    int64_t totalTokens{0};
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(Usage, inputTokens, outputTokens, totalTokens)

struct ThinkingBlock {
    std::string content;
    bool isStreaming{false};
    int64_t timestamp{0};
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(ThinkingBlock, content, isStreaming, timestamp)

struct ProcessingStep {
    std::string id;
    std::string name;
    std::string status{"pending"};
    std::string input;
    std::string output;
    std::string error;
    int64_t startTime{0};
    int64_t endTime{0};
    bool isExpanded{false};
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(ProcessingStep, id, name, status, input, output, error, startTime, endTime, isExpanded)

struct ProcessingBlock {
    std::vector<ProcessingStep> steps;
    bool isStreaming{false};
    std::string currentStepId;
    int64_t timestamp{0};
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(ProcessingBlock, steps, isStreaming, currentStepId, timestamp)

struct CodeBlock {
    std::string id;
    std::string language;
    std::string code;
    std::string previewType;
    std::string previewContent;
    std::string filename;
    int startLine{0};
    int endLine{0};
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(CodeBlock, id, language, code, previewType, previewContent, filename, startLine, endLine)

struct CodingBlock {
    std::vector<CodeBlock> blocks;
    bool isStreaming{false};
    std::string currentBlockId;
    int64_t timestamp{0};
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(CodingBlock, blocks, isStreaming, currentBlockId, timestamp)

struct AssistantSidebarContent {
    std::optional<std::string> activeBlock{std::nullopt};
    std::optional<ThinkingBlock> thinking{std::nullopt};
    std::optional<ProcessingBlock> processing{std::nullopt};
    std::optional<CodingBlock> coding{std::nullopt};
};

inline void to_json(nlohmann::json& j, const AssistantSidebarContent& s) {
    j = nlohmann::json::object();
    if (s.activeBlock.has_value()) j["activeBlock"] = *s.activeBlock;
    else j["activeBlock"] = nullptr;
    if (s.thinking.has_value()) j["thinking"] = *s.thinking;
    if (s.processing.has_value()) j["processing"] = *s.processing;
    if (s.coding.has_value()) j["coding"] = *s.coding;
}

inline void from_json(const nlohmann::json& j, AssistantSidebarContent& s) {
    if (j.contains("activeBlock") && !j["activeBlock"].is_null()) {
        s.activeBlock = j["activeBlock"].get<std::string>();
    }
    if (j.contains("thinking") && !j["thinking"].is_null()) {
        s.thinking = j["thinking"].get<ThinkingBlock>();
    }
    if (j.contains("processing") && !j["processing"].is_null()) {
        s.processing = j["processing"].get<ProcessingBlock>();
    }
    if (j.contains("coding") && !j["coding"].is_null()) {
        s.coding = j["coding"].get<CodingBlock>();
    }
}

struct ChatMessage {
    std::string id;
    std::string role{"user"};
    std::string content;
    std::string model;
    std::string provider;
    int64_t timestamp{0};
    bool isStreaming{false};
    std::vector<Attachment> attachments;
    std::vector<ToolCall> toolCalls;
    std::string toolCallId;
    double responseTime{0.0};
    std::string error;
    bool isRetrying{false};
    std::optional<Usage> usage{std::nullopt};
    std::optional<AssistantSidebarContent> assistantSidebar{std::nullopt};
};

inline void to_json(nlohmann::json& j, const ChatMessage& m) {
    j = nlohmann::json{
        {"id", m.id},
        {"role", m.role},
        {"content", m.content},
        {"model", m.model},
        {"provider", m.provider},
        {"timestamp", m.timestamp},
        {"isStreaming", m.isStreaming},
        {"attachments", m.attachments},
        {"toolCalls", m.toolCalls},
        {"toolCallId", m.toolCallId},
        {"responseTime", m.responseTime},
        {"error", m.error},
        {"isRetrying", m.isRetrying}
    };
    if (m.usage.has_value()) {
        j["usage"] = *m.usage;
    }
    if (m.assistantSidebar.has_value()) {
        j["assistantSidebar"] = *m.assistantSidebar;
    }
}

inline void from_json(const nlohmann::json& j, ChatMessage& m) {
    m.id = j.value("id", "");
    m.role = j.value("role", "user");
    m.content = j.value("content", "");
    m.model = j.value("model", "");
    m.provider = j.value("provider", "");
    m.timestamp = j.value("timestamp", int64_t{0});
    m.isStreaming = j.value("isStreaming", false);
    if (j.contains("attachments") && j["attachments"].is_array()) {
        m.attachments = j["attachments"].get<std::vector<Attachment>>();
    }
    if (j.contains("toolCalls") && j["toolCalls"].is_array()) {
        m.toolCalls = j["toolCalls"].get<std::vector<ToolCall>>();
    }
    m.toolCallId = j.value("toolCallId", "");
    m.responseTime = j.value("responseTime", 0.0);
    m.error = j.value("error", "");
    m.isRetrying = j.value("isRetrying", false);
    if (j.contains("usage") && !j["usage"].is_null()) {
        m.usage = j["usage"].get<Usage>();
    }
    if (j.contains("assistantSidebar") && !j["assistantSidebar"].is_null()) {
        m.assistantSidebar = j["assistantSidebar"].get<AssistantSidebarContent>();
    }
}

struct AgentStep {
    int stepNumber{0};
    std::vector<ToolCall> toolCalls;
    std::vector<ChatMessage> toolResults;
    int64_t timestamp{0};
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(AgentStep, stepNumber, toolCalls, toolResults, timestamp)

struct Conversation {
    std::string id;
    std::string title;
    std::vector<ChatMessage> messages;
    int64_t createdAt{0};
    int64_t updatedAt{0};
    std::string modelId;
    std::string provider;
    bool isPinned{false};
    std::string parentId;
    std::string forkPointMessageId;
    int branchDepth{0};
    std::string lastModelId;
    std::vector<std::string> favoriteModels;
    std::vector<std::string> modelIds;
    bool memoryEnabled{false};
    std::string ragKnowledgeBaseId;
    std::vector<AgentStep> agentSteps;
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(Conversation, id, title, messages, createdAt, updatedAt, modelId, provider, isPinned, parentId, forkPointMessageId, branchDepth, lastModelId, favoriteModels, modelIds, memoryEnabled, ragKnowledgeBaseId, agentSteps)

struct VaultStatusResponse {
    bool initialized{true};
    std::string path;
    std::string storageType{"native-fs"};
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(VaultStatusResponse, initialized, path, storageType)

} // namespace SlimeAI::Vault
