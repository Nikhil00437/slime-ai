import { Conversation, ChatMessage, ProviderType } from '../types';
import {
  getBrowserInfo,
  getBrowserCapabilities,
  requiresFallbackMode,
  supportsFullVault,
  BrowserType
} from './browserDetection';
import {
  IndexedDBVault,
  initIndexedDBVault,
  getIndexedDBVault,
  StorageInfo
} from './vaultFallback';
import { isFileSystemDirectoryHandle } from '../utils/fileSystem';
import {
  conversationToMarkdown,
  markdownToConversation,
  conversationFileName,
  externalizeAttachments,
  inlineAttachments,
  isSafeAttachmentPath,
} from './conversation/serializer';

const TRASH_FOLDER = '.trash';
const CHATS_FOLDER = 'chats';
const MEMORY_FOLDER = 'memory';
const WEBSCRAPER_FOLDER = 'webscrape';
const DATA_FOLDER = 'data';
const DB_NAME = 'Slime-vault';
const DB_VERSION = 1;
const HANDLE_STORE = 'handles';

// Vault storage type
export type VaultStorageType = 'file-system-access' | 'indexeddb' | 'none';

// Vault state
export interface VaultState {
  storageType: VaultStorageType;
  isConnected: boolean;
  folderName: string | null;
  browser: BrowserType;
  supportsFSA: boolean;
  isFallbackMode: boolean;
  storageInfo?: StorageInfo;
}

let currentVaultState: VaultState = {
  storageType: 'none',
  isConnected: false,
  folderName: null,
  browser: 'unknown',
  supportsFSA: false,
  isFallbackMode: false,
};

// IndexedDB fallback instance
let indexedDBVault: IndexedDBVault | null = null;

/**
 * Get the current vault state
 */
export function getVaultState(): VaultState {
  return currentVaultState;
}

/**
 * Initialize vault based on browser capabilities
 */
export async function initVault(): Promise<VaultState> {
  const browserInfo = getBrowserInfo();
  const capabilities = getBrowserCapabilities();
  const isFallback = requiresFallbackMode();

  currentVaultState = {
    storageType: capabilities.supportsFileSystemAccess ? 'file-system-access' : (isFallback ? 'indexeddb' : 'none'),
    isConnected: false,
    folderName: null,
    browser: browserInfo.browser,
    supportsFSA: capabilities.supportsFileSystemAccess,
    isFallbackMode: isFallback,
  };

  // Try to restore existing handle for FSA mode
  if (capabilities.supportsFileSystemAccess) {
    const handle = await restoreVaultHandle();
    if (handle) {
      currentVaultState.isConnected = true;
      currentVaultState.folderName = handle.name;
    }
  } else if (isFallback) {
    // Initialize IndexedDB fallback
    try {
      indexedDBVault = await initIndexedDBVault();
      const storageInfo = await indexedDBVault.getStorageInfo();
      currentVaultState.isConnected = true;
      currentVaultState.storageInfo = storageInfo;
      console.log('[Vault] IndexedDB fallback initialized');
    } catch (err) {
      console.error('[Vault] Failed to initialize IndexedDB fallback:', err);
    }
  }

  console.log('[Vault] Initialized:', currentVaultState);
  return currentVaultState;
}

/**
 * Check if vault is using fallback mode
 */
export function isVaultFallbackMode(): boolean {
  return currentVaultState.isFallbackMode;
}

/**
 * Check if vault supports File System Access
 */
export function vaultSupportsFSA(): boolean {
  return currentVaultState.supportsFSA;
}

/**
 * Get the current browser info for vault
 */
export function getVaultBrowserInfo() {
  return getBrowserInfo();
}

/**
 * Get storage info (for fallback mode)
 */
export async function getVaultStorageInfo(): Promise<StorageInfo | null> {
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    return await indexedDBVault.getStorageInfo();
  }
  return null;
}

export interface FileSystemAPI {
  showDirectoryPicker: (options?: {
    mode?: 'read' | 'readwrite';
    startIn?: 'documents' | 'downloads' | 'desktop';
  }) => Promise<FileSystemDirectoryHandle>;
}

declare global {
  interface Window {
    showDirectoryPicker?: FileSystemAPI['showDirectoryPicker'];
  }
}

let vaultHandle: FileSystemDirectoryHandle | null = null;
let db: IDBDatabase | null = null;

export function hasFileSystemAccess(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (db) {
      resolve(db);
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      db = request.result;
      resolve(db);
    };

    request.onupgradeneeded = (event) => {
      const database = (event.target as IDBOpenDBRequest).result;
      if (!database.objectStoreNames.contains(HANDLE_STORE)) {
        database.createObjectStore(HANDLE_STORE);
      }
    };
  });
}

async function saveHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const database = await openDB();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(HANDLE_STORE, 'readwrite');
    const store = tx.objectStore(HANDLE_STORE);
    // Register under the vault name (multi-vault registry) and keep the
    // legacy `default` key so restoreVaultHandle() still finds it.
    store.put(handle, handle.name);
    store.put(handle, 'default');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function loadHandle(): Promise<FileSystemDirectoryHandle | null> {
  const database = await openDB();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(HANDLE_STORE, 'readonly');
    const store = tx.objectStore(HANDLE_STORE);
    const request = store.get('default');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result || null);
  });
}

/**
 * All handles stored in the registry, zipped with their keys.
 * The legacy `default` entry is dropped when a named entry for the
 * same vault exists (it is the same handle, just a second key).
 */
async function listStoreEntries(): Promise<{ key: string; handle: FileSystemDirectoryHandle }[]> {
  const database = await openDB();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(HANDLE_STORE, 'readonly');
    const store = tx.objectStore(HANDLE_STORE);
    const keysRequest = store.getAllKeys();
    const valuesRequest = store.getAll();
    tx.onerror = () => reject(tx.error);
    tx.oncomplete = () => {
      const keys = keysRequest.result as string[];
      const values = valuesRequest.result as FileSystemDirectoryHandle[];
      const entries = keys.map((key, i) => ({ key, handle: values[i] }));
      const named = new Set(entries.map((e) => e.handle.name));
      resolve(entries.filter((e) => e.key !== 'default' || !named.has(e.handle.name)));
    };
  });
}

export interface VaultRegistryEntry {
  /** IndexedDB key under which the handle is stored (`default` or a vault name). */
  key: string;
  /** Human-readable vault folder name. */
  name: string;
}

