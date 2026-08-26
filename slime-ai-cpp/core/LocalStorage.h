// File-backed key/value store that stands in for the browser's localStorage
// and IndexedDB. Each scope maps to one JSON file under <appData>/storage.
// Values are stored as raw JSON (numbers, strings, booleans, arrays, objects).
#pragma once

#include <optional>
#include <string>
#include <vector>

#include <nlohmann/json.hpp>

namespace slime::storage {

class LocalStorage {
public:
    // scope selects the backing file, e.g. "default" -> storage/default.json.
    explicit LocalStorage(std::string scope = "default");

    // JS localStorage API surface (strings only).
    std::string getItem(const std::string& key) const; // "" when missing
    void setItem(const std::string& key, const std::string& value);
    void removeItem(const std::string& key);
    void clear();
    std::vector<std::string> keys() const;
    size_t length() const;

    // Typed helpers for modules that persist JSON values.
    std::optional<nlohmann::json> getJson(const std::string& key) const;
    void setJson(const std::string& key, const nlohmann::json& value);

    // Re-reads the backing file (multi-process visibility).
    void reload();

private:
    void save() const;
    nlohmann::json load() const;

    std::string scope_;
    std::string path_;
    nlohmann::json data_;
};

} // namespace slime::storage
