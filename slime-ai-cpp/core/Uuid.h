// crypto.randomUUID() equivalent plus a few hash helpers.
#pragma once

#include <cstdint>
#include <cstdio>
#include <random>
#include <string>

namespace slime::util {

// RFC 4122 v4 UUID string (lowercase, hyphenated).
inline std::string uuid4() {
    static thread_local std::mt19937_64 rng(std::random_device{}());
    uint64_t a = rng(), b = rng();
    a = (a & 0xFFFFFFFFFFFF0FFFULL) | 0x0000000000004000ULL; // version 4
    b = (b & 0x3FFFFFFFFFFFFFFFULL) | 0x8000000000000000ULL; // variant 10
    char buf[40];
    snprintf(buf, sizeof(buf),
             "%08x-%04x-%04x-%04x-%012llx",
             (uint32_t)(a >> 32), (uint32_t)((a >> 16) & 0xFFFF),
             (uint32_t)(a & 0xFFFF), (uint32_t)(b >> 48),
             (unsigned long long)(b & 0xFFFFFFFFFFFFULL));
    return buf;
}

// Short random id used all over the TS sources (Math.random().toString(36)).
inline std::string randomId(size_t length = 12) {
    static thread_local std::mt19937_64 rng(std::random_device{}());
    static const char chars[] = "abcdefghijklmnopqrstuvwxyz0123456789";
    std::string out(length, 'a');
    for (size_t i = 0; i < length; ++i)
        out[i] = chars[rng() % 36];
    return out;
}

} // namespace slime::util
