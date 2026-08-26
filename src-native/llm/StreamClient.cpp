#include "StreamClient.h"
#include "../utils/Logger.h"
#include "../utils/StringUtils.h"
#include <sstream>

namespace SlimeAI::LLM {

StreamClient::StreamClient() = default;

StreamClient::~StreamClient() {
    cancel();
}

void StreamClient::cancel() {
    m_cancelled = true;
    if (m_hRequest) {
        WinHttpCloseHandle(m_hRequest);
        m_hRequest = nullptr;
    }
    if (m_hConnect) {
        WinHttpCloseHandle(m_hConnect);
        m_hConnect = nullptr;
    }
    if (m_hSession) {
        WinHttpCloseHandle(m_hSession);
        m_hSession = nullptr;
    }
}

static bool parseUrl(const std::string& url, bool& isHttps, std::wstring& host, INTERNET_PORT& port, std::wstring& path) {
    std::wstring urlW = Utils::StringUtils::toWide(url);
    URL_COMPONENTS urlComp = { 0 };
    urlComp.dwStructSize = sizeof(urlComp);
    urlComp.dwHostNameLength = static_cast<DWORD>(-1);
    urlComp.dwUrlPathLength = static_cast<DWORD>(-1);
    urlComp.dwExtraInfoLength = static_cast<DWORD>(-1);

    if (!WinHttpCrackUrl(urlW.c_str(), static_cast<DWORD>(urlW.length()), 0, &urlComp)) {
        return false;
    }

    isHttps = (urlComp.nScheme == INTERNET_SCHEME_HTTPS);
    host = std::wstring(urlComp.lpszHostName, urlComp.dwHostNameLength);
    port = urlComp.nPort;

    std::wstring p(urlComp.lpszUrlPath, urlComp.dwUrlPathLength);
    if (urlComp.dwExtraInfoLength > 0) {
        p.append(urlComp.lpszExtraInfo, urlComp.dwExtraInfoLength);
    }
    if (p.empty()) p = L"/";
    path = p;

    return true;
}

bool StreamClient::executeStream(
    const StreamOptions& options,
    std::function<void(const char* data, size_t len)> onChunk,
    std::function<void(int statusCode, const std::string& statusText)> onHeader,
    std::atomic<bool>* cancelToken
) {
    m_cancelled = false;

    bool isHttps = false;
    std::wstring host;
    INTERNET_PORT port = 80;
    std::wstring path;

    if (!parseUrl(options.url, isHttps, host, port, path)) {
        SLIME_LOGF_ERROR("StreamClient", "Failed to parse URL: {}", options.url);
        return false;
    }

    m_hSession = WinHttpOpen(
        L"SlimeAI-StreamClient/1.0",
        WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
        WINHTTP_NO_PROXY_NAME,
        WINHTTP_NO_PROXY_BYPASS,
        0
    );
    if (!m_hSession) {
        SLIME_LOG_ERROR("StreamClient", "WinHttpOpen failed.");
        return false;
    }

    WinHttpSetTimeouts(m_hSession,
                       options.connectTimeoutMs,
                       options.connectTimeoutMs,
                       options.sendTimeoutMs,
                       options.receiveTimeoutMs);

    m_hConnect = WinHttpConnect(m_hSession, host.c_str(), port, 0);
    if (!m_hConnect) {
        SLIME_LOGF_ERROR("StreamClient", "WinHttpConnect failed to host {}", options.url);
        cancel();
        return false;
    }

    DWORD flags = isHttps ? WINHTTP_FLAG_SECURE : 0;
    std::wstring methodW = Utils::StringUtils::toWide(options.method);

    m_hRequest = WinHttpOpenRequest(
        m_hConnect,
        methodW.c_str(),
        path.c_str(),
        NULL,
        WINHTTP_NO_REFERER,
        WINHTTP_DEFAULT_ACCEPT_TYPES,
        flags
    );
    if (!m_hRequest) {
        SLIME_LOG_ERROR("StreamClient", "WinHttpOpenRequest failed.");
        cancel();
        return false;
    }

    WinHttpSetTimeouts(m_hRequest,
                       options.connectTimeoutMs,
                       options.connectTimeoutMs,
                       options.sendTimeoutMs,
                       options.receiveTimeoutMs);

    // Add request headers
    std::wostringstream headersStream;
    for (const auto& [name, val] : options.headers) {
        headersStream << Utils::StringUtils::toWide(name) << L": " << Utils::StringUtils::toWide(val) << L"\r\n";
    }
    std::wstring headerStr = headersStream.str();

    BOOL bResults = WinHttpSendRequest(
        m_hRequest,
        headerStr.empty() ? WINHTTP_NO_ADDITIONAL_HEADERS : headerStr.c_str(),
        static_cast<DWORD>(headerStr.length()),
        options.body.empty() ? WINHTTP_NO_REQUEST_DATA : const_cast<char*>(options.body.data()),
        static_cast<DWORD>(options.body.size()),
        static_cast<DWORD>(options.body.size()),
        0
    );

    if (!bResults) {
        DWORD err = GetLastError();
        SLIME_LOGF_ERROR("StreamClient", "WinHttpSendRequest failed with error: {}", err);
        cancel();
        return false;
    }

    bResults = WinHttpReceiveResponse(m_hRequest, NULL);
    if (!bResults) {
        DWORD err = GetLastError();
        SLIME_LOGF_ERROR("StreamClient", "WinHttpReceiveResponse failed with error: {}", err);
        cancel();
        return false;
    }

    DWORD statusCode = 0;
    DWORD dwSize = sizeof(statusCode);
    WinHttpQueryHeaders(m_hRequest, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                        WINHTTP_HEADER_NAME_BY_INDEX, &statusCode, &dwSize, WINHTTP_NO_HEADER_INDEX);

    if (onHeader) {
        onHeader(static_cast<int>(statusCode), "");
    }

    if (statusCode >= 400) {
        // Read error payload
        std::string errPayload;
        DWORD dwSizeAvail = 0;
        while (WinHttpQueryDataAvailable(m_hRequest, &dwSizeAvail) && dwSizeAvail > 0) {
            std::vector<char> buffer(dwSizeAvail);
            DWORD dwDownloaded = 0;
            if (WinHttpReadData(m_hRequest, buffer.data(), dwSizeAvail, &dwDownloaded) && dwDownloaded > 0) {
                errPayload.append(buffer.data(), dwDownloaded);
            }
        }
        SLIME_LOGF_ERROR("StreamClient", "HTTP request failed with status {}: {}", statusCode, errPayload);
        cancel();
        return false;
    }

    // Stream reading loop
    std::vector<char> buffer(8192);
    DWORD dwSizeAvail = 0;
    while (!m_cancelled && (!cancelToken || !cancelToken->load())) {
        dwSizeAvail = 0;
        if (!WinHttpQueryDataAvailable(m_hRequest, &dwSizeAvail)) {
            break;
        }
        if (dwSizeAvail == 0) {
            break; // EOF
        }

        DWORD toRead = (std::min)(dwSizeAvail, static_cast<DWORD>(buffer.size()));
        DWORD dwDownloaded = 0;
        if (WinHttpReadData(m_hRequest, buffer.data(), toRead, &dwDownloaded)) {
            if (dwDownloaded > 0 && onChunk) {
                onChunk(buffer.data(), static_cast<size_t>(dwDownloaded));
            }
        } else {
            break;
        }
    }

    cancel();
    return true;
}

} // namespace SlimeAI::LLM
