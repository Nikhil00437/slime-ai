// Helpers for working with nlohmann::json the way the TS sources work with
// untyped objects: tolerant field access with defaults, optional extraction.
#pragma once

#include <nlohmann/json.hpp>
#include <optional>
#include <string>

namespace slime::json {

using Json = nlohmann::json;

// j.value("k", default) equivalent that also tolerates type mismatches.
template <typename T>
T getOr(const Json& j, const char* key, T def) {
    if (!j.is_object() || !j.contains(key)) return def;
    try {
        return j.at(key).get<T>();
    } catch (...) {
        return def;
    }
}

template <typename T>
std::optional<T> getOpt(const Json& j, const char* key) {
    if (!j.is_object() || !j.contains(key)) return std::nullopt;
    try {
        const Json& v = j.at(key);
        if (v.is_null()) return std::nullopt;
        return v.get<T>();
    } catch (...) {
        return std::nullopt;
    }
}

// Sets j[key] only when the optional holds a value (matches TS omitting
// undefined fields during JSON.stringify).
template <typename T>
void setIf(Json& j, const char* key, const std::optional<T>& v) {
    if (v.has_value()) j[key] = *v;
}

// TS `in` / hasOwnProperty check that is safe on non-objects.
inline bool has(const Json& j, const char* key) {
    return j.is_object() && j.contains(key);
}

inline std::string dumpOrEmpty(const Json& j) {
    try {
        return j.dump();
    } catch (...) {
        return std::string();
    }
}

// Tolerant JSON.parse equivalent: returns parsed object or std::nullopt.
inline std::optional<Json> parse(const std::string& text) {
    try {
        return Json::parse(text);
    } catch (...) {
        return std::nullopt;
    }
}

} // namespace slime::json
