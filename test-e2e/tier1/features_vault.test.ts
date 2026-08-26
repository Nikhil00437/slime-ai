import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { IpcClient } from '../harness/ipcClient.js';
import type { IpcRequest, Conversation, ChatMessage } from '../harness/types.js';
import {
  assertConversationValid,
  assertRoundTripEqual,
  assertFrontmatterHasKey,
} from '../harness/vaultAssertions.js';

describe('Tier 1: Features 7-12 — Vault Storage Subsystem & Format Parity', () => {
  let client: IpcClient;
  let tempVaultDir: string;
  let chatsDir: string;

  beforeEach(() => {
    tempVaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slime-vault-t1-'));
    chatsDir = path.join(tempVaultDir, 'chats');
    fs.mkdirSync(chatsDir, { recursive: true });

    // In-memory / temp directory mock implementation of native host VaultStore & Serializer
    client = new IpcClient(async (req: IpcRequest) => {
      switch (req.channel) {
        case 'vault:status':
          return {
            id: req.id,
            success: true,
            result: {
              initialized: true,
              path: tempVaultDir,
              storageType: 'native-fs',
            },
          };

        case 'vault:listConversations': {
          const files = fs.readdirSync(chatsDir).filter((f) => f.endsWith('.md'));
          const convs: any[] = [];

          for (const file of files) {
            const fullPath = path.join(chatsDir, file);
            const content = fs.readFileSync(fullPath, 'utf-8');
            const match = content.match(/^---\n([\s\S]*?)\n---\n/);
            if (match) {
              const fmLines = match[1].split('\n');
              const fm: Record<string, any> = {};
              for (const line of fmLines) {
                const idx = line.indexOf(':');
                if (idx !== -1) {
                  const key = line.slice(0, idx).trim();
                  let val = line.slice(idx + 1).trim();
                  if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
                  else if (!isNaN(Number(val))) val = Number(val);
                  fm[key] = val;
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
          }

          convs.sort((a, b) => b.updatedAt - a.updatedAt);
          return { id: req.id, success: true, result: convs };
        }

        case 'vault:loadConversation': {
          const { id } = req.payload as { id: string };
          if (!id) return { id: req.id, success: false, error: 'Missing conversation id' };

          const files = fs.readdirSync(chatsDir);
          const targetFile = files.find((f) => f.endsWith(`-${id}.md`) || f === `${id}.md`);
          if (!targetFile) {
            return { id: req.id, success: false, error: `Conversation not found: ${id}` };
          }

          const content = fs.readFileSync(path.join(chatsDir, targetFile), 'utf-8');
          const fmMatch = content.match(/^---\n([\s\S]*?)\n---\n/);
          if (!fmMatch) {
            return { id: req.id, success: false, error: 'Malformed YAML frontmatter' };
          }

          const fm: Record<string, any> = {};
          for (const line of fmMatch[1].split('\n')) {
            const idx = line.indexOf(':');
            if (idx !== -1) {
              const k = line.slice(0, idx).trim();
              let v = line.slice(idx + 1).trim();
              if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
              else if (v.startsWith('[')) {
                try { v = JSON.parse(v); } catch {}
              } else if (!isNaN(Number(v))) {
                v = Number(v);
              }
              fm[k] = v;
            }
          }

          const body = content.slice(fmMatch[0].length);
          const sections = body.split(/^##\s+/m).filter(Boolean);
          const messages: ChatMessage[] = [];

          for (const sec of sections) {
            const match = sec.match(/^(User|Tool|Assistant:\s*(.+?)|Assistant)\s*\(([^)]+)\)\n([\s\S]*)$/);
            if (!match) continue;

            const headerRole = match[1].toLowerCase();
            const role = headerRole.startsWith('user')
              ? 'user'
              : headerRole.startsWith('tool')
              ? 'tool'
              : 'assistant';

            let secContent = match[4].trim();
            let toolCalls: any;
            const tcMatch = secContent.match(/\[toolCalls:\s*(\{.*?\}|\[.*?\])\]/s);
            if (tcMatch) {
              try {
                const parsed = JSON.parse(tcMatch[1]);
                toolCalls = Array.isArray(parsed) ? parsed : [parsed];
              } catch {}
              secContent = secContent.replace(tcMatch[0], '').trim();
            }

            let toolCallId: string | undefined;
            const tcidMatch = secContent.match(/\[toolCallId:\s*(.+?)\]/s);
            if (tcidMatch) {
              toolCallId = tcidMatch[1].trim();
              secContent = secContent.replace(tcidMatch[0], '').trim();
            }

            let assistantSidebar: any;
            const sbMatch = secContent.match(/\[sidebar:\s*(.+?)\]/s);
            if (sbMatch) {
              const blockType = sbMatch[1].trim();
              const thinkMatch = secContent.match(/\[thinking:\s*({[\s\S]*?})\]/s);
              const procMatch = secContent.match(/\[processing:\s*({[\s\S]*?})\]/s);
              const codeMatch = secContent.match(/\[coding:\s*({[\s\S]*?})\]/s);

              assistantSidebar = {
                activeBlock: blockType,
                ...(thinkMatch && { thinking: JSON.parse(thinkMatch[1]) }),
                ...(procMatch && { processing: JSON.parse(procMatch[1]) }),
                ...(codeMatch && { coding: JSON.parse(codeMatch[1]) }),
              };

              secContent = secContent
                .replace(sbMatch[0], '')
                .replace(/\[thinking:\s*{[\s\S]*?}\]/gs, '')
                .replace(/\[processing:\s*{[\s\S]*?}\]/gs, '')
                .replace(/\[coding:\s*{[\s\S]*?}\]/gs, '')
                .trim();
            }

            messages.push({
              id: `msg-${messages.length + 1}`,
              role,
              content: secContent,
              timestamp: Number(fm.createdAt) || Date.now(),
              ...(toolCalls && { toolCalls }),
              ...(toolCallId && { toolCallId }),
              ...(assistantSidebar && { assistantSidebar }),
            });
          }

          const conv: Conversation = {
            id: String(fm.id || id),
            title: String(fm.title || 'Untitled'),
            modelId: String(fm.model || ''),
            provider: fm.provider || 'ollama',
            createdAt: Number(fm.createdAt) || Date.now(),
            updatedAt: Number(fm.updatedAt) || Date.now(),
            messages,
            ...(fm.parentId && { parentId: String(fm.parentId) }),
            ...(fm.forkPointMessageId && { forkPointMessageId: String(fm.forkPointMessageId) }),
            ...(fm.branchDepth !== undefined && { branchDepth: Number(fm.branchDepth) }),
            ...(fm.memoryEnabled !== undefined && { memoryEnabled: Boolean(fm.memoryEnabled) }),
            ...(fm.ragKnowledgeBaseId && { ragKnowledgeBaseId: String(fm.ragKnowledgeBaseId) }),
          };

          return { id: req.id, success: true, result: conv };
        }

        case 'vault:saveConversation': {
          const { conversation } = req.payload as { conversation: Conversation };
          if (!conversation || !conversation.id) {
            return { id: req.id, success: false, error: 'Invalid conversation payload' };
          }

          const dateStr = new Date(conversation.createdAt).toISOString().split('T')[0];
          const fileName = `${dateStr}-${conversation.id}.md`;
          const filePath = path.join(chatsDir, fileName);

          const lines = [
            '---',
            `id: "${conversation.id}"`,
            `title: "${conversation.title}"`,
            `model: "${conversation.modelId}"`,
            'formatVersion: 1',
            `provider: "${conversation.provider}"`,
            `createdAt: ${conversation.createdAt}`,
            `updatedAt: ${conversation.updatedAt}`,
          ];

          if (conversation.parentId) {
            lines.push(`parentId: "${conversation.parentId}"`);
            lines.push(`forkPointMessageId: "${conversation.forkPointMessageId || ''}"`);
            lines.push(`branchDepth: ${conversation.branchDepth || 1}`);
          }
          if (conversation.memoryEnabled !== undefined) {
            lines.push(`memoryEnabled: ${conversation.memoryEnabled}`);
          }
          if (conversation.ragKnowledgeBaseId) {
            lines.push(`ragKnowledgeBaseId: "${conversation.ragKnowledgeBaseId}"`);
          }

          lines.push('---', '');

          for (const msg of conversation.messages) {
            const roleStr = msg.role === 'user' ? 'User' : msg.role === 'tool' ? 'Tool' : 'Assistant';
            lines.push(`## ${roleStr} (${new Date(msg.timestamp).toISOString()})`, '');

            if (msg.toolCalls && msg.toolCalls.length > 0) {
              lines.push(`[toolCalls: ${JSON.stringify(msg.toolCalls)}]`, '');
            }
            if (msg.toolCallId) {
              lines.push(`[toolCallId: ${msg.toolCallId}]`, '');
            }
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

            lines.push(msg.content, '');
          }

          fs.writeFileSync(filePath, lines.join('\n'), 'utf-8');
          return {
            id: req.id,
            success: true,
            result: { success: true, id: conversation.id, path: filePath },
          };
        }

        case 'vault:deleteConversation': {
          const { id } = req.payload as { id: string };
          if (!id) return { id: req.id, success: false, error: 'Missing conversation id' };

          const files = fs.readdirSync(chatsDir);
          const target = files.find((f) => f.endsWith(`-${id}.md`) || f === `${id}.md`);
          if (!target) {
            return { id: req.id, success: false, error: `Conversation not found for deletion: ${id}` };
          }

          fs.unlinkSync(path.join(chatsDir, target));
          return { id: req.id, success: true, result: { success: true } };
        }

        default:
          return { id: req.id, success: false, error: `Unknown channel: ${req.channel}` };
      }
    });
  });

  afterEach(() => {
    if (tempVaultDir && fs.existsSync(tempVaultDir)) {
      fs.rmSync(tempVaultDir, { recursive: true, force: true });
    }
  });

  // =========================================================================
  // Feature 7: Vault Status & Storage Initialization (R2, IPC Channels)
  // =========================================================================
  describe('Feature 7: Vault Status & Storage Initialization', () => {
    it('7.1 Returns initialized status and absolute root directory path', async () => {
      const status = await client.vaultStatus();
      expect(status.initialized).toBe(true);
      expect(status.path).toBe(tempVaultDir);
      expect(status.storageType).toBe('native-fs');
    });

    it('7.2 Confirms chats/ directory existence inside vault root path', async () => {
      const status = await client.vaultStatus();
      const expectedChatsDir = path.join(status.path, 'chats');
      expect(fs.existsSync(expectedChatsDir)).toBe(true);
    });

    it('7.3 Reports storageType as native-fs for C++ desktop host compatibility', async () => {
      const status = await client.vaultStatus();
      expect(status.storageType).toBe('native-fs');
    });

    it('7.4 Handles status checks consistently across multiple consecutive requests', async () => {
      const s1 = await client.vaultStatus();
      const s2 = await client.vaultStatus();
      expect(s1.path).toBe(s2.path);
      expect(s1.initialized).toBe(s2.initialized);
    });

    it('7.5 Fails with structured error if storage directory is inaccessible', async () => {
      const badClient = new IpcClient(async (req) => {
        return { id: req.id, success: false, error: 'Vault directory access denied' };
      });
      await expect(badClient.vaultStatus()).rejects.toThrow('Vault directory access denied');
    });
  });

  // =========================================================================
  // Feature 8: Vault List Conversations (R2, Acceptance §Functional)
  // =========================================================================
  describe('Feature 8: Vault List Conversations', () => {
    it('8.1 Lists all conversations in chats/ with metadata headers', async () => {
      const conv1: Conversation = {
        id: 'c1',
        title: 'First Chat',
        modelId: 'llama3:latest',
        provider: 'ollama',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [{ id: 'm1', role: 'user', content: 'Hi', timestamp: 1000 }],
      };
      await client.vaultSaveConversation(conv1);

      const list = await client.vaultListConversations();
      expect(Array.isArray(list)).toBe(true);
      expect(list.length).toBe(1);
      expect(list[0].id).toBe('c1');
      expect(list[0].title).toBe('First Chat');
    });

    it('8.2 Sorts conversations descending by updatedAt timestamp', async () => {
      const convOlder: Conversation = {
        id: 'older',
        title: 'Older Chat',
        modelId: 'gpt-4o',
        provider: 'openai',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [],
      };
      const convNewer: Conversation = {
        id: 'newer',
        title: 'Newer Chat',
        modelId: 'gpt-4o',
        provider: 'openai',
        createdAt: 1000,
        updatedAt: 5000,
        messages: [],
      };

      await client.vaultSaveConversation(convOlder);
      await client.vaultSaveConversation(convNewer);

      const list = await client.vaultListConversations();
      expect(list.length).toBe(2);
      expect(list[0].id).toBe('newer');
      expect(list[1].id).toBe('older');
    });

    it('8.3 Returns empty array when chats/ directory contains no conversation files', async () => {
      const list = await client.vaultListConversations();
      expect(Array.isArray(list)).toBe(true);
      expect(list.length).toBe(0);
    });

    it('8.4 Excludes non-markdown files and subdirectories from conversation list', async () => {
      fs.writeFileSync(path.join(chatsDir, 'readme.txt'), 'Not a chat');
      fs.writeFileSync(path.join(chatsDir, 'config.json'), '{}');

      const list = await client.vaultListConversations();
      expect(list.length).toBe(0);
    });

    it('8.5 Populates modelId and provider fields in conversation list items', async () => {
      const conv: Conversation = {
        id: 'claude-chat',
        title: 'Claude Investigation',
        modelId: 'claude-3-7-sonnet',
        provider: 'anthropic',
        createdAt: 2000,
        updatedAt: 2000,
        messages: [],
      };
      await client.vaultSaveConversation(conv);

      const list = await client.vaultListConversations();
      expect(list[0].modelId).toBe('claude-3-7-sonnet');
      expect(list[0].provider).toBe('anthropic');
    });
  });

  // =========================================================================
  // Feature 9: Vault Load Conversation (R2, Acceptance §Functional)
  // =========================================================================
  describe('Feature 9: Vault Load Conversation', () => {
    it('9.1 Loads conversation by ID and reconstructs full message history', async () => {
      const original: Conversation = {
        id: 'load-test',
        title: 'Load Test Conversation',
        modelId: 'llama3:latest',
        provider: 'ollama',
        createdAt: 1773561600000,
        updatedAt: 1773561660000,
        messages: [
          { id: 'm1', role: 'user', content: 'What is C++20?', timestamp: 1773561600000 },
          { id: 'm2', role: 'assistant', content: 'C++20 is a major ISO standard.', timestamp: 1773561660000 },
        ],
      };
      await client.vaultSaveConversation(original);

      const loaded = await client.vaultLoadConversation('load-test');
      assertConversationValid(loaded);
      expect(loaded.id).toBe('load-test');
      expect(loaded.messages.length).toBe(2);
      expect(loaded.messages[0].content).toBe('What is C++20?');
      expect(loaded.messages[1].content).toBe('C++20 is a major ISO standard.');
    });

    it('9.2 Reconstructs fork lineage metadata (parentId, forkPointMessageId, branchDepth)', async () => {
      const forkedConv: Conversation = {
        id: 'fork-001',
        title: 'Forked Chat',
        modelId: 'gpt-4o',
        provider: 'openai',
        createdAt: 1000,
        updatedAt: 2000,
        parentId: 'root-chat',
        forkPointMessageId: 'msg-turn-2',
        branchDepth: 3,
        messages: [{ id: 'm1', role: 'user', content: 'Branch prompt', timestamp: 1000 }],
      };
      await client.vaultSaveConversation(forkedConv);

      const loaded = await client.vaultLoadConversation('fork-001');
      expect(loaded.parentId).toBe('root-chat');
      expect(loaded.forkPointMessageId).toBe('msg-turn-2');
      expect(loaded.branchDepth).toBe(3);
    });

    it('9.3 Throws error when attempting to load non-existent conversation ID', async () => {
      await expect(client.vaultLoadConversation('non-existent-id')).rejects.toThrow(
        'Conversation not found'
      );
    });

    it('9.4 Reconstructs memoryEnabled and ragKnowledgeBaseId properties', async () => {
      const ragConv: Conversation = {
        id: 'rag-chat',
        title: 'RAG Knowledge Chat',
        modelId: 'o1',
        provider: 'openai',
        createdAt: 1000,
        updatedAt: 2000,
        memoryEnabled: true,
        ragKnowledgeBaseId: 'kb_windows_api',
        messages: [],
      };
      await client.vaultSaveConversation(ragConv);

      const loaded = await client.vaultLoadConversation('rag-chat');
      expect(loaded.memoryEnabled).toBe(true);
      expect(loaded.ragKnowledgeBaseId).toBe('kb_windows_api');
    });

    it('9.5 Matches conversation date-prefixed file naming format (YYYY-MM-DD-<id>.md)', async () => {
      const conv: Conversation = {
        id: 'naming-check',
        title: 'Naming Check',
        modelId: 'llama3:latest',
        provider: 'ollama',
        createdAt: 1773561600000, // 2026-03-15
        updatedAt: 1773561600000,
        messages: [],
      };
      const saveRes = await client.vaultSaveConversation(conv);
      expect(saveRes.path).toContain('2026-03-15-naming-check.md');
      expect(fs.existsSync(saveRes.path)).toBe(true);
    });
  });

  // =========================================================================
  // Feature 10: Vault Save Conversation (R2, Acceptance §Functional)
  // =========================================================================
  describe('Feature 10: Vault Save Conversation', () => {
    it('10.1 Serializes conversation to YAML frontmatter and markdown sections', async () => {
      const conv: Conversation = {
        id: 'save-verify',
        title: 'Serialization Verification',
        modelId: 'gpt-4o',
        provider: 'openai',
        createdAt: 1000,
        updatedAt: 2000,
        messages: [
          { id: 'm1', role: 'user', content: 'User message', timestamp: 1000 },
          { id: 'm2', role: 'assistant', content: 'Assistant message', timestamp: 2000 },
        ],
      };
      const res = await client.vaultSaveConversation(conv);
      expect(res.success).toBe(true);
      expect(fs.existsSync(res.path)).toBe(true);

      const raw = fs.readFileSync(res.path, 'utf-8');
      assertFrontmatterHasKey(raw, 'id');
      assertFrontmatterHasKey(raw, 'title');
      assertFrontmatterHasKey(raw, 'model');
      assertFrontmatterHasKey(raw, 'formatVersion');
      expect(raw).toContain('## User');
      expect(raw).toContain('## Assistant');
    });

    it('10.2 Overwrites and updates existing conversation file on save update', async () => {
      const conv: Conversation = {
        id: 'update-test',
        title: 'Initial Title',
        modelId: 'llama3:latest',
        provider: 'ollama',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [{ id: 'm1', role: 'user', content: 'Initial text', timestamp: 1000 }],
      };
      await client.vaultSaveConversation(conv);

      conv.title = 'Updated Title';
      conv.updatedAt = 3000;
      conv.messages.push({ id: 'm2', role: 'assistant', content: 'Added response', timestamp: 3000 });
      await client.vaultSaveConversation(conv);

      const loaded = await client.vaultLoadConversation('update-test');
      expect(loaded.title).toBe('Updated Title');
      expect(loaded.messages.length).toBe(2);
      expect(loaded.updatedAt).toBe(3000);
    });

    it('10.3 Rejects saving when conversation payload is missing ID or invalid', async () => {
      await expect(client.vaultSaveConversation({} as any)).rejects.toThrow('Invalid conversation payload');
    });

    it('10.4 Verifies full round-trip parity between original and reloaded conversation', async () => {
      const conv: Conversation = {
        id: 'roundtrip-001',
        title: 'Full Parity Check',
        modelId: 'deepseek-r1',
        provider: 'ollama',
        createdAt: 1773561600000,
        updatedAt: 1773561700000,
        messages: [
          { id: 'm1', role: 'user', content: 'Explain Job Objects in Win32', timestamp: 1773561600000 },
          { id: 'm2', role: 'assistant', content: 'Job Objects group processes for termination.', timestamp: 1773561700000 },
        ],
      };
      await client.vaultSaveConversation(conv);
      const loaded = await client.vaultLoadConversation('roundtrip-001');
      assertRoundTripEqual(conv, loaded);
    });

    it('10.5 Writes UTF-8 encoded text with preservation of special characters', async () => {
      const conv: Conversation = {
        id: 'utf8-test',
        title: 'UTF-8 Test: 🚀 🌟',
        modelId: 'gpt-4o',
        provider: 'openai',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [
          { id: 'm1', role: 'user', content: 'Testing: 日本語, العربية, and 🛡️', timestamp: 1000 },
        ],
      };
      await client.vaultSaveConversation(conv);
      const loaded = await client.vaultLoadConversation('utf8-test');
      expect(loaded.title).toContain('🚀');
      expect(loaded.messages[0].content).toContain('日本語');
    });
  });

  // =========================================================================
  // Feature 11: Vault Delete Conversation (R2, Acceptance §Functional)
  // =========================================================================
  describe('Feature 11: Vault Delete Conversation', () => {
    it('11.1 Deletes conversation file by ID and removes from disk', async () => {
      const conv: Conversation = {
        id: 'del-1',
        title: 'To Delete',
        modelId: 'llama3:latest',
        provider: 'ollama',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [],
      };
      const saveRes = await client.vaultSaveConversation(conv);
      expect(fs.existsSync(saveRes.path)).toBe(true);

      const delRes = await client.vaultDeleteConversation('del-1');
      expect(delRes.success).toBe(true);
      expect(fs.existsSync(saveRes.path)).toBe(false);
    });

    it('11.2 Confirms deleted conversation no longer appears in vaultListConversations', async () => {
      const conv: Conversation = {
        id: 'del-list-check',
        title: 'Will Disappear',
        modelId: 'llama3:latest',
        provider: 'ollama',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [],
      };
      await client.vaultSaveConversation(conv);
      let list = await client.vaultListConversations();
      expect(list.some((c) => c.id === 'del-list-check')).toBe(true);

      await client.vaultDeleteConversation('del-list-check');
      list = await client.vaultListConversations();
      expect(list.some((c) => c.id === 'del-list-check')).toBe(false);
    });

    it('11.3 Throws error when attempting to delete non-existent conversation', async () => {
      await expect(client.vaultDeleteConversation('does-not-exist')).rejects.toThrow(
        'Conversation not found for deletion'
      );
    });

    it('11.4 Rejects delete request when ID parameter is empty or missing', async () => {
      await expect(client.vaultDeleteConversation('')).rejects.toThrow('Missing conversation id');
    });

    it('11.5 Deleting one conversation does not affect adjacent conversations in the vault', async () => {
      const c1: Conversation = { id: 'keep-1', title: 'Keep 1', modelId: 'm', provider: 'ollama', createdAt: 1, updatedAt: 1, messages: [] };
      const c2: Conversation = { id: 'remove-target', title: 'Remove', modelId: 'm', provider: 'ollama', createdAt: 2, updatedAt: 2, messages: [] };
      const c3: Conversation = { id: 'keep-2', title: 'Keep 2', modelId: 'm', provider: 'ollama', createdAt: 3, updatedAt: 3, messages: [] };

      await client.vaultSaveConversation(c1);
      await client.vaultSaveConversation(c2);
      await client.vaultSaveConversation(c3);

      await client.vaultDeleteConversation('remove-target');
      const list = await client.vaultListConversations();
      expect(list.length).toBe(2);
      expect(list.map((c) => c.id).sort()).toEqual(['keep-1', 'keep-2']);
    });
  });

  // =========================================================================
  // Feature 12: Inline Marker Preservation (R2, Format Parity)
  // =========================================================================
  describe('Feature 12: Inline Marker Preservation', () => {
    it('12.1 Preserves [toolCalls: ...] JSON marker and round-trips tool definitions', async () => {
      const conv: Conversation = {
        id: 'tc-marker',
        title: 'Tool Call Marker Test',
        modelId: 'gpt-4o',
        provider: 'openai',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [
          {
            id: 'm1',
            role: 'assistant',
            content: 'Let me search that.',
            timestamp: 1000,
            toolCalls: [
              {
                id: 'call-123',
                type: 'function',
                function: { name: 'web_search', arguments: '{"query":"Win32 DWM"}' },
              },
            ],
          },
        ],
      };
      await client.vaultSaveConversation(conv);
      const loaded = await client.vaultLoadConversation('tc-marker');
      expect(loaded.messages[0].toolCalls).toBeDefined();
      expect(loaded.messages[0].toolCalls![0].function.name).toBe('web_search');
    });

    it('12.2 Preserves [toolCallId: ...] in tool response messages', async () => {
      const conv: Conversation = {
        id: 'tcid-marker',
        title: 'ToolCallId Marker Test',
        modelId: 'gpt-4o',
        provider: 'openai',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [
          {
            id: 'm1',
            role: 'tool',
            content: 'Search results found: DwmSetWindowAttribute',
            toolCallId: 'call-123',
            timestamp: 1000,
          },
        ],
      };
      await client.vaultSaveConversation(conv);
      const loaded = await client.vaultLoadConversation('tcid-marker');
      expect(loaded.messages[0].role).toBe('tool');
      expect(loaded.messages[0].toolCallId).toBe('call-123');
    });

    it('12.3 Preserves [sidebar: thinking] and [thinking: ...] blocks', async () => {
      const conv: Conversation = {
        id: 'think-marker',
        title: 'Thinking Block Test',
        modelId: 'deepseek-r1',
        provider: 'ollama',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [
          {
            id: 'm1',
            role: 'assistant',
            content: 'Here is the final answer.',
            timestamp: 1000,
            assistantSidebar: {
              activeBlock: 'thinking',
              thinking: { content: 'Step 1: Plan logic. Step 2: Implement.' },
            },
          },
        ],
      };
      await client.vaultSaveConversation(conv);
      const loaded = await client.vaultLoadConversation('think-marker');
      expect(loaded.messages[0].assistantSidebar?.activeBlock).toBe('thinking');
      expect(loaded.messages[0].assistantSidebar?.thinking?.content).toContain('Step 1: Plan logic.');
    });

    it('12.4 Preserves [sidebar: coding] and [coding: ...] code snippets', async () => {
      const conv: Conversation = {
        id: 'coding-marker',
        title: 'Coding Block Test',
        modelId: 'gpt-4o',
        provider: 'openai',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [
          {
            id: 'm1',
            role: 'assistant',
            content: 'Code generated below:',
            timestamp: 1000,
            assistantSidebar: {
              activeBlock: 'coding',
              coding: { language: 'cpp', code: 'int main() { return 0; }' },
            },
          },
        ],
      };
      await client.vaultSaveConversation(conv);
      const loaded = await client.vaultLoadConversation('coding-marker');
      expect(loaded.messages[0].assistantSidebar?.activeBlock).toBe('coding');
      expect(loaded.messages[0].assistantSidebar?.coding?.language).toBe('cpp');
      expect(loaded.messages[0].assistantSidebar?.coding?.code).toBe('int main() { return 0; }');
    });

    it('12.5 Preserves multiple inline markers within the same conversation without interference', async () => {
      const conv: Conversation = {
        id: 'multi-marker',
        title: 'Multi-Marker Integration',
        modelId: 'deepseek-r1',
        provider: 'ollama',
        createdAt: 1000,
        updatedAt: 1000,
        messages: [
          {
            id: 'm1',
            role: 'assistant',
            content: 'Executing search...',
            timestamp: 1000,
            assistantSidebar: { activeBlock: 'thinking', thinking: { content: 'Need docs' } },
            toolCalls: [{ id: 'tc1', function: { name: 'lookup', arguments: '{}' } }],
          },
          {
            id: 'm2',
            role: 'tool',
            content: 'Docs found',
            toolCallId: 'tc1',
            timestamp: 1100,
          },
        ],
      };
      await client.vaultSaveConversation(conv);
      const loaded = await client.vaultLoadConversation('multi-marker');
      expect(loaded.messages.length).toBe(2);
      expect(loaded.messages[0].assistantSidebar?.thinking?.content).toBe('Need docs');
      expect(loaded.messages[0].toolCalls![0].function.name).toBe('lookup');
      expect(loaded.messages[1].toolCallId).toBe('tc1');
    });
  });
});
