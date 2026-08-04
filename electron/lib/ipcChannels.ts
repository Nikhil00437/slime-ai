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
} as const;

export type IpcChannel = (typeof IPC)[keyof typeof IPC];
