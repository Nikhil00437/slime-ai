#include "CryptoUtils.h"

#include <algorithm>
#include <cstring>

#include <windows.h>
#include <bcrypt.h>

#pragma comment(lib, "bcrypt.lib")

namespace slime::crypto {

namespace {
std::string toHex(const uint8_t* data, size_t len) {
    static const char* digits = "0123456789abcdef";
    std::string out(len * 2, '0');
    for (size_t i = 0; i < len; ++i) {
        out[i * 2] = digits[data[i] >> 4];
        out[i * 2 + 1] = digits[data[i] & 0xF];
    }
    return out;
}

std::string windowsHash(const wchar_t* algId, const std::string& input) {
    BCRYPT_ALG_HANDLE alg = nullptr;
    BCRYPT_HASH_HANDLE hash = nullptr;
    std::string result;
    NTSTATUS st = BCryptOpenAlgorithmProvider(&alg, algId, nullptr, 0);
    if (st != 0) return result;
    DWORD hashLen = 0, cbData = 0;
    BCryptGetProperty(alg, BCRYPT_HASH_LENGTH, (PUCHAR)&hashLen,
                      sizeof(hashLen), &cbData, 0);
    std::vector<uint8_t> buf(hashLen);
    if (BCryptCreateHash(alg, &hash, nullptr, 0, nullptr, 0, 0) == 0) {
        BCryptHashData(hash, (PUCHAR)input.data(), (ULONG)input.size(), 0);
        BCryptFinishHash(hash, buf.data(), hashLen, 0);
        result = toHex(buf.data(), buf.size());
        BCryptDestroyHash(hash);
    }
    BCryptCloseAlgorithmProvider(alg, 0);
    return result;
}
} // namespace

std::string base64Encode(const std::string& input) {
    static const char* table =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string out;
    out.reserve(((input.size() + 2) / 3) * 4);
    size_t i = 0;
    while (i + 2 < input.size()) {
        uint32_t v = (uint8_t)input[i] << 16 | (uint8_t)input[i + 1] << 8 |
                     (uint8_t)input[i + 2];
        out += table[(v >> 18) & 63];
        out += table[(v >> 12) & 63];
        out += table[(v >> 6) & 63];
        out += table[v & 63];
        i += 3;
    }
    if (i + 1 == input.size()) {
        uint32_t v = (uint8_t)input[i] << 16;
        out += table[(v >> 18) & 63];
        out += table[(v >> 12) & 63];
        out += '=';
        out += '=';
    } else if (i + 2 == input.size()) {
        uint32_t v = (uint8_t)input[i] << 16 | (uint8_t)input[i + 1] << 8;
        out += table[(v >> 18) & 63];
        out += table[(v >> 12) & 63];
        out += table[(v >> 6) & 63];
        out += '=';
    }
    return out;
}

std::string base64Decode(const std::string& input) {
    auto val = [](char c) -> int {
        if (c >= 'A' && c <= 'Z') return c - 'A';
        if (c >= 'a' && c <= 'z') return c - 'a' + 26;
        if (c >= '0' && c <= '9') return c - '0' + 52;
        if (c == '+' || c == '-') return 62;
        if (c == '/' || c == '_') return 63;
        return -1;
    };
    std::string out;
    int buf = 0, bits = 0;
    for (char c : input) {
        if (c == '=' || c == '\n' || c == '\r') continue;
        int v = val(c);
        if (v < 0) return std::string();
        buf = (buf << 6) | v;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out.push_back((char)((buf >> bits) & 0xFF));
        }
    }
    return out;
}

std::string sha256Hex(const std::string& input) {
    return windowsHash(BCRYPT_SHA256_ALGORITHM, input);
}

std::string sha1Hex(const std::string& input) {
    return windowsHash(BCRYPT_SHA1_ALGORITHM, input);
}

uint64_t fnv1a64(const std::string& input) {
    uint64_t hash = 14695981039346656037ULL;
    for (unsigned char c : input) {
        hash ^= c;
        hash *= 1099511628211ULL;
    }
    return hash;
}

} // namespace slime::crypto
