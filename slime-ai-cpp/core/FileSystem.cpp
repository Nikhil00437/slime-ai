#include "FileSystem.h"

#include <fstream>
#include <sstream>

#include "StringUtils.h"
#include "TimeUtils.h"

namespace slime::fs {

namespace {
std::filesystem::path toPath(const std::string& p) {
    return std::filesystem::path(util::toWide(p));
}
std::string fromPath(const std::filesystem::path& p) {
    return util::toUtf8(p.wstring());
}
} // namespace

bool exists(const std::string& p) {
    std::error_code ec;
    return std::filesystem::exists(toPath(p), ec);
}
bool isDirectory(const std::string& p) {
    std::error_code ec;
    return std::filesystem::is_directory(toPath(p), ec);
}
bool isFile(const std::string& p) {
    std::error_code ec;
    return std::filesystem::is_regular_file(toPath(p), ec);
}

std::optional<std::string> readFile(const std::string& p) {
    auto bytes = readBytes(p);
    if (!bytes) return std::nullopt;
    return std::string(bytes->begin(), bytes->end());
}

std::optional<std::vector<uint8_t>> readBytes(const std::string& p) {
    std::ifstream f(toPath(p), std::ios::binary);
    if (!f) return std::nullopt;
    std::ostringstream ss;
    ss << f.rdbuf();
    const std::string& s = ss.str();
    return std::vector<uint8_t>(s.begin(), s.end());
}

bool writeFile(const std::string& p, const std::string& content) {
    return writeBytes(p, std::vector<uint8_t>(content.begin(), content.end()));
}

bool writeBytes(const std::string& p, const std::vector<uint8_t>& bytes) {
    try {
        auto path = toPath(p);
        if (path.has_parent_path())
            std::filesystem::create_directories(path.parent_path());
        std::ofstream f(path, std::ios::binary | std::ios::trunc);
        if (!f) return false;
        if (!bytes.empty()) f.write((const char*)bytes.data(), bytes.size());
        return true;
    } catch (...) {
        return false;
    }
}

bool appendLine(const std::string& p, const std::string& line) {
    try {
        auto path = toPath(p);
        if (path.has_parent_path())
            std::filesystem::create_directories(path.parent_path());
        std::ofstream f(path, std::ios::binary | std::ios::app);
        if (!f) return false;
        f << line << "\n";
        return true;
    } catch (...) {
        return false;
    }
}

bool makeDirs(const std::string& p) {
    std::error_code ec;
    std::filesystem::create_directories(toPath(p), ec);
    return !ec;
}

bool removeFile(const std::string& p) {
    std::error_code ec;
    return std::filesystem::remove(toPath(p), ec);
}

bool removePath(const std::string& p) {
    std::error_code ec;
    return (bool)std::filesystem::remove_all(toPath(p), ec);
}

bool copyFile(const std::string& from, const std::string& to, bool overwrite) {
    std::error_code ec;
    auto opts = overwrite ? std::filesystem::copy_options::overwrite_existing
                          : std::filesystem::copy_options::none;
    std::filesystem::copy_file(toPath(from), toPath(to), opts, ec);
    return !ec;
}

bool renamePath(const std::string& from, const std::string& to) {
    std::error_code ec;
    std::filesystem::rename(toPath(from), toPath(to), ec);
    return !ec;
}

std::vector<Entry> listDir(const std::string& dir) {
    std::vector<Entry> out;
    std::error_code ec;
    auto dp = toPath(dir);
    if (!std::filesystem::is_directory(dp, ec)) return out;
    for (auto it = std::filesystem::directory_iterator(dp, ec);
         it != std::filesystem::directory_iterator(); ++it) {
        Entry e;
        e.name = fromPath(it->path().filename());
        e.full = fromPath(it->path());
        e.isDir = it->is_directory(ec);
        std::error_code sec;
        if (it->is_regular_file(sec)) {
            e.size = (uint64_t)it->file_size(sec);
            auto wt = it->last_write_time(sec);
            e.modifiedMs =
                duration_cast<std::chrono::milliseconds>(wt.time_since_epoch())
                    .count();
        }
        out.push_back(std::move(e));
    }
    return out;
}

std::optional<uint64_t> fileSize(const std::string& p) {
    std::error_code ec;
    auto dp = toPath(p);
    if (!std::filesystem::is_regular_file(dp, ec)) return std::nullopt;
    return (uint64_t)std::filesystem::file_size(dp, ec);
}

std::string joinPath(const std::string& a, const std::string& b) {
    if (a.empty()) return b;
    return util::toUtf8((toPath(a) / toPath(b)).wstring());
}

std::string dirName(const std::string& p) {
    auto wp = toPath(p);
    return wp.has_parent_path() ? util::toUtf8(wp.parent_path().wstring()) : "";
}

std::string baseName(const std::string& p) {
    return util::toUtf8(toPath(p).filename().wstring());
}

std::string extName(const std::string& p) {
    return util::toUtf8(toPath(p).extension().wstring());
}

} // namespace slime::fs
