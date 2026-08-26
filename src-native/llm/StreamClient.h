#pragma once

#include <string>
#include <vector>
#include <functional>
#include <atomic>
#include <memory>
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <winhttp.h>

namespace SlimeAI::LLM {

struct StreamOptions {
    std::string method{"POST"};
    std::string url;
    std::string body;
    std::vector<std::pair<std::string, std::string>> headers;
    int connectTimeoutMs{10000};
    int sendTimeoutMs{15000};
    int receiveTimeoutMs{30000};
};

class StreamClient {
public:
    StreamClient();
    ~StreamClient();

    bool executeStream(
        const StreamOptions& options,
        std::function<void(const char* data, size_t len)> onChunk,
        std::function<void(int statusCode, const std::string& statusText)> onHeader = nullptr,
        std::atomic<bool>* cancelToken = nullptr
    );

    void cancel();

private:
    HINTERNET m_hSession{nullptr};
    HINTERNET m_hConnect{nullptr};
    HINTERNET m_hRequest{nullptr};
    std::atomic<bool> m_cancelled{false};
};

} // namespace SlimeAI::LLM
