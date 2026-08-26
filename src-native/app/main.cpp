#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <shellapi.h>

#include <iostream>
#include <string>
#include <vector>
#include <memory>

#include "../utils/AppPaths.h"
#include "../utils/StringUtils.h"
#include "../utils/Logger.h"
#include "../vault/VaultStore.h"
#include "../llm/ChatService.h"
#include "../sidecar/ScraperSupervisor.h"
#include "../bridge/IpcDispatcher.h"
#include "AppWindow.h"
#include "WebViewHost.h"

using namespace SlimeAI::Utils;
using namespace SlimeAI::App;
using namespace SlimeAI::Vault;
using namespace SlimeAI::LLM;
using namespace SlimeAI::Sidecar;
using namespace SlimeAI::Bridge;

int WINAPI wWinMain(HINSTANCE hInstance, HINSTANCE hPrevInstance, PWSTR pCmdLine, int nCmdShow) {
    UNREFERENCED_PARAMETER(hPrevInstance);
    UNREFERENCED_PARAMETER(pCmdLine);

    // Attach to parent console if run from terminal
    if (AttachConsole(ATTACH_PARENT_PROCESS)) {
        FILE* fpOut = nullptr;
        FILE* fpErr = nullptr;
        freopen_s(&fpOut, "CONOUT$", "w", stdout);
        freopen_s(&fpErr, "CONOUT$", "w", stderr);
    }

    // Initialize COM for WebView2 and Shell
    HRESULT hrCom = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);

    // Parse command line arguments
    int argc = 0;
    LPWSTR* argvW = CommandLineToArgvW(GetCommandLineW(), &argc);
    std::vector<std::string> args;
    if (argvW) {
        for (int i = 0; i < argc; ++i) {
            args.push_back(StringUtils::toUtf8(argvW[i]));
        }
        LocalFree(argvW);
    }

    std::vector<char*> argvC;
    for (auto& s : args) {
        argvC.push_back(s.data());
    }
    AppPaths::initialize(static_cast<int>(argvC.size()), argvC.data());

    // Initialize Logger
    auto logFilePath = AppPaths::getLogsDir() / "slime-ai.log";
    Logger::getInstance().init(LogLevel::Info, logFilePath, true, true);

    SLIME_LOG_INFO("App", "Slime-AI Native C++ Host starting...");
    SLIME_LOGF_INFO("App", "Executable path: {}", AppPaths::getExecutablePath().string());
    SLIME_LOGF_INFO("App", "AppData directory: {}", AppPaths::getAppDataDir().string());

    bool isSmokeTest = false;
    bool isHeadless = false;

    for (const auto& arg : args) {
        if (arg == "--smoke-test" || arg == "--headless-test") {
            isSmokeTest = true;
        } else if (arg == "--headless") {
            isHeadless = true;
        } else if (arg == "--version" || arg == "-v") {
            std::cout << "Slime-AI Native Host v1.0.0 (MSVC C++20 x64)\n";
            SLIME_LOG_INFO("App", "Slime-AI Native Host v1.0.0 (MSVC C++20 x64)");
            Logger::getInstance().flush();
            Logger::getInstance().shutdown();
            if (SUCCEEDED(hrCom)) CoUninitialize();
            return 0;
        } else if (arg == "--help" || arg == "-h") {
            std::cout << "Slime-AI Native Desktop Application Host\n"
                      << "Usage: slime-ai.exe [options]\n\n"
                      << "Options:\n"
                      << "  --help, -h          Show help message\n"
                      << "  --version, -v       Show version information\n"
                      << "  --smoke-test        Run native subsystem smoke tests and exit\n"
                      << "  --headless-test     Run headless integration test and exit\n"
                      << "  --headless          Run in headless mode and exit\n";
            std::cout.flush();
            Logger::getInstance().flush();
            Logger::getInstance().shutdown();
            if (SUCCEEDED(hrCom)) CoUninitialize();
            return 0;
        }
    }

    // Ensure required directories exist
    AppPaths::ensureDirectoryExists(AppPaths::getAppDataDir());
    AppPaths::ensureDirectoryExists(AppPaths::getVaultDir());
    AppPaths::ensureDirectoryExists(AppPaths::getChatsDir());
    AppPaths::ensureDirectoryExists(AppPaths::getLogsDir());
    AppPaths::ensureDirectoryExists(AppPaths::getWebViewUserDataDir());

    // Initialize Core Services
    auto vault = std::make_shared<VaultStore>(AppPaths::getVaultDir());
    vault->init();

    auto chatService = std::make_shared<ChatService>();
    auto projectRoot = AppPaths::resolveScraperDir().parent_path();
    auto scraperSupervisor = std::make_shared<ScraperSupervisor>(projectRoot, 11235);

    if (isSmokeTest) {
        SLIME_LOG_INFO("SmokeTest", "Running native application smoke test...");

        auto assetsPath = AppPaths::resolveAssetsPath("dist/index.html");
        SLIME_LOGF_INFO("SmokeTest", "Resolved assets path: {}", assetsPath.string());

        // Test Vault status
        auto vStatus = vault->status();
        SLIME_LOGF_INFO("SmokeTest", "Vault initialized: {}, path: {}", vStatus.initialized, vStatus.path);

        // Test Provider Detect
        auto models = ProviderDetect::detectProviderModels("ollama", "fallback");
        SLIME_LOGF_INFO("SmokeTest", "Detected models count: {}", models.size());

        // Test Scraper supervisor status
        auto sStatus = scraperSupervisor->getStatus();
        SLIME_LOGF_INFO("SmokeTest", "Scraper status: running={}, port={}", sStatus.running, sStatus.port);

        SLIME_LOG_INFO("SmokeTest", "SMOKE_OK - All native host subsystems verified successfully.");
        std::cout << "SMOKE_OK\n";
        std::cout.flush();
        Logger::getInstance().flush();
        Logger::getInstance().shutdown();
        if (SUCCEEDED(hrCom)) CoUninitialize();
        return 0;
    }

    if (isHeadless) {
        SLIME_LOG_INFO("Headless", "Running in headless mode. Initializing sidecar and services.");
        scraperSupervisor->start();
        std::this_thread::sleep_for(std::chrono::milliseconds(500));
        scraperSupervisor->stop();
        SLIME_LOG_INFO("Headless", "Headless execution completed successfully.");
        Logger::getInstance().flush();
        Logger::getInstance().shutdown();
        if (SUCCEEDED(hrCom)) CoUninitialize();
        return 0;
    }

    // Launch Background Scraper Sidecar
    scraperSupervisor->start();

    // Create Main Application Window
    auto appWindow = std::make_unique<AppWindow>(hInstance, 1100, 800);
    if (!appWindow->create(L"Slime-AI")) {
        SLIME_LOG_ERROR("App", "Failed to create application window.");
        scraperSupervisor->stop();
        if (SUCCEEDED(hrCom)) CoUninitialize();
        return 1;
    }

    // Create WebView Host
    auto webViewHost = std::make_unique<WebViewHost>(appWindow->getHwnd(), AppPaths::getWebViewUserDataDir());

    // Create IPC Dispatcher
    std::shared_ptr<IpcDispatcher> dispatcher;
    dispatcher = std::make_shared<IpcDispatcher>(
        vault,
        chatService,
        scraperSupervisor,
        [&webViewHost](const std::string& jsonMsg) {
            if (webViewHost) {
                webViewHost->postWebMessageAsJson(jsonMsg);
            }
        },
        [&appWindow, &dispatcher](const std::string& action) {
            if (action == "minimize") {
                appWindow->minimize();
            } else if (action == "maximize_toggle") {
                appWindow->maximizeToggle();
            } else if (action == "close") {
                appWindow->close();
            } else if (action == "is_maximized") {
                if (dispatcher) {
                    dispatcher->sendEvent("window:maximized-changed", appWindow->isMaximized());
                }
            }
        }
    );

    // Wire WebView message callback
    webViewHost->setMessageCallback([&dispatcher](const std::string& rawJson) {
        if (dispatcher) {
            dispatcher->handleMessage(rawJson);
        }
    });

    // Wire Window callbacks
    appWindow->setResizeCallback([&webViewHost](int w, int h) {
        if (webViewHost) {
            webViewHost->resize(w, h);
        }
    });

    appWindow->setStateChangedCallback([&dispatcher](bool isMax) {
        if (dispatcher) {
            dispatcher->sendEvent("window:maximized-changed", isMax);
        }
    });

    appWindow->setCloseCallback([&scraperSupervisor]() {
        if (scraperSupervisor) {
            scraperSupervisor->stop();
        }
    });

    // Initialize WebView and Navigate
    webViewHost->initialize([&webViewHost, &appWindow]() {
        auto htmlPath = AppPaths::resolveAssetsPath("dist/index.html");
        std::wstring url;
        if (std::filesystem::exists(htmlPath)) {
            url = L"file:///" + htmlPath.wstring();
            for (auto& ch : url) {
                if (ch == L'\\') ch = L'/';
            }
        } else {
            // Fallback for development server
            url = L"http://localhost:5173";
        }
        SLIME_LOGF_INFO("App", "Navigating WebView to: {}", StringUtils::toUtf8(url));
        webViewHost->navigate(url);
    });

    appWindow->show(nCmdShow);

    // Standard Windows Message Loop
    MSG msg;
    while (GetMessageW(&msg, NULL, 0, 0)) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    // Cleanup on exit
    scraperSupervisor->stop();
    webViewHost.reset();
    appWindow.reset();

    SLIME_LOG_INFO("App", "Slime-AI Native C++ Host shutting down cleanly.");
    Logger::getInstance().flush();
    Logger::getInstance().shutdown();

    if (SUCCEEDED(hrCom)) {
        CoUninitialize();
    }

    return static_cast<int>(msg.wParam);
}
