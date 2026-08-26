#include "StringUtils.h"

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <algorithm>
#include <cctype>
#include <iomanip>
#include <sstream>
#include <charconv>
#include <nlohmann/json.hpp>

namespace SlimeAI::Utils {

std::wstring StringUtils::toWide(std::string_view utf8Str) {
    if (utf8Str.empty()) return L"";
    int req = MultiByteToWideChar(CP_UTF8, 0, utf8Str.data(), static_cast<int>(utf8Str.size()), nullptr, 0);
    if (req <= 0) return L"";
    std::wstring out(req, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, utf8Str.data(), static_cast<int>(utf8Str.size()), out.data(), req);
    return out;
}

std::string StringUtils::toUtf8(std::wstring_view wideStr) {
    if (wideStr.empty()) return "";
    int req = WideCharToMultiByte(CP_UTF8, 0, wideStr.data(), static_cast<int>(wideStr.size()), nullptr, 0, nullptr, nullptr);
    if (req <= 0) return "";
    std::string out(req, '\0');
    WideCharToMultiByte(CP_UTF8, 0, wideStr.data(), static_cast<int>(wideStr.size()), out.data(), req, nullptr, nullptr);
    return out;
}

std::string StringUtils::urlEncode(std::string_view input, bool encodeSlash) {
    std::ostringstream escaped;
    escaped.fill('0');
    escaped << std::hex;

    for (unsigned char c : input) {
        if (std::isalnum(c) || c == '-' || c == '_' || c == '.' || c == '~' || (!encodeSlash && c == '/')) {
            escaped << c;
        } else {
            escaped << '%' << std::setw(2) << std::uppercase << static_cast<int>(c);
        }
    }
    return escaped.str();
}

std::string StringUtils::urlDecode(std::string_view input) {
    std::string out;
    out.reserve(input.size());

    for (size_t i = 0; i < input.size(); ++i) {
        if (input[i] == '%' && i + 2 < input.size()) {
            int h1 = input[i + 1];
            int h2 = input[i + 2];
            auto hexVal = [](int c) -> int {
                if (c >= '0' && c <= '9') return c - '0';
                if (c >= 'a' && c <= 'f') return c - 'a' + 10;
                if (c >= 'A' && c <= 'F') return c - 'A' + 10;
                return -1;
            };
            int v1 = hexVal(h1);
            int v2 = hexVal(h2);
            if (v1 != -1 && v2 != -1) {
                out.push_back(static_cast<char>((v1 << 4) | v2));
                i += 2;
                continue;
            }
        } else if (input[i] == '+') {
            out.push_back(' ');
            continue;
        }
        out.push_back(input[i]);
    }
    return out;
}

std::string StringUtils::trimLeft(std::string_view str) {
    auto start = str.find_first_not_of(" \t\n\r\f\v");
    if (start == std::string_view::npos) return "";
    return std::string(str.substr(start));
}

std::string StringUtils::trimRight(std::string_view str) {
    auto end = str.find_last_not_of(" \t\n\r\f\v");
    if (end == std::string_view::npos) return "";
    return std::string(str.substr(0, end + 1));
}

std::string StringUtils::trim(std::string_view str) {
    auto start = str.find_first_not_of(" \t\n\r\f\v");
    if (start == std::string_view::npos) return "";
    auto end = str.find_last_not_of(" \t\n\r\f\v");
    return std::string(str.substr(start, end - start + 1));
}

std::string StringUtils::toLower(std::string_view str) {
    std::string out(str);
    std::transform(out.begin(), out.end(), out.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });
    return out;
}

std::string StringUtils::toUpper(std::string_view str) {
    std::string out(str);
    std::transform(out.begin(), out.end(), out.begin(), [](unsigned char c) {
        return static_cast<char>(std::toupper(c));
    });
    return out;
}

bool StringUtils::equalsIgnoreCase(std::string_view a, std::string_view b) {
    if (a.size() != b.size()) return false;
    for (size_t i = 0; i < a.size(); ++i) {
        if (std::tolower(static_cast<unsigned char>(a[i])) != std::tolower(static_cast<unsigned char>(b[i]))) {
            return false;
        }
    }
    return true;
}

bool StringUtils::startsWith(std::string_view str, std::string_view prefix) {
    return str.starts_with(prefix);
}

bool StringUtils::endsWith(std::string_view str, std::string_view suffix) {
    return str.ends_with(suffix);
}

bool StringUtils::contains(std::string_view str, std::string_view substr) {
    return str.find(substr) != std::string_view::npos;
}

std::string StringUtils::replaceAll(std::string_view source, std::string_view from, std::string_view to) {
    if (from.empty()) return std::string(source);
    std::string result;
    size_t lastPos = 0;
    size_t findPos = 0;
    while ((findPos = source.find(from, lastPos)) != std::string_view::npos) {
        result.append(source.data() + lastPos, findPos - lastPos);
        result.append(to);
        lastPos = findPos + from.size();
    }
    result.append(source.data() + lastPos, source.size() - lastPos);
    return result;
}

