#pragma once

#include <string_view>

namespace SlimeAI::Bridge {

inline constexpr std::string_view JS_BRIDGE_POLYFILL = R"JS(
(() => {
    if (window.__slime_bridge_initialized__) return;
    window.__slime_bridge_initialized__ = true;

    let reqSeq = 0;
    const pendingRequests = new Map();
    const eventListeners = new Map();

    function subscribe(channel, callback) {
        if (!eventListeners.has(channel)) {
            eventListeners.set(channel, new Set());
        }
        eventListeners.get(channel).add(callback);
        return () => {
            const set = eventListeners.get(channel);
            if (set) set.delete(callback);
        };
    }

    function emit(channel, payload) {
        const set = eventListeners.get(channel);
        if (set) {
            for (const cb of set) {
                try { cb(payload); } catch (e) { console.error('Error in listener for ' + channel, e); }
            }
        }
    }

    // Listen for messages from native C++ host
    if (window.chrome && window.chrome.webview) {
        window.chrome.webview.addEventListener('message', (event) => {
            const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
            if (!data) return;

            // Check if this is a response to an invoke() call
            if (data.id !== undefined && pendingRequests.has(data.id)) {
                const { resolve, reject } = pendingRequests.get(data.id);
                pendingRequests.delete(data.id);
                if (data.error) {
                    reject(new Error(data.error));
                } else {
                    resolve(data.result);
                }
                return;
            }

            // Otherwise it is a broadcast event from main/native host
            if (data.channel) {
                emit(data.channel, data.payload !== undefined ? data.payload : data.result);
            }
        });
    }

    function invoke(channel, ...args) {
        return new Promise((resolve, reject) => {
            const id = ++reqSeq;
            pendingRequests.set(id, { resolve, reject });
            if (window.chrome && window.chrome.webview) {
                window.chrome.webview.postMessage(JSON.stringify({
                    id,
                    channel,
                    args
                }));
            } else {
                pendingRequests.delete(id);
                reject(new Error('WebView2 bridge not connected'));
            }
        });
    }

    function send(channel, ...args) {
        if (window.chrome && window.chrome.webview) {
            window.chrome.webview.postMessage(JSON.stringify({
                channel,
                args
            }));
        }
    }

    const slimeApi = {
        // Vault
        vaultStatus: () => invoke('vault:status'),
        listConversations: () => invoke('vault:listConversations'),
        loadConversation: (id) => invoke('vault:loadConversation', id),
        saveConversation: (conv) => invoke('vault:saveConversation', conv),
        deleteConversation: (id) => invoke('vault:deleteConversation', id),

        // Providers
        detectModels: (provider, baseUrl, apiKey) => invoke('provider:detectModels', provider, baseUrl, apiKey),
        health: (provider, baseUrl, apiKey) => invoke('provider:health', provider, baseUrl, apiKey),

        // Chat (streaming)
        sendChat: (req) => send('chat:send', req),
        cancelChat: (id) => send('chat:cancel', id),

        // Scraper sidecar
        scraperStatus: () => invoke('scraper:status'),
        restartScraper: () => invoke('scraper:restart'),

        // App menu events
        onNewChat: (cb) => subscribe('menu:new-chat', cb),

        // Window controls (custom title bar)
        minimizeWindow: () => send('window:minimize'),
        toggleMaximizeWindow: () => send('window:maximize-toggle'),
        closeWindow: () => send('window:close'),
        isWindowMaximized: () => invoke('window:is-maximized'),
        onWindowMaximizedChanged: (cb) => subscribe('window:maximized-changed', cb),

        // Subscriptions (main -> renderer)
        onVaultStatus: (cb) => subscribe('vault:status', cb),
        onChatChunk: (cb) => subscribe('chat:chunk', cb),
        onChatDone: (cb) => subscribe('chat:done', cb),
        onChatError: (cb) => subscribe('chat:error', cb),
    };

    window.slime = slimeApi;
    console.log('[NativeBridge] window.slime initialized over C++ WebView2 IPC.');
})();
)JS";

} // namespace SlimeAI::Bridge
