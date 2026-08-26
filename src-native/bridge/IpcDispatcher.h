#pragma once

#include "../vault/VaultStore.h"
#include "../llm/ChatService.h"
#include "../llm/ProviderDetect.h"
#include "../sidecar/ScraperSupervisor.h"
#include <string>
#include <memory>
#include <functional>
#include <nlohmann/json.hpp>

namespace SlimeAI::Bridge {

class IpcDispatcher {
public:
    using PostMessageCallback = std::function<void(const std::string& jsonString)>;
    using WindowActionCallback = std::function<void(const std::string& action)>;

    IpcDispatcher(
        std::shared_ptr<Vault::VaultStore> vault,
        std::shared_ptr<LLM::ChatService> chatService,
        std::shared_ptr<Sidecar::ScraperSupervisor> scraperSupervisor,
        PostMessageCallback postMessage,
        WindowActionCallback windowAction = nullptr
    );

    ~IpcDispatcher() = default;

    void handleMessage(const std::string& rawMessage);
    void sendEvent(const std::string& channel, const nlohmann::json& payload);

private:
    void sendResponse(int64_t id, bool success, const nlohmann::json& result, const std::string& error = "");

    std::shared_ptr<Vault::VaultStore> m_vault;
    std::shared_ptr<LLM::ChatService> m_chatService;
    std::shared_ptr<Sidecar::ScraperSupervisor> m_scraperSupervisor;
    PostMessageCallback m_postMessage;
    WindowActionCallback m_windowAction;
};

} // namespace SlimeAI::Bridge
