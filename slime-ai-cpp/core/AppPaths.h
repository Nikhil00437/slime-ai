// App data directory resolution. Tests redirect via SLIME_DATA_DIR so they
// never touch the real %APPDATA%\Slime-AI tree.
#pragma once

#include <string>

namespace slime::paths {

// Root app-data dir (...\Slime-AI). Honour SLIME_DATA_DIR when set.
std::string appDataDir();
// Subdirectories under the app-data root.
std::string vaultDir();
std::string logsDir();
std::string cacheDir();
std::string storageDir(); // LocalStorage backing files
std::string join(const std::string& a, const std::string& b);

} // namespace slime::paths