/**
 * Reduce the raw registry entries to an ordered list of unique vault
 * names, resolving the legacy `default` key to its handle name. Pure
 * so it can be unit-tested without IndexedDB.
 */
export function vaultRegistryNames(entries: VaultRegistryEntry[]): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const entry of entries) {
    if (!seen.has(entry.name)) {
      seen.add(entry.name);
      names.push(entry.name);
    }
  }
  return names;
}

/** List every registered vault's folder name. Empty when FSA is unavailable. */
export async function listVaults(): Promise<string[]> {
  if (!hasFileSystemAccess()) return [];
  try {
    const entries = await listStoreEntries();
    return vaultRegistryNames(entries.map((e) => ({ key: e.key, name: e.handle.name })));
  } catch {
    return [];
  }
}

/**
 * Make the given registered vault the active one. Persists it under
 * the `default` key so the next session auto-restores it. Returns
 * false when the vault is not registered or permission is denied.
 */
export async function switchVault(name: string): Promise<boolean> {
  if (!hasFileSystemAccess()) return false;
  try {
    const entries = await listStoreEntries();
    const entry = entries.find((e) => e.key === name || e.handle.name === name);
    if (!entry) return false;

    const handle = entry.handle;
    const granted = (await queryPermissionOnHandle(handle)) || (await requestPermissionOnHandle(handle));
    if (!granted) return false;

    vaultHandle = handle;
    currentVaultState.isConnected = true;
    currentVaultState.folderName = handle.name;
    currentVaultState.storageType = 'file-system-access';
    await saveHandle(handle);
    return true;
  } catch {
    return false;
  }
}

export async function selectVaultFolder(): Promise<string | null> {
  // Handle fallback mode (Firefox, Safari, etc.)
  if (!hasFileSystemAccess()) {
    console.warn('[Vault] File System Access API not supported, using fallback mode');
    
    // Initialize IndexedDB fallback if not already done
    if (!indexedDBVault) {
      try {
        indexedDBVault = await initIndexedDBVault();
        const storageInfo = await indexedDBVault.getStorageInfo();
        
        currentVaultState.isConnected = true;
        currentVaultState.storageInfo = storageInfo;
        currentVaultState.storageType = 'indexeddb';
        currentVaultState.isFallbackMode = true;
        
        console.log('[Vault] Fallback mode initialized with IndexedDB');
        return 'IndexedDB Storage (Fallback)';
      } catch (err) {
        console.error('[Vault] Failed to initialize fallback:', err);
        return null;
      }
    }
    
    return 'IndexedDB Storage (Fallback)';
  }

  try {
    const handle = await window.showDirectoryPicker!({
      mode: 'readwrite',
      startIn: 'documents',
    });
    vaultHandle = handle;

    await ensureFoldersExist(handle);
    await saveHandle(handle);

    // Update vault state
    currentVaultState.isConnected = true;
    currentVaultState.folderName = handle.name;
    currentVaultState.storageType = 'file-system-access';

    return handle.name;
  } catch (err) {
    if ((err as Error).name !== 'AbortError') {
      console.error('Failed to select vault folder:', err);
    }
    return null;
  }
}

/**
 * Query permission on a handle (handles non-standard API)
 */
async function queryPermissionOnHandle(handle: FileSystemDirectoryHandle): Promise<boolean> {
  try {
    // @ts-expect-error - queryPermission not in standard types but exists in browsers
    const permission = await handle.queryPermission({ mode: 'readwrite' });
    return permission === 'granted';
  } catch {
    return false;
  }
}

/**
 * Request permission on a handle (handles non-standard API)
 */
async function requestPermissionOnHandle(handle: FileSystemDirectoryHandle): Promise<boolean> {
  try {
    // @ts-expect-error - requestPermission not in standard types but exists in browsers
    const permission = await handle.requestPermission({ mode: 'readwrite' });
    return permission === 'granted';
  } catch {
    return false;
  }
}

export async function restoreVaultHandle(): Promise<FileSystemDirectoryHandle | null> {
  if (vaultHandle) return vaultHandle;

  try {
    const handle = await loadHandle();
    if (!handle) return null;

    if (await queryPermissionOnHandle(handle)) {
      vaultHandle = handle;
      currentVaultState.isConnected = true;
      currentVaultState.folderName = handle.name;
      currentVaultState.storageType = 'file-system-access';
      return handle;
    }

    if (await requestPermissionOnHandle(handle)) {
      vaultHandle = handle;
      currentVaultState.isConnected = true;
      currentVaultState.folderName = handle.name;
      currentVaultState.storageType = 'file-system-access';
      return handle;
    }

    return null;
  } catch {
    return null;
  }
}

export async function requestVaultPermission(): Promise<boolean> {
  if (!vaultHandle) return false;
  return requestPermissionOnHandle(vaultHandle);
}

async function ensureFoldersExist(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    await handle.getDirectoryHandle(CHATS_FOLDER, { create: true });
  } catch (e) {
    console.warn('Could not create chats folder:', e);
  }
  try {
    await handle.getDirectoryHandle(MEMORY_FOLDER, { create: true });
  } catch (e) {
    console.warn('Could not create memory folder:', e);
  }
  try {
    await handle.getDirectoryHandle(WEBSCRAPER_FOLDER, { create: true });
  } catch (e) {
    console.warn('Could not create webscrape folder:', e);
  }
}

async function getOrCreateFolder(
  parentHandle: FileSystemDirectoryHandle,
  folderName: string
): Promise<FileSystemDirectoryHandle> {
  return parentHandle.getDirectoryHandle(folderName, { create: true });
}

// ─── Attachment blob I/O ──────────────────────────────────────────────────
// Data-URL attachments are stored as raw files under `attachments/{convId}/`
// so chat markdown stays small. FSA mode writes real files; fallback mode
// writes IndexedDB entries (same relative path).

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToDataUrl(buffer: ArrayBuffer, mimeType: string): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

