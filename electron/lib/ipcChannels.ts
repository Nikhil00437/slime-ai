/**
 * IPC channel names shared between the Electron main process and the
 * renderer. Keeping them in one place prevents string drift between the
 * two sides of the seam.
 *
 * Convention: `<domain>:<action>` for requests, `<domain>:<event>` for
 * main -> renderer pushes (streaming chunks, status).
 */
export const IPC = {
  // Vault
  VAULT_STATUS: 'vault:status',
  VAULT_LIST_CONVERSATIONS: 'vault:listConversations',
  VAULT_SAVE_CONVERSATION: 'vault:saveConversation',
  VAULT_DELETE_CONVERSATION: 'vault:deleteConversation',
  VAULT_LOAD_CONVERSATION: 'vault:loadConversation',

  // Providers / models
  PROVIDER_DETECT_MODELS: 'provider:detectModels',
  PROVIDER_HEALTH: 'provider:health',

  // Chat
  CHAT_SEND: 'chat:send',
  CHAT_CHUNK: 'chat:chunk',
  CHAT_DONE: 'chat:done',
  CHAT_ERROR: 'chat:error',
  CHAT_CANCEL: 'chat:cancel',
  // Scraper Sidecar
  SCRAPER_STATUS: 'scraper:status',
  SCRAPER_RESTART: 'scraper:restart',

  // Window controls (custom title bar)
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE_TOGGLE: 'window:maximize-toggle',
  WINDOW_CLOSE: 'window:close',
  WINDOW_IS_MAXIMIZED: 'window:is-maximized',
  WINDOW_MAXIMIZED_CHANGED: 'window:maximized-changed',
} as const;

export type IpcChannel = (typeof IPC)[keyof typeof IPC];
