// Base64, SHA-256, and FNV-1a helpers backing cache keys, digests, and the
// ddg/ssrf modules. TS mapping: btoa/atob, crypto.subtle.digest, TextEncoder.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace slime::crypto {

std::string base64Encode(const std::string& input);
// Decodes base64 (standard and URL-safe alphabets, with or without padding).
// Returns empty string on invalid input.
std::string base64Decode(const std::string& input);

std::string sha256Hex(const std::string& input);
std::string sha1Hex(const std::string& input);
uint64_t fnv1a64(const std::string& input);

} // namespace slime::crypto
