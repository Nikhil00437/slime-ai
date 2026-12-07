/**
 * IndexedDB Vault Fallback
 * Provides vault storage for browsers without File System Access API support
 * (Firefox, Safari, etc.)
 */

import { getFallbackStorageLimit } from './browserDetection';

const DB_NAME = 'slime-ai-vault';
const DB_VERSION = 1;
const STORE_NAME = 'files';
const METADATA_STORE = 'metadata';

export interface VaultFile {
  path: string;
  content: ArrayBuffer;
  mimeType: string;
  size: number;
  createdAt: number;
  updatedAt: number;
}

const IMPORT_ALLOWED_PREFIXES = ['chats/', 'attachments/', 'memory/', 'webscrape/', 'data/', '.trash/'];

/**
 * A vault-relative import path must stay inside the vault: relative POSIX
 * path, no traversal/absolute/backslash tricks, under a known vault folder
 * (or a single root-level file name).
 */
function isSafeImportPath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length === 0 || path.length > 1024) return false;
  if (path.includes('\\') || path.includes('\0')) return false;
  const segments = path.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) return false;
  return segments.length === 1 || IMPORT_ALLOWED_PREFIXES.some((p) => path.startsWith(p));
}

function isByteArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((n) => Number.isInteger(n) && n >= 0 && n <= 255);
}

export interface VaultMetadata {
  key: string;
  value: string | number | boolean;
}

export interface StorageInfo {
  used: number;
  available: number;
  fileCount: number;
  isNearLimit: boolean;
}

/**
 * Run a write transaction and resolve only when IndexedDB has committed it.
 *
 * Resolving from `request.onsuccess` is wrong: the request can succeed while
 * the transaction later aborts (quota, DB close, etc.), so the caller would
 * believe the write was durable when it was rolled back.
 */
function runWriteTransaction(
  db: IDBDatabase,
  storeName: string,
  operation: (store: IDBObjectStore) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      reject(error instanceof Error ? error : new Error(String(error)));
    };

    const tx = db.transaction([storeName], 'readwrite');
    tx.oncomplete = finish;
    tx.onerror = () => fail(tx.error);
    tx.onabort = () => fail(tx.error ?? new Error('IndexedDB write transaction aborted'));

    try {
      operation(tx.objectStore(storeName));
    } catch (error) {
      fail(error);
      try {
        tx.abort();
      } catch {
        // The transaction may already be aborting; the abort handler settles it.
      }
    }
  });
}

export class IndexedDBVault {
  private db: IDBDatabase | null = null;
  private dbName: string;
  private storeName: string;
  private metadataStoreName: string;

  constructor(dbName = DB_NAME, storeName = STORE_NAME, metadataStoreName = METADATA_STORE) {
    this.dbName = dbName;
    this.storeName = storeName;
    this.metadataStoreName = metadataStoreName;
  }

  /**
   * Initialize the IndexedDB database
   */
  async init(): Promise<void> {
    if (this.db) return;

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, DB_VERSION);

      request.onerror = () => {
        console.error('[IndexedDBVault] Failed to open database:', request.error);
        reject(request.error);
      };

      request.onsuccess = () => {
        this.db = request.result;
        console.log('[IndexedDBVault] Database initialized successfully');
        resolve();
      };

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;

        // Create files store
        if (!db.objectStoreNames.contains(this.storeName)) {
          const fileStore = db.createObjectStore(this.storeName, { keyPath: 'path' });
          fileStore.createIndex('updatedAt', 'updatedAt', { unique: false });
          fileStore.createIndex('size', 'size', { unique: false });
        }