async function writeBlobToVault(
  handle: FileSystemDirectoryHandle,
  path: string,
  dataUrl: string
): Promise<void> {
  if (!isSafeAttachmentPath(path)) return;
  const segments = path.split('/');
  let dir = handle;
  for (let i = 0; i < segments.length - 1; i++) {
    dir = await getOrCreateFolder(dir, segments[i]);
  }
  const fileHandle = await dir.getFileHandle(segments[segments.length - 1], { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(dataUrlToBytes(dataUrl).buffer as ArrayBuffer);
  await writable.close();
}

async function readBlobFromVault(
  handle: FileSystemDirectoryHandle,
  path: string
): Promise<ArrayBuffer | null> {
  if (!isSafeAttachmentPath(path)) return null;
  const segments = path.split('/');
  try {
    let dir = handle;
    for (let i = 0; i < segments.length - 1; i++) {
      dir = await getOrCreateFolder(dir, segments[i]);
    }
    const fileHandle = await dir.getFileHandle(segments[segments.length - 1]);
    const file = await fileHandle.getFile();
    return (await file.arrayBuffer()) as ArrayBuffer;
  } catch {
    return null;
  }
}

// ─── Corruption recovery ───────────────────────────────────────────────────
// A chat file that fails to parse is parked as `<name>.corrupt` instead of
// being silently dropped, so no user data is ever lost to a partial write.

async function parkCorruptFile(vault: IndexedDBVault, filePath: string, text: string): Promise<void> {
  console.warn(`[Vault] Unparseable conversation, parking: ${filePath}`);
  await vault.saveFile(`${filePath}.corrupt`, new TextEncoder().encode(text).buffer);
  await vault.deleteFile(filePath);
}

async function parkCorruptFileFSA(
  chatsFolder: FileSystemDirectoryHandle,
  name: string,
  text: string
): Promise<void> {
  console.warn(`[Vault] Unparseable conversation, parking: ${name}`);
  try {
    const corruptHandle = await chatsFolder.getFileHandle(`${name}.corrupt`, { create: true });
    const writable = await corruptHandle.createWritable();
    await writable.write(text);
    await writable.close();
    await chatsFolder.removeEntry(name);
  } catch (e) {
    console.warn(`[Vault] Could not park corrupt file ${name}:`, e);
  }
}

export async function saveConversationToVault(conv: Conversation): Promise<boolean> {
  // Extract embedded image data-URLs into the attachments folder first,
  // so chat markdown stays small and readable. externalizeAttachments
  // validates the conversation id before any blob path is built or written.
  let stripped: Conversation;
  let blobs: ReturnType<typeof externalizeAttachments>['blobs'];
  try {
    ({ conv: stripped, blobs } = externalizeAttachments(conv));
  } catch (err) {
    console.error('[Vault] Refusing to save conversation with unsafe id:', conv.id, err);
    return false;
  }

  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      for (const blob of blobs) {
        await indexedDBVault.saveFile(blob.path, dataUrlToBytes(blob.dataUrl).buffer as ArrayBuffer);
      }
      const fileName = `${CHATS_FOLDER}/${conversationFileName(stripped)}`;
      const content = conversationToMarkdown(stripped);
      const encoder = new TextEncoder();
      await indexedDBVault.saveFile(fileName, encoder.encode(content).buffer);
      
      // Update storage info
      const storageInfo = await indexedDBVault.getStorageInfo();
      currentVaultState.storageInfo = storageInfo;
      
      return true;
    } catch (err) {
      console.error('[Vault] Failed to save conversation to fallback:', err);
      return false;
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return false;

  try {
    for (const blob of blobs) {
      await writeBlobToVault(handle, blob.path, blob.dataUrl);
    }
    const chatsFolder = await getOrCreateFolder(handle, CHATS_FOLDER);
    const fileName = `${conversationFileName(stripped)}`;
    const markdown = conversationToMarkdown(stripped);
    // Atomic write: write a temp file, then move() it over the target so a
    // crash mid-write can never leave a truncated conversation.
    const tmpHandle = await chatsFolder.getFileHandle(`.${fileName}.tmp`, { create: true });
    const writable = await tmpHandle.createWritable();
    await writable.write(markdown);
    await writable.close();
    if (typeof (tmpHandle as any).move === 'function') {
      try {
        // move() atomically replaces the target when it exists.
        await (tmpHandle as any).move(chatsFolder, fileName);
      } catch {
        // move() can fail on some browsers; fall back to a plain write.
        await chatsFolder.removeEntry(`.${fileName}.tmp`, { recursive: false });
        const fileHandle = await chatsFolder.getFileHandle(fileName, { create: true });
        const direct = await fileHandle.createWritable();
        await direct.write(markdown);
        await direct.close();
      }
    } else {
      const fileHandle = await chatsFolder.getFileHandle(fileName, { create: true });
      const direct = await fileHandle.createWritable();
      await direct.write(markdown);
      await direct.close();
      await chatsFolder.removeEntry(`.${fileName}.tmp`, { recursive: false });
    }
    return true;
  } catch (err) {
    console.error('Failed to save conversation to vault:', err);
    return false;
  }
}

export async function loadConversationsFromVault(): Promise<Conversation[]> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const files = await indexedDBVault.listFiles(`${CHATS_FOLDER}/`);
      const conversations: Conversation[] = [];

      for (const filePath of files) {
        if (filePath.endsWith('.md')) {
          try {
            const content = await indexedDBVault.readFile(filePath);
            if (content) {
              const decoder = new TextDecoder();
              const text = decoder.decode(content);
              const conv = markdownToConversation(text, filePath);
              if (conv && conv.messages.length > 0) {
                // Resolve relative attachment markers back to data URLs.
                const convWithAttachments = await inlineAttachments(conv, async (path, mimeType) => {
                  const buffer = await indexedDBVault.readFile(path);
                  return buffer ? bytesToDataUrl(buffer, mimeType) : null;
                });
                conversations.push(convWithAttachments);
              } else {
                await parkCorruptFile(indexedDBVault, filePath, text);
              }
            }
          } catch (e) {
            console.warn(`[Vault] Failed to read file: ${filePath}`, e);
          }
        }
      }

      return conversations.sort((a, b) => b.updatedAt - a.updatedAt);
    } catch (err) {
      console.error('[Vault] Failed to load conversations from fallback:', err);
      return [];
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return [];

  try {
    const chatsFolder = await getOrCreateFolder(handle, CHATS_FOLDER);
    const conversations: Conversation[] = [];

    for await (const entry of (chatsFolder as any).values()) {
      if (entry.kind === 'file' && entry.name.endsWith('.md')) {
        try {
          const file = await entry.getFile();
          const content = await file.text();
          const conv = markdownToConversation(content, entry.name);
          if (conv && conv.messages.length > 0) {
            // Resolve relative attachment markers back to data URLs.
            const convWithAttachments = await inlineAttachments(conv, async (path, mimeType) => {
              const buffer = await readBlobFromVault(handle, path);
              return buffer ? bytesToDataUrl(buffer, mimeType) : null;
            });
            conversations.push(convWithAttachments);
          } else {
            await parkCorruptFileFSA(chatsFolder, entry.name, content);
          }
        } catch (e) {
          console.warn(`Failed to read file: ${entry.name}`, e);
        }
      }
    }

    return conversations.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (err) {
    console.error('Failed to load conversations from vault:', err);
    return [];
  }
}

export interface VaultSearchResult {
  conv: Conversation;
  /** Messages (with attachments) that contain the query. */
  matches: ChatMessage[];
}

/**
 * Vault-wide text search over chat markdown. Case-insensitive substring
 * match on message content. Only chat files are scanned (memory/scrapes
 * are out of scope for a lazy first pass — add them when search is
 * actually used beyond the Sidebar).
 */
export async function searchVault(query: string): Promise<VaultSearchResult[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  if (currentVaultState.isFallbackMode && indexedDBVault) {
    const files = await indexedDBVault.listFiles(`${CHATS_FOLDER}/`);
    const results: VaultSearchResult[] = [];
    for (const filePath of files) {
      if (!filePath.endsWith('.md')) continue;
      try {
        const content = await indexedDBVault.readFile(filePath);
        if (!content) continue;
        const conv = markdownToConversation(new TextDecoder().decode(content), filePath);
        if (!conv) continue;
        const matches = conv.messages.filter((m) => m.content.toLowerCase().includes(q));
        if (matches.length > 0) {
          const convWithAttachments = await inlineAttachments(conv, async (path, mimeType) => {
            const buffer = await indexedDBVault.readFile(path);
            return buffer ? bytesToDataUrl(buffer, mimeType) : null;
          });
          results.push({ conv: convWithAttachments, matches });
        }
      } catch {
        // Skip unreadable files
      }
    }
    return results.sort((a, b) => b.conv.updatedAt - a.conv.updatedAt);
  }

  const handle = await restoreVaultHandle();
  if (!handle) return [];
  try {
    const chatsFolder = await getOrCreateFolder(handle, CHATS_FOLDER);
    const results: VaultSearchResult[] = [];
    for await (const entry of (chatsFolder as any).values()) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.md')) continue;
      try {
        const file = await entry.getFile();
        const conv = markdownToConversation(await file.text(), entry.name);
        if (!conv) continue;
        const matches = conv.messages.filter((m) => m.content.toLowerCase().includes(q));
        if (matches.length > 0) {
          const convWithAttachments = await inlineAttachments(conv, async (path, mimeType) => {
            const buffer = await readBlobFromVault(handle, path);
            return buffer ? bytesToDataUrl(buffer, mimeType) : null;
          });
          results.push({ conv: convWithAttachments, matches });
        }
      } catch {
        // Skip unreadable files
      }
    }
    return results.sort((a, b) => b.conv.updatedAt - a.conv.updatedAt);
  } catch (err) {
    console.error('Failed to search vault:', err);
    return [];
  }
}

export interface VaultDiagnostics {
  chatFileCount: number;
  parseableCount: number;
  corruptCount: number;
  attachmentCount: number;
  trashCount: number;
  storageInfo: StorageInfo | null;
}

/**
 * Vault Doctor scan: counts chat files, how many parse, how many were
 * parked as corrupt, plus attachment/trash counts. Pure-ish: reads
 * vault metadata only, never mutates.
 */
export async function diagnoseVault(): Promise<VaultDiagnostics> {
  let chatFileCount = 0;
  let parseableCount = 0;
  let corruptCount = 0;
  let attachmentCount = 0;
  let trashCount = 0;
  let storageInfo: StorageInfo | null = null;

  if (currentVaultState.isFallbackMode && indexedDBVault) {
    const files = await indexedDBVault.listFiles('');
    for (const f of files) {
      if (f.startsWith(`${CHATS_FOLDER}/`)) {
        // Parked files are `<name>.md.corrupt` — check corrupt before .md,
        // or they fall through both filters and corruptCount stays 0.
        if (f.endsWith('.corrupt')) {
          chatFileCount++;
          corruptCount++;
        } else if (f.endsWith('.md')) {
          chatFileCount++;
          const bytes = await indexedDBVault.readFile(f);
          if (bytes && markdownToConversation(new TextDecoder().decode(bytes), f)) parseableCount++;
        }
      } else if (f.startsWith('attachments/')) {
        attachmentCount++;
      } else if (f.startsWith(`${TRASH_FOLDER}/`)) {
        trashCount++;
      }
    }
    storageInfo = await indexedDBVault.getStorageInfo();
  } else {
    const handle = await restoreVaultHandle();
    if (handle) {
      const chatsFolder = await getOrCreateFolder(handle, CHATS_FOLDER);
      for await (const entry of (chatsFolder as any).values()) {
        if (entry.kind !== 'file') continue;
        // Parked files are `<name>.md.corrupt`: let them past the .md filter
        // so they count as corrupt instead of vanishing from diagnostics.
        if (!entry.name.endsWith('.md') && !entry.name.endsWith('.corrupt')) continue;
        chatFileCount++;
        if (entry.name.endsWith('.corrupt')) {
          corruptCount++;
          continue;
        }
        const file = await entry.getFile();
        if (markdownToConversation(await file.text(), entry.name)) parseableCount++;
      }
      try {
        const attachmentsFolder = await getOrCreateFolder(handle, 'attachments');
        for await (const convDir of (attachmentsFolder as any).values()) {
          if (convDir.kind === 'directory') {
            for await (const _f of (convDir as any).values()) attachmentCount++;
          }
        }
      } catch {
        // no attachments folder yet
      }
      try {
        const trashFolder = await getOrCreateFolder(handle, TRASH_FOLDER);
        for await (const entry of (trashFolder as any).values()) {
          if (entry.kind === 'file') trashCount++;
        }
      } catch {
        // no trash folder yet
      }
      storageInfo = await getVaultStorageInfo();
    }
  }

  return { chatFileCount, parseableCount, corruptCount, attachmentCount, trashCount, storageInfo };
}

export async function deleteConversationFromVault(conv: Conversation): Promise<boolean> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const fileName = `${CHATS_FOLDER}/${conversationFileName(conv)}`;
      const content = await indexedDBVault.readFile(fileName);
      if (content) {
        // Trash = copy into .trash/ then delete the original (IndexedDB
        // has no rename primitive).
        await indexedDBVault.saveFile(`${TRASH_FOLDER}/${conversationFileName(conv)}`, content);
      }
      await indexedDBVault.deleteFile(fileName);

      // Update storage info
      const storageInfo = await indexedDBVault.getStorageInfo();
      currentVaultState.storageInfo = storageInfo;

      return true;
    } catch (err) {
      console.error('[Vault] Failed to delete conversation from fallback:', err);
      return false;
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return false;

  try {
    const chatsFolder = await getOrCreateFolder(handle, CHATS_FOLDER);
    const fileName = `${conversationFileName(conv)}`;
    const trashFolder = await getOrCreateFolder(handle, TRASH_FOLDER);
    const fileHandle = await chatsFolder.getFileHandle(fileName);
    if (typeof (fileHandle as any).move === 'function') {
      try {
        await (fileHandle as any).move(trashFolder, fileName);
        return true;
      } catch {
        // fall through to copy+delete
      }
    }
    const file = await fileHandle.getFile();
    const trashHandle = await trashFolder.getFileHandle(fileName, { create: true });
    const writable = await trashHandle.createWritable();
    await writable.write(await file.text());
    await writable.close();
    await chatsFolder.removeEntry(fileName);
    return true;
  } catch (err) {
    console.error('Failed to delete conversation from vault:', err);
    return false;
  }
}

