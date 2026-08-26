#pragma once

#include <string>
#include <vector>
#include <optional>
#include <cstdint>
#include <nlohmann/json.hpp>
#include "../vault/ConversationTypes.h"

namespace SlimeAI::LLM {

struct ModelCapabilities {
    bool text{true};
    bool image{false};
    bool audio{false};
    bool video{false};
    bool fileUpload{false};
    std::optional<int64_t> maxContextTokens{std::nullopt};
    std::optional<int64_t> maxOutputTokens{std::nullopt};
};

inline void to_json(nlohmann::json& j, const ModelCapabilities& c) {
    j = nlohmann::json{
        {"text", c.text},
        {"image", c.image},
        {"audio", c.audio},
        {"video", c.video},
        {"fileUpload", c.fileUpload}
    };
    if (c.maxContextTokens.has_value()) j["maxContextTokens"] = *c.maxContextTokens;
    if (c.maxOutputTokens.has_value()) j["maxOutputTokens"] = *c.maxOutputTokens;
}

inline void from_json(const nlohmann::json& j, ModelCapabilities& c) {
    c.text = j.value("text", true);
    c.image = j.value("image", false);
    c.audio = j.value("audio", false);
    c.video = j.value("video", false);
    c.fileUpload = j.value("fileUpload", false);
    if (j.contains("maxContextTokens") && !j["maxContextTokens"].is_null()) {
        c.maxContextTokens = j["maxContextTokens"].get<int64_t>();
    }
    if (j.contains("maxOutputTokens") && !j["maxOutputTokens"].is_null()) {
        c.maxOutputTokens = j["maxOutputTokens"].get<int64_t>();
    }
}

struct ModelInfo {
    std::string id;
    std::string name;
    std::string provider;
    std::string parameters;
    std::optional<ModelCapabilities> capabilities{std::nullopt};
    bool isFavorite{false};
};

inline void to_json(nlohmann::json& j, const ModelInfo& m) {
    j = nlohmann::json{
        {"id", m.id},
        {"name", m.name},
        {"provider", m.provider},
        {"parameters", m.parameters},
        {"isFavorite", m.isFavorite}
    };
    if (m.capabilities.has_value()) {
        j["capabilities"] = *m.capabilities;
    }
}

inline void from_json(const nlohmann::json& j, ModelInfo& m) {
    m.id = j.value("id", "");
    m.name = j.value("name", "");
    m.provider = j.value("provider", "");
    m.parameters = j.value("parameters", "");
    m.isFavorite = j.value("isFavorite", false);
    if (j.contains("capabilities") && !j["capabilities"].is_null()) {
        m.capabilities = j["capabilities"].get<ModelCapabilities>();
    }
}

struct ProviderConfig {
    std::string id;
    std::string name;
    std::string baseUrl;
    std::string apiKey;
    bool enabled{true};
    std::vector<ModelInfo> models;
    std::string status{"disconnected"};
    bool requiresVault{false};
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(ProviderConfig, id, name, baseUrl, apiKey, enabled, models, status, requiresVault)

struct ChatRequest {
    int64_t id{0};
    std::string provider;
    std::string baseUrl;
    std::string modelId;
    std::vector<SlimeAI::Vault::ChatMessage> messages;
    std::string systemPrompt;
    double temperature{0.7};
    int64_t maxTokens{4096};
    std::string apiKey;
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(ChatRequest, id, provider, baseUrl, modelId, messages, systemPrompt, temperature, maxTokens, apiKey)

struct ChatUsage {
    int64_t inputTokens{0};
    int64_t outputTokens{0};
    int64_t totalTokens{0};
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(ChatUsage, inputTokens, outputTokens, totalTokens)

struct ProviderHealthResult {
    bool ok{false};
    int64_t latencyMs{0};
    std::string error;
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(ProviderHealthResult, ok, latencyMs, error)

} // namespace SlimeAI::LLM
