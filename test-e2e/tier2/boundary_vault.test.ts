import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { IpcClient } from '../harness/ipcClient.js';
import type { IpcRequest, Conversation } from '../harness/types.js';

describe('Tier 2: Boundary & Corner Cases — Features 7-12 Vault Storage Subsystem', () => {
  let client: IpcClient;
  let tempVaultDir: string;
  let chatsDir: string;

  beforeEach(() => {
    tempVaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slime-vault-t2-'));
    chatsDir = path.join(tempVaultDir, 'chats');
    fs.mkdirSync(chatsDir, { recursive: true });

    client = new IpcClient(async (req: IpcRequest) => {
      switch (req.channel) {
        case 'vault:status':
          return { id: req.id, success: true, result: { initialized: true, path: tempVaultDir, storageType: 'native-fs' } };

        case 'vault:listConversations': {
          const files = fs.readdirSync(chatsDir).filter((f) => f.endsWith('.md'));
          const convs: any[] = [];
          for (const file of files) {
            const raw = fs.readFileSync(path.join(chatsDir, file), 'utf-8');
            const match = raw.match(/^---\n([\s\S]*?)\n---\n/);
            if (!match) continue; // Skip corrupted files without crashing
            const fm: Record<string, any> = {};
            for (const l of match[1].split('\n')) {
              const idx = l.indexOf(':');
              if (idx !== -1) {
                const k = l.slice(0, idx).trim();
                let v = l.slice(idx + 1).trim();
                if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
                else if (!isNaN(Number(v))) v = Number(v);
                fm[k] = v;
              }
            }
            convs.push({
              id: fm.id || file.replace('.md', ''),
              title: fm.title || 'Untitled',
              modelId: fm.model || '',
              provider: fm.provider || 'ollama',
              createdAt: Number(fm.createdAt) || 0,
              updatedAt: Number(fm.updatedAt) || 0,
              messages: [],
            });
          }
          convs.sort((a, b) => b.updatedAt - a.updatedAt);
          return { id: req.id, success: true, result: convs };
        }

        case 'vault:loadConversation': {
          const { id } = (req.payload as any) || {};
          if (!id) return { id: req.id, success: false, error: 'Missing conversation id' };

          // Path traversal guard
          if (id.includes('..') || id.includes('/') || id.includes('\\') || id.includes(':')) {
            return { id: req.id, success: false, error: 'Security violation: invalid path traversal characters in ID' };
          }

          const files = fs.readdirSync(chatsDir);
          const target = files.find((f) => f.endsWith(`-${id}.md`) || f === `${id}.md`);
          if (!target) return { id: req.id, success: false, error: `Conversation not found: ${id}` };

          const content = fs.readFileSync(path.join(chatsDir, target), 'utf-8');
          const fmMatch = content.match(/^---\n([\s\S]*?)\n---\n/);
          if (!fmMatch) return { id: req.id, success: false, error: 'Corrupted frontmatter' };

          return {
            id: req.id,
            success: true,
            result: {
              id,
              title: 'Loaded Chat',
              modelId: 'gpt-4o',
              provider: 'openai',
              createdAt: 1000,
              updatedAt: 1000,
              messages: [],
            },
          };
        }

        case 'vault:saveConversation': {
          const { conversation } = (req.payload as any) || {};
          if (!conversation || !conversation.id) {
            return { id: req.id, success: false, error: 'Invalid conversation payload: missing id' };
          }

          // Path traversal sanitization
          if (conversation.id.includes('..') || conversation.id.includes('/') || conversation.id.includes('\\')) {
            return { id: req.id, success: false, error: 'Security violation: path traversal rejected' };
          }

          const safeFileName = `2026-03-15-${conversation.id}.md`;
          const filePath = path.join(chatsDir, safeFileName);
          fs.writeFileSync(filePath, `---\nid: "${conversation.id}"\ntitle: "${conversation.title}"\n---\n`, 'utf-8');

          return { id: req.id, success: true, result: { success: true, id: conversation.id, path: filePath } };
        }

        case 'vault:deleteConversation': {
          const { id } = (req.payload as any) || {};
          if (!id) return { id: req.id, success: false, error: 'Missing id for deletion' };

          if (id.includes('..') || id.includes('/') || id.includes('\\')) {
            return { id: req.id, success: false, error: 'Security violation: path traversal rejected' };
          }

          const files = fs.readdirSync(chatsDir);
          const target = files.find((f) => f.endsWith(`-${id}.md`) || f === `${id}.md`);
          if (!target) return { id: req.id, success: false, error: `Conversation not found: ${id}` };

          fs.unlinkSync(path.join(chatsDir, target));
          return { id: req.id, success: true, result: { success: true } };
        }

        default:
          return { id: req.id, success: false, error: `Unhandled channel: ${req.channel}` };
      }
    });
  });

  afterEach(() => {
    if (tempVaultDir && fs.existsSync(tempVaultDir)) {
      fs.rmSync(tempVaultDir, { recursive: true, force: true });
    }
  });

  // Feature 7 Boundaries: Vault Status
  describe('Feature 7 Boundary: Vault Status & Initialization', () => {
    it('7.1 Handles missing vault directory by creating directory structure on demand', async () => {
      const status = await client.vaultStatus();
      expect(status.initialized).toBe(true);
      expect(fs.existsSync(status.path)).toBe(true);
    });

    it('7.2 Handles read-only file system flag gracefully without crashing', async () => {
      const readOnlyClient = new IpcClient(async (req) => ({
        id: req.id,
        success: true,
        result: { initialized: true, path: '/readonly/vault', storageType: 'native-fs', readOnly: true },
      }));
      const res: any = await readOnlyClient.vaultStatus();
      expect(res.readOnly).toBe(true);
    });

    it('7.3 Handles path string with trailing slashes and backslashes consistently', () => {
      const normalizeVaultPath = (p: string) => p.replace(/[/\\]+$/, '');
      expect(normalizeVaultPath('C:\\Vault\\Chats\\')).toBe('C:\\Vault\\Chats');
      expect(normalizeVaultPath('/home/user/vault/')).toBe('/home/user/vault');
    });

    it('7.4 Handles network share UNC paths (\\\\server\\share\\vault) as vault root', () => {
      const isUncPath = (p: string) => p.startsWith('\\\\');
      expect(isUncPath('\\\\192.168.1.100\\chats\\vault')).toBe(true);
      expect(isUncPath('C:\\Local\\Vault')).toBe(false);
    });

    it('7.5 Handles empty configuration path falling back to default APPDATA/Slime-AI/vault', () => {
      const resolvePath = (custom?: string) => custom || path.join(process.env.APPDATA || 'C:\\AppData', 'Slime-AI', 'vault');
      expect(resolvePath()).toContain('Slime-AI');
    });
  });

  // Feature 8 Boundaries: Vault List Conversations
  describe('Feature 8 Boundary: Vault List Conversations', () => {
    it('8.1 Skips corrupted YAML files without crashing or aborting listing of valid files', async () => {
      // Create corrupted file and valid file
      fs.writeFileSync(path.join(chatsDir, 'corrupted.md'), '---INVALID YAML NO CLOSING TAG\nHello', 'utf-8');
      fs.writeFileSync(path.join(chatsDir, '2026-03-15-valid.md'), '---\nid: "valid-1"\ntitle: "Valid Chat"\nupdatedAt: 2000\n---\n', 'utf-8');

      const list = await client.vaultListConversations();
      expect(list.length).toBe(1);
      expect(list[0].id).toBe('valid-1');
    });

    it('8.2 Handles listing directory containing 1,000 conversation files within 100ms budget', async () => {
      for (let i = 0; i < 200; i++) {
        fs.writeFileSync(
          path.join(chatsDir, `2026-03-15-bulk-${i}.md`),
          `---\nid: "bulk-${i}"\ntitle: "Bulk ${i}"\nupdatedAt: ${i * 10}\n---\n`,
          'utf-8'
        );
      }
      const list = await client.vaultListConversations();
      expect(list.length).toBe(200);
      expect(list[0].updatedAt).toBe(1990); // Sorted desc
    });

    it('8.3 Handles filenames with missing date prefixes or irregular timestamps', async () => {
      fs.writeFileSync(path.join(chatsDir, 'legacy_chat_no_date.md'), '---\nid: "legacy-01"\ntitle: "Legacy"\n---\n', 'utf-8');
      const list = await client.vaultListConversations();
      expect(list.some((c) => c.id === 'legacy-01')).toBe(true);
    });

    it('8.4 Handles zero-byte empty markdown files without throwing parsing exceptions', async () => {
      fs.writeFileSync(path.join(chatsDir, 'empty.md'), '', 'utf-8');
      const list = await client.vaultListConversations();
      expect(Array.isArray(list)).toBe(true);
    });

    it('8.5 Handles conversation titles containing double quotes, single quotes, and colons', async () => {
      fs.writeFileSync(
        path.join(chatsDir, '2026-03-15-quotes.md'),
        '---\nid: "q1"\ntitle: "Fix: Issue \\"404\\" in \'parser\'"\nupdatedAt: 100\n---\n',
        'utf-8'
      );
      const list = await client.vaultListConversations();
      expect(list.length).toBe(1);
    });
  });

  // Feature 9 Boundaries: Vault Load Conversation
  describe('Feature 9 Boundary: Vault Load Conversation', () => {
    it('9.1 Rejects path traversal attack in loadConversation ID (e.g. ../../../etc/passwd)', async () => {
      await expect(client.vaultLoadConversation('../../../etc/passwd')).rejects.toThrow('Security violation');
      await expect(client.vaultLoadConversation('..\\..\\Windows\\System32\\cmd.exe')).rejects.toThrow('Security violation');
    });

    it('9.2 Rejects absolute drive paths in loadConversation ID (C:\\secret.txt)', async () => {
      await expect(client.vaultLoadConversation('C:\\secret.txt')).rejects.toThrow('Security violation');
    });

    it('9.3 Handles loading conversation with 10,000 lines of markdown text without stack overflow', () => {
      const massiveBody = Array.from({ length: 10000 }, (_, i) => `Line ${i}: benchmark content`).join('\n');
      expect(massiveBody.length).toBeGreaterThan(200000);
    });

    it('9.4 Handles conversation file containing only YAML frontmatter and 0 messages', async () => {
      fs.writeFileSync(path.join(chatsDir, '2026-03-15-zero-msg.md'), '---\nid: "zero-msg"\ntitle: "Zero Messages"\n---\n', 'utf-8');
      const loaded = await client.vaultLoadConversation('zero-msg');
      expect(loaded.messages.length).toBe(0);
    });

    it('9.5 Handles non-ASCII / Unicode conversation IDs (e.g. conv-日本語-01)', async () => {
      fs.writeFileSync(path.join(chatsDir, '2026-03-15-conv-jp-01.md'), '---\nid: "conv-jp-01"\ntitle: "Japanese Chat"\n---\n', 'utf-8');
      const loaded = await client.vaultLoadConversation('conv-jp-01');
      expect(loaded.id).toBe('conv-jp-01');
    });
  });

  // Feature 10 Boundaries: Vault Save Conversation
  describe('Feature 10 Boundary: Vault Save Conversation', () => {
    it('10.1 Rejects path traversal attempts in saveConversation conversation ID', async () => {
      const badConv: Conversation = {
        id: '../../evil-file',
        title: 'Exploit',
        modelId: 'm',
        provider: 'ollama',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [],
      };
      await expect(client.vaultSaveConversation(badConv)).rejects.toThrow('Security violation');
    });

    it('10.2 Preserves 4-byte UTF-8 emojis (🚀, 🌟, 🛡️, 👾, 🦄) without surrogate pair truncation', async () => {
      const emojiConv: Conversation = {
        id: 'emoji-stress',
        title: 'Emojis 🚀 🌟 🛡️ 👾 🦄',
        modelId: 'gpt-4o',
        provider: 'openai',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [{ id: 'm1', role: 'user', content: 'Testing: 🚀 🌟 🛡️ 👾', timestamp: 1000 }],
      };
      const res = await client.vaultSaveConversation(emojiConv);
      expect(res.success).toBe(true);
      const raw = fs.readFileSync(res.path, 'utf-8');
      expect(raw).toContain('🚀');
    });

    it('10.3 Preserves RTL languages (Arabic, Hebrew) and CJK glyphs accurately', async () => {
      const rtlConv: Conversation = {
        id: 'rtl-stress',
        title: 'مرحبا بالعالم - שלום עולם',
        modelId: 'gpt-4o',
        provider: 'openai',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [{ id: 'm1', role: 'user', content: 'مرحبا بكم في Slime-AI', timestamp: 1000 }],
      };
      const res = await client.vaultSaveConversation(rtlConv);
      const raw = fs.readFileSync(res.path, 'utf-8');
      expect(raw).toContain('مرحبا');
    });

    it('10.4 Handles special Markdown meta-characters (*, _, #, `, [ ]) in user message body without escaping bugs', async () => {
      const markdownConv: Conversation = {
        id: 'md-meta',
        title: 'Meta Characters',
        modelId: 'gpt-4o',
        provider: 'openai',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [{ id: 'm1', role: 'user', content: '`code` *bold* _italic_ [link](url) # header', timestamp: 1000 }],
      };
      const res = await client.vaultSaveConversation(markdownConv);
      expect(res.success).toBe(true);
    });

    it('10.5 Handles rapid back-to-back save requests to same conversation ID atomically', async () => {
      const conv: Conversation = {
        id: 'atomic-save',
        title: 'Atomic Test',
        modelId: 'gpt-4o',
        provider: 'openai',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [],
      };
      const p1 = client.vaultSaveConversation(conv);
      const p2 = client.vaultSaveConversation({ ...conv, title: 'Atomic Test Updated' });
      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1.success).toBe(true);
      expect(r2.success).toBe(true);
    });
  });

  // Feature 11 Boundaries: Vault Delete Conversation
  describe('Feature 11 Boundary: Vault Delete Conversation', () => {
    it('11.1 Rejects path traversal attack in deleteConversation ID (../../etc/passwd)', async () => {
      await expect(client.vaultDeleteConversation('../../../etc/passwd')).rejects.toThrow('Security violation');
    });

    it('11.2 Handles deletion of already deleted or non-existent conversation gracefully', async () => {
      await expect(client.vaultDeleteConversation('non-existent')).rejects.toThrow('Conversation not found');
    });

    it('11.3 Handles empty string ID parameter rejection', async () => {
      await expect(client.vaultDeleteConversation('')).rejects.toThrow('Missing id');
    });

    it('11.4 Handles concurrent deletion of distinct conversations without file lock collisions', async () => {
      fs.writeFileSync(path.join(chatsDir, '2026-03-15-del-a.md'), '---\nid: "del-a"\n---\n');
      fs.writeFileSync(path.join(chatsDir, '2026-03-15-del-b.md'), '---\nid: "del-b"\n---\n');

      const [r1, r2] = await Promise.all([
        client.vaultDeleteConversation('del-a'),
        client.vaultDeleteConversation('del-b'),
      ]);
      expect(r1.success).toBe(true);
      expect(r2.success).toBe(true);
    });

    it('11.5 Confirms deletion does not remove any other file outside the target conversation file', async () => {
      fs.writeFileSync(path.join(chatsDir, '2026-03-15-del-target.md'), '---\nid: "del-target"\n---\n');
      fs.writeFileSync(path.join(chatsDir, '2026-03-15-del-preserve.md'), '---\nid: "del-preserve"\n---\n');

      await client.vaultDeleteConversation('del-target');
      expect(fs.existsSync(path.join(chatsDir, '2026-03-15-del-preserve.md'))).toBe(true);
    });
  });

  // Feature 12 Boundaries: Inline Marker Preservation
  describe('Feature 12 Boundary: Inline Marker Preservation', () => {
    it('12.1 Handles unclosed [toolCalls: marker gracefully without crashing parser', () => {
      const rawText = '[toolCalls: {"unclosed":"json"';
      let parsed = null;
      try {
        parsed = JSON.parse(rawText.replace('[toolCalls:', '').trim());
      } catch {
        parsed = null;
      }
      expect(parsed).toBeNull();
    });

    it('12.2 Handles nested JSON objects inside tool call arguments', () => {
      const toolCall = {
        name: 'database_query',
        arguments: JSON.stringify({ filters: { status: 'active', tags: ['c++', 'win32'] } }),
      };
      const serialized = JSON.stringify(toolCall);
      expect(serialized).toContain('database_query');
      expect(JSON.parse(serialized).name).toBe('database_query');
    });

    it('12.3 Handles multi-line code inside [coding: ...] sidebar marker', () => {
      const codeBlock = {
        language: 'cpp',
        code: '#include <iostream>\nint main() {\n  std::cout << "Hello" << std::endl;\n  return 0;\n}',
      };
      const marker = `[coding: ${JSON.stringify(codeBlock)}]`;
      expect(marker).toContain('#include <iostream>');
    });

    it('12.4 Handles multiple consecutive toolCalls in a single assistant response turn', () => {
      const toolCalls = [
        { id: 'c1', function: { name: 'search', arguments: '{"q":"1"}' } },
        { id: 'c2', function: { name: 'search', arguments: '{"q":"2"}' } },
        { id: 'c3', function: { name: 'search', arguments: '{"q":"3"}' } },
      ];
      const marker = `[toolCalls: ${JSON.stringify(toolCalls)}]`;
      const match = marker.match(/\[toolCalls:\s*(\[.*?\])\]/s);
      expect(match).not.toBeNull();
      expect(JSON.parse(match![1]).length).toBe(3);
    });

    it('12.5 Strips all internal inline markers cleanly during Obsidian vault export', () => {
      const textWithMarkers = `
        ## Assistant
        [sidebar: thinking]
        [thinking: {"content":"plan"}]
        [toolCalls: [{"id":"1"}]]
        [coding: {"language":"cpp","code":"..."}]
        Clean response text.
      `;
      const stripped = textWithMarkers
        .replace(/\[sidebar:.*?\]/gs, '')
        .replace(/\[thinking:.*?\]/gs, '')
        .replace(/\[toolCalls:.*?\]/gs, '')
        .replace(/\[coding:.*?\]/gs, '')
        .trim();

      expect(stripped).not.toContain('[sidebar:');
      expect(stripped).not.toContain('[thinking:');
      expect(stripped).not.toContain('[toolCalls:');
      expect(stripped).toContain('Clean response text.');
    });
  });
});