export interface TrashedConversation {
  conv: Conversation;
  fileName: string;
}

/** List conversations parked in `.trash/`. */
export async function listTrashedConversations(): Promise<TrashedConversation[]> {
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    const files = await indexedDBVault.listFiles(`${TRASH_FOLDER}/`);
    const trashed: TrashedConversation[] = [];
    for (const filePath of files) {
      if (!filePath.endsWith('.md')) continue;
      try {
        const content = await indexedDBVault.readFile(filePath);
        if (!content) continue;
        const conv = markdownToConversation(new TextDecoder().decode(content), filePath);
        if (conv) trashed.push({ conv, fileName: filePath });
      } catch {
        // skip
      }
    }
    return trashed.sort((a, b) => b.conv.updatedAt - a.conv.updatedAt);
  }

  const handle = await restoreVaultHandle();
  if (!handle) return [];
  try {
    const trashFolder = await getOrCreateFolder(handle, TRASH_FOLDER);
    const trashed: TrashedConversation[] = [];
    for await (const entry of (trashFolder as any).values()) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.md')) continue;
      try {
        const file = await entry.getFile();
        const conv = markdownToConversation(await file.text(), entry.name);
        if (conv) trashed.push({ conv, fileName: entry.name });
      } catch {
        // skip
      }
    }
    return trashed.sort((a, b) => b.conv.updatedAt - a.conv.updatedAt);
  } catch (err) {
    console.error('Failed to list trashed conversations:', err);
    return [];
  }
}