        // Create metadata store
        if (!db.objectStoreNames.contains(this.metadataStoreName)) {
          db.createObjectStore(this.metadataStoreName, { keyPath: 'key' });
        }
      };
    });
  }

  /**
   * Ensure database is initialized
   */
  private async ensureInit(): Promise<IDBDatabase> {
    if (!this.db) {
      await this.init();
    }
    return this.db!;
  }

  /**
   * Save a file to the vault
   */
  async saveFile(path: string, content: ArrayBuffer, mimeType = 'application/octet-stream'): Promise<void> {
    const db = await this.ensureInit();

    const file: VaultFile = {
      path,
      content,
      mimeType,
      size: content.byteLength,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    await runWriteTransaction(db, this.storeName, (store) => {
      store.put(file);
    });

    console.log(`[IndexedDBVault] File saved: ${path} (${content.byteLength} bytes)`);
  }

  /**
   * Read a file from the vault
   */
  async readFile(path: string): Promise<ArrayBuffer | null> {
    const db = await this.ensureInit();

    return new Promise((resolve, reject) => {
      const tx = db.transaction([this.storeName], 'readonly');
      const store = tx.objectStore(this.storeName);
      const request = store.get(path);

      request.onsuccess = () => {
        const file = request.result as VaultFile | undefined;
        if (file) {
          resolve(file.content);
        } else {
          resolve(null);
        }
      };

      request.onerror = () => {
        console.error(`[IndexedDBVault] Failed to read file: ${path}`, request.error);
        reject(request.error);
      };
    });
  }

  /**
   * Delete a file from the vault
   */
  async deleteFile(path: string): Promise<void> {
    const db = await this.ensureInit();

    await runWriteTransaction(db, this.storeName, (store) => {
      store.delete(path);
    });

    console.log(`[IndexedDBVault] File deleted: ${path}`);
  }

  /**
   * List all files in the vault (optionally with prefix)
   */
  async listFiles(prefix = ''): Promise<string[]> {
    const db = await this.ensureInit();

    return new Promise((resolve, reject) => {
      const tx = db.transaction([this.storeName], 'readonly');
      const store = tx.objectStore(this.storeName);
      const request = store.getAll();

      request.onsuccess = () => {
        const files = request.result as VaultFile[];
        const paths = files
          .filter(f => !prefix || f.path.startsWith(prefix))
          .map(f => f.path)
          .sort();
        resolve(paths);
      };

      request.onerror = () => {
        console.error('[IndexedDBVault] Failed to list files', request.error);
        reject(request.error);
      };
    });
  }

  /**
   * Get file metadata
   */
  async getFileMetadata(path: string): Promise<VaultFile | null> {
    const db = await this.ensureInit();

    return new Promise((resolve, reject) => {
      const tx = db.transaction([this.storeName], 'readonly');
      const store = tx.objectStore(this.storeName);
      const request = store.get(path);

      request.onsuccess = () => {
        resolve(request.result as VaultFile | undefined || null);
      };

      request.onerror = () => {
        reject(request.error);
      };
    });
  }

  /**
   * Get storage information
   */
  async getStorageInfo(): Promise<StorageInfo> {
    const db = await this.ensureInit();

    return new Promise((resolve, reject) => {
      const tx = db.transaction([this.storeName], 'readonly');
      const store = tx.objectStore(this.storeName);
      const request = store.getAll();

      request.onsuccess = () => {
        const files = request.result as VaultFile[];
        const used = files.reduce((sum, f) => sum + f.size, 0);
        const limit = getFallbackStorageLimit();

        resolve({
          used,
          available: Math.max(0, limit - used),
          fileCount: files.length,
          isNearLimit: used > limit * 0.9,
        });
      };

      request.onerror = () => {
        reject(request.error);
      };
    });
  }

  /**
   * Save metadata
   */
  async setMetadata(key: string, value: string | number | boolean): Promise<void> {
    const db = await this.ensureInit();

    await runWriteTransaction(db, this.metadataStoreName, (store) => {
      store.put({ key, value });
    });
  }

  /**
   * Get metadata
   */
  async getMetadata(key: string): Promise<string | number | boolean | null> {
    const db = await this.ensureInit();

    return new Promise((resolve, reject) => {
      const tx = db.transaction([this.metadataStoreName], 'readonly');
      const store = tx.objectStore(this.metadataStoreName);
      const request = store.get(key);

      request.onsuccess = () => {
        const result = request.result as VaultMetadata | undefined;
        resolve(result?.value ?? null);
      };

      request.onerror = () => reject(request.error);
    });
  }

  /**
   * Clear all files from the vault
   */
  async clearAll(): Promise<void> {
    const db = await this.ensureInit();

    await runWriteTransaction(db, this.storeName, (store) => {
      store.clear();
    });

    console.log('[IndexedDBVault] All files cleared');
  }

  /**
   * Export all files as a downloadable ZIP
   */
  async exportAll(): Promise<Blob> {
    const files = await this.listFiles();
    const fileBlobs: { path: string; content: ArrayBuffer }[] = [];

    for (const path of files) {
      const content = await this.readFile(path);
      if (content) {
        fileBlobs.push({ path, content });
      }
    }

    // Create a simple JSON export (could be enhanced to ZIP)
    const exportData = {
      version: 1,
      exportedAt: new Date().toISOString(),
      files: fileBlobs.map(f => ({
        path: f.path,
        content: Array.from(new Uint8Array(f.content)),
      })),
    };

    const jsonStr = JSON.stringify(exportData);
    return new Blob([jsonStr], { type: 'application/json' });
  }

  /**
   * Import files from an export
   */
  async importFromExport(exportBlob: Blob): Promise<number> {
    const text = await exportBlob.text();
    const exportData = JSON.parse(text);

    if (!exportData.files || !Array.isArray(exportData.files)) {
      throw new Error('Invalid export format');
    }

    let imported = 0;
    for (const file of exportData.files) {
      // Never trust paths/content from an imported file: a tampered export
      // must not overwrite arbitrary vault keys or crash the import midway.
      if (!isSafeImportPath(file?.path) || !isByteArray(file?.content)) {
        console.warn('[IndexedDBVault] Skipping unsafe or malformed export entry:', file?.path);
        continue;
      }
      const content = new Uint8Array(file.content).buffer;
      await this.saveFile(file.path, content);
      imported++;
    }

    return imported;
  }

  /**
   * Close the database connection
   */
  close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}

// Singleton instance
let vaultInstance: IndexedDBVault | null = null;

export function getIndexedDBVault(): IndexedDBVault {
  if (!vaultInstance) {
    vaultInstance = new IndexedDBVault();
  }
  return vaultInstance;
}

export async function initIndexedDBVault(): Promise<IndexedDBVault> {
  const vault = getIndexedDBVault();
  await vault.init();
  return vault;
}