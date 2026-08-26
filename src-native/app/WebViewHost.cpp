#include "WebViewHost.h"
#include "../bridge/JsBridgeScript.h"
#include "../utils/Logger.h"
#include "../utils/StringUtils.h"
#include <wrl/event.h>
#include <WebView2EnvironmentOptions.h>

using namespace Microsoft::WRL;

namespace SlimeAI::App {

WebViewHost::WebViewHost(HWND parentHwnd, std::filesystem::path userDataDir)
    : m_parentHwnd(parentHwnd), m_userDataDir(std::move(userDataDir)) {
}

WebViewHost::~WebViewHost() {
    if (m_controller) {
        m_controller->Close();
        m_controller = nullptr;
    }
    m_webview = nullptr;
    m_env = nullptr;
}

bool WebViewHost::initialize(ReadyCallback onReady) {
    m_readyCb = std::move(onReady);

    std::wstring userDataDirW = m_userDataDir.wstring();

    HRESULT hr = CreateCoreWebView2EnvironmentWithOptions(
        nullptr,
        userDataDirW.c_str(),
        nullptr,
        Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
            [this](HRESULT result, ICoreWebView2Environment* env) -> HRESULT {
                if (FAILED(result) || !env) {
                    SLIME_LOGF_ERROR("WebViewHost", "CreateCoreWebView2Environment failed with hr=0x{:08X}", static_cast<unsigned int>(result));
                    return result;
                }
                m_env = env;

                m_env->CreateCoreWebView2Controller(
                    m_parentHwnd,
                    Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
                        [this](HRESULT res, ICoreWebView2Controller* controller) -> HRESULT {
                            if (FAILED(res) || !controller) {
                                SLIME_LOGF_ERROR("WebViewHost", "CreateCoreWebView2Controller failed with hr=0x{:08X}", static_cast<unsigned int>(res));
                                return res;
                            }
                            m_controller = controller;
                            m_controller->get_CoreWebView2(&m_webview);

                            // Setup bounds
                            RECT bounds;
                            GetClientRect(m_parentHwnd, &bounds);
                            m_controller->put_Bounds(bounds);
                            m_controller->put_IsVisible(TRUE);

                            // Set default background color #0f1117
                            COREWEBVIEW2_COLOR darkColor = { 255, 15, 17, 23 };
                            ComPtr<ICoreWebView2Controller2> controller2;
                            if (SUCCEEDED(m_controller.As(&controller2))) {
                                controller2->put_DefaultBackgroundColor(darkColor);
                            }

                            // Inject JS bridge polyfill
                            std::wstring polyfillW = Utils::StringUtils::toWide(std::string(Bridge::JS_BRIDGE_POLYFILL));
                            m_webview->AddScriptToExecuteOnDocumentCreated(
                                polyfillW.c_str(),
                                Callback<ICoreWebView2AddScriptToExecuteOnDocumentCreatedCompletedHandler>(
                                    [](HRESULT, LPCWSTR) -> HRESULT { return S_OK; }
                                ).Get()
                            );

                            // Register WebMessageReceived handler
                            EventRegistrationToken token;
                            m_webview->add_WebMessageReceived(
                                Callback<ICoreWebView2WebMessageReceivedEventHandler>(
                                    [this](ICoreWebView2*, ICoreWebView2WebMessageReceivedEventArgs* args) -> HRESULT {
                                        LPWSTR rawJson = nullptr;
                                        if (SUCCEEDED(args->get_WebMessageAsJson(&rawJson)) && rawJson) {
                                            std::string msg = Utils::StringUtils::toUtf8(rawJson);
                                            CoTaskMemFree(rawJson);
                                            if (m_messageCb) {
                                                m_messageCb(msg);
                                            }
                                        }
                                        return S_OK;
                                    }
                                ).Get(),
                                &token
                            );

                            m_initialized = true;
                            SLIME_LOG_INFO("WebViewHost", "WebView2 initialized successfully.");

                            if (m_readyCb) {
                                m_readyCb();
                            }

                            return S_OK;
                        }
                    ).Get()
                );
                return S_OK;
            }
        ).Get()
    );

    return SUCCEEDED(hr);
}

void WebViewHost::resize(int width, int height) {
    if (m_controller) {
        RECT bounds = { 0, 0, width, height };
        m_controller->put_Bounds(bounds);
    }
}

void WebViewHost::navigate(const std::wstring& url) {
    if (m_webview) {
        m_webview->Navigate(url.c_str());
    }
}

void WebViewHost::postWebMessageAsJson(const std::string& json) {
    if (m_webview) {
        std::wstring jsonW = Utils::StringUtils::toWide(json);
        m_webview->PostWebMessageAsJson(jsonW.c_str());
    }
}

} // namespace SlimeAI::App
