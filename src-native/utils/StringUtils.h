#pragma once

#include <string>
#include <string_view>
#include <vector>
#include <optional>
#include <utility>
#include <cstdint>

namespace SlimeAI::Utils {

class StringUtils {
public:
    // UTF-8 <-> UTF-16 conversions
    static std::wstring toWide(std::string_view utf8Str);
    static std::string toUtf8(std::wstring_view wideStr);

    // URL Encoding / Decoding (RFC 3986)
    static std::string urlEncode(std::string_view input, bool encodeSlash = true);
    static std::string urlDecode(std::string_view input);

    // Whitespace & Case manipulation
    static std::string trim(std::string_view str);
    static std::string trimLeft(std::string_view str);
    static std::string trimRight(std::string_view str);
    static std::string toLower(std::string_view str);
    static std::string toUpper(std::string_view str);
    static bool equalsIgnoreCase(std::string_view a, std::string_view b);

    // Prefix / Suffix / Substring inspection & replacement
    static bool startsWith(std::string_view str, std::string_view prefix);
    static bool endsWith(std::string_view str, std::string_view suffix);
    static bool contains(std::string_view str, std::string_view substr);
    static std::string replaceAll(std::string_view source, std::string_view from, std::string_view to);

    // Split & Join
    static std::vector<std::string> split(std::string_view str, char delimiter, bool skipEmpty = false);
    static std::vector<std::string> split(std::string_view str, std::string_view delimiter, bool skipEmpty = false);
    static std::string join(const std::vector<std::string>& elements, std::string_view delimiter);

    // JSON String Helpers & Escaping
    static std::string escapeJsonString(std::string_view input);
    static bool isValidJson(std::string_view input);

    // Numeric / Boolean Conversions
    static std::optional<int> parseInt(std::string_view str);
    static std::optional<int64_t> parseInt64(std::string_view str);
    static std::optional<double> parseDouble(std::string_view str);
    static std::optional<bool> parseBool(std::string_view str);

    // Domain-Specific String Helpers
    static std::string sanitizeFilename(std::string_view filename, char replacement = '_');
    static std::pair<std::string, std::string> extractThinkingTag(std::string_view content);
};

} // namespace SlimeAI::Utils
