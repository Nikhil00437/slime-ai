import { Conversation, ChatMessage, ProviderType, SidebarBlockType } from '../types';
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

// Frontmatter parsing interfaces
interface ChatFrontmatter {
  id?: string;
  title?: string;
  model?: string;
  models?: string[];
  provider?: ProviderType;
  createdAt?: number;
  updatedAt?: number;
  memoryEnabled?: boolean;
  agentSteps?: unknown[];
  sidebarData?: unknown;
}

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
    const request = store.put(handle, 'default');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve();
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
      return handle;
    }

    if (await requestPermissionOnHandle(handle)) {
      vaultHandle = handle;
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

function formatTimestamp(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toISOString().split('T')[0];
}

function conversationToMarkdown(conv: Conversation): string {
  // Extract all unique model IDs from messages (only for assistant messages)
  const modelIds = [...new Set(
    conv.messages
      .filter(m => m.role === 'assistant' && m.model)
      .map(m => m.model)
  )];
  
  const frontmatterLines = [
    `id: "${conv.id}"`,
    `title: "${conv.title}"`,
    `model: "${conv.modelId}"`,
  ];
  
  if (modelIds.length > 0) {
    frontmatterLines.push(`models: ${JSON.stringify(modelIds)}`);
  }
  
  frontmatterLines.push(
    `provider: "${conv.provider}"`,
    `createdAt: ${conv.createdAt}`,
    `updatedAt: ${conv.updatedAt}`
  );
  
  if (conv.memoryEnabled !== undefined) {
    frontmatterLines.push(`memoryEnabled: ${conv.memoryEnabled}`);
  }
  
  if (conv.agentSteps && conv.agentSteps.length > 0) {
    frontmatterLines.push(`agentSteps: ${JSON.stringify(conv.agentSteps)}`);
  }
  
  // Add sidebar data if present
  if (conv.sidebarData) {
    frontmatterLines.push(`sidebarData: ${JSON.stringify(conv.sidebarData)}`);
  }
  
  const lines: string[] = [
    '---',
    ...frontmatterLines,
    '---',
    '',
  ];

  for (const msg of conv.messages) {
    const role = msg.role === 'user' 
      ? 'User' 
      : msg.role === 'tool' 
        ? 'Tool' 
        : msg.model 
          ? `Assistant: ${msg.model}` 
          : 'Assistant';
    const time = formatTimestamp(msg.timestamp);
    lines.push(`## ${role} (${time})`);
    lines.push('');
    
    if (msg.attachments && msg.attachments.length > 0) {
      for (const att of msg.attachments) {
        if (att.type === 'image') {
          lines.push(`![${att.name}](${att.url})`);
        } else {
          lines.push(`[File: ${att.name}]`);
        }
      }
      lines.push('');
    }

    // Save toolCalls if present
    if (msg.toolCalls && msg.toolCalls.length > 0) {
      lines.push(`[toolCalls: ${JSON.stringify(msg.toolCalls)}]`);
      lines.push('');
    }

    // Save assistantSidebar if present
    if (msg.assistantSidebar) {
      lines.push(`[sidebar: ${msg.assistantSidebar.activeBlock}]`);
      if (msg.assistantSidebar.thinking) {
        lines.push(`[thinking: ${JSON.stringify(msg.assistantSidebar.thinking)}]`);
      }
      if (msg.assistantSidebar.processing) {
        lines.push(`[processing: ${JSON.stringify(msg.assistantSidebar.processing)}]`);
      }
      if (msg.assistantSidebar.coding) {
        lines.push(`[coding: ${JSON.stringify(msg.assistantSidebar.coding)}]`);
      }
      lines.push('');
    }

    // Save compareResponses if present
    if (msg.compareResponses) {
      lines.push(`[compareResponses: ${JSON.stringify(msg.compareResponses)}]`);
      lines.push('');
    }

    lines.push(msg.content);
    lines.push('');
  }

  return lines.join('\n');
}

function markdownToConversation(
  content: string,
  fileName: string
): Conversation | null {
  try {
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---\n/);
    if (!frontmatterMatch) return null;

    const frontmatter: ChatFrontmatter = {};
    const fmLines = frontmatterMatch[1].split('\n');
    for (const line of fmLines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;
      const key = line.slice(0, colonIdx).trim();
      let value = line.slice(colonIdx + 1).trim();

      if (value.startsWith('"') && value.endsWith('"')) {
        value = value.slice(1, -1);
      } else if (value.startsWith('[')) {
        // Handle JSON array for models field
        try {
          (frontmatter as Record<string, unknown>)[key] = JSON.parse(value);
          continue;
        } catch {
          // Not valid JSON, treat as string
        }
      } else if (!isNaN(Number(value))) {
        (frontmatter as Record<string, unknown>)[key] = Number(value);
        continue;
      }

      (frontmatter as Record<string, unknown>)[key] = value;
    }

    const body = content.slice(frontmatterMatch[0].length);
    const messages: ChatMessage[] = [];

    const sections = body.split(/^##\s+/m).filter(Boolean);
    const modelArray = Array.isArray(frontmatter.models) ? frontmatter.models as string[] : [];
    let modelIndex = 0;
    
    for (const section of sections) {
      // Match User, Tool, Assistant: Model, or Assistant roles
      const match = section.match(/^(User|Tool|Assistant:\s*(.+?)|Assistant)\s*\(([^)]+)\)\n([\s\S]*)$/);
      if (match) {
        const headerRole = match[1];
        let role: 'user' | 'assistant' | 'tool';
        let parsedModel = '';

        if (headerRole.toLowerCase() === 'user') {
          role = 'user';
        } else if (headerRole.toLowerCase() === 'tool') {
          role = 'tool';
        } else {
          role = 'assistant';
          if (match[2]) {
            parsedModel = match[2].trim();
          }
        }

        // If assistant message and we have a models array, use the next model
        // Otherwise use the default model
        let messageModel = parsedModel || String(frontmatter.model || '');
        if (role === 'assistant' && !parsedModel && modelArray.length > 0 && modelIndex < modelArray.length) {
          messageModel = modelArray[modelIndex] || messageModel;
          modelIndex = (modelIndex + 1) % modelArray.length; // Cycle through models
        }

        const sectionContent = match[4].trim();

        // Extract sidebar data if present
        let assistantSidebar: any;
        const sidebarMatch = sectionContent.match(/\[sidebar:\s*(.+?)\]/s);
        if (sidebarMatch) {
          const blockType = sidebarMatch[1] as SidebarBlockType;
          
          // Extract specific sidebar content
          const thinkingMatch = sectionContent.match(/\[thinking:\s*({[\s\S]*})\]/s);
          const processingMatch = sectionContent.match(/\[processing:\s*({[\s\S]*})\]/s);
          const codingMatch = sectionContent.match(/\[coding:\s*({[\s\S]*})\]/s);
          
          assistantSidebar = {
            activeBlock: blockType,
            ...(thinkingMatch && { thinking: JSON.parse(thinkingMatch[1]) }),
            ...(processingMatch && { processing: JSON.parse(processingMatch[1]) }),
            ...(codingMatch && { coding: JSON.parse(codingMatch[1]) }),
          };
        }

        // Extract toolCalls if present (handles both objects and arrays)
        let toolCalls: any[] | undefined;
        const toolCallsMatch = sectionContent.match(/\[toolCalls:\s*(\{.*?\}|\[.*?\])/s);
        if (toolCallsMatch) {
          try {
            const parsed = JSON.parse(toolCallsMatch[1]);
            // Ensure it's an array
            toolCalls = Array.isArray(parsed) ? parsed : [parsed];
          } catch {
            // Invalid JSON, ignore
          }
        }

        // Extract toolCallId if present
        let toolCallId: string | undefined;
        const toolCallIdMatch = sectionContent.match(/\[toolCallId:\s*(.+?)\]/s);
        if (toolCallIdMatch) {
          toolCallId = toolCallIdMatch[1].trim();
        }

        // Extract compareResponses if present
        let compareResponses: any;
        const compareMatch = sectionContent.match(/\[compareResponses:\s*(\{[\s\S]*?\})\]/s);
        if (compareMatch) {
          try {
            compareResponses = JSON.parse(compareMatch[1]);
          } catch {
            // ignore
          }
        }

        // Remove the sidebar, toolCalls, compareResponses, and toolCallId markers from content
        let cleanContent = sectionContent
          .replace(/\[sidebar:\s*.+?\]/gs, '')
          .replace(/\[thinking:\s*{[\s\S]*}\]/gs, '')
          .replace(/\[processing:\s*{[\s\S]*}\]/gs, '')
          .replace(/\[coding:\s*{[\s\S]*}\]/gs, '')
          .replace(/\[toolCalls:\s*(\{.*?\}|\[.*?\])\]/gs, '')
          .replace(/\[toolCallId:\s*.*?\]/gs, '')
          .replace(/\[compareResponses:\s*\{[\s\S]*?\}\]/gs, '')
          .trim();

        messages.push({
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          role,
          content: cleanContent,
          model: messageModel,
          provider: frontmatter.provider || 'ollama',
          timestamp: new Date(match[3]).getTime(),
          toolCalls,
          toolCallId,
          assistantSidebar,
          compareResponses,
        });
      }
    }

    return {
      id: String(frontmatter.id || fileName.replace('.md', '')),
      title: String(frontmatter.title || 'Untitled'),
      messages,
      createdAt: frontmatter.createdAt || Date.now(),
      updatedAt: frontmatter.updatedAt || Date.now(),
      modelId: String(frontmatter.model || ''),
      provider: frontmatter.provider || 'ollama',
      modelIds: frontmatter.models,
      memoryEnabled: String(frontmatter.memoryEnabled) === 'true',
      agentSteps: Array.isArray(frontmatter.agentSteps) ? frontmatter.agentSteps as Conversation['agentSteps'] : undefined,
      sidebarData: frontmatter.sidebarData as Conversation['sidebarData'],
    };
  } catch {
    return null;
  }
}

export async function saveConversationToVault(conv: Conversation): Promise<boolean> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const fileName = `${CHATS_FOLDER}/${formatDate(conv.createdAt)}-${conv.id}.md`;
      const content = conversationToMarkdown(conv);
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
    const chatsFolder = await getOrCreateFolder(handle, CHATS_FOLDER);
    const fileName = `${formatDate(conv.createdAt)}-${conv.id}.md`;
    const fileHandle = await chatsFolder.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(conversationToMarkdown(conv));
    await writable.close();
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
                conversations.push(conv);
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
            conversations.push(conv);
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

export async function deleteConversationFromVault(conv: Conversation): Promise<boolean> {
  // Handle fallback mode (IndexedDB)
  if (currentVaultState.isFallbackMode && indexedDBVault) {
    try {
      const fileName = `${CHATS_FOLDER}/${formatDate(conv.createdAt)}-${conv.id}.md`;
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
    const fileName = `${formatDate(conv.createdAt)}-${conv.id}.md`;
    await chatsFolder.removeEntry(fileName);
    return true;
  } catch (err) {
    console.error('Failed to delete conversation from vault:', err);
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
