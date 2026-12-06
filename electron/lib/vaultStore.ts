import { promises as fs } from 'fs';
import { isAbsolute, join, relative, sep } from 'path';
import type { Conversation } from '../../src/types';
import {
  conversationToMarkdown,
  markdownToConversation,
  conversationFileName,
} from './serializer';

const CHATS_FOLDER = 'chats';

export interface VaultStatus {
  connected: boolean;
  folderName: string | null;
  storageType: 'node-fs';
}

/**
 * Electron-native Vault backed by the Node file system (under `userData`).
 * This deliberately does NOT use the web Vault's File System Access /
 * IndexedDB code paths — it is a clean seam for the desktop app.
 */
export class VaultStore {
  private baseDir: string;
  private connected = false;

  constructor(baseDir: string) {
    this.baseDir = baseDir;
  }

  async init(): Promise<VaultStatus> {
    await fs.mkdir(join(this.baseDir, CHATS_FOLDER), { recursive: true });
    this.connected = true;
    return this.status();
  }

  status(): VaultStatus {
    return {
      connected: this.connected,
      folderName: this.connected ? this.baseDir : null,
      storageType: 'node-fs',
    };
  }

  private chatsDir(): string {
    return join(this.baseDir, CHATS_FOLDER);
  }

  async saveConversation(conv: Conversation): Promise<boolean> {
    if (!this.connected) return false;
    try {
      const chatsDir = this.chatsDir();
      const file = join(chatsDir, conversationFileName(conv));
      if (!this.isInsideDir(chatsDir, file)) {
        console.error('[VaultStore] Refusing to write outside the chats directory:', file);
        return false;
      }
      await fs.writeFile(file, conversationToMarkdown(conv), 'utf-8');
      return true;
    } catch (err) {
      console.error('[VaultStore] save failed:', err);
      return false;
    }
  }

  private isInsideDir(dir: string, target: string): boolean {
    const rel = relative(dir, target);
    if (rel === '') return true;
    return rel.split(sep)[0] !== '..' && !isAbsolute(rel);
  }

  async listConversations(): Promise<Conversation[]> {
    if (!this.connected) return [];
    try {
      const entries = await fs.readdir(this.chatsDir(), { withFileTypes: true });
      const conversations: Conversation[] = [];
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
        const content = await fs.readFile(join(this.chatsDir(), entry.name), 'utf-8');
        const conv = markdownToConversation(content, entry.name);
        if (conv && conv.messages.length > 0) conversations.push(conv);
      }
      return conversations.sort((a, b) => b.updatedAt - a.updatedAt);
    } catch (err) {
      console.error('[VaultStore] list failed:', err);
      return [];
    }
  }

  async loadConversation(id: string): Promise<Conversation | null> {
    if (!this.connected) return null;
    try {
      const entries = await fs.readdir(this.chatsDir());
      const file = entries.find((name) => name.endsWith(`-${id}.md`));
      if (!file) return null;
      const content = await fs.readFile(join(this.chatsDir(), file), 'utf-8');
      return markdownToConversation(content, file);
    } catch (err) {
      console.error('[VaultStore] load failed:', err);
      return null;
    }
  }

  async deleteConversation(id: string): Promise<boolean> {
    if (!this.connected) return false;
    try {
      const entries = await fs.readdir(this.chatsDir());
      const file = entries.find((name) => name.endsWith(`-${id}.md`));
      if (!file) return false;
      await fs.rm(join(this.chatsDir(), file));
      return true;
    } catch (err) {
      console.error('[VaultStore] delete failed:', err);
      return false;
    }
  }
}
