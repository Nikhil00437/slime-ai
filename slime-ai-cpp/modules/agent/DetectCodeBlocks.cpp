// Port of src/api/agent/detectCodeBlocks.ts.
//
// The TS regex /```(\w+)?\n([\s\S]*?)```/g is hand-rolled below (no
// std::regex) so the lazy/greedy backtracking semantics match JS exactly:
//   - the opening fence is ``` followed by an optional \w+ language tag,
//     then a mandatory newline;
//   - the code body extends lazily to the first ``` after that newline;
//   - a failed start position advances by one character, so a fence that
//     is never closed cannot shadow a later matchable fence.
#include "modules/agent/DetectCodeBlocks.h"

namespace slime::agent {

namespace {

bool isWordChar(char c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
           (c >= '0' && c <= '9') || c == '_';
}

bool hasFenceAt(const std::string& s, size_t pos) {
    return pos + 3 <= s.size() && s[pos] == '`' && s[pos + 1] == '`' &&
           s[pos + 2] == '`';
}

} // namespace

std::vector<ExtractedCodeBlock> detectCodeBlocks(const std::string& content) {
    std::vector<ExtractedCodeBlock> out;
    const size_t len = content.size();
    size_t pos = 0;
    while (pos < len) {
        if (!hasFenceAt(content, pos)) {
            ++pos;
            continue;
        }
        // Optional (\w+)? language tag directly after the opening fence.
        size_t k = pos + 3;
        while (k < len && isWordChar(content[k])) ++k;
        // The tag group must be followed by a newline. Backtracking the
        // word-run shorter never helps (word chars are never '\n'), so a
        // missing newline fails this start position outright.
        if (k >= len || content[k] != '\n') {
            ++pos;
            continue;
        }
        const std::string language = content.substr(pos + 3, k - (pos + 3));
        const size_t codeStart = k + 1;
        // Lazy [\s\S]*? -> the first closing fence after the newline.
        const size_t close = content.find("```", codeStart);
        if (close == std::string::npos) {
            // Dangling opener: no match starting here; advance one char so a
            // later fence (e.g. a four-backtick run) can still match.
            ++pos;
            continue;
        }
        ExtractedCodeBlock block;
        block.index = static_cast<int64_t>(out.size()); // match ordinal, like TS map index
        block.language = language;
        block.code = content.substr(codeStart, close - codeStart);
        out.push_back(std::move(block));
        pos = close + 3;
    }
    return out;
}

} // namespace slime::agent