/** Restore a trashed conversation back into `chats/`. */
export async function restoreTrashedConversation(fileName: string): Promise<boolean> {
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const content = await indexedDBVault.readFile(`${TRASH_FOLDER}/${fileName}`);
      if (!content) return false;
      await indexedDBVault.saveFile(`${CHATS_FOLDER}/${fileName}`, content);
      await indexedDBVault.deleteFile(`${TRASH_FOLDER}/${fileName}`);
      return true;
    } catch (err) {
      console.error('[Vault] Failed to restore conversation:', err);
      return false;
    }
  }

  const handle = await restoreVaultHandle();
  if (!handle) return false;
  try {
    const trashFolder = await getOrCreateFolder(handle, TRASH_FOLDER);
    const chatsFolder = await getOrCreateFolder(handle, CHATS_FOLDER);
    const trashHandle = await trashFolder.getFileHandle(fileName);
    if (typeof (trashHandle as any).move === 'function') {
      try {
        await (trashHandle as any).move(chatsFolder, fileName);
        return true;
      } catch {
        // fall through to copy+delete
      }
    }
    const file = await trashHandle.getFile();
    const chatsHandle = await chatsFolder.getFileHandle(fileName, { create: true });
    const writable = await chatsHandle.createWritable();
    await writable.write(await file.text());
    await writable.close();
    await trashFolder.removeEntry(fileName);
    return true;
  } catch (err) {
    console.error('Failed to restore conversation:', err);
    return false;
  }
}

export interface ModelMemory {
  modelId: string;
  provider: string;
  context: string;
  lastUpdated: number;
}

export interface UserMemory {
  name?: string;
  facts: string[];
  preferences: Record<string, string>;
}

