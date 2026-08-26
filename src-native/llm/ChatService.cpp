#include "ChatService.h"
#include "../utils/Logger.h"
#include "../utils/StringUtils.h"
#include <nlohmann/json.hpp>
#include <sstream>

namespace SlimeAI::LLM {

ChatService::ChatService() = default;

ChatService::~ChatService() {
    std::lock_guard<std::mutex> lock(m_mutex);
    for (auto& [id, session] : m_activeChats) {
        session->cancelled = true;
        if (session->client) session->client->cancel();
        if (session->workerThread.joinable()) {
            session->workerThread.detach();
        }
    }
    m_activeChats.clear();
}

bool ChatService::isChatActive(int64_t id) const {
    std::lock_guard<std::mutex> lock(m_mutex);
    return m_activeChats.find(id) != m_activeChats.end();
}

void ChatService::cancelChat(int64_t id) {
    std::shared_ptr<ChatSession> session;
    {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto it = m_activeChats.find(id);
        if (it != m_activeChats.end()) {
            session = it->second;
            m_activeChats.erase(it);
        }
    }

    if (session) {
        session->cancelled = true;
        if (session->client) {
            session->client->cancel();
        }
        SLIME_LOGF_INFO("ChatService", "Cancelled chat request {}", id);
    }
}

void ChatService::sendChat(
    const ChatRequest& req,
    ChunkCallback onChunk,
    DoneCallback onDone,
    ErrorCallback onError
) {
    auto session = std::make_shared<ChatSession>();
    session->id = req.id;
    session->client = std::make_shared<StreamClient>();

    {
        std::lock_guard<std::mutex> lock(m_mutex);
        m_activeChats[req.id] = session;
    }

    session->workerThread = std::thread([this, req, session, onChunk, onDone, onError]() {
        std::string provider = req.provider;
        std::string baseUrl = req.baseUrl;

        if (baseUrl.empty()) {
            if (provider == "ollama") baseUrl = "http://localhost:11434";
            else if (provider == "lmstudio") baseUrl = "http://localhost:1234";
            else if (provider == "openai") baseUrl = "https://api.openai.com";
            else if (provider == "openrouter") baseUrl = "https://openrouter.ai/api";
            else if (provider == "anthropic") baseUrl = "https://api.anthropic.com";
        }
        while (!baseUrl.empty() && baseUrl.back() == '/') baseUrl.pop_back();

        StreamOptions opt;
        opt.method = "POST";

        nlohmann::json payload;
        std::string url;

        // Build messages array
        nlohmann::json msgArr = nlohmann::json::array();
        if (!req.systemPrompt.empty() && provider != "anthropic") {
            msgArr.push_back({{"role", "system"}, {"content", req.systemPrompt}});
        }
        for (const auto& m : req.messages) {
            msgArr.push_back({{"role", m.role}, {"content", m.content}});
        }

        if (provider == "ollama") {
            url = baseUrl + "/api/chat";
            payload["model"] = req.modelId;
            payload["messages"] = msgArr;
            payload["stream"] = true;
            if (!req.systemPrompt.empty()) {
                payload["system"] = req.systemPrompt;
            }
        } else if (provider == "anthropic") {
            url = baseUrl + "/v1/messages";
            payload["model"] = req.modelId;
            payload["messages"] = msgArr;
            payload["stream"] = true;
            payload["max_tokens"] = req.maxTokens > 0 ? req.maxTokens : 4096;
            if (!req.systemPrompt.empty()) {
                payload["system"] = req.systemPrompt;
            }
            opt.headers.push_back({"anthropic-version", "2023-06-01"});
            opt.headers.push_back({"x-api-key", req.apiKey});
        } else {
            // OpenAI / OpenRouter / Custom compatible
            url = baseUrl + "/v1/chat/completions";
            payload["model"] = req.modelId;
            payload["messages"] = msgArr;
            payload["stream"] = true;
            payload["temperature"] = req.temperature;
            if (req.maxTokens > 0) {
                payload["max_tokens"] = req.maxTokens;
            }
            if (!req.apiKey.empty()) {
                opt.headers.push_back({"Authorization", "Bearer " + req.apiKey});
            }
        }

        opt.url = url;
        opt.body = payload.dump();
        opt.headers.push_back({"Content-Type", "application/json"});

        ChatUsage usage;
        std::string lineBuffer;

        auto processLine = [&](const std::string& line) {
            if (session->cancelled) return;
            std::string trimmed = Utils::StringUtils::trim(line);
            if (trimmed.empty()) return;

            // Handle SSE format (data: ...)
            if (trimmed.rfind("data:", 0) == 0) {
                std::string data = Utils::StringUtils::trim(trimmed.substr(5));
                if (data == "[DONE]") {
                    return;
                }
                try {
                    auto j = nlohmann::json::parse(data);
                    if (j.contains("choices") && j["choices"].is_array() && !j["choices"].empty()) {
                        auto& choice = j["choices"][0];
                        if (choice.contains("delta")) {
                            auto& delta = choice["delta"];
                            if (delta.contains("reasoning_content") && !delta["reasoning_content"].is_null()) {
                                std::string reasoning = delta["reasoning_content"].get<std::string>();
                                if (!reasoning.empty() && onChunk) {
                                    onChunk(req.id, "<think>" + reasoning + "</think>");
                                }
                            }
                            if (delta.contains("content") && !delta["content"].is_null()) {
                                std::string content = delta["content"].get<std::string>();
                                if (!content.empty() && onChunk) {
                                    onChunk(req.id, content);
                                }
                            }
                        }
                    } else if (j.contains("type") && j["type"] == "content_block_delta") {
                        if (j.contains("delta") && j["delta"].contains("text")) {
                            std::string text = j["delta"]["text"].get<std::string>();
                            if (!text.empty() && onChunk) {
                                onChunk(req.id, text);
                            }
                        }
                    }
                    if (j.contains("usage") && !j["usage"].is_null()) {
                        usage.inputTokens = j["usage"].value("prompt_tokens", usage.inputTokens);
                        usage.outputTokens = j["usage"].value("completion_tokens", usage.outputTokens);
                        usage.totalTokens = j["usage"].value("total_tokens", usage.totalTokens);
                    }
                } catch (...) {}
            } else {
                // Ollama NDJSON format
                try {
                    auto j = nlohmann::json::parse(trimmed);
                    if (j.contains("message") && j["message"].contains("content")) {
                        std::string content = j["message"]["content"].get<std::string>();
                        if (!content.empty() && onChunk) {
                            onChunk(req.id, content);
                        }
                    }
                    if (j.contains("done") && j["done"] == true) {
                        usage.inputTokens = j.value("prompt_eval_count", int64_t{0});
                        usage.outputTokens = j.value("eval_count", int64_t{0});
                        usage.totalTokens = usage.inputTokens + usage.outputTokens;
                    }
                } catch (...) {}
            }
        };

        bool success = session->client->executeStream(
            opt,
            [&](const char* data, size_t len) {
                if (session->cancelled) return;
                lineBuffer.append(data, len);
                size_t pos = 0;
                while ((pos = lineBuffer.find('\n')) != std::string::npos) {
                    std::string line = lineBuffer.substr(0, pos);
                    lineBuffer.erase(0, pos + 1);
                    processLine(line);
                }
            },
            [&](int status, const std::string&) {
                if (status >= 400) {
                    SLIME_LOGF_ERROR("ChatService", "Chat HTTP error: {}", status);
                }
            },
            &session->cancelled
        );

        if (!lineBuffer.empty() && !session->cancelled) {
            processLine(lineBuffer);
        }

        {
            std::lock_guard<std::mutex> lock(m_mutex);
            m_activeChats.erase(req.id);
        }

        if (session->cancelled) {
            return;
        }

        if (success) {
            if (onDone) {
                onDone(req.id, usage);
            }
        } else {
            if (onError) {
                onError(req.id, "Failed to stream chat response from " + provider);
            }
        }
    });

    session->workerThread.detach();
}

} // namespace SlimeAI::LLM
