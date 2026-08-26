#pragma once

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <wrl.h>
#include <WebView2.h>
#include <string>
#include <functional>
#include <filesystem>

namespace SlimeAI::App {

class WebViewHost {
public:
    using MessageCallback = std::function<void(const std::string& rawJson)>;
    using ReadyCallback = std::function<void()>;

    explicit WebViewHost(HWND parentHwnd, std::filesystem::path userDataDir);
    ~WebViewHost();

    bool initialize(ReadyCallback onReady = nullptr);
    void resize(int width, int height);
    void navigate(const std::wstring& url);
    void postWebMessageAsJson(const std::string& json);

    void setMessageCallback(MessageCallback cb) { m_messageCb = std::move(cb); }
    bool isInitialized() const { return m_initialized; }

    HWND getParentHwnd() const { return m_parentHwnd; }

private:
    HWND m_parentHwnd{nullptr};
    std::filesystem::path m_userDataDir;
    bool m_initialized{false};

    Microsoft::WRL::ComPtr<ICoreWebView2Environment> m_env;
    Microsoft::WRL::ComPtr<ICoreWebView2Controller> m_controller;
    Microsoft::WRL::ComPtr<ICoreWebView2> m_webview;

    MessageCallback m_messageCb;
    ReadyCallback m_readyCb;
};

} // namespace SlimeAI::App