export async function saveModelMemory(memory: ModelMemory): Promise<boolean> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const fileName = `${MEMORY_FOLDER}/${memory.provider}-${memory.modelId.replace(/[^a-zA-Z0-9]/g, '-')}.json`;
      const encoder = new TextEncoder();
      await indexedDBVault.saveFile(fileName, encoder.encode(JSON.stringify(memory, null, 2)).buffer);
      return true;
    } catch (err) {
      console.error('[Vault] Failed to save model memory to fallback:', err);
      return false;
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return false;

  try {
    const memoryFolder = await getOrCreateFolder(handle, MEMORY_FOLDER);
    const fileName = `${memory.provider}-${memory.modelId.replace(/[^a-zA-Z0-9]/g, '-')}.json`;
    const fileHandle = await memoryFolder.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(JSON.stringify(memory, null, 2));
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function loadModelMemories(): Promise<ModelMemory[]> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const files = await indexedDBVault.listFiles(`${MEMORY_FOLDER}/`);
      const memories: ModelMemory[] = [];

      for (const filePath of files) {
        if (filePath.endsWith('.json') && !filePath.includes('user-memory')) {
          try {
            const content = await indexedDBVault.readFile(filePath);
            if (content) {
              const decoder = new TextDecoder();
              const memory = JSON.parse(decoder.decode(content)) as ModelMemory;
              if (memory.modelId && memory.context) {
                memories.push(memory);
              }
            }
          } catch {
            // skip invalid files
          }
        }
      }

      return memories;
    } catch {
      return [];
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return [];

  try {
    const memoryFolder = await getOrCreateFolder(handle, MEMORY_FOLDER);
    const memories: ModelMemory[] = [];

    for await (const entry of (memoryFolder as any).values()) {
      if (entry.kind === 'file' && entry.name.endsWith('.json') && entry.name !== 'user-memory.json') {
        try {
          const file = await entry.getFile();
          const content = await file.text();
          const memory = JSON.parse(content) as ModelMemory;
          if (memory.modelId && memory.context) {
            memories.push(memory);
          }
        } catch {
          // skip invalid files
        }
      }
    }

    return memories;
  } catch {
    return [];
  }
}

export async function saveUserMemory(memory: UserMemory): Promise<boolean> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const fileName = `${MEMORY_FOLDER}/user-memory.json`;
      const encoder = new TextEncoder();
      await indexedDBVault.saveFile(fileName, encoder.encode(JSON.stringify(memory, null, 2)).buffer);
      return true;
    } catch (err) {
      console.error('[Vault] Failed to save user memory to fallback:', err);
      return false;
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return false;

  try {
    const memoryFolder = await getOrCreateFolder(handle, MEMORY_FOLDER);
    const fileHandle = await memoryFolder.getFileHandle('user-memory.json', { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(JSON.stringify(memory, null, 2));
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function loadUserMemory(): Promise<UserMemory | null> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const fileName = `${MEMORY_FOLDER}/user-memory.json`;
      const content = await indexedDBVault.readFile(fileName);
      if (content) {
        const decoder = new TextDecoder();
        return JSON.parse(decoder.decode(content)) as UserMemory;
      }
      return null;
    } catch {
      return null;
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return null;

  try {
    const memoryFolder = await getOrCreateFolder(handle, MEMORY_FOLDER);
    const fileHandle = await memoryFolder.getFileHandle('user-memory.json');
    const file = await fileHandle.getFile();
    const content = await file.text();
    return JSON.parse(content) as UserMemory;
  } catch {
    return null;
  }
}

export interface VaultEnv {
  OPENROUTER_API_KEY?: string;
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GROK_API_KEY?: string;
  SKILL_GENERATION_MODEL?: string;
  SKILL_GENERATION_PROVIDER?: string;
  MEMORY_PROCESSING_MODEL?: string;
  MEMORY_PROCESSING_PROVIDER?: string;
  MEMORY_AUTO_ENABLED?: string;
  MEMORY_INTERVAL_MINUTES?: string;
  [key: string]: string | undefined;
}

export async function saveEnvToVault(env: VaultEnv): Promise<boolean> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      // First load existing .env content
      let existingEnv: VaultEnv = {};
      try {
        const content = await indexedDBVault.readFile('.env');
        if (content) {
          const decoder = new TextDecoder();
          const text = decoder.decode(content);
          const lines = text.split('\n');
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) continue;
            const eqIndex = trimmed.indexOf('=');
            if (eqIndex > 0) {
              const key = trimmed.slice(0, eqIndex).trim();
              const value = trimmed.slice(eqIndex + 1).trim();
              if (key && value) {
                existingEnv[key as keyof VaultEnv] = value;
              }
            }
          }
        }
      } catch {
        // .env doesn't exist yet, that's fine
      }

      // Merge new values with existing
      const mergedEnv: VaultEnv = { ...existingEnv, ...env };

      // Write merged content
      const lines: string[] = [
        '# SlimeAI Environment Variables',
        '# Do not commit this file to version control',
        '',
      ];

      for (const [key, value] of Object.entries(mergedEnv)) {
        if (value) {
          lines.push(`${key}=${value}`);
        }
      }

      const encoder = new TextEncoder();
      await indexedDBVault.saveFile('.env', encoder.encode(lines.join('\n')).buffer);
      return true;
    } catch (err) {
      console.error('[Vault] Failed to save .env to fallback:', err);
      return false;
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return false;

  try {
    // First load existing .env content
    let existingEnv: VaultEnv = {};
    try {
      const fileHandle = await handle.getFileHandle('.env');
      const file = await fileHandle.getFile();
      const content = await file.text();
      
      const lines = content.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        
        const eqIndex = trimmed.indexOf('=');
        if (eqIndex > 0) {
          const key = trimmed.slice(0, eqIndex).trim();
          const value = trimmed.slice(eqIndex + 1).trim();
          if (key && value) {
            existingEnv[key as keyof VaultEnv] = value;
          }
        }
      }
    } catch {
      // .env doesn't exist yet, that's fine
    }

    // Merge new values with existing
    const mergedEnv: VaultEnv = { ...existingEnv, ...env };

    // Write merged content
    const lines: string[] = [
      '# SlimeAI Environment Variables',
      '# Do not commit this file to version control',
      '',
    ];

    for (const [key, value] of Object.entries(mergedEnv)) {
      if (value) {
        lines.push(`${key}=${value}`);
      }
    }

    const fileHandle = await handle.getFileHandle('.env', { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(lines.join('\n'));
    await writable.close();
    return true;
  } catch (err) {
    console.error('Failed to save .env to vault:', err);
    return false;
  }
}

export async function loadEnvFromVault(): Promise<VaultEnv> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const content = await indexedDBVault.readFile('.env');
      if (content) {
        const decoder = new TextDecoder();
        const text = decoder.decode(content);

        const env: VaultEnv = {};
        const lines = text.split('\n');

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) continue;

          const eqIndex = trimmed.indexOf('=');
          if (eqIndex > 0) {
            const key = trimmed.slice(0, eqIndex).trim();
            const value = trimmed.slice(eqIndex + 1).trim();
            if (key && value) {
              env[key as keyof VaultEnv] = value;
            }
          }
        }

        return env;
      }
      return {};
    } catch {
      return {};
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return {};

  try {
    const fileHandle = await handle.getFileHandle('.env');
    const file = await fileHandle.getFile();
    const content = await file.text();

    const env: VaultEnv = {};
    const lines = content.split('\n');

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;

      const eqIndex = trimmed.indexOf('=');
      if (eqIndex > 0) {
        const key = trimmed.slice(0, eqIndex).trim();
        const value = trimmed.slice(eqIndex + 1).trim();
        if (key && value) {
          env[key as keyof VaultEnv] = value;
        }
      }
    }

    return env;
  } catch {
    return {};
  }
}

