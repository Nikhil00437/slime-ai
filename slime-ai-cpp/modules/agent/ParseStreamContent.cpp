// Port of src/api/agent/parseStreamContent.ts (parseStreamContent +
// stripThink + the untagged-reasoning heuristics).
//
// The TS implementation is regex-driven; this port hand-rolls each regex
// so the JS semantics (case-insensitive matching, lazy quantifiers,
// multi-pass replace-to-fixpoint, lookahead prefixes) translate exactly.
// All matching is byte-wise on UTF-8, which is safe here: every pattern
// and literal is ASCII, and no case-folding is applied to non-ASCII bytes.
#include "modules/agent/ParseStreamContent.h"

#include <cstring>
#include <optional>
#include <string>
#include <vector>

namespace slime::agent {

namespace {

// ── small string helpers ─────────────────────────────────────────────────

bool isWs(char c) {
    return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f' ||
           c == '\v';
}

bool isWordChar(char c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
           (c >= '0' && c <= '9') || c == '_';
}

bool isAsciiLetter(char c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
}

char lowerAscii(char c) {
    return (c >= 'A' && c <= 'Z') ? static_cast<char>(c - 'A' + 'a') : c;
}

// Case-insensitive literal match (literal must be lowercase) at pos.
bool ciAt(const std::string& s, size_t pos, const char* lit) {
    const size_t n = std::strlen(lit);
    if (pos + n > s.size()) return false;
    for (size_t i = 0; i < n; ++i)
        if (lowerAscii(s[pos + i]) != lit[i]) return false;
    return true;
}

// First case-insensitive occurrence of a lowercase literal at or after `from`.
size_t ciFind(const std::string& s, size_t from, const char* lit) {
    const size_t n = s.size();
    for (size_t p = from; p < n; ++p)
        if (ciAt(s, p, lit)) return p;
    return std::string::npos;
}

std::string trimAscii(const std::string& s) {
    size_t b = 0, e = s.size();
    while (b < e && isWs(s[b])) ++b;
    while (e > b && isWs(s[e - 1])) --e;
    return s.substr(b, e - b);
}

struct TagPos {
    size_t pos = std::string::npos;
    size_t len = 0;
    bool found() const { return pos != std::string::npos; }
};

// Earliest ci occurrence of "<think>" or "<thinking>" at or after `from`.
TagPos ciFindOpenTag(const std::string& s, size_t from) {
    const size_t n = s.size();
    for (size_t p = from; p < n; ++p) {
        if (ciAt(s, p, "<think>")) return {p, 7};
        if (ciAt(s, p, "<thinking>")) return {p, 10};
    }
    return {};
}

// Earliest ci occurrence of "</think>" or "</thinking>" at or after `from`.
TagPos ciFindCloseTag(const std::string& s, size_t from) {
    const size_t n = s.size();
    for (size_t p = from; p < n; ++p) {
        if (ciAt(s, p, "</think>")) return {p, 8};
        if (ciAt(s, p, "</thinking>")) return {p, 11};
    }
    return {};
}

// ── REASONING_PREFIX_RE — aggressive heuristic for untagged reasoning prose
// (ported verbatim from the TS alternation; every list is lowercase).

bool wordBoundaryAfter(const std::string& t, size_t pos) {
    // Every alternative ends in a word char, so \b reduces to: next char is
    // not a word char (or end of input).
    return pos >= t.size() || !isWordChar(t[pos]);
}

// Returns the end position when one of `words` matches (ci) at `pos` and the
// trailing \b holds, else npos.
template <size_t N>
size_t matchWordListB(const std::string& t, size_t pos,
                      const char* const (&words)[N]) {
    for (size_t i = 0; i < N; ++i) {
        const size_t n = std::strlen(words[i]);
        if (pos + n <= t.size() &&
            ciAt(t, pos, words[i]) && wordBoundaryAfter(t, pos + n))
            return pos + n;
    }
    return std::string::npos;
}

bool matchesReasoningPrefix(const std::string& text) {
    const size_t len = text.size();
    size_t i = 0;
    while (i < len && isWs(text[i])) ++i; // ^\s*

    static const char* kUserVerbs[] = {"wants", "is",    "asks",  "needs",
                                       "wrote", "said",  "told",  "messaged",
                                       "requested"};
    // 'the user (wants|is|...)'
    if (ciAt(text, i, "the user ")) {
        if (matchWordListB(text, i + 9, kUserVerbs) != std::string::npos)
            return true;
    }

    // "i (need|should|have|'ll|will|am going)(?: to)? (write|...|decide)"
    static const char* kIVerbs[] = {"need", "should", "have", "'ll", "will",
                                    "am going"};
    static const char* kIActions[] = {
        "write",     "draft",   "reply",     "respond",  "read",
        "check",     "look",    "review",    "consider", "think",
        "provide",   "generate", "produce",  "craft",    "compose",
        "acknowledge", "summarize", "answer", "give",    "keep",
        "aim",       "make",    "address",   "focus",    "use",
        "just",      "simply",  "analyze",   "format",   "create",
        "build",     "note",    "decide"};
    if (ciAt(text, i, "i ")) {
        size_t p = i + 2;
        for (size_t v = 0; v < 6; ++v) {
            const size_t vn = std::strlen(kIVerbs[v]);
            if (!ciAt(text, p, kIVerbs[v])) continue;
            // Optional " to", then a mandatory space, then the action verb.
            size_t q = p + vn;
            size_t withTo = q, withoutTo = q;
            if (ciAt(text, q, " to")) withTo += 4;
            for (size_t base : {withTo, withoutTo}) {
                if (base < len && text[base] == ' ') {
                    if (matchWordListB(text, base + 1, kIActions) !=
                        std::string::npos)
                        return true;
                }
            }
        }
    }

    // 'let me (think|look|see|...)'
    static const char* kLetMe[] = {"think",  "look",    "see",     "check",
                                   "read",   "review",  "consider", "draft",
                                   "write",  "analyze", "format",  "summarize",
                                   "create", "produce", "craft",   "note",
                                   "extract", "identify", "figure"};
    if (ciAt(text, i, "let me ")) {
        if (matchWordListB(text, i + 8, kLetMe) != std::string::npos)
            return true;
    }

    // 'looking at (the|this|that)'
    static const char* kLooking[] = {"the", "this", "that"};
    if (ciAt(text, i, "looking at ")) {
        if (matchWordListB(text, i + 11, kLooking) != std::string::npos)
            return true;
    }

    // '(okay|alright|hmm|right|so|well|first|next|now)[,.]?\s+(the|i|let|so|now|this|here)'
    static const char* kFillers[] = {"okay", "alright", "hmm", "right",
                                     "so",   "well",    "first", "next",
                                     "now"};
    static const char* kFollowers[] = {"the", "i", "let", "so", "now",
                                       "this", "here"};
    for (size_t f = 0; f < 9; ++f) {
        const size_t fn = std::strlen(kFillers[f]);
        if (!ciAt(text, i, kFillers[f])) continue;
        size_t p = i + fn;
        if (p < len && (text[p] == ',' || text[p] == '.')) ++p;
        if (p >= len || !isWs(text[p])) continue;
        while (p < len && isWs(text[p])) ++p;
        if (matchWordListB(text, p, kFollowers) != std::string::npos)
            return true;
    }

    // 'based on (the|this|what|context)'
    static const char* kBased[] = {"the", "this", "what", "context"};
    if (ciAt(text, i, "based on ")) {
        if (matchWordListB(text, i + 9, kBased) != std::string::npos)
            return true;
    }

    // 'to (draft|write|reply|respond|summarize|answer)'
    static const char* kToVerbs[] = {"draft", "write", "reply", "respond",
                                     "summarize", "answer"};
    if (ciAt(text, i, "to ")) {
        if (matchWordListB(text, i + 3, kToVerbs) != std::string::npos)
            return true;
    }

    return false;
}

// ── blank-line handling (the /\n\s*\n/ idioms) ───────────────────────────

// First index where /\n\s*\n/ matches (the position of its leading '\n').
std::optional<size_t> findBlankLineStart(const std::string& s) {
    const size_t len = s.size();
    for (size_t i = 0; i < len; ++i) {
        if (s[i] != '\n') continue;
        size_t j = i + 1;
        while (j < len && isWs(s[j])) ++j;
        for (size_t t = i + 1; t < j; ++t)
            if (s[t] == '\n') return i;
    }
    return std::nullopt;
}

// split(/\n\s*\n/): a separator is a '\n' plus a following whitespace run
// that contains at least one more '\n'; the match ends after the run's
// LAST '\n' (greedy \s* with backtracking).
std::vector<std::string> splitOnBlankLines(const std::string& s) {
    std::vector<std::string> parts;
    std::string cur;
    const size_t len = s.size();
    size_t i = 0;
    while (i < len) {
        if (s[i] == '\n') {
            size_t j = i + 1;
            while (j < len && isWs(s[j])) ++j;
            size_t nl = std::string::npos;
            for (size_t t = i + 1; t < j; ++t)
                if (s[t] == '\n') nl = t;
            if (nl != std::string::npos) {
                parts.push_back(std::move(cur));
                cur.clear();
                i = nl + 1;
                continue;
            }
        }
        cur.push_back(s[i]);
        ++i;
    }
    parts.push_back(std::move(cur));
    return parts;
}

// ── sentence-transition heuristic ─────────────────────────────────────────
// /^([\s\S]+?[.!?])(?=(?:Hello|Hi|Hey|Sure|Certainly|Here|#|\*\*)[!\sA-Z])/i
std::optional<std::string> matchSentenceTransition(const std::string& s) {
    static const char* kWords[] = {"Hello", "Hi",    "Hey",  "Sure",
                                   "Certainly", "Here", "#",   "**"};
    const size_t len = s.size();
    for (size_t p = 1; p < len; ++p) { // at least one char before [.!?]
        const char c = s[p];
        if (c != '.' && c != '!' && c != '?') continue;
        for (const char* w : kWords) {
            const size_t wl = std::strlen(w);
            if (p + 1 + wl + 1 > len) continue; // need the lookahead char too
            if (!ciAt(s, p + 1, w)) continue;
            const char after = s[p + 1 + wl];
            // [!\sA-Z] with the /i flag also folds a-z.
            if (after == '!' || isWs(after) || isAsciiLetter(after))
                return s.substr(0, p + 1); // capture includes the punctuation
        }
    }
    return std::nullopt;
}

struct UntaggedThinking {
    std::string thinking;
    std::string content;
};

std::optional<UntaggedThinking> extractUntaggedThinking(
    const std::string& accumulated) {
    if (accumulated.empty() || !matchesReasoningPrefix(accumulated))
        return std::nullopt;

    // Case 1: double newline separation.
    if (auto blank = findBlankLineStart(accumulated)) {
        std::string thinking = trimAscii(accumulated.substr(0, *blank));
        std::string content = trimAscii(accumulated.substr(*blank));
        if (!thinking.empty() && !content.empty())
            return UntaggedThinking{std::move(thinking), std::move(content)};
    }

    // Case 2: sentence transition to greeting / response.
    if (auto m = matchSentenceTransition(accumulated)) {
        if (m->size() < accumulated.size()) {
            std::string thinking = trimAscii(*m);
            std::string content = trimAscii(accumulated.substr(m->size()));
            if (!thinking.empty() && !content.empty())
                return UntaggedThinking{std::move(thinking), std::move(content)};
        }
    }
    return std::nullopt;
}

// ── stripThink passes ─────────────────────────────────────────────────────

// <think(?:ing)?\s+[^>]*>  ->  "<think>"   (or the closing variant)
std::string normalizeThinkAttrs(const std::string& in, bool closing) {
    const char* base = closing ? "</think" : "<think";
    const char* repl = closing ? "</think>" : "<think>";
    const size_t baseLen = std::strlen(base);
    std::string s = in;
    size_t p = 0;
    while (true) {
        p = ciFind(s, p, base);
        if (p == std::string::npos) break;
        size_t q = p + baseLen;
        if (ciAt(s, q, "ing")) q += 3;
        if (q < s.size() && isWs(s[q])) { // \s+ (first char suffices)
            size_t g = s.find('>', q);    // [^>]* then '>'
            if (g != std::string::npos) {
                s.replace(p, g + 1 - p, repl);
                p += std::strlen(repl);
                continue;
            }
        }
        ++p;
    }
    return s;
}

// <think(?:ing)?>[\s\S]*?<\/think(?:ing)?>\s*  (global, multi-pass fixpoint)
std::string stripClosedThinkBlocks(const std::string& in) {
    std::string s = in;
    bool changed = true;
    while (changed) {
        changed = false;
        size_t p = 0;
        while (p < s.size()) {
            size_t openLen = 0;
            if (ciAt(s, p, "<think>")) openLen = 7;
            else if (ciAt(s, p, "<thinking>")) openLen = 10;
            if (openLen == 0) { ++p; continue; }
            TagPos close = ciFindCloseTag(s, p + openLen);
            if (!close.found()) { ++p; continue; }
            size_t end = close.pos + close.len;
            while (end < s.size() && isWs(s[end])) ++end; // \s*
            s.erase(p, end - p);
            changed = true;
            // Rescan from p: a nested opener may now sit there.
        }
    }
    return s;
}

// <think(?:ing)?>[\s\S]*$  (dangling opener: strip to end of string)
void stripDanglingOpenThink(std::string& s) {
    TagPos t = ciFindOpenTag(s, 0);
    if (t.found()) s.erase(t.pos);
}

// <\/?think(?:ing)?[^>]*>\s*  (orphan opening/closing tags)
std::string stripOrphanThinkTags(const std::string& in) {
    std::string s = in;
    size_t p = 0;
    while (p < s.size()) {
        if (s[p] != '<') { ++p; continue; }
        size_t q = p + 1;
        if (q < s.size() && s[q] == '/') ++q;
        if (!ciAt(s, q, "think")) { ++p; continue; }
        q += 5;
        if (ciAt(s, q, "ing")) q += 3;
        size_t g = s.find('>', q);
        if (g == std::string::npos) { ++p; continue; }
        size_t end = g + 1;
        while (end < s.size() && isWs(s[end])) ++end; // \s*
        s.erase(p, end - p);
        // Keep p: the tail shifted into it.
    }
    return s;
}

// ^<prefix>.*?(?=\n\n#|\n\n\*\*([A-Z])?|\Z) — lazy prefix echo stripper.
// `boldRequiresLetter` distinguishes the Qwen pattern (bare "\n\n**") from
// the prompt-echo patterns ("\n\n**" must be followed by a letter).
std::string stripEchoPrefix(const std::string& in, const char* prefix,
                            bool boldRequiresLetter) {
    const size_t plen = std::strlen(prefix);
    if (!ciAt(in, 0, prefix)) return in;
    const size_t len = in.size();
    for (size_t i = plen;; ++i) {
        if (i == len) return std::string(); // \Z: strip everything
        if (i + 3 <= len && in.compare(i, 3, "\n\n#") == 0) return in.substr(i);
        if (i + 4 <= len && in.compare(i, 4, "\n\n**") == 0) {
            if (!boldRequiresLetter) return in.substr(i);
            if (i + 4 < len && isAsciiLetter(in[i + 4])) return in.substr(i);
        }
    }
}

std::string joinWith(const std::vector<std::string>& parts, const char* sep) {
    std::string out;
    for (size_t i = 0; i < parts.size(); ++i) {
        if (i) out += sep;
        out += parts[i];
    }
    return out;
}

std::string stripReasoningProse(const std::string& text) {
    const std::string trimmed = trimAscii(text);
    if (trimmed.empty()) return text;
    std::vector<std::string> paragraphs = splitOnBlankLines(trimmed);
    if (paragraphs.size() <= 1) return text;
    size_t lastReasoningIdx = std::string::npos;
    for (size_t i = 0; i < paragraphs.size(); ++i) {
        if (matchesReasoningPrefix(paragraphs[i])) lastReasoningIdx = i;
    }
    if (lastReasoningIdx == std::string::npos) return text;
    std::vector<std::string> keep(paragraphs.begin() + lastReasoningIdx + 1,
                                  paragraphs.end());
    if (keep.empty()) return trimAscii(paragraphs.back());
    return trimAscii(joinWith(keep, "\n\n"));
}

} // namespace

ParsedStreamContent parseStreamContent(const std::string& accumulated) {
    size_t startIdx = std::string::npos;
    std::string matchedStartTag;
    for (const char* tag : {"<think>", "<thinking>"}) {
        const size_t idx = accumulated.find(tag);
        if (idx != std::string::npos &&
            (startIdx == std::string::npos || idx < startIdx)) {
            startIdx = idx;
            matchedStartTag = tag;
        }
    }

    if (startIdx != std::string::npos) {
        const std::string expectedEndTag =
            matchedStartTag == "<think>" ? "</think>" : "</thinking>";
        const size_t afterOpen = startIdx + matchedStartTag.size();
        const size_t endIdx = accumulated.find(expectedEndTag, afterOpen);

        ParsedStreamContent result;
        if (endIdx == std::string::npos) {
            // Run the post-processor on the user-visible prefix so any
            // prompt-echo / Qwen prefix leaked before the first think tag
            // is also stripped.
            result.content = stripThink(accumulated.substr(0, startIdx));
            result.thinking = accumulated.substr(afterOpen);
            result.isStreamingThinking = true;
            return result;
        }

        result.thinking = accumulated.substr(afterOpen, endIdx - afterOpen);
        const std::string beforeThinking = accumulated.substr(0, startIdx);
        const std::string afterThinking =
            accumulated.substr(endIdx + expectedEndTag.size());
        // Run the post-processor on the full user-visible portion so any
        // *second* sequential think block is cleaned up too.
        result.content = stripThink(beforeThinking + afterThinking);
        result.isStreamingThinking = false;
        return result;
    }

    if (auto untagged = extractUntaggedThinking(accumulated)) {
        ParsedStreamContent result;
        result.content = stripThink(untagged->content);
        result.thinking = std::move(untagged->thinking);
        result.isStreamingThinking = false;
        return result;
    }

    ParsedStreamContent result;
    result.content = stripThink(accumulated);
    result.thinking = std::nullopt;
    result.isStreamingThinking = false;
    return result;
}

std::string stripThink(const std::string& text, const StripThinkOptions& options) {
    if (text.empty()) return std::string();
    const bool prose = options.prose.value_or(false);
    const bool promptEcho = options.promptEcho.value_or(true);

    std::string out = text;
    // Normalize attributes so the closed/open passes can catch them.
    out = normalizeThinkAttrs(out, false);
    out = normalizeThinkAttrs(out, true);
    // Multi-pass for nested blocks.
    out = stripClosedThinkBlocks(out);
    stripDanglingOpenThink(out);
    out = stripOrphanThinkTags(out);
    if (promptEcho) {
        out = stripEchoPrefix(out, "Thinking Process:", false);
        out = stripEchoPrefix(out, "The user asks:", true);
        out = stripEchoPrefix(out, "We need to", true);
    }
    if (prose) out = stripReasoningProse(out);
    return trimAscii(out);
}

} // namespace slime::agent
