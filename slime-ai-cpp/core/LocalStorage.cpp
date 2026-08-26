#include "LocalStorage.h"

#include <cctype>
#include <filesystem>
#include <fstream>
#include <mutex>

#include "AppPaths.h"
#include "FileSystem.h"

namespace slime::storage {

namespace {
std::mutex g_mutex;
}

LocalStorage::LocalStorage(std::string scope) : scope_(std::move(scope)) {
    std::string safe;
    for (char c : scope_)
        safe.push_back((std::isalnum((unsigned char)c) || c == '-' || c == '_')
                           ? c
                           : '_');
    path_ = slime::paths::join(paths::storageDir(), safe + ".json");
    data_ = load();
}

nlohmann::json LocalStorage::load() const {
    auto text = slime::fs::readFile(path_);
    if (!text) return nlohmann::json::object();
    try {
        auto j = nlohmann::json::parse(*text);
        return j.is_object() ? j : nlohmann::json::object();
    } catch (...) {
        return nlohmann::json::object();
    }
}

void LocalStorage::save() const {
    slime::fs::writeFile(path_, data_.dump());
}

void LocalStorage::reload() {
    std::lock_guard<std::mutex> lock(g_mutex);
    data_ = load();
}

std::string LocalStorage::getItem(const std::string& key) const {
    std::lock_guard<std::mutex> lock(g_mutex);
    if (!data_.contains(key) || data_.at(key).is_null()) return "";
    try {
        if (data_.at(key).is_string()) return data_.at(key).get<std::string>();
        return data_.at(key).dump();
    } catch (...) {
        return "";
    }
}

void LocalStorage::setItem(const std::string& key, const std::string& value) {
    std::lock_guard<std::mutex> lock(g_mutex);
    data_[key] = value;
    save();
}

void LocalStorage::removeItem(const std::string& key) {
    std::lock_guard<std::mutex> lock(g_mutex);
    data_.erase(key);
    save();
}

void LocalStorage::clear() {
    std::lock_guard<std::mutex> lock(g_mutex);
    data_ = nlohmann::json::object();
    save();
}

std::vector<std::string> LocalStorage::keys() const {
    std::lock_guard<std::mutex> lock(g_mutex);
    std::vector<std::string> out;
    for (auto it = data_.begin(); it != data_.end(); ++it)
        out.push_back(it.key());
    return out;
}

size_t LocalStorage::length() const {
    std::lock_guard<std::mutex> lock(g_mutex);
    return data_.size();
}

std::optional<nlohmann::json> LocalStorage::getJson(
    const std::string& key) const {
    std::lock_guard<std::mutex> lock(g_mutex);
    if (!data_.contains(key) || data_.at(key).is_null()) return std::nullopt;
    return data_.at(key);
}

void LocalStorage::setJson(const std::string& key,
                           const nlohmann::json& value) {
    std::lock_guard<std::mutex> lock(g_mutex);
    data_[key] = value;
    save();
}

} // namespace slime::storage
