// Port of src/types.ts — the shared domain model. Field names and JSON keys
// match the TypeScript types exactly so serialized data is interchangeable
// with the existing vault files and UI bundle.
#pragma once

#include <map>
#include <optional>
#include <string>
#include <vector>

#include <nlohmann/json.hpp>

namespace slime {

using Json = nlohmann::json;

// ── Providers ────────────────────────────────────────────────────────────
// ProviderType is a string union in TS; keep std::string + helpers.
bool isValidProviderType(const std::string& id);
std::vector<std::string> providerTypeIds();

struct ModelCapabilities {
    bool text = true;
    bool image = false;
    bool audio = false;
    bool video = false;
    bool fileUpload = false;
    std::optional<int64_t> maxContextTokens;
    std::optional<int64_t> maxOutputTokens;
};
void to_json(Json& j, const ModelCapabilities& v);
void from_json(const Json& j, ModelCapabilities& v);

struct ModelInfo {
    std::string id;
    std::string name;
    std::string provider;
    std::optional<std::string> parameters;
    std::optional<ModelCapabilities> capabilities;
    std::optional<bool> isFavorite;
};
void to_json(Json& j, const ModelInfo& v);
void from_json(const Json& j, ModelInfo& v);
ModelInfo autoModel(); // AUTO_MODEL picker entry

struct Provider {
    std::string id;
    std::string name;
    std::string baseUrl;
    std::optional<std::string> apiKey;
    bool enabled = false;
    std::vector<ModelInfo> models;
    std::string status = "disconnected"; // connected|disconnected|checking|error
    std::optional<bool> requiresVault;
};
void to_json(Json& j, const Provider& v);
void from_json(const Json& j, Provider& v);
std::vector<Provider> defaultProviders(); // DEFAULT_PROVIDERS

// ── Chat messages ────────────────────────────────────────────────────────
struct ToolCallFunction {
    std::string name;
    std::string arguments;
};
void to_json(Json& j, const ToolCallFunction& v);
void from_json(const Json& j, ToolCallFunction& v);

struct ToolCall {
    std::string id;
    std::string type = "function";
    ToolCallFunction function;
};
void to_json(Json& j, const ToolCall& v);
void from_json(const Json& j, ToolCall& v);

struct ToolResult {
    std::string toolCallId;
    Json result; // any
    std::optional<std::string> error;
};
void to_json(Json& j, const ToolResult& v);
void from_json(const Json& j, ToolResult& v);

struct ModelResponse {
    std::string content;
    std::string model;
    std::string provider;
    std::optional<bool> isStreaming;
    std::optional<int64_t> responseTime;
    std::optional<double> tokensPerSec;
    std::optional<std::string> rating; // better|worse|neutral
    std::optional<std::string> error;
};
void to_json(Json& j, const ModelResponse& v);
void from_json(const Json& j, ModelResponse& v);

struct Attachment {
    std::string type; // image|file|audio|video
    std::string name;
    std::string url;
    std::string mimeType;
};
void to_json(Json& j, const Attachment& v);
void from_json(const Json& j, Attachment& v);

struct Usage {
    int64_t inputTokens = 0;
    int64_t outputTokens = 0;
    int64_t totalTokens = 0;
};
void to_json(Json& j, const Usage& v);
void from_json(const Json& j, Usage& v);

// ── Assistant sidebar blocks ─────────────────────────────────────────────
struct ThinkingBlock {
    std::string content;
    std::optional<bool> isStreaming;
    int64_t timestamp = 0;
};
struct ProcessingStep {
    std::string id;
    std::string name;
    std::string status = "pending"; // pending|running|completed|error
    std::optional<std::string> input;
    std::optional<std::string> output;
    std::optional<std::string> error;
    std::optional<int64_t> startTime;
    std::optional<int64_t> endTime;
    std::optional<bool> isExpanded;
};
struct ProcessingBlock {
    std::vector<ProcessingStep> steps;
    std::optional<bool> isStreaming;
    std::optional<std::string> currentStepId;
    int64_t timestamp = 0;
};
struct CodeBlock {
    std::string id;
    std::string language;
    std::string code;
    std::optional<std::string> previewType; // html|markdown|mermaid|text|json
    std::optional<std::string> previewContent;
    std::optional<std::string> filename;
    std::optional<int64_t> startLine;
    std::optional<int64_t> endLine;
};
struct CodingBlock {
    std::vector<CodeBlock> blocks;
    std::optional<bool> isStreaming;
    std::optional<std::string> currentBlockId;
    int64_t timestamp = 0;
};
struct AssistantSidebarContent {
    std::optional<std::string> activeBlock; // thinking|processing|coding|null
    std::optional<ThinkingBlock> thinking;
    std::optional<ProcessingBlock> processing;
    std::optional<CodingBlock> coding;
};
void to_json(Json& j, const ThinkingBlock& v);
void from_json(const Json& j, ThinkingBlock& v);
void to_json(Json& j, const ProcessingStep& v);
void from_json(const Json& j, ProcessingStep& v);
void to_json(Json& j, const ProcessingBlock& v);
void from_json(const Json& j, ProcessingBlock& v);
void to_json(Json& j, const CodeBlock& v);
void from_json(const Json& j, CodeBlock& v);
void to_json(Json& j, const CodingBlock& v);
void from_json(const Json& j, CodingBlock& v);
void to_json(Json& j, const AssistantSidebarContent& v);
void from_json(const Json& j, AssistantSidebarContent& v);

struct ChatMessage {
    std::string id;
    std::string role; // user|assistant|system|tool
    std::string content;
    std::string model;
    std::string provider;
    int64_t timestamp = 0;
    std::optional<bool> isStreaming;
    std::optional<std::vector<Attachment>> attachments;
    std::optional<std::vector<ToolCall>> toolCalls;
    std::optional<std::string> toolCallId;
    std::optional<int64_t> responseTime;
    std::optional<std::string> error;
    std::optional<bool> isRetrying;
    std::optional<Usage> usage;
    std::optional<AssistantSidebarContent> assistantSidebar;
    std::optional<Json> compareResponses; // Record<string, ModelResponse>
};
void to_json(Json& j, const ChatMessage& v);
void from_json(const Json& j, ChatMessage& v);

struct AgentStep {
    int64_t stepNumber = 0;
    std::vector<ToolCall> toolCalls;
    std::vector<ChatMessage> toolResults;
    int64_t timestamp = 0;
};
void to_json(Json& j, const AgentStep& v);
void from_json(const Json& j, AgentStep& v);

struct Conversation {
    std::string id;
    std::string title;
    std::vector<ChatMessage> messages;
    int64_t createdAt = 0;
    int64_t updatedAt = 0;
    std::string modelId;
    std::string provider;
    std::optional<bool> isPinned;
    std::optional<std::string> parentId;
    std::optional<std::string> forkPointMessageId;
    std::optional<int64_t> branchDepth;
    std::optional<std::string> lastModelId;
    std::optional<std::vector<std::string>> favoriteModels;
    std::optional<std::vector<std::string>> modelIds;
    std::optional<bool> memoryEnabled;
    std::optional<std::string> ragKnowledgeBaseId;
    std::optional<std::vector<AgentStep>> agentSteps;
    std::optional<Json> sidebarData;
};
void to_json(Json& j, const Conversation& v);
void from_json(const Json& j, Conversation& v);

// ── Loop execution ───────────────────────────────────────────────────────
struct LoopConfig {
    int64_t maxIterations = 10;
    int64_t iterationTimeout = 120000;
    std::string stopCondition = "manual"; // keyword|threshold|manual|maxIterations
    std::optional<std::string> stopKeyword;
    std::optional<double> stopThreshold;
    bool autoContinueOnToolResult = true;
    std::string exitStrategy = "afterToolResult"; // immediate|afterToolResult|onResponse
};
void to_json(Json& j, const LoopConfig& v);
void from_json(const Json& j, LoopConfig& v);

struct LoopHistoryEntry {
    int64_t iteration = 0;
    int64_t timestamp = 0;
    std::string input;
    std::string output;
    std::optional<std::vector<std::string>> toolCalls;
    std::optional<std::vector<std::string>> toolResults;
    int64_t duration = 0;
    std::string status = "success"; // success|error|cancelled
};
void to_json(Json& j, const LoopHistoryEntry& v);
void from_json(const Json& j, LoopHistoryEntry& v);

struct LoopState {
    std::string id;
    std::string status = "idle"; // idle|running|paused|completed|cancelled|error
    int64_t currentIteration = 0;
    int64_t maxIterations = 0;
    int64_t startTime = 0;
    int64_t lastIterationTime = 0;
    std::vector<LoopHistoryEntry> history;
    std::optional<std::string> error;
};
void to_json(Json& j, const LoopState& v);
void from_json(const Json& j, LoopState& v);

// ── Settings ─────────────────────────────────────────────────────────────
struct QuickPrompt {
    std::string id;
    std::string name;
    std::string content;
    int64_t createdAt = 0;
};
void to_json(Json& j, const QuickPrompt& v);
void from_json(const Json& j, QuickPrompt& v);

struct ToolExecutionSettings {
    int64_t timeout = 60000;
    int64_t maxRetries = 3;
    int64_t retryBackoff = 1000;
    int64_t maxConcurrent = 3;
    bool streamResults = true;
    bool promptPermission = true;
};
void to_json(Json& j, const ToolExecutionSettings& v);
void from_json(const Json& j, ToolExecutionSettings& v);

struct AppSettings {
    double temperature = 0.7;
    int64_t maxTokens = 4096;
    std::string systemPrompt;
    bool streamResponses = true;
    bool sidebarCollapsed = false;
    std::vector<std::string> recentModels;
    std::vector<std::string> favoriteModels;
    std::vector<QuickPrompt> quickPrompts;
    bool autoRetry = true;
    int64_t maxRetries = 3;
    bool showTimestamps = true;
    bool showTokenCount = false;
    bool showCostEstimate = true;
    std::string summarizationModel;
    std::string personalityGenerationModel;
    int64_t autoSaveInterval = 30;
    std::string conflictResolution = "newest"; // local|remote|newest|manual
    std::optional<int64_t> lastSyncTimestamp;  // null-able
    bool loopEnabled = false;
    LoopConfig loopConfig;
    ToolExecutionSettings toolSettings;
    std::string firecrawlApiKey;
    std::string firecrawlApiUrl = "https://api.firecrawl.dev";
    std::string scraperEngine = "jina"; // jina|crawl4ai|firecrawl
    std::string searchProvider = "ddg"; // searxng|tavily|brave|serper|ddg|custom
    std::string searxngUrl;
    std::string searxngApiKey;
    std::string tavilyApiKey;
    std::string braveApiKey;
    std::string serperApiKey;
    std::string customSearchUrl;
    std::string customSearchApiKey;
    std::string jinaApiKey;
    std::string crawl4aiUrl = "http://localhost:11235";
    std::string crawl4aiApiKey;
    std::string cogneeApiKey =
        "da0d947efbd47c5140aa952b31ff19f70abeb533f81eefc944bffbf990f86d68";
    std::string cogneeBaseUrl = "https://api.cognee.ai";
    std::string cogneeDatasetName = "default_dataset";
    bool saveApiKeys = false;
    std::string accentColor = "#22c55e";
    std::string themeMode = "dark"; // dark|light
    bool showTitleBarBrand = true;
    std::string ttsVoice;
    double ttsRate = 1.0;
    double ttsPitch = 1.0;
    bool ttsAutoReadback = false;
    std::string sttEndpoint;
};
void to_json(Json& j, const AppSettings& v);
void from_json(const Json& j, AppSettings& v);
AppSettings defaultSettings();

// ── Personality presets ──────────────────────────────────────────────────
struct Personality {
    std::string id;
    std::string name;
    std::string description;
    std::string systemPrompt;
    std::string icon;
    std::string category;
    bool builtIn = false;
    bool enabled = false;
    std::optional<int64_t> importedAt;
    std::optional<std::string> sourceFile;
    std::optional<std::vector<std::string>> keywords;
    std::optional<std::vector<std::string>> memoryTriggers;
};
void to_json(Json& j, const Personality& v);
void from_json(const Json& j, Personality& v);
std::vector<Personality> personalityPresets();

// ── Memory ───────────────────────────────────────────────────────────────
struct MemoryEntry {
    std::string id;
    std::string content;
    std::string category = "ephemerally"; // perpetually|periodically|ephemerally
    int64_t createdAt = 0;
    int64_t lastAccessed = 0;
    std::optional<std::string> chatId;
};
void to_json(Json& j, const MemoryEntry& v);
void from_json(const Json& j, MemoryEntry& v);

// ── Tools ────────────────────────────────────────────────────────────────
struct ToolParameter {
    std::string type;
    std::optional<std::string> description;
    std::optional<std::vector<std::string>> enumValues; // "enum" in JSON
};
struct ToolDefinition {
    std::string name;
    std::string description;
    std::map<std::string, ToolParameter> properties;
    std::vector<std::string> required;
};
void to_json(Json& j, const ToolParameter& v);
void from_json(const Json& j, ToolParameter& v);
void to_json(Json& j, const ToolDefinition& v);
void from_json(const Json& j, ToolDefinition& v);

struct ToolLevel {
    std::string toolId;
    std::string rank = "basic"; // basic|advanced|expert|master|legendary
    int64_t level = 1;
    int64_t totalCalls = 0;
    int64_t successfulCalls = 0;
    int64_t failedCalls = 0;
    int64_t thumbsUp = 0;
    int64_t thumbsDown = 0;
    std::optional<int64_t> lastUsed;
    int64_t masteryPoints = 0;
};
void to_json(Json& j, const ToolLevel& v);
void from_json(const Json& j, ToolLevel& v);

struct ToolUsageStats {
    std::string toolId;
    int64_t callCount = 0;
    int64_t successCount = 0;
    int64_t failCount = 0;
    double avgDuration = 0;
    int64_t lastUsed = 0;
};
void to_json(Json& j, const ToolUsageStats& v);
void from_json(const Json& j, ToolUsageStats& v);

std::vector<int64_t> toolLevelThresholds(); // TOOL_LEVEL_THRESHOLDS
int64_t getToolNextLevelThreshold(int64_t currentLevel);
std::string getToolRankFromLevel(int64_t level); // ToolRank

struct ToolSettings {
    bool enabled = true;
    bool requiresVault = false;
    std::string description;
    std::string category; // filesystem|web|utility
    std::optional<bool> requiresApproval;
    std::optional<std::string> rule; // ask|allow|deny
};
void to_json(Json& j, const ToolSettings& v);
void from_json(const Json& j, ToolSettings& v);
std::map<std::string, ToolSettings> toolSettingsTable(); // TOOL_SETTINGS

struct InputHistoryItem {
    std::string id;
    std::string content;
    int64_t timestamp = 0;
};
void to_json(Json& j, const InputHistoryItem& v);
void from_json(const Json& j, InputHistoryItem& v);

} // namespace slime
