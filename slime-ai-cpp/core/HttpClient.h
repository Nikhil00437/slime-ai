// WinHTTP-based fetch() replacement. Provides blocking requests plus a
// streaming mode (SSE / NDJSON / chunked) with cooperative cancellation,
// which is what every network module in the TS codebase ultimately needs.
#pragma once

#include <atomic>
#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <optional>
#include <string>
#include <vector>

namespace slime::net {

struct HttpRequest {
    std::string method = "GET";
    std::string url;
    std::map<std::string, std::string> headers;
    std::string body;
    int timeoutMs = 30000;
};

struct HttpResponse {
    int status = 0;
    std::map<std::string, std::string> headers;
    std::string body;
    std::string error; // non-empty on transport failure
    bool ok() const { return error.empty() && status >= 200 && status < 300; }
};

struct UrlParts {
    std::string scheme;
    std::string host;
    int port = 0;
    std::string path; // includes query
    bool valid = false;
    bool isHttps = false;
};

UrlParts parseUrl(const std::string& url);
// Percent-encodes a query component (encodeURIComponent equivalent).
std::string urlEncode(const std::string& value);
std::string urlDecode(const std::string& value);

using CancelFlag = std::shared_ptr<std::atomic_bool>;

// Blocking fetch. Honours timeoutMs; returns response even on HTTP error
// statuses (mirrors fetch semantics where you check res.ok).
HttpResponse httpFetch(const HttpRequest& request);

// Streaming fetch: invokes onChunk for each raw byte-buffer received from the
// socket. Returns the final response (status/headers/error; body empty).
// Cancellation flips cancel=true from any thread; the request aborts promptly.
HttpResponse httpStream(
    const HttpRequest& request,
    const std::function<void(const char* data, size_t len)>& onChunk,
    CancelFlag cancel = nullptr);

// URL-safe content-type / charset helpers used by scrapers.
std::optional<std::string> headerValue(
    const std::map<std::string, std::string>& headers,
    const std::string& nameLower);

} // namespace slime::net
