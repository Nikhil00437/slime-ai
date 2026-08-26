#pragma once

#include "ConversationTypes.h"
#include <string>
#include <vector>
#include <optional>
#include <filesystem>
#include <mutex>

namespace SlimeAI::Vault {

class VaultStore {
public:
    explicit VaultStore(std::filesystem::path vaultDir);
    ~VaultStore() = default;

    bool init();
    VaultStatusResponse status() const;

    std::vector<Conversation> listConversations();
    std::optional<Conversation> loadConversation(const std::string& id);
    bool saveConversation(const Conversation& conv);
    bool deleteConversation(const std::string& id);

    const std::filesystem::path& getVaultDir() const { return m_vaultDir; }
    const std::filesystem::path& getChatsDir() const { return m_chatsDir; }

private:
    std::filesystem::path findConversationFile(const std::string& id) const;
    std::string generateFileName(const Conversation& conv) const;

    std::filesystem::path m_vaultDir;
    std::filesystem::path m_chatsDir;
    bool m_initialized{false};
    mutable std::mutex m_mutex;
};

} // namespace SlimeAI::Vault
