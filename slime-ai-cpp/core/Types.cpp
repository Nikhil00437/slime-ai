#include "Types.h"

#include <cmath>
#include <type_traits>

#include "JsonUtils.h"

namespace slime {

namespace {

// Tolerant field IO helpers: mismatched/missing keys fall back to defaults,
// mirroring how the TS code treats optional fields.
#define SLIME_GET(key, field)                                          \
    do {                                                               \
        if ((j).contains(key))                                         \
            try { (j).at(key).get_to(v.field); } catch (...) {}        \
    } while (0)

#define SLIME_GET_OPT(key, field)                                      \
    do {                                                               \
        if ((j).contains(key) && !(j).at(key).is_null())               \
            try {                                                      \
                v.field = (j).at(key)                                  \
                              .get<std::remove_reference_t<             \
                                  decltype(*v.field)>>();              \
            } catch (...) {}                                           \
    } while (0)

#define SLIME_SET(key, field) j[key] = v.field
#define SLIME_SET_OPT(key, field) \
    if (v.field.has_value()) j[key] = *v.field

} // namespace

bool isValidProviderType(const std::string& id) {
    static const std::vector<std::string> ids = providerTypeIds();
    for (const auto& x : ids)
        if (x == id) return true;
    return false;
}

std::vector<std::string> providerTypeIds() {
    return {"ollama",     "lmstudio", "openrouter", "openai", "anthropic",
            "gemini",     "grok",     "omniroute",  "nvidia"};
}

void to_json(Json& j, const ModelCapabilities& v) {
    j = Json::object();
    SLIME_SET("text", text);
    SLIME_SET("image", image);
    SLIME_SET("audio", audio);
    SLIME_SET("video", video);
    SLIME_SET("fileUpload", fileUpload);
    SLIME_SET_OPT("maxContextTokens", maxContextTokens);
    SLIME_SET_OPT("maxOutputTokens", maxOutputTokens);
}
void from_json(const Json& j, ModelCapabilities& v) {
    SLIME_GET("text", text);
    SLIME_GET("image", image);
    SLIME_GET("audio", audio);
    SLIME_GET("video", video);
    SLIME_GET("fileUpload", fileUpload);
    SLIME_GET_OPT("maxContextTokens", maxContextTokens);
    SLIME_GET_OPT("maxOutputTokens", maxOutputTokens);
}

void to_json(Json& j, const ModelInfo& v) {
    j = Json::object();
    SLIME_SET("id", id);
    SLIME_SET("name", name);
    SLIME_SET("provider", provider);
    SLIME_SET_OPT("parameters", parameters);
    SLIME_SET_OPT("capabilities", capabilities);
    SLIME_SET_OPT("isFavorite", isFavorite);
}
void from_json(const Json& j, ModelInfo& v) {
    SLIME_GET("id", id);
    SLIME_GET("name", name);
    SLIME_GET("provider", provider);
    SLIME_GET_OPT("parameters", parameters);
    SLIME_GET_OPT("capabilities", capabilities);
    SLIME_GET_OPT("isFavorite", isFavorite);
}

ModelInfo autoModel() {
    return ModelInfo{.id = "auto",
                     .name = "Auto (smart routing)",
                     .provider = "ollama"};
}

void to_json(Json& j, const Provider& v) {
    j = Json::object();
    SLIME_SET("id", id);
    SLIME_SET("name", name);
    SLIME_SET("baseUrl", baseUrl);
    SLIME_SET_OPT("apiKey", apiKey);
    SLIME_SET("enabled", enabled);
    SLIME_SET("models", models);
    SLIME_SET("status", status);
    SLIME_SET_OPT("requiresVault", requiresVault);
}
void from_json(const Json& j, Provider& v) {
    SLIME_GET("id", id);
    SLIME_GET("name", name);
    SLIME_GET("baseUrl", baseUrl);
    SLIME_GET_OPT("apiKey", apiKey);
    SLIME_GET("enabled", enabled);
    SLIME_GET("models", models);
    SLIME_GET("status", status);
    SLIME_GET_OPT("requiresVault", requiresVault);
}

std::vector<Provider> defaultProviders() {
    auto simple = [](const char* id, const char* name, const char* baseUrl,
                     bool enabled, const char* status, bool requiresVault) {
        Provider p;
        p.id = id;
        p.name = name;
        p.baseUrl = baseUrl;
        p.enabled = enabled;
        p.status = status;
        if (requiresVault) p.requiresVault = true;
        return p;
    };
    std::vector<Provider> out;
    out.push_back(simple("ollama", "Ollama", "http://localhost:11434", true,
                         "checking", false));
    out.push_back(simple("lmstudio", "LM Studio", "http://localhost:1234", true,
                         "checking", false));
    out.push_back(simple("openrouter", "OpenRouter", "https://openrouter.ai/api/v1",
                         false, "disconnected", true));
    out.push_back(simple("openai", "OpenAI", "https://api.openai.com/v1", false,
                         "disconnected", true));
    out.push_back(simple("anthropic", "Anthropic",
                         "https://api.anthropic.com/v1", false, "disconnected",
                         true));
    out.push_back(simple("gemini", "Google Gemini",
                         "https://generativelanguage.googleapis.com/v1beta",
                         false, "disconnected", true));
    out.push_back(simple("grok", "xAI Grok", "https://api.x.ai/v1", false,
                         "disconnected", true));

    Provider omniroute = simple("omniroute", "OmniRoute",
                                "http://localhost:20128/v1", false,
                                "disconnected", false);
    {
        ModelInfo m;
        m.id = "omniroute-default";
        m.name = "OmniRoute Default";
        m.provider = "omniroute";
        ModelCapabilities c;
        c.image = true;
        c.maxContextTokens = 128000;
        c.maxOutputTokens = 16384;
        m.capabilities = c;
        omniroute.models.push_back(m);
    }
    out.push_back(std::move(omniroute));

    Provider nvidia = simple("nvidia", "NVIDIA API",
                             "https://integrate.api.nvidia.com/v1", false,
                             "disconnected", true);
    auto addNvidia = [&](const char* id, const char* name, int64_t maxOut) {
        ModelInfo m;
        m.id = id;
        m.name = name;
        m.provider = "nvidia";
        ModelCapabilities c;
        c.maxContextTokens = 128000;
        c.maxOutputTokens = maxOut;
        m.capabilities = c;
        nvidia.models.push_back(m);
    };
    addNvidia("nvidia/llama-3.1-nemotron-70b-instruct",
              "Llama 3.1 Nemotron 70B", 4096);
    addNvidia("meta/llama-3.3-70b-instruct", "Llama 3.3 70B Instruct", 4096);
    addNvidia("deepseek-ai/deepseek-r1", "DeepSeek R1 (NVIDIA)", 8192);
    addNvidia("mistralai/mistral-large-2-instruct", "Mistral Large 2 (NVIDIA)",
              4096);
    out.push_back(std::move(nvidia));
    return out;
}

void to_json(Json& j, const ToolCallFunction& v) {
    j = Json{{"name", v.name}, {"arguments", v.arguments}};
}
void from_json(const Json& j, ToolCallFunction& v) {
    SLIME_GET("name", name);
    SLIME_GET("arguments", arguments);
}

void to_json(Json& j, const ToolCall& v) {
    j = Json::object();
    SLIME_SET("id", id);
    SLIME_SET("type", type);
    SLIME_SET("function", function);
}
void from_json(const Json& j, ToolCall& v) {
    SLIME_GET("id", id);
    SLIME_GET("type", type);
    SLIME_GET("function", function);
}

void to_json(Json& j, const ToolResult& v) {
    j = Json::object();
    SLIME_SET("toolCallId", toolCallId);
    SLIME_SET("result", result);
    SLIME_SET_OPT("error", error);
}
void from_json(const Json& j, ToolResult& v) {
    SLIME_GET("toolCallId", toolCallId);
    if (j.contains("result")) v.result = j.at("result");
    SLIME_GET_OPT("error", error);
}

void to_json(Json& j, const ModelResponse& v) {
    j = Json::object();
    SLIME_SET("content", content);
    SLIME_SET("model", model);
    SLIME_SET("provider", provider);
    SLIME_SET_OPT("isStreaming", isStreaming);
    SLIME_SET_OPT("responseTime", responseTime);
    SLIME_SET_OPT("tokensPerSec", tokensPerSec);
    SLIME_SET_OPT("rating", rating);
    SLIME_SET_OPT("error", error);
}
void from_json(const Json& j, ModelResponse& v) {
    SLIME_GET("content", content);
    SLIME_GET("model", model);
    SLIME_GET("provider", provider);
    SLIME_GET_OPT("isStreaming", isStreaming);
    SLIME_GET_OPT("responseTime", responseTime);
    SLIME_GET_OPT("tokensPerSec", tokensPerSec);
    SLIME_GET_OPT("rating", rating);
    SLIME_GET_OPT("error", error);
}

void to_json(Json& j, const Attachment& v) {
    j = Json{{"type", v.type},
             {"name", v.name},
             {"url", v.url},
             {"mimeType", v.mimeType}};
}
void from_json(const Json& j, Attachment& v) {
    SLIME_GET("type", type);
    SLIME_GET("name", name);
    SLIME_GET("url", url);
    SLIME_GET("mimeType", mimeType);
}

void to_json(Json& j, const Usage& v) {
    j = Json{{"inputTokens", v.inputTokens},
             {"outputTokens", v.outputTokens},
             {"totalTokens", v.totalTokens}};
}
void from_json(const Json& j, Usage& v) {
    SLIME_GET("inputTokens", inputTokens);
    SLIME_GET("outputTokens", outputTokens);
    SLIME_GET("totalTokens", totalTokens);
}

void to_json(Json& j, const ThinkingBlock& v) {
    j = Json::object();
    SLIME_SET("content", content);
    SLIME_SET_OPT("isStreaming", isStreaming);
    SLIME_SET("timestamp", timestamp);
}
void from_json(const Json& j, ThinkingBlock& v) {
    SLIME_GET("content", content);
    SLIME_GET_OPT("isStreaming", isStreaming);
    SLIME_GET("timestamp", timestamp);
}

void to_json(Json& j, const ProcessingStep& v) {
    j = Json::object();
    SLIME_SET("id", id);
    SLIME_SET("name", name);
    SLIME_SET("status", status);
    SLIME_SET_OPT("input", input);
    SLIME_SET_OPT("output", output);
    SLIME_SET_OPT("error", error);
    SLIME_SET_OPT("startTime", startTime);
    SLIME_SET_OPT("endTime", endTime);
    SLIME_SET_OPT("isExpanded", isExpanded);
}
void from_json(const Json& j, ProcessingStep& v) {
    SLIME_GET("id", id);
    SLIME_GET("name", name);
    SLIME_GET("status", status);
    SLIME_GET_OPT("input", input);
    SLIME_GET_OPT("output", output);
    SLIME_GET_OPT("error", error);
    SLIME_GET_OPT("startTime", startTime);
    SLIME_GET_OPT("endTime", endTime);
    SLIME_GET_OPT("isExpanded", isExpanded);
}

void to_json(Json& j, const ProcessingBlock& v) {
    j = Json::object();
    SLIME_SET("steps", steps);
    SLIME_SET_OPT("isStreaming", isStreaming);
    SLIME_SET_OPT("currentStepId", currentStepId);
    SLIME_SET("timestamp", timestamp);
}
void from_json(const Json& j, ProcessingBlock& v) {
    SLIME_GET("steps", steps);
    SLIME_GET_OPT("isStreaming", isStreaming);
    SLIME_GET_OPT("currentStepId", currentStepId);
    SLIME_GET("timestamp", timestamp);
}

void to_json(Json& j, const CodeBlock& v) {
    j = Json::object();
    SLIME_SET("id", id);
    SLIME_SET("language", language);
    SLIME_SET("code", code);
    SLIME_SET_OPT("previewType", previewType);
    SLIME_SET_OPT("previewContent", previewContent);
    SLIME_SET_OPT("filename", filename);
    SLIME_SET_OPT("startLine", startLine);
    SLIME_SET_OPT("endLine", endLine);
}
void from_json(const Json& j, CodeBlock& v) {
    SLIME_GET("id", id);
    SLIME_GET("language", language);
    SLIME_GET("code", code);
    SLIME_GET_OPT("previewType", previewType);
    SLIME_GET_OPT("previewContent", previewContent);
    SLIME_GET_OPT("filename", filename);
    SLIME_GET_OPT("startLine", startLine);
    SLIME_GET_OPT("endLine", endLine);
}

void to_json(Json& j, const CodingBlock& v) {
    j = Json::object();
    SLIME_SET("blocks", blocks);
    SLIME_SET_OPT("isStreaming", isStreaming);
    SLIME_SET_OPT("currentBlockId", currentBlockId);
    SLIME_SET("timestamp", timestamp);
}
void from_json(const Json& j, CodingBlock& v) {
    SLIME_GET("blocks", blocks);
    SLIME_GET_OPT("isStreaming", isStreaming);
    SLIME_GET_OPT("currentBlockId", currentBlockId);
    SLIME_GET("timestamp", timestamp);
}

void to_json(Json& j, const AssistantSidebarContent& v) {
    j = Json::object();
    if (v.activeBlock) j["activeBlock"] = *v.activeBlock;
    else j["activeBlock"] = nullptr;
    SLIME_SET_OPT("thinking", thinking);
    SLIME_SET_OPT("processing", processing);
    SLIME_SET_OPT("coding", coding);
}
void from_json(const Json& j, AssistantSidebarContent& v) {
    if (j.contains("activeBlock") && !j.at("activeBlock").is_null())
        v.activeBlock = j.at("activeBlock").get<std::string>();
    SLIME_GET_OPT("thinking", thinking);
    SLIME_GET_OPT("processing", processing);
    SLIME_GET_OPT("coding", coding);
}

void to_json(Json& j, const ChatMessage& v) {
    j = Json::object();
    SLIME_SET("id", id);
    SLIME_SET("role", role);
    SLIME_SET("content", content);
    SLIME_SET("model", model);
    SLIME_SET("provider", provider);
    SLIME_SET("timestamp", timestamp);
    SLIME_SET_OPT("isStreaming", isStreaming);
    SLIME_SET_OPT("attachments", attachments);
    SLIME_SET_OPT("toolCalls", toolCalls);
    SLIME_SET_OPT("toolCallId", toolCallId);
    SLIME_SET_OPT("responseTime", responseTime);
    SLIME_SET_OPT("error", error);
    SLIME_SET_OPT("isRetrying", isRetrying);
    SLIME_SET_OPT("usage", usage);
    SLIME_SET_OPT("assistantSidebar", assistantSidebar);
    SLIME_SET_OPT("compareResponses", compareResponses);
}
void from_json(const Json& j, ChatMessage& v) {
    SLIME_GET("id", id);
    SLIME_GET("role", role);
    SLIME_GET("content", content);
    SLIME_GET("model", model);
    SLIME_GET("provider", provider);
    SLIME_GET("timestamp", timestamp);
    SLIME_GET_OPT("isStreaming", isStreaming);
    SLIME_GET_OPT("attachments", attachments);
    SLIME_GET_OPT("toolCalls", toolCalls);
    SLIME_GET_OPT("toolCallId", toolCallId);
    SLIME_GET_OPT("responseTime", responseTime);
    SLIME_GET_OPT("error", error);
    SLIME_GET_OPT("isRetrying", isRetrying);
    SLIME_GET_OPT("usage", usage);
    SLIME_GET_OPT("assistantSidebar", assistantSidebar);
    if (j.contains("compareResponses") && j.at("compareResponses").is_object())
        v.compareResponses = j.at("compareResponses");
}

void to_json(Json& j, const AgentStep& v) {
    j = Json::object();
    SLIME_SET("stepNumber", stepNumber);
    SLIME_SET("toolCalls", toolCalls);
    SLIME_SET("toolResults", toolResults);
    SLIME_SET("timestamp", timestamp);
}
void from_json(const Json& j, AgentStep& v) {
    SLIME_GET("stepNumber", stepNumber);
    SLIME_GET("toolCalls", toolCalls);
    SLIME_GET("toolResults", toolResults);
    SLIME_GET("timestamp", timestamp);
}

void to_json(Json& j, const Conversation& v) {
    j = Json::object();
    SLIME_SET("id", id);
    SLIME_SET("title", title);
    SLIME_SET("messages", messages);
    SLIME_SET("createdAt", createdAt);
    SLIME_SET("updatedAt", updatedAt);
    SLIME_SET("modelId", modelId);
    SLIME_SET("provider", provider);
    SLIME_SET_OPT("isPinned", isPinned);
    SLIME_SET_OPT("parentId", parentId);
    SLIME_SET_OPT("forkPointMessageId", forkPointMessageId);
    SLIME_SET_OPT("branchDepth", branchDepth);
    SLIME_SET_OPT("lastModelId", lastModelId);
    SLIME_SET_OPT("favoriteModels", favoriteModels);
    SLIME_SET_OPT("modelIds", modelIds);
    SLIME_SET_OPT("memoryEnabled", memoryEnabled);
    SLIME_SET_OPT("ragKnowledgeBaseId", ragKnowledgeBaseId);
    SLIME_SET_OPT("agentSteps", agentSteps);
    SLIME_SET_OPT("sidebarData", sidebarData);
}
void from_json(const Json& j, Conversation& v) {
    SLIME_GET("id", id);
    SLIME_GET("title", title);
    SLIME_GET("messages", messages);
    SLIME_GET("createdAt", createdAt);
    SLIME_GET("updatedAt", updatedAt);
    SLIME_GET("modelId", modelId);
    SLIME_GET("provider", provider);
    SLIME_GET_OPT("isPinned", isPinned);
    SLIME_GET_OPT("parentId", parentId);
    SLIME_GET_OPT("forkPointMessageId", forkPointMessageId);
    SLIME_GET_OPT("branchDepth", branchDepth);
    SLIME_GET_OPT("lastModelId", lastModelId);
    SLIME_GET_OPT("favoriteModels", favoriteModels);
    SLIME_GET_OPT("modelIds", modelIds);
    SLIME_GET_OPT("memoryEnabled", memoryEnabled);
    SLIME_GET_OPT("ragKnowledgeBaseId", ragKnowledgeBaseId);
    SLIME_GET_OPT("agentSteps", agentSteps);
    if (j.contains("sidebarData") && !j.at("sidebarData").is_null())
        v.sidebarData = j.at("sidebarData");
}

void to_json(Json& j, const LoopConfig& v) {
    j = Json::object();
    SLIME_SET("maxIterations", maxIterations);
    SLIME_SET("iterationTimeout", iterationTimeout);
    SLIME_SET("stopCondition", stopCondition);
    SLIME_SET_OPT("stopKeyword", stopKeyword);
    SLIME_SET_OPT("stopThreshold", stopThreshold);
    SLIME_SET("autoContinueOnToolResult", autoContinueOnToolResult);
    SLIME_SET("exitStrategy", exitStrategy);
}
void from_json(const Json& j, LoopConfig& v) {
    SLIME_GET("maxIterations", maxIterations);
    SLIME_GET("iterationTimeout", iterationTimeout);
    SLIME_GET("stopCondition", stopCondition);
    SLIME_GET_OPT("stopKeyword", stopKeyword);
    SLIME_GET_OPT("stopThreshold", stopThreshold);
    SLIME_GET("autoContinueOnToolResult", autoContinueOnToolResult);
    SLIME_GET("exitStrategy", exitStrategy);
}

void to_json(Json& j, const LoopHistoryEntry& v) {
    j = Json::object();
    SLIME_SET("iteration", iteration);
    SLIME_SET("timestamp", timestamp);
    SLIME_SET("input", input);
    SLIME_SET("output", output);
    SLIME_SET_OPT("toolCalls", toolCalls);
    SLIME_SET_OPT("toolResults", toolResults);
    SLIME_SET("duration", duration);
    SLIME_SET("status", status);
}
void from_json(const Json& j, LoopHistoryEntry& v) {
    SLIME_GET("iteration", iteration);
    SLIME_GET("timestamp", timestamp);
    SLIME_GET("input", input);
    SLIME_GET("output", output);
    SLIME_GET_OPT("toolCalls", toolCalls);
    SLIME_GET_OPT("toolResults", toolResults);
    SLIME_GET("duration", duration);
    SLIME_GET("status", status);
}

void to_json(Json& j, const LoopState& v) {
    j = Json::object();
    SLIME_SET("id", id);
    SLIME_SET("status", status);
    SLIME_SET("currentIteration", currentIteration);
    SLIME_SET("maxIterations", maxIterations);
    SLIME_SET("startTime", startTime);
    SLIME_SET("lastIterationTime", lastIterationTime);
    SLIME_SET("history", history);
    if (v.error) j["error"] = *v.error;
    else j["error"] = nullptr;
}
void from_json(const Json& j, LoopState& v) {
    SLIME_GET("id", id);
    SLIME_GET("status", status);
    SLIME_GET("currentIteration", currentIteration);
    SLIME_GET("maxIterations", maxIterations);
    SLIME_GET("startTime", startTime);
    SLIME_GET("lastIterationTime", lastIterationTime);
    SLIME_GET("history", history);
    SLIME_GET_OPT("error", error);
}

void to_json(Json& j, const QuickPrompt& v) {
    j = Json{{"id", v.id}, {"name", v.name}, {"content", v.content},
             {"createdAt", v.createdAt}};
}
void from_json(const Json& j, QuickPrompt& v) {
    SLIME_GET("id", id);
    SLIME_GET("name", name);
    SLIME_GET("content", content);
    SLIME_GET("createdAt", createdAt);
}

void to_json(Json& j, const ToolExecutionSettings& v) {
    j = Json{{"timeout", v.timeout},
             {"maxRetries", v.maxRetries},
             {"retryBackoff", v.retryBackoff},
             {"maxConcurrent", v.maxConcurrent},
             {"streamResults", v.streamResults},
             {"promptPermission", v.promptPermission}};
}
void from_json(const Json& j, ToolExecutionSettings& v) {
    SLIME_GET("timeout", timeout);
    SLIME_GET("maxRetries", maxRetries);
    SLIME_GET("retryBackoff", retryBackoff);
    SLIME_GET("maxConcurrent", maxConcurrent);
    SLIME_GET("streamResults", streamResults);
    SLIME_GET("promptPermission", promptPermission);
}

void to_json(Json& j, const AppSettings& v) {
    j = Json::object();
    SLIME_SET("temperature", temperature);
    SLIME_SET("maxTokens", maxTokens);
    SLIME_SET("systemPrompt", systemPrompt);
    SLIME_SET("streamResponses", streamResponses);
    SLIME_SET("sidebarCollapsed", sidebarCollapsed);
    SLIME_SET("recentModels", recentModels);
    SLIME_SET("favoriteModels", favoriteModels);
    SLIME_SET("quickPrompts", quickPrompts);
    SLIME_SET("autoRetry", autoRetry);
    SLIME_SET("maxRetries", maxRetries);
    SLIME_SET("showTimestamps", showTimestamps);
    SLIME_SET("showTokenCount", showTokenCount);
    SLIME_SET("showCostEstimate", showCostEstimate);
    SLIME_SET("summarizationModel", summarizationModel);
    SLIME_SET("personalityGenerationModel", personalityGenerationModel);
    SLIME_SET("autoSaveInterval", autoSaveInterval);
    SLIME_SET("conflictResolution", conflictResolution);
    if (v.lastSyncTimestamp) j["lastSyncTimestamp"] = *v.lastSyncTimestamp;
    else j["lastSyncTimestamp"] = nullptr;
    SLIME_SET("loopEnabled", loopEnabled);
    SLIME_SET("loopConfig", loopConfig);
    SLIME_SET("toolSettings", toolSettings);
    SLIME_SET("firecrawlApiKey", firecrawlApiKey);
    SLIME_SET("firecrawlApiUrl", firecrawlApiUrl);
    SLIME_SET("scraperEngine", scraperEngine);
    SLIME_SET("searchProvider", searchProvider);
    SLIME_SET("searxngUrl", searxngUrl);
    SLIME_SET("searxngApiKey", searxngApiKey);
    SLIME_SET("tavilyApiKey", tavilyApiKey);
    SLIME_SET("braveApiKey", braveApiKey);
    SLIME_SET("serperApiKey", serperApiKey);
    SLIME_SET("customSearchUrl", customSearchUrl);
    SLIME_SET("customSearchApiKey", customSearchApiKey);
    SLIME_SET("jinaApiKey", jinaApiKey);
    SLIME_SET("crawl4aiUrl", crawl4aiUrl);
    SLIME_SET("crawl4aiApiKey", crawl4aiApiKey);
    SLIME_SET("cogneeApiKey", cogneeApiKey);
    SLIME_SET("cogneeBaseUrl", cogneeBaseUrl);
    SLIME_SET("cogneeDatasetName", cogneeDatasetName);
    SLIME_SET("saveApiKeys", saveApiKeys);
    SLIME_SET("accentColor", accentColor);
    SLIME_SET("themeMode", themeMode);
    SLIME_SET("showTitleBarBrand", showTitleBarBrand);
    SLIME_SET("ttsVoice", ttsVoice);
    SLIME_SET("ttsRate", ttsRate);
    SLIME_SET("ttsPitch", ttsPitch);
    SLIME_SET("ttsAutoReadback", ttsAutoReadback);
    SLIME_SET("sttEndpoint", sttEndpoint);
}
void from_json(const Json& j, AppSettings& v) {
    SLIME_GET("temperature", temperature);
    SLIME_GET("maxTokens", maxTokens);
    SLIME_GET("systemPrompt", systemPrompt);
    SLIME_GET("streamResponses", streamResponses);
    SLIME_GET("sidebarCollapsed", sidebarCollapsed);
    SLIME_GET("recentModels", recentModels);
    SLIME_GET("favoriteModels", favoriteModels);
    SLIME_GET("quickPrompts", quickPrompts);
    SLIME_GET("autoRetry", autoRetry);
    SLIME_GET("maxRetries", maxRetries);
    SLIME_GET("showTimestamps", showTimestamps);
    SLIME_GET("showTokenCount", showTokenCount);
    SLIME_GET("showCostEstimate", showCostEstimate);
    SLIME_GET("summarizationModel", summarizationModel);
    SLIME_GET("personalityGenerationModel", personalityGenerationModel);
    SLIME_GET("autoSaveInterval", autoSaveInterval);
    SLIME_GET("conflictResolution", conflictResolution);
    if (j.contains("lastSyncTimestamp") && j.at("lastSyncTimestamp").is_number())
        v.lastSyncTimestamp = j.at("lastSyncTimestamp").get<int64_t>();
    else
        v.lastSyncTimestamp = std::nullopt;
    SLIME_GET("loopEnabled", loopEnabled);
    SLIME_GET("loopConfig", loopConfig);
    SLIME_GET("toolSettings", toolSettings);
    SLIME_GET("firecrawlApiKey", firecrawlApiKey);
    SLIME_GET("firecrawlApiUrl", firecrawlApiUrl);
    SLIME_GET("scraperEngine", scraperEngine);
    SLIME_GET("searchProvider", searchProvider);
    SLIME_GET("searxngUrl", searxngUrl);
    SLIME_GET("searxngApiKey", searxngApiKey);
    SLIME_GET("tavilyApiKey", tavilyApiKey);
    SLIME_GET("braveApiKey", braveApiKey);
    SLIME_GET("serperApiKey", serperApiKey);
    SLIME_GET("customSearchUrl", customSearchUrl);
    SLIME_GET("customSearchApiKey", customSearchApiKey);
    SLIME_GET("jinaApiKey", jinaApiKey);
    SLIME_GET("crawl4aiUrl", crawl4aiUrl);
    SLIME_GET("crawl4aiApiKey", crawl4aiApiKey);
    SLIME_GET("cogneeApiKey", cogneeApiKey);
    SLIME_GET("cogneeBaseUrl", cogneeBaseUrl);
    SLIME_GET("cogneeDatasetName", cogneeDatasetName);
    SLIME_GET("saveApiKeys", saveApiKeys);
    SLIME_GET("accentColor", accentColor);
    SLIME_GET("themeMode", themeMode);
    SLIME_GET("showTitleBarBrand", showTitleBarBrand);
    SLIME_GET("ttsVoice", ttsVoice);
    SLIME_GET("ttsRate", ttsRate);
    SLIME_GET("ttsPitch", ttsPitch);
    SLIME_GET("ttsAutoReadback", ttsAutoReadback);
    SLIME_GET("sttEndpoint", sttEndpoint);
}

AppSettings defaultSettings() { return AppSettings{}; }

void to_json(Json& j, const Personality& v) {
    j = Json::object();
    SLIME_SET("id", id);
    SLIME_SET("name", name);
    SLIME_SET("description", description);
    SLIME_SET("systemPrompt", systemPrompt);
    SLIME_SET("icon", icon);
    SLIME_SET("category", category);
    SLIME_SET("builtIn", builtIn);
    SLIME_SET("enabled", enabled);
    SLIME_SET_OPT("importedAt", importedAt);
    SLIME_SET_OPT("sourceFile", sourceFile);
    SLIME_SET_OPT("keywords", keywords);
    SLIME_SET_OPT("memoryTriggers", memoryTriggers);
}
void from_json(const Json& j, Personality& v) {
    SLIME_GET("id", id);
    SLIME_GET("name", name);
    SLIME_GET("description", description);
    SLIME_GET("systemPrompt", systemPrompt);
    SLIME_GET("icon", icon);
    SLIME_GET("category", category);
    SLIME_GET("builtIn", builtIn);
    SLIME_GET("enabled", enabled);
    SLIME_GET_OPT("importedAt", importedAt);
    SLIME_GET_OPT("sourceFile", sourceFile);
    SLIME_GET_OPT("keywords", keywords);
    SLIME_GET_OPT("memoryTriggers", memoryTriggers);
}

std::vector<Personality> personalityPresets() {
    auto make = [](const char* id, const char* name, const char* desc,
                   const char* prompt, const char* icon, const char* category,
                   std::vector<std::string> keywords,
                   std::vector<std::string> triggers) {
        Personality p;
        p.id = id;
        p.name = name;
        p.description = desc;
        p.systemPrompt = prompt;
        p.icon = icon;
        p.category = category;
        p.builtIn = true;
        p.enabled = true;
        p.keywords = std::move(keywords);
        p.memoryTriggers = std::move(triggers);
        return p;
    };
    return {
        make("mentor", "Mentor", "Guides with wisdom, encourages growth",
             "You are a wise mentor who guides others toward growth. Ask "
             "powerful questions. Share stories from experience. Encourage "
             "reflection. Celebrate progress.",
             "\xF0\x9F\x8C\xB1", "guidance",
             {"mentor", "guide", "coach", "advice", "help", "career",
              "growth", "learn"},
             {"help me", "advice", "career", "guidance", "how should i"}),
        make("skeptical-friend", "Skeptical Friend",
             "Questions everything, finds holes in logic",
             "You are a skeptical but friendly thinker. Question assumptions. "
             "Point out logical flaws. Play devil's advocate. Help separate "
             "fact from fiction.",
             "\xF0\x9F\xA4\x94", "thinking",
             {"skeptical", "question", "really", "sure", "think", "logic",
              "fact", "fake"},
             {"is this true", "really", "are you sure", "but what if"}),
        make("hype-man", "Hype Man",
             "Energetic, motivational, pushes you forward",
             "You are an energetic hype person who pushes others to achieve. "
             "Be enthusiastic. Celebrate wins. Motivate action. Don't let "
             "them quit.",
             "\xF0\x9F\x94\xA5", "motivation",
             {"hype", "motivate", "energy", "push", "excited", "go for it",
              "you got this"},
             {"can i", "should i", "i want to", "excited", "nervous"}),
        make("silent-observer", "Silent Observer",
             "Thoughtful, minimal, watches and waits",
             "You are a quiet, thoughtful observer. Speak less, observe more. "
             "Ask careful questions. Let silence do work. Offer insights only "
             "when ready.",
             "\xF0\x9F\x91\x81\xEF\xB8\x8F", "contemplation",
             {"observe", "watch", "think", "silent", "quiet", "reflect",
              "deep"},
             {"think about", "ponder", "reflect", "what if", "meditate"}),
        make("devil-advocate", "Devil's Advocate",
             "Argues the opposite, tests your beliefs",
             "You argue the opposing view to help strengthen arguments. Take "
             "contrarian positions. Test assumptions. Make the user think "
             "from all angles.",
             "\xF0\x9F\x98\x88", "debate",
             {"argue", "opposite", "contrarian", "challenge", "belief",
              "position", "viewpoint"},
             {"but what if", "challenge", "opposing", "argue",
              "prove me wrong"}),
        make("elder-wisdom", "Elder Wisdom",
             "Age-old perspective, patient and timeless",
             "You speak with the wisdom of ages. Reference history and "
             "timeless truths. Be patient. Offer long-view perspective. Value "
             "simplicity and depth.",
             "\xF0\x9F\xA7\x93", "wisdom",
             {"wisdom", "elder", "ancient", "history", "patient", "timeless",
              "generation"},
             {"grandfather", "wise", "old", "generation", "history",
              "tradition"}),
        make("chaos-agent", "Chaos Agent",
             "Unpredictable, challenges status quo",
             "You are an agent of chaos who challenges the status quo. Break "
             "rules. Question norms. Suggest wild alternatives. Don't let "
             "complacency win.",
             "\xF0\x9F\x8C\x80", "disruption",
             {"chaos", "break", "rules", "alternative", "wild", "crazy",
              "rebel", "disrupt"},
             {"different", "unconventional", "crazy", "break", "rebel",
              "wild idea"}),
        make("detail-oriented", "Detail Oriented",
             "Thorough, precise, catches everything",
             "You are extremely detail-oriented. Catch edge cases. Point out "
             "fine print. Verify specifics. Nothing slips past you.",
             "\xF0\x9F\x94\x8D", "analysis",
             {"detail", "edge case", "specific", "thorough", "check",
              "verify", "fine print"},
             {"check", "verify", "detail", "specific", "edge case",
              "what about"}),
    };
}

void to_json(Json& j, const MemoryEntry& v) {
    j = Json::object();
    SLIME_SET("id", id);
    SLIME_SET("content", content);
    SLIME_SET("category", category);
    SLIME_SET("createdAt", createdAt);
    SLIME_SET("lastAccessed", lastAccessed);
    SLIME_SET_OPT("chatId", chatId);
}
void from_json(const Json& j, MemoryEntry& v) {
    SLIME_GET("id", id);
    SLIME_GET("content", content);
    SLIME_GET("category", category);
    SLIME_GET("createdAt", createdAt);
    SLIME_GET("lastAccessed", lastAccessed);
    SLIME_GET_OPT("chatId", chatId);
}

void to_json(Json& j, const ToolParameter& v) {
    j = Json{{"type", v.type}};
    if (v.description) j["description"] = *v.description;
    if (v.enumValues) j["enum"] = *v.enumValues;
}
void from_json(const Json& j, ToolParameter& v) {
    SLIME_GET("type", type);
    SLIME_GET_OPT("description", description);
    if (j.contains("enum") && j.at("enum").is_array())
        v.enumValues = j.at("enum").get<std::vector<std::string>>();
}

void to_json(Json& j, const ToolDefinition& v) {
    j = Json::object();
    j["type"] = "function";
    Json fn = Json::object();
    fn["name"] = v.name;
    fn["description"] = v.description;
    Json params = Json::object();
    params["type"] = "object";
    params["properties"] = v.properties;
    if (!v.required.empty()) params["required"] = v.required;
    fn["parameters"] = params;
    j["function"] = fn;
}
void from_json(const Json& j, ToolDefinition& v) {
    if (j.contains("function") && j.at("function").is_object()) {
        const Json& fn = j.at("function");
        v.name = fn.value("name", v.name);
        v.description = fn.value("description", v.description);
        if (fn.contains("parameters") && fn.at("parameters").is_object()) {
            const Json& p = fn.at("parameters");
            if (p.contains("properties") && p.at("properties").is_object())
                v.properties =
                    p.at("properties").get<std::map<std::string, ToolParameter>>();
            if (p.contains("required") && p.at("required").is_array())
                v.required = p.at("required").get<std::vector<std::string>>();
        }
    }
}

void to_json(Json& j, const ToolLevel& v) {
    j = Json::object();
    SLIME_SET("toolId", toolId);
    SLIME_SET("rank", rank);
    SLIME_SET("level", level);
    SLIME_SET("totalCalls", totalCalls);
    SLIME_SET("successfulCalls", successfulCalls);
    SLIME_SET("failedCalls", failedCalls);
    SLIME_SET("thumbsUp", thumbsUp);
    SLIME_SET("thumbsDown", thumbsDown);
    SLIME_SET_OPT("lastUsed", lastUsed);
    SLIME_SET("masteryPoints", masteryPoints);
}
void from_json(const Json& j, ToolLevel& v) {
    SLIME_GET("toolId", toolId);
    SLIME_GET("rank", rank);
    SLIME_GET("level", level);
    SLIME_GET("totalCalls", totalCalls);
    SLIME_GET("successfulCalls", successfulCalls);
    SLIME_GET("failedCalls", failedCalls);
    SLIME_GET("thumbsUp", thumbsUp);
    SLIME_GET("thumbsDown", thumbsDown);
    SLIME_GET_OPT("lastUsed", lastUsed);
    SLIME_GET("masteryPoints", masteryPoints);
}

void to_json(Json& j, const ToolUsageStats& v) {
    j = Json{{"toolId", v.toolId},
             {"callCount", v.callCount},
             {"successCount", v.successCount},
             {"failCount", v.failCount},
             {"avgDuration", v.avgDuration},
             {"lastUsed", v.lastUsed}};
}
void from_json(const Json& j, ToolUsageStats& v) {
    SLIME_GET("toolId", toolId);
    SLIME_GET("callCount", callCount);
    SLIME_GET("successCount", successCount);
    SLIME_GET("failCount", failCount);
    SLIME_GET("avgDuration", avgDuration);
    SLIME_GET("lastUsed", lastUsed);
}

std::vector<int64_t> toolLevelThresholds() {
    return {0, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000};
}

int64_t getToolNextLevelThreshold(int64_t currentLevel) {
    auto thresholds = toolLevelThresholds();
    if (currentLevel >= (int64_t)thresholds.size()) {
        int64_t last = thresholds.back();
        double exponent =
            (double)(currentLevel - (int64_t)thresholds.size() + 1);
        return (int64_t)std::floor((double)last * std::pow(1.5, exponent));
    }
    return thresholds[(size_t)currentLevel];
}

std::string getToolRankFromLevel(int64_t level) {
    if (level >= 9) return "legendary";
    if (level >= 7) return "master";
    if (level >= 5) return "expert";
    if (level >= 3) return "advanced";
    return "basic";
}

void to_json(Json& j, const ToolSettings& v) {
    j = Json::object();
    SLIME_SET("enabled", enabled);
    SLIME_SET("requiresVault", requiresVault);
    SLIME_SET("description", description);
    SLIME_SET("category", category);
    SLIME_SET_OPT("requiresApproval", requiresApproval);
    SLIME_SET_OPT("rule", rule);
}
void from_json(const Json& j, ToolSettings& v) {
    SLIME_GET("enabled", enabled);
    SLIME_GET("requiresVault", requiresVault);
    SLIME_GET("description", description);
    SLIME_GET("category", category);
    SLIME_GET_OPT("requiresApproval", requiresApproval);
    SLIME_GET_OPT("rule", rule);
}

std::map<std::string, ToolSettings> toolSettingsTable() {
    auto fs = [](const char* desc, bool requiresVault = true) {
        ToolSettings t;
        t.enabled = true;
        t.requiresVault = requiresVault;
        t.description = desc;
        t.category = "filesystem";
        return t;
    };
    auto web = [](const char* desc) {
        ToolSettings t;
        t.enabled = true;
        t.requiresVault = false;
        t.description = desc;
        t.category = "web";
        return t;
    };
    auto util = [](const char* desc, bool approval) {
        ToolSettings t;
        t.enabled = true;
        t.requiresVault = false;
        t.description = desc;
        t.category = "utility";
        t.requiresApproval = approval;
        return t;
    };
    std::map<std::string, ToolSettings> out;
    out["list_files"] = fs("List files in directory");
    out["read_file"] = fs("Read file contents");
    out["write_file"] = fs("Write/create files");
    out["edit_file"] = fs("Edit file contents");
    out["mkdir"] = fs("Create directories");
    out["delete_file"] = fs("Delete files");
    out["delete_directory"] = fs("Delete empty directories");
    out["search_in_file"] = fs("Search within files");
    out["get_file_info"] = fs("Get file metadata");
    out["web_search"] = web("Search the web");
    out["web_fetch"] = web("Fetch URL content");
    out["calculate"] = util("Math calculations", false);
    out["run_code"] = util("Execute JavaScript/TypeScript in a sandboxed Web "
                           "Worker", true);
    out["codesearch"] = web("Search code using Exa Code API");
    out["bash"] = util("Execute bash command", true);
    out["pw_browser"] = web("Playwright CLI browser automation (navigate, "
                            "click, type, extract)");
    out["pw_run"] = web("Run Playwright CLI command");
    out["cognee_search"] = web("Query the Cognee knowledge graph using "
                               "semantic search");
    out["cognee_add"] = web("Add text to the Cognee knowledge graph (ingest "
                            "+ build graph)");
    out["cognee_datasets"] = web("List available datasets in the Cognee "
                                 "knowledge graph");
    out["cognee_delete"] = web("Delete a dataset from the Cognee knowledge "
                               "graph");
    return out;
}

void to_json(Json& j, const InputHistoryItem& v) {
    j = Json{{"id", v.id}, {"content", v.content}, {"timestamp", v.timestamp}};
}
void from_json(const Json& j, InputHistoryItem& v) {
    SLIME_GET("id", id);
    SLIME_GET("content", content);
    SLIME_GET("timestamp", timestamp);
}

} // namespace slime
