#include "IpcDispatcher.h"
#include "IpcChannels.h"
#include "../utils/Logger.h"
#include "../utils/StringUtils.h"

namespace SlimeAI::Bridge {

IpcDispatcher::IpcDispatcher(
    std::shared_ptr<Vault::VaultStore> vault,
    std::shared_ptr<LLM::ChatService> chatService,
    std::shared_ptr<Sidecar::ScraperSupervisor> scraperSupervisor,
    PostMessageCallback postMessage,
    WindowActionCallback windowAction
) : m_vault(std::move(vault)),
    m_chatService(std::move(chatService)),
    m_scraperSupervisor(std::move(scraperSupervisor)),
    m_postMessage(std::move(postMessage)),
    m_windowAction(std::move(windowAction)) {
}

void IpcDispatcher::sendResponse(int64_t id, bool success, const nlohmann::json& result, const std::string& error) {
    if (!m_postMessage) return;

    nlohmann::json resp;
    resp["id"] = id;
    resp["success"] = success;
    if (success) {
        resp["result"] = result;
    } else {
        resp["error"] = error;
    }
    m_postMessage(resp.dump());
}

void IpcDispatcher::sendEvent(const std::string& channel, const nlohmann::json& payload) {
    if (!m_postMessage) return;

    nlohmann::json evt;
    evt["channel"] = channel;
    evt["payload"] = payload;
    m_postMessage(evt.dump());
}

void IpcDispatcher::handleMessage(const std::string& rawMessage) {
    try {
        auto j = nlohmann::json::parse(rawMessage);
        std::string channel = j.value("channel", "");
        int64_t id = j.value("id", int64_t{-1});
        nlohmann::json args = j.contains("args") && j["args"].is_array() ? j["args"] : nlohmann::json::array();

        if (channel == Channels::VAULT_STATUS) {
            auto status = m_vault ? m_vault->status() : Vault::VaultStatusResponse{};
            sendResponse(id, true, status);
        } else if (channel == Channels::VAULT_LIST_CONVERSATIONS) {
            auto convs = m_vault ? m_vault->listConversations() : std::vector<Vault::Conversation>{};
            sendResponse(id, true, convs);
        } else if (channel == Channels::VAULT_LOAD_CONVERSATION) {
            std::string convId = args.size() > 0 ? args[0].get<std::string>() : "";
            auto conv = m_vault ? m_vault->loadConversation(convId) : std::nullopt;
            if (conv.has_value()) {
                sendResponse(id, true, *conv);
            } else {
                sendResponse(id, true, nullptr);
            }
        } else if (channel == Channels::VAULT_SAVE_CONVERSATION) {
            if (args.size() > 0 && m_vault) {
                auto conv = args[0].get<Vault::Conversation>();
                bool saved = m_vault->saveConversation(conv);
                sendResponse(id, true, saved);
            } else {
                sendResponse(id, false, false, "Invalid conversation payload");
            }
        } else if (channel == Channels::VAULT_DELETE_CONVERSATION) {
            std::string convId = args.size() > 0 ? args[0].get<std::string>() : "";
            bool deleted = m_vault ? m_vault->deleteConversation(convId) : false;
            sendResponse(id, true, deleted);
        } else if (channel == Channels::PROVIDER_DETECT_MODELS) {
            std::string provider = args.size() > 0 ? args[0].get<std::string>() : "ollama";
            std::string baseUrl = args.size() > 1 ? args[1].get<std::string>() : "";
            std::string apiKey = args.size() > 2 ? args[2].get<std::string>() : "";
            auto models = LLM::ProviderDetect::detectProviderModels(provider, baseUrl, apiKey);
            sendResponse(id, true, models);
        } else if (channel == Channels::PROVIDER_HEALTH) {
            std::string provider = args.size() > 0 ? args[0].get<std::string>() : "ollama";
            std::string baseUrl = args.size() > 1 ? args[1].get<std::string>() : "";
            std::string apiKey = args.size() > 2 ? args[2].get<std::string>() : "";
            bool ok = LLM::ProviderDetect::checkProviderHealth(provider, baseUrl, apiKey);
            sendResponse(id, true, ok);
        } else if (channel == Channels::SCRAPER_STATUS) {
            auto status = m_scraperSupervisor ? m_scraperSupervisor->getStatus() : Sidecar::SidecarStatus{};
            sendResponse(id, true, status);
        } else if (channel == Channels::SCRAPER_RESTART) {
            auto status = m_scraperSupervisor ? m_scraperSupervisor->restart() : Sidecar::SidecarStatus{};
            sendResponse(id, true, status);
        } else if (channel == Channels::CHAT_SEND) {
            if (args.size() > 0 && m_chatService) {
                auto req = args[0].get<LLM::ChatRequest>();
                int64_t chatId = req.id;
                m_chatService->sendChat(
                    req,
                    [this](int64_t cid, const std::string& text) {
                        sendEvent(std::string(Channels::CHAT_CHUNK), {{"id", cid}, {"text", text}});
                    },
                    [this](int64_t cid, const LLM::ChatUsage& usage) {
                        sendEvent(std::string(Channels::CHAT_DONE), {{"id", cid}, {"usage", usage}});
                    },
                    [this](int64_t cid, const std::string& error) {
                        sendEvent(std::string(Channels::CHAT_ERROR), {{"id", cid}, {"error", error}});
                    }
                );
            }
        } else if (channel == Channels::CHAT_CANCEL) {
            int64_t cancelId = args.size() > 0 ? args[0].get<int64_t>() : 0;
            if (m_chatService && cancelId > 0) {
                m_chatService->cancelChat(cancelId);
            }
        } else if (channel == Channels::WINDOW_MINIMIZE) {
            if (m_windowAction) m_windowAction("minimize");
        } else if (channel == Channels::WINDOW_MAXIMIZE_TOGGLE) {
            if (m_windowAction) m_windowAction("maximize_toggle");
        } else if (channel == Channels::WINDOW_CLOSE) {
            if (m_windowAction) m_windowAction("close");
        } else if (channel == Channels::WINDOW_IS_MAXIMIZED) {
            if (m_windowAction) m_windowAction("is_maximized");
        } else {
            SLIME_LOGF_WARN("IpcDispatcher", "Unhandled IPC channel: {}", channel);
        }
    } catch (const std::exception& e) {
        SLIME_LOGF_ERROR("IpcDispatcher", "Error handling IPC message: {}", e.what());
    }
}

} // namespace SlimeAI::Bridge
