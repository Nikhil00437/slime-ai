#include "AppWindow.h"
#include "../utils/Logger.h"
#include <windowsx.h>

namespace SlimeAI::App {

static const wchar_t* WINDOW_CLASS_NAME = L"SlimeAI_NativeWindow";

AppWindow::AppWindow(HINSTANCE hInstance, int initialWidth, int initialHeight)
    : m_hInstance(hInstance), m_width(initialWidth), m_height(initialHeight) {
}

AppWindow::~AppWindow() {
    if (m_hwnd) {
        DestroyWindow(m_hwnd);
        m_hwnd = nullptr;
    }
}

bool AppWindow::create(const std::wstring& title) {
    WNDCLASSEXW wc = { sizeof(WNDCLASSEXW) };
    wc.lpfnWndProc = AppWindow::WndProc;
    wc.hInstance = m_hInstance;
    wc.lpszClassName = WINDOW_CLASS_NAME;
    wc.hCursor = LoadCursor(NULL, IDC_ARROW);
    wc.hbrBackground = CreateSolidBrush(RGB(15, 17, 23)); // #0f1117

    RegisterClassExW(&wc);

    // Center window on primary monitor
    int screenW = GetSystemMetrics(SM_CXSCREEN);
    int screenH = GetSystemMetrics(SM_CYSCREEN);
    int posX = (screenW - m_width) / 2;
    int posY = (screenH - m_height) / 2;

    DWORD style = WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN;

    m_hwnd = CreateWindowExW(
        WS_EX_APPWINDOW,
        WINDOW_CLASS_NAME,
        title.c_str(),
        style,
        posX,
        posY,
        m_width,
        m_height,
        NULL,
        NULL,
        m_hInstance,
        this
    );

    if (!m_hwnd) {
        SLIME_LOGF_ERROR("AppWindow", "CreateWindowExW failed with error: {}", GetLastError());
        return false;
    }

    // Enable Windows 10/11 Dark Mode for window title and DWM frame
    BOOL darkMode = TRUE;
    DwmSetWindowAttribute(m_hwnd, 20 /* DWMWA_USE_IMMERSIVE_DARK_MODE */, &darkMode, sizeof(darkMode));
    DwmSetWindowAttribute(m_hwnd, 19 /* DWMWA_USE_IMMERSIVE_DARK_MODE_OLD */, &darkMode, sizeof(darkMode));

    // Extend DWM frame into client area for seamless border
    MARGINS margins = { 1, 1, 1, 1 };
    DwmExtendFrameIntoClientArea(m_hwnd, &margins);

    SetWindowPos(m_hwnd, NULL, 0, 0, 0, 0,
                 SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);

    return true;
}

void AppWindow::show(int nCmdShow) {
    if (m_hwnd) {
        ShowWindow(m_hwnd, nCmdShow);
        UpdateWindow(m_hwnd);
    }
}

void AppWindow::minimize() {
    if (m_hwnd) {
        ShowWindow(m_hwnd, SW_MINIMIZE);
    }
}

void AppWindow::maximizeToggle() {
    if (m_hwnd) {
        if (isMaximized()) {
            ShowWindow(m_hwnd, SW_RESTORE);
        } else {
            ShowWindow(m_hwnd, SW_MAXIMIZE);
        }
    }
}

void AppWindow::close() {
    if (m_hwnd) {
        PostMessageW(m_hwnd, WM_CLOSE, 0, 0);
    }
}

bool AppWindow::isMaximized() const {
    if (!m_hwnd) return false;
    WINDOWPLACEMENT wp = { sizeof(WINDOWPLACEMENT) };
    if (GetWindowPlacement(m_hwnd, &wp)) {
        return wp.showCmd == SW_SHOWMAXIMIZED;
    }
    return false;
}

LRESULT CALLBACK AppWindow::WndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    AppWindow* pThis = nullptr;
    if (msg == WM_NCCREATE) {
        CREATESTRUCTW* cs = reinterpret_cast<CREATESTRUCTW*>(lParam);
        pThis = reinterpret_cast<AppWindow*>(cs->lpCreateParams);
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(pThis));
        pThis->m_hwnd = hwnd;
    } else {
        pThis = reinterpret_cast<AppWindow*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    }

    if (pThis) {
        return pThis->handleMessage(msg, wParam, lParam);
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

LRESULT AppWindow::handleMessage(UINT msg, WPARAM wParam, LPARAM lParam) {
    switch (msg) {
        case WM_NCCALCSIZE: {
            if (wParam == TRUE) {
                // Remove the standard window frame and caption while keeping resize borders
                return 0;
            }
            break;
        }

        case WM_NCHITTEST: {
            POINT pt = { GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam) };
            RECT winRect;
            GetWindowRect(m_hwnd, &winRect);

            int borderSize = 6;
            bool top = pt.y >= winRect.top && pt.y < winRect.top + borderSize;
            bool bottom = pt.y <= winRect.bottom && pt.y > winRect.bottom - borderSize;
            bool left = pt.x >= winRect.left && pt.x < winRect.left + borderSize;
            bool right = pt.x <= winRect.right && pt.x > winRect.right - borderSize;

            if (top && left) return HTTOPLEFT;
            if (top && right) return HTTOPRIGHT;
            if (bottom && left) return HTBOTTOMLEFT;
            if (bottom && right) return HTBOTTOMRIGHT;
            if (top) return HTTOP;
            if (bottom) return HTBOTTOM;
            if (left) return HTLEFT;
            if (right) return HTRIGHT;

            // Custom drag region: Top 38px of the window (custom titlebar)
            if (pt.y >= winRect.top + borderSize && pt.y < winRect.top + 38) {
                // If not clicking near the top right buttons (approx last 140px)
                if (pt.x < winRect.right - 140) {
                    return HTCAPTION;
                }
            }

            return HTCLIENT;
        }

        case WM_SIZE: {
            int w = LOWORD(lParam);
            int h = HIWORD(lParam);
            m_width = w;
            m_height = h;
            if (m_resizeCb) {
                m_resizeCb(w, h);
            }
            if (m_stateChangedCb) {
                m_stateChangedCb(wParam == SIZE_MAXIMIZED);
            }
            return 0;
        }

        case WM_CLOSE: {
            if (m_closeCb) {
                m_closeCb();
            }
            DestroyWindow(m_hwnd);
            return 0;
        }

        case WM_DESTROY: {
            PostQuitMessage(0);
            return 0;
        }
    }

    return DefWindowProcW(m_hwnd, msg, wParam, lParam);
}

} // namespace SlimeAI::App