export async function deleteEnvFromVault(): Promise<boolean> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      await indexedDBVault.deleteFile('.env');
      return true;
    } catch {
      return false;
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return false;

  try {
    await handle.removeEntry('.env');
    return true;
  } catch {
    return false;
  }
}

export async function syncToVault(
  conversations: Conversation[]
): Promise<{ synced: number; failed: number }> {
  // Handle fallback mode
  if (currentVaultState.isFallbackMode) {
    let synced = 0;
    let failed = 0;

    for (const conv of conversations) {
      try {
        const success = await saveConversationToVault(conv);
        if (success) synced++;
        else failed++;
      } catch {
        failed++;
      }
    }

    return { synced, failed };
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return { synced: 0, failed: 0 };

  let synced = 0;
  let failed = 0;

  for (const conv of conversations) {
    try {
      const success = await saveConversationToVault(conv);
      if (success) synced++;
      else failed++;
    } catch {
      failed++;
    }
  }

  return { synced, failed };
}

export function isVaultConnected(): boolean {
  // Check both FSA handle and fallback mode
  return vaultHandle !== null || (currentVaultState.isFallbackMode && currentVaultState.isConnected);
}

/* ── Tool Levels Storage ── */

const TOOL_LEVELS_FILE = 'tool-levels.json';

export async function saveToolLevelsToVault(levels: Record<string, any>): Promise<boolean> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const fileName = `${DATA_FOLDER}/${TOOL_LEVELS_FILE}`;
      const encoder = new TextEncoder();
      await indexedDBVault.saveFile(fileName, encoder.encode(JSON.stringify(levels, null, 2)).buffer);
      return true;
    } catch (err) {
      console.error('[Vault] Failed to save tool levels to fallback:', err);
      return false;
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return false;

  try {
    const dataFolder = await getOrCreateFolder(handle, DATA_FOLDER);
    const fileHandle = await dataFolder.getFileHandle(TOOL_LEVELS_FILE, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(JSON.stringify(levels, null, 2));
    await writable.close();
    return true;
  } catch (err) {
    console.error('Failed to save tool levels to vault:', err);
    return false;
  }
}

export async function loadToolLevelsFromVault(): Promise<Record<string, any>> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const fileName = `${DATA_FOLDER}/${TOOL_LEVELS_FILE}`;
      const content = await indexedDBVault.readFile(fileName);
      if (content) {
        const decoder = new TextDecoder();
        return JSON.parse(decoder.decode(content));
      }
      return {};
    } catch {
      return {};
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return {};

  try {
    const dataFolder = await getOrCreateFolder(handle, DATA_FOLDER);
    const fileHandle = await dataFolder.getFileHandle(TOOL_LEVELS_FILE);
    const file = await fileHandle.getFile();
    const content = await file.text();
    return JSON.parse(content);
  } catch (err) {
    // File doesn't exist yet - return empty
    return {};
  }
}

export function getVaultName(): string | null {
  // Return name for fallback mode or FSA mode
  if (currentVaultState.isFallbackMode) {
    return 'IndexedDB Storage (Fallback)';
  }
  return vaultHandle?.name || null;
}

/* ── Web Scraper Storage ── */

export interface WebScrapedPage {
  title: string;
  url: string;
  snippet: string;
  content: string;
  scrapedAt: string;
  query: string;
}