std::vector<std::string> StringUtils::split(std::string_view str, char delimiter, bool skipEmpty) {
    std::vector<std::string> tokens;
    size_t start = 0;
    size_t end = str.find(delimiter);
    while (end != std::string_view::npos) {
        auto token = str.substr(start, end - start);
        if (!skipEmpty || !token.empty()) {
            tokens.emplace_back(token);
        }
        start = end + 1;
        end = str.find(delimiter, start);
    }
    auto token = str.substr(start);
    if (!skipEmpty || !token.empty()) {
        tokens.emplace_back(token);
    }
    return tokens;
}

std::vector<std::string> StringUtils::split(std::string_view str, std::string_view delimiter, bool skipEmpty) {
    if (delimiter.empty()) return {std::string(str)};
    std::vector<std::string> tokens;
    size_t start = 0;
    size_t end = str.find(delimiter);
    while (end != std::string_view::npos) {
        auto token = str.substr(start, end - start);
        if (!skipEmpty || !token.empty()) {
            tokens.emplace_back(token);
        }
        start = end + delimiter.size();
        end = str.find(delimiter, start);
    }
    auto token = str.substr(start);
    if (!skipEmpty || !token.empty()) {
        tokens.emplace_back(token);
    }
    return tokens;
}

std::string StringUtils::join(const std::vector<std::string>& elements, std::string_view delimiter) {
    if (elements.empty()) return "";
    std::string out;
    size_t total = 0;
    for (const auto& s : elements) total += s.size() + delimiter.size();
    out.reserve(total);
    for (size_t i = 0; i < elements.size(); ++i) {
        if (i > 0) out.append(delimiter);
        out.append(elements[i]);
    }
    return out;
}

std::string StringUtils::escapeJsonString(std::string_view input) {
    std::string out;
    out.reserve(input.size() + 16);
    for (char c : input) {
        switch (c) {
            case '"': out.append("\\\""); break;
            case '\\': out.append("\\\\"); break;
            case '\b': out.append("\\b"); break;
            case '\f': out.append("\\f"); break;
            case '\n': out.append("\\n"); break;
            case '\r': out.append("\\r"); break;
            case '\t': out.append("\\t"); break;
            default:
                if (static_cast<unsigned char>(c) < 0x20) {
                    char buf[8];
                    snprintf(buf, sizeof(buf), "\\u%04x", static_cast<unsigned char>(c));
                    out.append(buf);
                } else {
                    out.push_back(c);
                }
                break;
        }
    }
    return out;
}

bool StringUtils::isValidJson(std::string_view input) {
    try {
        auto j = nlohmann::json::parse(input, nullptr, false);
        return !j.is_discarded();
    } catch (...) {
        return false;
    }
}

std::optional<int> StringUtils::parseInt(std::string_view str) {
    int val = 0;
    auto [ptr, ec] = std::from_chars(str.data(), str.data() + str.size(), val);
    if (ec == std::errc{} && ptr == str.data() + str.size()) return val;
    return std::nullopt;
}

std::optional<int64_t> StringUtils::parseInt64(std::string_view str) {
    int64_t val = 0;
    auto [ptr, ec] = std::from_chars(str.data(), str.data() + str.size(), val);
    if (ec == std::errc{} && ptr == str.data() + str.size()) return val;
    return std::nullopt;
}

std::optional<double> StringUtils::parseDouble(std::string_view str) {
    try {
        std::string s(str);
        size_t idx = 0;
        double val = std::stod(s, &idx);
        if (idx == s.size()) return val;
    } catch (...) {}
    return std::nullopt;
}

std::optional<bool> StringUtils::parseBool(std::string_view str) {
    if (equalsIgnoreCase(str, "true") || str == "1") return true;
    if (equalsIgnoreCase(str, "false") || str == "0") return false;
    return std::nullopt;
}

std::string StringUtils::sanitizeFilename(std::string_view filename, char replacement) {
    std::string out(filename);
    const std::string invalidChars = "\\/:*?\"<>|";
    for (char& c : out) {
        if (invalidChars.find(c) != std::string::npos || static_cast<unsigned char>(c) < 32) {
            c = replacement;
        }
    }
    return out;
}

std::pair<std::string, std::string> StringUtils::extractThinkingTag(std::string_view content) {
    const std::string_view openTag = "<think>";
    const std::string_view closeTag = "</think>";

    auto openPos = content.find(openTag);
    if (openPos == std::string_view::npos) {
        return {"", std::string(content)};
    }

    auto closePos = content.find(closeTag, openPos + openTag.size());
    if (closePos == std::string_view::npos) {
        // Thinking still streaming (open tag without closing tag)
        std::string thinking = std::string(content.substr(openPos + openTag.size()));
        std::string mainContent = std::string(content.substr(0, openPos));
        return {thinking, mainContent};
    }

    std::string thinking = std::string(content.substr(openPos + openTag.size(), closePos - (openPos + openTag.size())));
    std::string mainContent = std::string(content.substr(0, openPos)) + std::string(content.substr(closePos + closeTag.size()));
    return {thinking, mainContent};
}

} // namespace SlimeAI::Utils
