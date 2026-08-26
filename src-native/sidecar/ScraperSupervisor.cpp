#include "ScraperSupervisor.h"
#include "../utils/Logger.h"
#include "../utils/StringUtils.h"
#include <winhttp.h>
#include <thread>
#include <chrono>

namespace SlimeAI::Sidecar {

ScraperSupervisor::ScraperSupervisor(std::filesystem::path projectRoot, int port)
    : m_projectRoot(std::move(projectRoot)), m_port(port) {
}

ScraperSupervisor::~ScraperSupervisor() {
    stop();
}

std::filesystem::path ScraperSupervisor::findPythonExecutable() const {
    // Check virtual environment first (.venv)
    std::vector<std::filesystem::path> candidates = {
        m_projectRoot / ".venv" / "Scripts" / "python.exe",
        m_projectRoot / "venv" / "Scripts" / "python.exe",
        m_projectRoot / "scraper" / ".venv" / "Scripts" / "python.exe",
        m_projectRoot / "scraper" / "venv" / "Scripts" / "python.exe",
    };

    for (const auto& p : candidates) {
        if (std::filesystem::exists(p)) {
            return p;
        }
    }

    // Search in PATH
    WCHAR pathBuf[MAX_PATH];
    if (SearchPathW(NULL, L"python.exe", NULL, MAX_PATH, pathBuf, NULL) > 0) {
        return std::filesystem::path(pathBuf);
    }
    if (SearchPathW(NULL, L"py.exe", NULL, MAX_PATH, pathBuf, NULL) > 0) {
        return std::filesystem::path(pathBuf);
    }

    return "python.exe";
}

std::filesystem::path ScraperSupervisor::findServerScript() const {
    auto script = m_projectRoot / "scraper" / "api_server.py";
    if (std::filesystem::exists(script)) {
        return script;
    }
    return {};
}

bool ScraperSupervisor::checkHealthSync(int timeoutMs) const {
    HINTERNET hSession = WinHttpOpen(L"SlimeAI-ScraperCheck/1.0",
                                     WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
                                     WINHTTP_NO_PROXY_NAME,
                                     WINHTTP_NO_PROXY_BYPASS, 0);
    if (!hSession) return false;

    HINTERNET hConnect = WinHttpConnect(hSession, L"127.0.0.1", static_cast<INTERNET_PORT>(m_port), 0);
    if (!hConnect) {
        WinHttpCloseHandle(hSession);
        return false;
    }

    HINTERNET hRequest = WinHttpOpenRequest(hConnect, L"GET", L"/health",
                                            NULL, WINHTTP_NO_REFERER,
                                            WINHTTP_DEFAULT_ACCEPT_TYPES, 0);
    if (!hRequest) {
        WinHttpCloseHandle(hConnect);
        WinHttpCloseHandle(hSession);
        return false;
    }

    WinHttpSetTimeouts(hRequest, timeoutMs, timeoutMs, timeoutMs, timeoutMs);

    BOOL bResults = WinHttpSendRequest(hRequest, WINHTTP_NO_ADDITIONAL_HEADERS, 0,
                                       WINHTTP_NO_REQUEST_DATA, 0, 0, 0);
    if (bResults) {
        bResults = WinHttpReceiveResponse(hRequest, NULL);
    }

    DWORD statusCode = 0;
    DWORD dwSize = sizeof(statusCode);
    if (bResults) {
        WinHttpQueryHeaders(hRequest, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                            WINHTTP_HEADER_NAME_BY_INDEX, &statusCode, &dwSize, WINHTTP_NO_HEADER_INDEX);
    }

    WinHttpCloseHandle(hRequest);
    WinHttpConnect(hConnect, NULL, 0, 0);
    WinHttpCloseHandle(hConnect);
    WinHttpCloseHandle(hSession);

    return (bResults && (statusCode >= 200 && statusCode < 300));
}

bool ScraperSupervisor::start() {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (m_running && m_hProcess) {
        DWORD exitCode = 0;
        if (GetExitCodeProcess(m_hProcess, &exitCode) && exitCode == STILL_ACTIVE) {
            SLIME_LOG_INFO("ScraperSupervisor", "Scraper process is already running.");
            return true;
        }
    }

    auto pyExe = findPythonExecutable();
    auto script = findServerScript();

    if (script.empty()) {
        m_lastError = "Could not find scraper/api_server.py in project root: " + m_projectRoot.string();
        SLIME_LOG_WARN("ScraperSupervisor", m_lastError);
        return false;
    }

    // Create Win32 Job Object with KILL_ON_JOB_CLOSE
    if (!m_hJob) {
        m_hJob = CreateJobObjectW(NULL, NULL);
        if (m_hJob) {
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION jeli = { 0 };
            jeli.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK;
            SetInformationJobObject(m_hJob, JobObjectExtendedLimitInformation, &jeli, sizeof(jeli));
        }
    }

    std::wstring cmdLine = L"\"" + pyExe.wstring() + L"\" \"" + script.wstring() + L"\" --port " + std::to_wstring(m_port);
    std::vector<wchar_t> cmdBuf(cmdLine.begin(), cmdLine.end());
    cmdBuf.push_back(L'\0');

    STARTUPINFOW si = { sizeof(STARTUPINFOW) };
    si.dwFlags = STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;

    PROCESS_INFORMATION pi = { 0 };

    std::wstring cwd = m_projectRoot.wstring();

    BOOL success = CreateProcessW(
        NULL,
        cmdBuf.data(),
        NULL,
        NULL,
        FALSE,
        CREATE_NO_WINDOW | CREATE_SUSPENDED,
        NULL,
        cwd.c_str(),
        &si,
        &pi
    );

    if (!success) {
        m_lastError = "CreateProcessW failed with error " + std::to_string(GetLastError());
        SLIME_LOG_ERROR("ScraperSupervisor", m_lastError);
        return false;
    }

    if (m_hJob) {
        AssignProcessToJobObject(m_hJob, pi.hProcess);
    }

    ResumeThread(pi.hThread);

    m_hProcess = pi.hProcess;
    m_hThread = pi.hThread;
    m_processId = pi.dwProcessId;
    m_running = true;
    m_lastError.clear();

    SLIME_LOGF_INFO("ScraperSupervisor", "Started scraper process (PID: {}) on port {}", m_processId, m_port);
    return true;
}

void ScraperSupervisor::stop() {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (m_hProcess) {
        TerminateProcess(m_hProcess, 0);
        WaitForSingleObject(m_hProcess, 1000);
        CloseHandle(m_hProcess);
        m_hProcess = nullptr;
    }
    if (m_hThread) {
        CloseHandle(m_hThread);
        m_hThread = nullptr;
    }
    if (m_hJob) {
        CloseHandle(m_hJob);
        m_hJob = nullptr;
    }
    m_running = false;
    m_processId = 0;
    SLIME_LOG_INFO("ScraperSupervisor", "Stopped scraper sidecar.");
}

SidecarStatus ScraperSupervisor::restart() {
    stop();
    std::this_thread::sleep_for(std::chrono::milliseconds(200));
    start();
    return getStatus();
}

SidecarStatus ScraperSupervisor::getStatus() {
    SidecarStatus s;
    s.port = m_port;

    std::lock_guard<std::mutex> lock(m_mutex);
    if (m_hProcess) {
        DWORD exitCode = 0;
        if (GetExitCodeProcess(m_hProcess, &exitCode) && exitCode == STILL_ACTIVE) {
            s.running = true;
            s.pid = m_processId;
        } else {
            m_running = false;
            s.running = false;
            m_lastError = "Process terminated with exit code " + std::to_string(exitCode);
            CloseHandle(m_hProcess);
            m_hProcess = nullptr;
            m_processId = 0;
        }
    } else {
        s.running = false;
    }

    if (!m_lastError.empty()) {
        s.error = m_lastError;
    }

    return s;
}

bool ScraperSupervisor::isRunning() const {
    return m_running;
}

} // namespace SlimeAI::Sidecar
