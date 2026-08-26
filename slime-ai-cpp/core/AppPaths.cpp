#include "AppPaths.h"

#include <cstdlib>
#include <filesystem>

#include "StringUtils.h"

namespace slime::paths {

std::string appDataDir() {
    if (const char* env = std::getenv("SLIME_DATA_DIR"))
        if (env && *env) return env;
    const char* appdata = std::getenv("APPDATA");
    std::filesystem::path base =
        (appdata && *appdata) ? std::filesystem::path(appdata)
                              : std::filesystem::temp_directory_path();
    return (base / "Slime-AI").string();
}

std::string join(const std::string& a, const std::string& b) {
    return (std::filesystem::path(a) / b).string();
}

std::string vaultDir() { return join(appDataDir(), "vault"); }
std::string logsDir() { return join(appDataDir(), "logs"); }
std::string cacheDir() { return join(appDataDir(), "cache"); }
std::string storageDir() { return join(appDataDir(), "storage"); }

} // namespace slime::paths
