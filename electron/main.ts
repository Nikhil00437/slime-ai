import { app, BrowserWindow, Menu, MenuItemConstructorOptions, ipcMain, IpcMainInvokeEvent } from 'electron';
import { join } from 'path';
import { app as appPaths } from 'electron';
import { promises as fs } from 'fs';
import { IPC } from './lib/ipcChannels';
import { VaultStore } from './lib/vaultStore';
import { runChat, type ChatRequest } from './lib/chatService';
import { startScraperSidecar, stopScraperSidecar, getScraperStatus } from './lib/scraperSidecar';
import type { Conversation } from '../src/types';

// `providers.ts` references `window.location.origin` for the OpenRouter
// referer. The main process has no `window`, so provide a minimal shim.
if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = { location: { origin: 'electron://slime-ai' } };
}

let vault: VaultStore | null = null;
const activeChats = new Map<number, boolean>();
let chatSeq = 0;

function vaultDir(): string {
  return join(appPaths.getPath('userData'), 'vault');
}

function getVault(): VaultStore {
  if (!vault) vault = new VaultStore(vaultDir());
  return vault;
}

function buildMenu(win: BrowserWindow): void {
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New Chat',
          accelerator: 'CmdOrCtrl+N',
          click: (): void => win.webContents.send('menu:new-chat'),
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];
  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1100,
    height: 800,
    backgroundColor: '#0f1117',
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile(join(__dirname, '..', '..', 'renderer.html'));
  win.webContents.on('did-finish-load', () => {
    getVault().init().then((status) => win.webContents.send(IPC.VAULT_STATUS, status));
  });
}

function registerIpc(): void {
  ipcMain.handle(IPC.VAULT_STATUS, () => getVault().status());

  ipcMain.handle(IPC.VAULT_LIST_CONVERSATIONS, async (): Promise<Conversation[]> => {
    await getVault().init();
    return getVault().listConversations();
  });

  ipcMain.handle(
    IPC.VAULT_LOAD_CONVERSATION,
    async (_e: IpcMainInvokeEvent, id: string): Promise<Conversation | null> => {
      await getVault().init();
      return getVault().loadConversation(id);
    },
  );

  ipcMain.handle(
    IPC.VAULT_SAVE_CONVERSATION,
    async (_e: IpcMainInvokeEvent, conv: Conversation): Promise<boolean> => {
      await getVault().init();
      return getVault().saveConversation(conv);
    },
  );

  ipcMain.handle(
    IPC.VAULT_DELETE_CONVERSATION,
    async (_e: IpcMainInvokeEvent, id: string): Promise<boolean> => {
      await getVault().init();
      return getVault().deleteConversation(id);
    },
  );

  ipcMain.handle(
    IPC.PROVIDER_DETECT_MODELS,
    async (_e: IpcMainInvokeEvent, provider: string, baseUrl: string, apiKey?: string) => {
      const { detectProviderModels } = await import('./lib/providerDetect');
      return detectProviderModels(provider, baseUrl, apiKey);
    },
  );

  ipcMain.handle(
    IPC.PROVIDER_HEALTH,
    async (_e: IpcMainInvokeEvent, provider: string, baseUrl: string, apiKey?: string) => {
      const { checkProviderHealth } = await import('../src/api/providers');
      return checkProviderHealth(provider as any, baseUrl, apiKey);
    },
  );

  // Streaming chat: one request id per send so the renderer can cancel.
  ipcMain.on(IPC.CHAT_SEND, (event: IpcMainInvokeEvent, req: ChatRequest) => {
    const id = ++chatSeq;
    activeChats.set(id, true);
    const sender = event.sender;
    runChat(req, {
      onChunk: (text) => {
        if (activeChats.get(id)) sender.send(IPC.CHAT_CHUNK, { id, text });
      },
      onDone: (usage) => {
        activeChats.delete(id);
        sender.send(IPC.CHAT_DONE, { id, usage });
      },
      onError: (error) => {
        activeChats.delete(id);
        sender.send(IPC.CHAT_ERROR, { id, error });
      },
    }).catch((err: unknown) => {
      activeChats.delete(id);
      sender.send(IPC.CHAT_ERROR, { id, error: err instanceof Error ? err.message : String(err) });
    });
  });

  ipcMain.on(IPC.CHAT_CANCEL, (_e: IpcMainInvokeEvent, id: number) => {
    activeChats.set(id, false);
  });

  ipcMain.handle(IPC.SCRAPER_STATUS, async () => {
    return getScraperStatus();
  });

  ipcMain.handle(IPC.SCRAPER_RESTART, async () => {
    stopScraperSidecar();
    const projectRoot = join(__dirname, '..', '..');
    return startScraperSidecar(projectRoot);
  });
}

// Ensure the vault directory exists on first launch.
fs.mkdir(vaultDir(), { recursive: true }).catch(() => undefined);

app.whenReady().then(async () => {
  registerIpc();
  createWindow();

  // Start scraper sidecar process in background
  const projectRoot = join(__dirname, '..', '..');
  startScraperSidecar(projectRoot).catch((err) => {
    console.warn('[Main] Error launching scraper sidecar:', err);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  stopScraperSidecar();
});

app.on('window-all-closed', () => {
  stopScraperSidecar();
  if (process.platform !== 'darwin') app.quit();
});
