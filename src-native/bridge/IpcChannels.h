#pragma once

#include <string_view>

namespace SlimeAI::Bridge {

namespace Channels {
    // Vault Channels
    inline constexpr std::string_view VAULT_STATUS = "vault:status";
    inline constexpr std::string_view VAULT_LIST_CONVERSATIONS = "vault:listConversations";
    inline constexpr std::string_view VAULT_SAVE_CONVERSATION = "vault:saveConversation";
    inline constexpr std::string_view VAULT_DELETE_CONVERSATION = "vault:deleteConversation";
    inline constexpr std::string_view VAULT_LOAD_CONVERSATION = "vault:loadConversation";

    // Providers & Model Catalog Channels
    inline constexpr std::string_view PROVIDER_DETECT_MODELS = "provider:detectModels";
    inline constexpr std::string_view PROVIDER_HEALTH = "provider:health";

    // LLM Chat Streaming & Cancellation Channels
    inline constexpr std::string_view CHAT_SEND = "chat:send";
    inline constexpr std::string_view CHAT_CHUNK = "chat:chunk";
    inline constexpr std::string_view CHAT_DONE = "chat:done";
    inline constexpr std::string_view CHAT_ERROR = "chat:error";
    inline constexpr std::string_view CHAT_CANCEL = "chat:cancel";

    // Scraper Sidecar Channels
    inline constexpr std::string_view SCRAPER_STATUS = "scraper:status";
    inline constexpr std::string_view SCRAPER_RESTART = "scraper:restart";

    // Window Controls (Custom Frameless Titlebar) Channels
    inline constexpr std::string_view WINDOW_MINIMIZE = "window:minimize";
    inline constexpr std::string_view WINDOW_MAXIMIZE_TOGGLE = "window:maximize-toggle";
    inline constexpr std::string_view WINDOW_CLOSE = "window:close";
    inline constexpr std::string_view WINDOW_IS_MAXIMIZED = "window:is-maximized";
    inline constexpr std::string_view WINDOW_MAXIMIZED_CHANGED = "window:maximized-changed";

    // Application Menu Event Channels
    inline constexpr std::string_view MENU_NEW_CHAT = "menu:new-chat";
} // namespace Channels

} // namespace SlimeAI::Bridge
