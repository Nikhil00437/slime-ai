#include "ProviderDetect.h"
#include "StreamClient.h"
#include "../utils/Logger.h"
#include "../utils/StringUtils.h"
#include <nlohmann/json.hpp>

namespace SlimeAI::LLM {

static std::vector<ModelInfo> getFallbackModels(const std::string& provider) {
    std::vector<ModelInfo> models;
    if (provider == "ollama") {
        models.push_back({"llama3.2:latest", "Llama 3.2", "ollama", "3B", ModelCapabilities{true, false, false, false, false, 131072, 8192}, false});
        models.push_back({"llama3:latest", "Llama 3", "ollama", "8B", ModelCapabilities{true, false, false, false, false, 8192, 4096}, false});
        models.push_back({"deepseek-r1:latest", "DeepSeek R1", "ollama", "7B/8B", ModelCapabilities{true, false, false, false, false, 65536, 8192}, false});
        models.push_back({"qwen2.5:latest", "Qwen 2.5", "ollama", "7B", ModelCapabilities{true, false, false, false, false, 32768, 8192}, false});
    } else if (provider == "openai") {
        models.push_back({"gpt-4o", "GPT-4o", "openai", "Omni", ModelCapabilities{true, true, false, false, true, 128000, 16384}, false});
        models.push_back({"gpt-4o-mini", "GPT-4o Mini", "openai", "Fast", ModelCapabilities{true, true, false, false, true, 128000, 16384}, false});
        models.push_back({"o3-mini", "o3-mini", "openai", "Reasoning", ModelCapabilities{true, false, false, false, false, 200000, 100000}, false});
    } else if (provider == "anthropic") {
        models.push_back({"claude-3-5-sonnet-20241022", "Claude 3.5 Sonnet", "anthropic", "200k", ModelCapabilities{true, true, false, false, true, 200000, 8192}, false});
        models.push_back({"claude-3-5-haiku-20241022", "Claude 3.5 Haiku", "anthropic", "200k", ModelCapabilities{true, true, false, false, false, 200000, 8192}, false});
    } else if (provider == "openrouter") {
        models.push_back({"anthropic/claude-3.5-sonnet", "Claude 3.5 Sonnet (OpenRouter)", "openrouter", "", ModelCapabilities{true, true, false, false, true, 200000, 8192}, false});
        models.push_back({"deepseek/deepseek-r1", "DeepSeek R1 (OpenRouter)", "openrouter", "", ModelCapabilities{true, false, false, false, false, 64000, 8192}, false});
        models.push_back({"meta-llama/llama-3.3-70b-instruct", "Llama 3.3 70B (OpenRouter)", "openrouter", "", ModelCapabilities{true, false, false, false, false, 131072, 8192}, false});
    } else {
        models.push_back({"default", "Default Model", provider, "", ModelCapabilities{true, false, false, false, false, 8192, 4096}, false});
    }
    return models;
}

std::vector<ModelInfo> ProviderDetect::detectProviderModels(
    const std::string& provider,
    const std::string& baseUrl,
    const std::string& apiKey
) {
    std::string endpoint = baseUrl;
    if (endpoint.empty()) {
        if (provider == "ollama") endpoint = "http://localhost:11434";
        else if (provider == "lmstudio") endpoint = "http://localhost:1234";
        else if (provider == "openai") endpoint = "https://api.openai.com";
        else if (provider == "openrouter") endpoint = "https://openrouter.ai/api";
        else if (provider == "anthropic") endpoint = "https://api.anthropic.com";
    }

    // Remove trailing slash
    while (!endpoint.empty() && endpoint.back() == '/') endpoint.pop_back();

    std::string url;
    if (provider == "ollama") {
        url = endpoint + "/api/tags";
    } else {
        url = endpoint + "/v1/models";
    }

    StreamOptions opt;
    opt.method = "GET";
    opt.url = url;
    opt.connectTimeoutMs = 500;
    opt.sendTimeoutMs = 1000;
    opt.receiveTimeoutMs = 1000;

    if (!apiKey.empty()) {
        opt.headers.push_back({"Authorization", "Bearer " + apiKey});
    }

    std::string respBody;
    StreamClient client;
    bool success = client.executeStream(opt, [&](const char* data, size_t len) {
        respBody.append(data, len);
    });

    if (!success || respBody.empty()) {
        SLIME_LOGF_WARN("ProviderDetect", "Model detection failed for {} at {}, returning fallback models", provider, url);
        return getFallbackModels(provider);
    }

    std::vector<ModelInfo> models;
    try {
        auto j = nlohmann::json::parse(respBody);
        if (provider == "ollama" && j.contains("models") && j["models"].is_array()) {
            for (const auto& m : j["models"]) {
                std::string id = m.value("name", m.value("model", ""));
                if (!id.empty()) {
                    ModelInfo info;
                    info.id = id;
                    info.name = id;
                    info.provider = "ollama";
                    if (m.contains("details") && m["details"].contains("parameter_size")) {
                        info.parameters = m["details"]["parameter_size"].get<std::string>();
                    }
                    ModelCapabilities caps;
                    caps.text = true;
                    info.capabilities = caps;
                    models.push_back(info);
                }
            }
        } else if (j.contains("data") && j["data"].is_array()) {
            for (const auto& m : j["data"]) {
                std::string id = m.value("id", "");
                if (!id.empty()) {
                    ModelInfo info;
                    info.id = id;
                    info.name = m.value("name", id);
                    info.provider = provider;
                    ModelCapabilities caps;
                    caps.text = true;
                    info.capabilities = caps;
                    models.push_back(info);
                }
            }
        }
    } catch (const std::exception& e) {
        SLIME_LOGF_ERROR("ProviderDetect", "JSON parse error in detectProviderModels: {}", e.what());
    }

    if (models.empty()) {
        return getFallbackModels(provider);
    }

    return models;
}

bool ProviderDetect::checkProviderHealth(
    const std::string& provider,
    const std::string& baseUrl,
    const std::string& apiKey
) {
    std::string endpoint = baseUrl;
    if (endpoint.empty()) {
        if (provider == "ollama") endpoint = "http://localhost:11434";
        else if (provider == "lmstudio") endpoint = "http://localhost:1234";
        else if (provider == "openai") endpoint = "https://api.openai.com";
        else if (provider == "openrouter") endpoint = "https://openrouter.ai/api";
        else if (provider == "anthropic") endpoint = "https://api.anthropic.com";
    }

    while (!endpoint.empty() && endpoint.back() == '/') endpoint.pop_back();

    std::string url;
    if (provider == "ollama") {
        url = endpoint + "/api/tags";
    } else {
        url = endpoint + "/v1/models";
    }

    StreamOptions opt;
    opt.method = "GET";
    opt.url = url;
    opt.connectTimeoutMs = 4000;
    opt.sendTimeoutMs = 5000;
    opt.receiveTimeoutMs = 5000;

    if (!apiKey.empty()) {
        opt.headers.push_back({"Authorization", "Bearer " + apiKey});
    }

    int receivedStatus = 0;
    StreamClient client;
    bool success = client.executeStream(
        opt,
        [](const char*, size_t) {},
        [&](int status, const std::string&) { receivedStatus = status; }
    );

    return success && receivedStatus >= 200 && receivedStatus < 400;
}

} // namespace SlimeAI::LLM
