#pragma once

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <dwmapi.h>
#include <functional>
#include <string>

namespace SlimeAI::App {

class AppWindow {
public:
    using ResizeCallback = std::function<void(int width, int height)>;
    using StateChangedCallback = std::function<void(bool isMaximized)>;
    using CloseCallback = std::function<void()>;

    AppWindow(HINSTANCE hInstance, int initialWidth = 1100, int initialHeight = 800);
    ~AppWindow();

    bool create(const std::wstring& title);
    void show(int nCmdShow = SW_SHOW);
    HWND getHwnd() const { return m_hwnd; }

    void minimize();
    void maximizeToggle();
    void close();
    bool isMaximized() const;

    void setResizeCallback(ResizeCallback cb) { m_resizeCb = std::move(cb); }
    void setStateChangedCallback(StateChangedCallback cb) { m_stateChangedCb = std::move(cb); }
    void setCloseCallback(CloseCallback cb) { m_closeCb = std::move(cb); }

private:
    static LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam);
    LRESULT handleMessage(UINT msg, WPARAM wParam, LPARAM lParam);

    HINSTANCE m_hInstance;
    HWND m_hwnd{nullptr};
    int m_width{1100};
    int m_height{800};

    ResizeCallback m_resizeCb;
    StateChangedCallback m_stateChangedCb;
    CloseCallback m_closeCb;
};

} // namespace SlimeAI::App