// Helper to parse scraped markdown content
function parseScrapedMarkdown(
  content: string,
  fileName: string,
  lastModified: number
): { query: string; pages: WebScrapedPage[]; savedAt: number; fileName: string } | null {
  // Extract frontmatter
  const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---\n/);
  if (!frontmatterMatch) return null;
  
  let query = '';
  let savedAt = 0;
  let pageCount = 0;
  
  const fmLines = frontmatterMatch[1].split('\n');
  for (const line of fmLines) {
    if (line.startsWith('query:')) {
      query = line.replace('query:', '').trim().replace(/^["']|["']$/g, '');
    } else if (line.startsWith('savedAt:')) {
      savedAt = parseInt(line.replace('savedAt:', '').trim(), 10);
    } else if (line.startsWith('pages:')) {
      pageCount = parseInt(line.replace('pages:', '').trim(), 10);
    }
  }
  
  // Parse pages from markdown sections
  const pages: WebScrapedPage[] = [];
  const sections = content.split(/^##\s+\d+\.\s+/m).filter(Boolean);
  
  for (const section of sections) {
    if (!section.trim()) continue;
    
    // Extract URL from **URL:** <...>
    const urlMatch = section.match(/\*\*URL:\*\*\s*<(.+)>/);
    const scrapedAtMatch = section.match(/\*\*Scraped:\*\*\s*(.+)/);
    
    // Get title from first line (after ##)
    const titleMatch = section.match(/^#?\s*(.+?)(?:\n|$)/);
    const title = titleMatch ? titleMatch[1].trim() : 'Untitled';
    
    // Get content between "### Content" and next "---"
    const contentMatch = section.match(/### Content\s*\n\n([\s\S]*?)(?=\n---|\n##|\n*$)/);
    const pageContent = contentMatch ? contentMatch[1].trim() : '';
    
    // Generate snippet from first 200 chars of content
    const snippet = pageContent.slice(0, 200).replace(/[#*]/g, '').trim();
    
    if (urlMatch) {
      pages.push({
        title,
        url: urlMatch[1],
        snippet,
        content: pageContent,
        scrapedAt: scrapedAtMatch ? scrapedAtMatch[1].trim() : new Date().toISOString(),
        query,
      });
    }
  }
  
  if (pages.length > 0) {
    return {
      query: query || fileName.replace('.md', ''),
      pages,
      savedAt: savedAt || lastModified,
      fileName,
    };
  }
  
  return null;
}

export async function saveScrapedPagesToVault(
  pages: WebScrapedPage[],
  query: string
): Promise<boolean> {
  // Create filename based on query and timestamp
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const safeQuery = query.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 50);
  const fileName = `${safeQuery}_${timestamp}.md`;
  
  // Generate markdown content
  const lines: string[] = [
    `---`,
    `query: "${query}"`,
    `savedAt: ${Date.now()}`,
    `pages: ${pages.length}`,
    `---`,
    ``,
    `# Search Results: "${query}"`,
    ``,
    `**Date:** ${new Date().toISOString()}`,
    `**Pages:** ${pages.length}`,
    ``,
    `---`,
    ``,
  ];
  
  pages.forEach((p, i) => {
    lines.push(`## ${i + 1}. ${p.title}`);
    lines.push(``);
    lines.push(`**URL:** <${p.url}>`);
    lines.push(`**Scraped:** ${p.scrapedAt}`);
    lines.push(``);
    lines.push(`### Content`);
    lines.push(``);
    lines.push(p.content);
    lines.push(``);
    lines.push(`---`);
    lines.push(``);
  });
  
  const markdownContent = lines.join('\n');

  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const filePath = `${WEBSCRAPER_FOLDER}/${fileName}`;
      const encoder = new TextEncoder();
      await indexedDBVault.saveFile(filePath, encoder.encode(markdownContent).buffer);
      
      const storageInfo = await indexedDBVault.getStorageInfo();
      currentVaultState.storageInfo = storageInfo;
      
      return true;
    } catch (err) {
      console.error('Failed to save scraped pages to fallback vault:', err);
      return false;
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return false;

  try {
    const webscrapeFolder = await getOrCreateFolder(handle, WEBSCRAPER_FOLDER);
    const fileHandle = await webscrapeFolder.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(markdownContent);
    await writable.close();
    return true;
  } catch (err) {
    console.error('Failed to save scraped pages to vault:', err);
    return false;
  }
}

export interface ScrapeManifest {
  /** Scrape file names (as stored in webscrape/) already ingested into RAG. */
  ingested: string[];
}

const SCRAPE_MANIFEST_PATH = `${WEBSCRAPER_FOLDER}/manifest.json`;

async function readScrapeManifest(): Promise<ScrapeManifest> {
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    const bytes = await indexedDBVault.readFile(SCRAPE_MANIFEST_PATH);
    if (!bytes) return { ingested: [] };
    try {
      return JSON.parse(new TextDecoder().decode(bytes)) as ScrapeManifest;
    } catch {
      return { ingested: [] };
    }
  }
  const handle = await restoreVaultHandle();
  if (!handle) return { ingested: [] };
  try {
    const folder = await getOrCreateFolder(handle, WEBSCRAPER_FOLDER);
    const fileHandle = await folder.getFileHandle('manifest.json');
    const file = await fileHandle.getFile();
    return JSON.parse(await file.text()) as ScrapeManifest;
  } catch {
    return { ingested: [] };
  }
}

async function writeScrapeManifest(manifest: ScrapeManifest): Promise<void> {
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    await indexedDBVault.saveFile(
      SCRAPE_MANIFEST_PATH,
      new TextEncoder().encode(JSON.stringify(manifest)).buffer
    );
    return;
  }
  const handle = await restoreVaultHandle();
  if (!handle) return;
  try {
    const folder = await getOrCreateFolder(handle, WEBSCRAPER_FOLDER);
    const fileHandle = await folder.getFileHandle('manifest.json', { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(JSON.stringify(manifest));
    await writable.close();
  } catch (err) {
    console.warn('Could not write scrape manifest:', err);
  }
}

/**
 * Scrape manifest: tracks which scrape files were already ingested into
 * RAG, so one-click ingest is idempotent.
 */
export async function getScrapeManifest(): Promise<ScrapeManifest> {
  return readScrapeManifest();
}

/** Mark scrape files as ingested (union with existing entries). */
export async function markScrapesIngested(fileNames: string[]): Promise<void> {
  const manifest = await readScrapeManifest();
  const seen = new Set(manifest.ingested);
  for (const f of fileNames) seen.add(f);
  await writeScrapeManifest({ ingested: [...seen] });
}

export async function loadScrapedPagesFromVault(): Promise<{ query: string; pages: WebScrapedPage[]; savedAt: number; fileName: string }[]> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const files = await indexedDBVault.listFiles(`${WEBSCRAPER_FOLDER}/`);
      const scrapedData: { query: string; pages: WebScrapedPage[]; savedAt: number; fileName: string }[] = [];
      
      for (const filePath of files) {
        if (filePath.endsWith('.md')) {
          try {
            const contentBytes = await indexedDBVault.readFile(filePath);
            if (contentBytes) {
              const decoder = new TextDecoder();
              const content = decoder.decode(contentBytes);
              const fileName = filePath.replace(`${WEBSCRAPER_FOLDER}/`, '');
              
              const parsed = parseScrapedMarkdown(content, fileName, Date.now());
              if (parsed) {
                scrapedData.push(parsed);
              }
            }
          } catch (err) {
            console.warn('Failed to read fallback scraped file:', filePath, err);
          }
        }
      }
      
      return scrapedData.sort((a, b) => b.savedAt - a.savedAt);
    } catch (err) {
      console.error('Failed to load scraped pages from fallback vault:', err);
      return [];
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return [];

  try {
    const webscrapeFolder = await getOrCreateFolder(handle, WEBSCRAPER_FOLDER);
    const scrapedData: { query: string; pages: WebScrapedPage[]; savedAt: number; fileName: string }[] = [];

    for await (const entry of (webscrapeFolder as any).values()) {
      if (entry.kind === 'file' && entry.name.endsWith('.md')) {
        try {
          const file = await entry.getFile();
          const content = await file.text();
          
          const parsed = parseScrapedMarkdown(content, entry.name, file.lastModified);
          if (parsed) {
            scrapedData.push(parsed);
          }
        } catch (err) {
          console.warn('Failed to read scraped file:', entry.name, err);
        }
      }
    }

    return scrapedData.sort((a, b) => b.savedAt - a.savedAt);
  } catch (err) {
    console.error('Failed to load scraped pages from vault:', err);
    return [];
  }
}

export async function deleteScrapedFileFromVault(fileName: string): Promise<boolean> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const filePath = `${WEBSCRAPER_FOLDER}/${fileName}`;
      await indexedDBVault.deleteFile(filePath);
      
      const storageInfo = await indexedDBVault.getStorageInfo();
      currentVaultState.storageInfo = storageInfo;
      
      return true;
    } catch (err) {
      console.error('Failed to delete fallback scraped file:', fileName, err);
      return false;
    }
  }

  // Handle File System Access mode
  const handle = await restoreVaultHandle();
  if (!handle) return false;

  try {
    const webscrapeFolder = await getOrCreateFolder(handle, WEBSCRAPER_FOLDER);
    await webscrapeFolder.removeEntry(fileName);
    return true;
  } catch (err) {
    console.error('Failed to delete scraped file from vault:', err);
    return false;
  }
}
