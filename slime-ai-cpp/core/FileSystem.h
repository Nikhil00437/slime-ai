// std::filesystem wrappers for UTF-8 paths with JS-like fs semantics used by
// the vault, sandbox, and backup modules.
#pragma once

#include <cstdint>
#include <filesystem>
#include <optional>
#include <string>
#include <vector>

namespace slime::fs {

namespace path = std::filesystem;

bool exists(const std::string& p);
bool isDirectory(const std::string& p);
bool isFile(const std::string& p);

// Reads whole file as UTF-8 text. nullopt when missing/unreadable.
std::optional<std::string> readFile(const std::string& p);
// Reads whole file as bytes.
std::optional<std::vector<uint8_t>> readBytes(const std::string& p);
// Writes text (creates parent dirs). False on failure.
bool writeFile(const std::string& p, const std::string& content);
bool writeBytes(const std::string& p, const std::vector<uint8_t>& bytes);
// Appends a line of text.
bool appendLine(const std::string& p, const std::string& line);

bool makeDirs(const std::string& p);
bool removeFile(const std::string& p);
// Removes file or directory tree.
bool removePath(const std::string& p);
// Copies file; overwrite when true.
bool copyFile(const std::string& from, const std::string& to, bool overwrite);
// Moves/renames file or directory.
bool renamePath(const std::string& from, const std::string& to);

struct Entry {
    std::string name;
    std::string full;
    bool isDir = false;
    uint64_t size = 0;
    int64_t modifiedMs = 0;
};
std::vector<Entry> listDir(const std::string& dir);
std::optional<uint64_t> fileSize(const std::string& p);

// JS: path.join / path.dirname / path.basename / path.extname equivalents.
std::string joinPath(const std::string& a, const std::string& b);
std::string dirName(const std::string& p);
std::string baseName(const std::string& p);
std::string extName(const std::string& p);

} // namespace slime::fs
