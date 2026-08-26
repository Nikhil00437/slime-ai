#include "AppPaths.h"
#include "StringUtils.h"

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <cstdlib>

namespace SlimeAI::Utils {

void AppPaths::initialize(int argc, char* argv[]) {
    // Check command line arguments for overrides
    for (int i = 1; i < argc; ++i) {
        if (argv[i] == nullptr) continue;
        std::string_view arg = argv[i];
        if (arg == "--portable") {
            setPortableMode(true);
        } else if (arg.starts_with("--user-data-dir=")) {
            auto pathStr = arg.substr(16);
            setOverrideUserDataDir(std::filesystem::path(StringUtils::toWide(pathStr)));
        }
    }

    // Check environment variables
    const char* envPortable = std::getenv("SLIME_PORTABLE");
    if (envPortable && (std::string_view(envPortable) == "1" || std::string_view(envPortable) == "true")) {
        setPortableMode(true);
    }

    const char* envUserData = std::getenv("SLIME_USER_DATA_DIR");
    if (envUserData && *envUserData) {
        setOverrideUserDataDir(std::filesystem::path(StringUtils::toWide(envUserData)));
    }

    // Check for marker file next to executable (.portable)
    auto marker = getExecutableDir() / ".portable";
    std::error_code ec;
    if (std::filesystem::exists(marker, ec)) {
        setPortableMode(true);
    }
}

void AppPaths::setOverrideUserDataDir(const std::filesystem::path& dir) {
    s_overrideUserDataDir = dir;
}

void AppPaths::setPortableMode(bool enable) {
    s_portableMode = enable;
}

bool AppPaths::isPortableMode() {
    return s_portableMode;
}

std::filesystem::path AppPaths::getExecutablePath() {
    std::wstring buffer;
    DWORD size = MAX_PATH;
    buffer.resize(size);

    while (true) {
        DWORD len = GetModuleFileNameW(NULL, buffer.data(), size);
        if (len == 0) {
            return std::filesystem::current_path() / "slime-ai.exe";
        }
        if (len < size) {
            buffer.resize(len);
            break;
        }
        size *= 2;
        if (size > 32768) break;
        buffer.resize(size);
    }
    return std::filesystem::path(buffer);
}

std::filesystem::path AppPaths::getExecutableDir() {
    return getExecutablePath().parent_path();
}

std::filesystem::path AppPaths::querySystemAppData() {
    PWSTR pwszPath = nullptr;
    HRESULT hr = SHGetKnownFolderPath(FOLDERID_RoamingAppData, 0, NULL, &pwszPath);
    if (SUCCEEDED(hr) && pwszPath) {
        std::filesystem::path result(pwszPath);
        CoTaskMemFree(pwszPath);
        return result;
    }

    // Fallback to environment variable
    const char* appDataEnv = std::getenv("APPDATA");
    if (appDataEnv && *appDataEnv) {
        return std::filesystem::path(StringUtils::toWide(appDataEnv));
    }

    // Secondary fallback to USERPROFILE\AppData\Roaming
    const char* userProfile = std::getenv("USERPROFILE");
    if (userProfile && *userProfile) {
        return std::filesystem::path(StringUtils::toWide(userProfile)) / "AppData" / "Roaming";
    }

    return std::filesystem::current_path();
}

std::filesystem::path AppPaths::getAppDataDir() {
    if (s_overrideUserDataDir.has_value()) {
        return *s_overrideUserDataDir;
    }
    if (s_portableMode) {
        return getExecutableDir() / "data";
    }
    return querySystemAppData() / "slime-ai";
}

std::filesystem::path AppPaths::getVaultDir() {
    return getAppDataDir() / "vault";
}

std::filesystem::path AppPaths::getChatsDir() {
    return getVaultDir() / "chats";
}

std::filesystem::path AppPaths::getLogsDir() {
    return getAppDataDir() / "logs";
}

std::filesystem::path AppPaths::getWebViewUserDataDir() {
    return getAppDataDir() / "webview2_data";
}

std::filesystem::path AppPaths::findInSearchPaths(const std::vector<std::filesystem::path>& searchPaths) {
    for (const auto& p : searchPaths) {
        std::error_code ec;
        if (std::filesystem::exists(p, ec)) {
            auto weaklyCan = std::filesystem::weakly_canonical(p, ec);
            if (!ec) return weaklyCan;
            return p;
        }
    }
    return searchPaths.empty() ? std::filesystem::path() : searchPaths.front();
}

std::filesystem::path AppPaths::resolveAssetsPath(const std::string& relativePath) {
    const char* envAssets = std::getenv("SLIME_ASSETS_PATH");
    if (envAssets && *envAssets) {
        auto p = std::filesystem::path(StringUtils::toWide(envAssets));
        std::error_code ec;
        if (std::filesystem::exists(p, ec)) return p;
    }

    const char* envDist = std::getenv("SLIME_DIST_DIR");
    if (envDist && *envDist) {
        auto p = std::filesystem::path(StringUtils::toWide(envDist)) / "index.html";
        std::error_code ec;
        if (std::filesystem::exists(p, ec)) return p;
    }

    auto rel = std::filesystem::path(StringUtils::toWide(relativePath));
    auto exeDir = getExecutableDir();
    auto cwd = std::filesystem::current_path();

    std::vector<std::filesystem::path> candidates = {
        exeDir / rel,
        exeDir / ".." / rel,
        exeDir / ".." / ".." / rel,
        exeDir / ".." / ".." / ".." / rel,
        exeDir / ".." / ".." / ".." / ".." / rel,
        cwd / rel,
        cwd / "dist" / "index.html"
    };

    return findInSearchPaths(candidates);
}

std::filesystem::path AppPaths::resolveScraperDir() {
    const char* envScraper = std::getenv("SLIME_SCRAPER_DIR");
    if (envScraper && *envScraper) {
        auto p = std::filesystem::path(StringUtils::toWide(envScraper));
        std::error_code ec;
        if (std::filesystem::exists(p, ec)) return p;
    }

    const char* envRoot = std::getenv("SLIME_PROJECT_ROOT");
    if (envRoot && *envRoot) {
        auto p = std::filesystem::path(StringUtils::toWide(envRoot)) / "scraper";
        std::error_code ec;
        if (std::filesystem::exists(p, ec)) return p;
    }

    auto exeDir = getExecutableDir();
    auto cwd = std::filesystem::current_path();

    std::vector<std::filesystem::path> candidates = {
        exeDir / "scraper",
        exeDir / ".." / "scraper",
        exeDir / ".." / ".." / "scraper",
        exeDir / ".." / ".." / ".." / "scraper",
        exeDir / ".." / ".." / ".." / ".." / "scraper",
        cwd / "scraper"
    };

    return findInSearchPaths(candidates);
}

std::filesystem::path AppPaths::resolveScraperScript() {
    return resolveScraperDir() / "api_server.py";
}

std::vector<std::string> AppPaths::getPythonCandidates() {
    return {"python", "py", "python3"};
}

bool AppPaths::ensureDirectoryExists(const std::filesystem::path& path) {
    std::error_code ec;
    if (std::filesystem::exists(path, ec)) return true;
    return std::filesystem::create_directories(path, ec);
}

bool AppPaths::fileExists(const std::filesystem::path& path) {
    std::error_code ec;
    return std::filesystem::is_regular_file(path, ec);
}

bool AppPaths::directoryExists(const std::filesystem::path& path) {
    std::error_code ec;
    return std::filesystem::is_directory(path, ec);
}

} // namespace SlimeAI::Utils
