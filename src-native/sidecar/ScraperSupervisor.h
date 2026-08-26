#pragma once

#include "SidecarStatus.h"
#include <string>
#include <filesystem>
#include <mutex>
#include <atomic>
#include <optional>
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>

namespace SlimeAI::Sidecar {

class ScraperSupervisor {
public:
    explicit ScraperSupervisor(std::filesystem::path projectRoot, int port = 11235);
    ~ScraperSupervisor();

    bool start();
    void stop();
    SidecarStatus restart();
    SidecarStatus getStatus();

    bool isRunning() const;
    int getPort() const { return m_port; }

private:
    std::filesystem::path findPythonExecutable() const;
    std::filesystem::path findServerScript() const;
    bool checkHealthSync(int timeoutMs = 1500) const;

    std::filesystem::path m_projectRoot;
    int m_port{11235};

    mutable std::mutex m_mutex;
    HANDLE m_hProcess{nullptr};
    HANDLE m_hThread{nullptr};
    HANDLE m_hJob{nullptr};
    DWORD m_processId{0};
    std::atomic<bool> m_running{false};
    std::string m_lastError;
};

} // namespace SlimeAI::Sidecar
