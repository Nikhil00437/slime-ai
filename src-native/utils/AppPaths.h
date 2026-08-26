#pragma once

#include <filesystem>
#include <string>
#include <string_view>
#include <optional>
#include <vector>

namespace SlimeAI::Utils {

class AppPaths {
public:
    // Lifecycle & Configuration
    static void initialize(int argc = 0, char* argv[] = nullptr);
    static void setOverrideUserDataDir(const std::filesystem::path& dir);
    static void setPortableMode(bool enable);
    static bool isPortableMode();

    // Standard Directories
    static std::filesystem::path getExecutablePath();
    static std::filesystem::path getExecutableDir();
    static std::filesystem::path getAppDataDir();
    static std::filesystem::path getVaultDir();
    static std::filesystem::path getChatsDir();
    static std::filesystem::path getLogsDir();
    static std::filesystem::path getWebViewUserDataDir();

    // External Asset & Sidecar Resolvers
    static std::filesystem::path resolveAssetsPath(const std::string& relativePath = "dist/index.html");
    static std::filesystem::path resolveScraperDir();
    static std::filesystem::path resolveScraperScript();
    static std::vector<std::string> getPythonCandidates();

    // File System Helpers
    static bool ensureDirectoryExists(const std::filesystem::path& path);
    static bool fileExists(const std::filesystem::path& path);
    static bool directoryExists(const std::filesystem::path& path);

private:
    static std::filesystem::path querySystemAppData();
    static std::filesystem::path findInSearchPaths(const std::vector<std::filesystem::path>& searchPaths);

    static inline bool s_portableMode{false};
    static inline std::optional<std::filesystem::path> s_overrideUserDataDir{std::nullopt};
};

} // namespace SlimeAI::Utils
