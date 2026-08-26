#include "VaultStore.h"
#include "Serializer.h"
#include "../utils/Logger.h"
#include "../utils/StringUtils.h"
#include <fstream>
#include <sstream>
#include <algorithm>
#include <ctime>
#include <iomanip>

namespace SlimeAI::Vault {

static std::string formatIsoDate(int64_t timestampMs) {
    std::time_t t = static_cast<std::time_t>(timestampMs / 1000);
    std::tm tmVal;
#ifdef _WIN32
    gmtime_s(&tmVal, &t);
#else
    gmtime_r(&t, &tmVal);
#endif
    char buf[64];
    std::strftime(buf, sizeof(buf), "%Y-%m-%d", &tmVal);
    return std::string(buf);
}

VaultStore::VaultStore(std::filesystem::path vaultDir)
    : m_vaultDir(std::move(vaultDir)) {
    m_chatsDir = m_vaultDir / "chats";
}

bool VaultStore::init() {
    std::lock_guard<std::mutex> lock(m_mutex);
    try {
        std::error_code ec;
        std::filesystem::create_directories(m_vaultDir, ec);
        std::filesystem::create_directories(m_chatsDir, ec);
        m_initialized = true;
        SLIME_LOGF_INFO("VaultStore", "Initialized vault at {}", m_vaultDir.string());
        return true;
    } catch (const std::exception& e) {
        SLIME_LOGF_ERROR("VaultStore", "Failed to initialize vault: {}", e.what());
        return false;
    }
}

VaultStatusResponse VaultStore::status() const {
    std::lock_guard<std::mutex> lock(m_mutex);
    VaultStatusResponse res;
    res.initialized = m_initialized;
    res.path = m_vaultDir.string();
    res.storageType = "native-fs";
    return res;
}

std::string VaultStore::generateFileName(const Conversation& conv) const {
    std::string dateStr = formatIsoDate(conv.createdAt > 0 ? conv.createdAt : conv.updatedAt);
    return dateStr + "-" + conv.id + ".md";
}

std::filesystem::path VaultStore::findConversationFile(const std::string& id) const {
    if (id.empty() || !std::filesystem::exists(m_chatsDir)) {
        return {};
    }

    std::error_code ec;
    for (const auto& entry : std::filesystem::directory_iterator(m_chatsDir, ec)) {
        if (entry.is_regular_file() && entry.path().extension() == ".md") {
            std::string filename = entry.path().filename().string();
            // Check exact id suffix: -<id>.md or <id>.md
            if (filename == id + ".md" || filename.ends_with("-" + id + ".md")) {
                return entry.path();
            }
        }
    }
    return {};
}

std::vector<Conversation> VaultStore::listConversations() {
    std::lock_guard<std::mutex> lock(m_mutex);
    std::vector<Conversation> result;
    if (!std::filesystem::exists(m_chatsDir)) {
        return result;
    }

    std::error_code ec;
    for (const auto& entry : std::filesystem::directory_iterator(m_chatsDir, ec)) {
        if (entry.is_regular_file() && entry.path().extension() == ".md") {
            try {
                std::ifstream ifs(entry.path(), std::ios::binary);
                if (ifs.is_open()) {
                    std::string content((std::istreambuf_iterator<char>(ifs)), std::istreambuf_iterator<char>());
                    ifs.close();

                    std::string filename = entry.path().filename().string();
                    auto conv = Serializer::deserialize(content, filename);
                    if (!conv.id.empty()) {
                        result.push_back(std::move(conv));
                    }
                }
            } catch (const std::exception& e) {
                SLIME_LOGF_WARN("VaultStore", "Error loading file {}: {}", entry.path().string(), e.what());
            }
        }
    }

    // Sort by updatedAt descending
    std::sort(result.begin(), result.end(), [](const Conversation& a, const Conversation& b) {
        return a.updatedAt > b.updatedAt;
    });

    return result;
}

std::optional<Conversation> VaultStore::loadConversation(const std::string& id) {
    std::lock_guard<std::mutex> lock(m_mutex);
    auto filePath = findConversationFile(id);
    if (filePath.empty() || !std::filesystem::exists(filePath)) {
        return std::nullopt;
    }

    try {
        std::ifstream ifs(filePath, std::ios::binary);
        if (!ifs.is_open()) return std::nullopt;

        std::string content((std::istreambuf_iterator<char>(ifs)), std::istreambuf_iterator<char>());
        ifs.close();

        return Serializer::deserialize(content, id);
    } catch (const std::exception& e) {
        SLIME_LOGF_ERROR("VaultStore", "Failed to load conversation {}: {}", id, e.what());
        return std::nullopt;
    }
}

bool VaultStore::saveConversation(const Conversation& conv) {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (conv.id.empty()) return false;

    try {
        std::error_code ec;
        std::filesystem::create_directories(m_chatsDir, ec);

        auto existingPath = findConversationFile(conv.id);
        std::filesystem::path targetPath = existingPath.empty()
            ? (m_chatsDir / generateFileName(conv))
            : existingPath;

        std::string markdown = Serializer::serialize(conv);

        // Write atomically via temporary file
        std::filesystem::path tempPath = targetPath;
        tempPath += ".tmp";

        {
            std::ofstream ofs(tempPath, std::ios::binary | std::ios::trunc);
            if (!ofs.is_open()) return false;
            ofs.write(markdown.data(), static_cast<std::streamsize>(markdown.size()));
            ofs.flush();
        }

        std::filesystem::rename(tempPath, targetPath, ec);
        if (ec) {
            // Fallback overwrite if rename failed
            std::filesystem::copy_file(tempPath, targetPath, std::filesystem::copy_options::overwrite_existing, ec);
            std::filesystem::remove(tempPath, ec);
        }

        SLIME_LOGF_INFO("VaultStore", "Saved conversation {} to {}", conv.id, targetPath.string());
        return true;
    } catch (const std::exception& e) {
        SLIME_LOGF_ERROR("VaultStore", "Failed to save conversation {}: {}", conv.id, e.what());
        return false;
    }
}

bool VaultStore::deleteConversation(const std::string& id) {
    std::lock_guard<std::mutex> lock(m_mutex);
    auto filePath = findConversationFile(id);
    if (filePath.empty()) return false;

    std::error_code ec;
    bool removed = std::filesystem::remove(filePath, ec);
    if (removed) {
        SLIME_LOGF_INFO("VaultStore", "Deleted conversation file {}", filePath.string());
    }
    return removed;
}

} // namespace SlimeAI::Vault
