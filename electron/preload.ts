import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from './lib/ipcChannels';
import type { Conversation, ModelInfo, ProviderType } from '../src/types';
import type { ChatRequest } from './lib/chatService';

/**
 * The only surface the renderer is allowed to touch. It exposes a typed
 * `window.slime` API over the IPC seam — no Node/Electron internals leak
 * into the UI (contextIsolation stays on).
 */
const api = {
  // Vault
  vaultStatus: (): Promise<unknown> => ipcRenderer.invoke(IPC.VAULT_STATUS),
  listConversations: (): Promise<Conversation[]> =>
    ipcRenderer.invoke(IPC.VAULT_LIST_CONVERSATIONS),
  loadConversation: (id: string): Promise<Conversation | null> =>
    ipcRenderer.invoke(IPC.VAULT_LOAD_CONVERSATION, id),
  saveConversation: (conv: Conversation): Promise<boolean> =>
    ipcRenderer.invoke(IPC.VAULT_SAVE_CONVERSATION, conv),
  deleteConversation: (id: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.VAULT_DELETE_CONVERSATION, id),

  // Providers
  detectModels: (
    provider: string,
    baseUrl: string,
    apiKey?: string,
  ): Promise<ModelInfo[]> =>
    ipcRenderer.invoke(IPC.PROVIDER_DETECT_MODELS, provider, baseUrl, apiKey),
  health: (
    provider: string,
    baseUrl: string,
    apiKey?: string,
  ): Promise<boolean> => ipcRenderer.invoke(IPC.PROVIDER_HEALTH, provider, baseUrl, apiKey),

  // Chat (streaming)
  sendChat: (req: ChatRequest): void => ipcRenderer.send(IPC.CHAT_SEND, req),
  cancelChat: (id: number): void => ipcRenderer.send(IPC.CHAT_CANCEL, id),

  // Scraper sidecar
  scraperStatus: (): Promise<{ running: boolean; port: number; pid?: number; error?: string }> =>
    ipcRenderer.invoke(IPC.SCRAPER_STATUS),
  restartScraper: (): Promise<{ running: boolean; port: number; pid?: number; error?: string }> =>
    ipcRenderer.invoke(IPC.SCRAPER_RESTART),

  // App menu events
  onNewChat: (cb: () => void): void => {
    ipcRenderer.on('menu:new-chat', cb);
  },

  // Window controls (custom title bar)
  minimizeWindow: (): void => ipcRenderer.send(IPC.WINDOW_MINIMIZE),
  toggleMaximizeWindow: (): void => ipcRenderer.send(IPC.WINDOW_MAXIMIZE_TOGGLE),
  closeWindow: (): void => ipcRenderer.send(IPC.WINDOW_CLOSE),
  isWindowMaximized: (): Promise<boolean> => ipcRenderer.invoke(IPC.WINDOW_IS_MAXIMIZED),
  onWindowMaximizedChanged: (cb: (maximized: boolean) => void): (() => void) => {
    const listener = (_e: unknown, maximized: boolean) => cb(maximized);
    ipcRenderer.on(IPC.WINDOW_MAXIMIZED_CHANGED, listener);
    return () => ipcRenderer.removeListener(IPC.WINDOW_MAXIMIZED_CHANGED, listener);
  },

  // Subscriptions (main -> renderer)
  onVaultStatus: (cb: (status: unknown) => void): void => {
    ipcRenderer.on(IPC.VAULT_STATUS, (_e, status) => cb(status));
  },
  onChatChunk: (cb: (p: { id: number; text: string }) => void): void => {
    ipcRenderer.on(IPC.CHAT_CHUNK, (_e, p) => cb(p));
  },
  onChatDone: (cb: (p: { id: number; usage?: unknown }) => void): void => {
    ipcRenderer.on(IPC.CHAT_DONE, (_e, p) => cb(p));
  },
  onChatError: (cb: (p: { id: number; error: string }) => void): void => {
    ipcRenderer.on(IPC.CHAT_ERROR, (_e, p) => cb(p));
  },
};

contextBridge.exposeInMainWorld('slime', api);

export type SlimeApi = typeof api;
export type { ProviderType };
