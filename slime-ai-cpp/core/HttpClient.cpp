#include "HttpClient.h"

#include <algorithm>

#include <windows.h>
#include <winhttp.h>

#include "Logger.h"
#include "StringUtils.h"

#pragma comment(lib, "winhttp.lib")

namespace slime::net {

namespace {

struct SessionGuard {
    HINTERNET session = nullptr;
    ~SessionGuard() {
        if (session) WinHttpCloseHandle(session);
    }
};

HINTERNET openSession() {
    static SessionGuard guard;
    if (!guard.session) {
        guard.session = WinHttpOpen(
            L"Slime-AI/2.0", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
            WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
    }
    return guard.session;
}

struct CaseInsensitiveLess {
    bool operator()(const std::string& a, const std::string& b) const {
        return util::toLower(a) < util::toLower(b);
    }
};

} // namespace

UrlParts parseUrl(const std::string& url) {
    UrlParts out;
    std::string rest;
    if (util::startsWith(util::toLower(url), "https://")) {
        out.scheme = "https";
        out.isHttps = true;
        out.port = 443;
        rest = url.substr(8);
    } else if (util::startsWith(util::toLower(url), "http://")) {
        out.scheme = "http";
        out.port = 80;
        rest = url.substr(7);
    } else {
        return out;
    }
    size_t slash = rest.find('/');
    std::string hostPort = slash == std::string::npos ? rest : rest.substr(0, slash);
    out.path = slash == std::string::npos ? "/" : rest.substr(slash);
    size_t colon = hostPort.rfind(':');
    if (colon != std::string::npos) {
        out.host = hostPort.substr(0, colon);
        out.port = atoi(hostPort.c_str() + colon + 1);
    } else {
        out.host = hostPort;
    }
    out.valid = !out.host.empty();
    return out;
}

std::string urlEncode(const std::string& value) {
    static const char* hex = "0123456789ABCDEF";
    std::string out;
    for (unsigned char c : value) {
        if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
            (c >= '0' && c <= '9') || c == '-' || c == '_' || c == '.' ||
            c == '~') {
            out.push_back((char)c);
        } else {
            out.push_back('%');
            out.push_back(hex[c >> 4]);
            out.push_back(hex[c & 15]);
        }
    }
    return out;
}

std::string urlDecode(const std::string& value) {
    std::string out;
    for (size_t i = 0; i < value.size(); ++i) {
        if (value[i] == '%' && i + 2 < value.size()) {
            auto hexv = [](char c) -> int {
                if (c >= '0' && c <= '9') return c - '0';
                if (c >= 'a' && c <= 'f') return c - 'a' + 10;
                if (c >= 'A' && c <= 'F') return c - 'A' + 10;
                return -1;
            };
            int h = hexv(value[i + 1]), l = hexv(value[i + 2]);
            if (h >= 0 && l >= 0) {
                out.push_back((char)((h << 4) | l));
                i += 2;
                continue;
            }
        }
        if (value[i] == '+')
            out.push_back(' ');
        else
            out.push_back(value[i]);
    }
    return out;
}

std::optional<std::string> headerValue(
    const std::map<std::string, std::string>& headers,
    const std::string& nameLower) {
    for (const auto& [k, v] : headers)
        if (util::toLower(k) == util::toLower(nameLower)) return v;
    return std::nullopt;
}

namespace {

// Shared plumbing for both blocking and streaming requests.
struct RequestContext {
    HINTERNET connect = nullptr;
    HINTERNET hrequest = nullptr;
    ~RequestContext() {
        if (hrequest) WinHttpCloseHandle(hrequest);
        if (connect) WinHttpCloseHandle(connect);
    }
};

bool prepareRequest(const HttpRequest& req, const UrlParts& parts,
                    RequestContext& ctx, std::string& error) {
    HINTERNET session = openSession();
    if (!session) {
        error = "winhttp session failed";
        return false;
    }
    ctx.connect = WinHttpConnect(session, util::toWide(parts.host).c_str(),
                                 (INTERNET_PORT)parts.port, 0);
    if (!ctx.connect) {
        error = "connect failed to " + parts.host;
        return false;
    }
    std::wstring wverb = util::toWide(req.method.empty() ? "GET" : req.method);
    ctx.hrequest = WinHttpOpenRequest(
        ctx.connect, wverb.c_str(), util::toWide(parts.path).c_str(), nullptr,
        WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES,
        parts.isHttps ? WINHTTP_FLAG_SECURE : 0);
    if (!ctx.hrequest) {
        error = "open request failed";
        return false;
    }
    if (!req.headers.empty()) {
        std::wstring combined;
        for (const auto& [k, v] : req.headers) {
            if (!combined.empty()) combined += L"\r\n";
            combined += util::toWide(k) + L": " + util::toWide(v);
        }
        combined += L"\r\n";
        WinHttpAddRequestHeaders(ctx.hrequest, combined.c_str(), (DWORD)-1,
                                 WINHTTP_ADDREQ_FLAG_ADD);
    }
    DWORD timeout = req.timeoutMs <= 0 ? 30000 : (DWORD)req.timeoutMs;
    WinHttpSetTimeouts(ctx.hrequest, timeout, timeout, timeout, timeout);
    return true;
}

void collectHeaders(HINTERNET hrequest, HttpResponse& res) {
    DWORD size = 0;
    WinHttpQueryHeaders(hrequest, WINHTTP_QUERY_RAW_HEADERS_CRLF, WINHTTP_HEADER_NAME_BY_INDEX,
                        WINHTTP_NO_OUTPUT_BUFFER, &size, WINHTTP_NO_HEADER_INDEX);
    if (size == 0) return;
    std::wstring buf(size / sizeof(wchar_t), L'\0');
    if (!WinHttpQueryHeaders(hrequest, WINHTTP_QUERY_RAW_HEADERS_CRLF,
                             WINHTTP_HEADER_NAME_BY_INDEX, buf.data(), &size,
                             WINHTTP_NO_HEADER_INDEX))
        return;
    for (auto& line : util::split(util::toUtf8(buf), '\n')) {
        std::string trimmed = util::trimEnd(line);
        if (trimmed.empty() || util::startsWith(util::toLower(trimmed), "http/"))
            continue;
        size_t colon = trimmed.find(':');
        if (colon == std::string::npos) continue;
        res.headers[util::trim(trimmed.substr(0, colon))] =
            util::trim(trimmed.substr(colon + 1));
    }
}

HttpResponse runRequest(const HttpRequest& req,
                        const std::function<bool(const char*, size_t)>& sink,
                        CancelFlag cancel) {
    HttpResponse res;
    UrlParts parts = parseUrl(req.url);
    if (!parts.valid) {
        res.error = "invalid url: " + req.url;
        return res;
    }
    RequestContext ctx;
    if (!prepareRequest(req, parts, ctx, res.error)) return res;

    const void* bodyPtr = req.body.empty() ? WINHTTP_NO_REQUEST_DATA
                                           : (const void*)req.body.data();
    DWORD bodyLen = (DWORD)req.body.size();
    if (!WinHttpSendRequest(ctx.hrequest, WINHTTP_NO_ADDITIONAL_HEADERS, 0,
                            (LPVOID)bodyPtr, bodyLen, bodyLen, 0)) {
        res.error = "send failed (" + std::to_string(GetLastError()) + ")";
        return res;
    }
    if (!WinHttpReceiveResponse(ctx.hrequest, nullptr)) {
        res.error = cancel && cancel->load() ? "cancelled"
                                             : "receive failed (" +
                                                   std::to_string(GetLastError()) + ")";
        return res;
    }

    DWORD status = 0, size = sizeof(status);
    WinHttpQueryHeaders(ctx.hrequest,
                        WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                        WINHTTP_HEADER_NAME_BY_INDEX, &status, &size,
                        WINHTTP_NO_HEADER_INDEX);
    res.status = (int)status;
    collectHeaders(ctx.hrequest, res);

    // Inactivity watchdog: any progress resets it; total cap = timeout.
    DWORD lastTick = GetTickCount();
    const DWORD watchdogMs = 10000;

    for (;;) {
        if (cancel && cancel->load()) {
            res.error = "cancelled";
            return res;
        }
        DWORD avail = 0;
        if (!WinHttpQueryDataAvailable(ctx.hrequest, &avail)) {
            res.error = cancel && cancel->load()
                            ? "cancelled"
                            : "query data failed (" +
                                  std::to_string(GetLastError()) + ")";
            return res;
        }
        if (avail == 0) break; // end of response
        std::vector<char> chunk(avail);
        DWORD read = 0;
        if (!WinHttpReadData(ctx.hrequest, chunk.data(), avail, &read)) {
            res.error = "read failed (" + std::to_string(GetLastError()) + ")";
            return res;
        }
        if (read == 0) break;
        DWORD now = GetTickCount();
        if (now - lastTick > watchdogMs) {
            res.error = "inactivity timeout";
            return res;
        }
        lastTick = now;
        if (sink && !sink(chunk.data(), (size_t)read)) {
            res.error = "cancelled";
            return res;
        }
    }
    return res;
}

} // namespace

HttpResponse httpFetch(const HttpRequest& request) {
    std::string body;
    HttpResponse res = runRequest(
        request,
        [&](const char* data, size_t len) {
            body.append(data, len);
            return true;
        },
        nullptr);
    res.body = std::move(body);
    return res;
}

HttpResponse httpStream(
    const HttpRequest& request,
    const std::function<void(const char* data, size_t len)>& onChunk,
    CancelFlag cancel) {
    return runRequest(
        request,
        [&](const char* data, size_t len) {
            if (onChunk) onChunk(data, len);
            return true;
        },
        cancel);
}

} // namespace slime::net
